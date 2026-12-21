-- Upload to a private, random key first. Publish the reference in the same
-- transaction as the task or comment so subscribers never see a partial post.
insert into storage.buckets (id, name, public, file_size_limit)
values ('task-attachments', 'task-attachments', false, 6291456);

create table public.task_attachments (
  id uuid primary key,
  task_id uuid not null references public.tasks on delete cascade,
  comment_id uuid references public.task_comments on delete cascade,
  filename text not null check (char_length(trim(filename)) between 1 and 255 and filename !~ '[[:cntrl:]/]'),
  object_path text not null unique,
  content_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 6291456),
  created_at timestamptz not null default now()
);
create index task_attachments_task_idx on public.task_attachments(task_id, created_at);
create index task_attachments_comment_idx on public.task_attachments(comment_id);
alter table public.task_attachments enable row level security;
grant select, insert on public.task_attachments to authenticated;
alter publication supabase_realtime add table public.task_attachments;

-- Task RLS already covers membership, individual grants and OAuth revocation.
create policy "read files on active tasks" on public.task_attachments for select to authenticated
  using (exists (select from public.tasks t where t.id = task_id and t.deleted_at is null));
create policy "publish files on active tasks" on public.task_attachments for insert to authenticated
  with check (exists (select from public.tasks t where t.id = task_id and t.deleted_at is null));

-- Keys are board/task/user/client-or-web/file. A human can stage a file for
-- a new task before the task exists. Agents need access to the actual task.
create function private.own_upload(p_name text) returns boolean
language sql stable set search_path = '' as $$
  select case when array_length(k, 1) = 5
      and k[3] = auth.uid()::text
      and k[4] = coalesce(private.current_client_id()::text, 'web')
      and pg_input_is_valid(k[1], 'uuid') and pg_input_is_valid(k[2], 'uuid')
      and pg_input_is_valid(k[5], 'uuid')
    then exists (
      select from public.tasks t
      where t.id = k[2]::uuid and t.board_id = k[1]::uuid and t.deleted_at is null
    ) or (
      private.current_client_id() is null and private.can_access_board(k[1]::uuid)
      and not exists (select from public.tasks t where t.id = k[2]::uuid)
    )
    else false end
  from string_to_array(p_name, '/') as parts(k);
$$;
revoke execute on function private.own_upload(text) from public, anon;
grant execute on function private.own_upload(text) to authenticated;

create policy "stage own task uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'task-attachments' and private.own_upload(name));
create policy "download accessible task files" on storage.objects for select to authenticated
  using (bucket_id = 'task-attachments' and (
    private.own_upload(name)
    or exists (select from public.task_attachments a where a.object_path = objects.name)
  ));
create policy "clean up failed task uploads" on storage.objects for delete to authenticated
  using (bucket_id = 'task-attachments' and private.own_upload(name)
    and not exists (select from public.task_attachments a where a.object_path = objects.name));

-- Never accept a client-supplied path, file size, MIME type or cross-task link.
create function private.stamp_attachment() returns trigger
language plpgsql set search_path = '' as $$
declare
  parent public.tasks;
  client uuid := private.current_client_id();
begin
  select * into strict parent from public.tasks where id = new.task_id and deleted_at is null;
  if new.comment_id is not null then
    if not exists (
      select from public.task_comments c where c.id = new.comment_id and c.task_id = parent.id
        and c.author_user_id = auth.uid() and c.author_agent_id is not distinct from client
    ) then raise exception 'Attach files only to your own comment on this task'; end if;
  elsif client is not null and parent.assignee_agent_id is distinct from client then
    raise exception 'Only the assigned agent can attach to the description';
  end if;
  new.object_path := concat_ws('/', parent.board_id, parent.id, auth.uid(), coalesce(client::text, 'web'), new.id);
  select coalesce(metadata->>'mimetype', 'application/octet-stream'), (metadata->>'size')::bigint
    into strict new.content_type, new.size_bytes
    from storage.objects where bucket_id = 'task-attachments' and name = new.object_path;
  new.created_at := now();
  return new;
end;
$$;
create trigger stamp_attachment before insert on public.task_attachments
  for each row execute function private.stamp_attachment();

-- Each function runs with the caller's grants and RLS policies.
create function public.attach_files(p_task_id uuid, p_files jsonb, p_comment_id uuid default null)
returns setof public.task_attachments language sql set search_path = '' as $$
  insert into public.task_attachments (id, task_id, comment_id, filename)
  select id, p_task_id, p_comment_id, filename from jsonb_to_recordset(p_files) as f(id uuid, filename text)
  returning *;
$$;

create function public.create_task_with_files(
  p_id uuid, p_board_id uuid, p_title text, p_description text, p_status public.task_status,
  p_position double precision, p_files jsonb
) returns public.tasks language plpgsql set search_path = '' as $$
declare
  result public.tasks;
begin
  insert into public.tasks (id, board_id, title, description, status, position)
  values (p_id, p_board_id, p_title, p_description, p_status, p_position) returning * into result;
  perform public.attach_files(result.id, p_files);
  return result;
end;
$$;

create function public.comment_with_files(p_task_id uuid, p_body text, p_files jsonb)
returns public.task_comments language plpgsql set search_path = '' as $$
declare
  result public.task_comments;
begin
  insert into public.task_comments(task_id, body)
  values (p_task_id, coalesce(nullif(trim(p_body), ''), p_files->0->>'filename')) returning * into result;
  perform public.attach_files(result.task_id, p_files, result.id);
  return result;
end;
$$;
revoke execute on function public.create_task_with_files(uuid,uuid,text,text,public.task_status,double precision,jsonb),
  public.attach_files(uuid,jsonb,uuid), public.comment_with_files(uuid,text,jsonb) from public, anon;
grant execute on function public.create_task_with_files(uuid,uuid,text,text,public.task_status,double precision,jsonb),
  public.attach_files(uuid,jsonb,uuid), public.comment_with_files(uuid,text,jsonb) to authenticated;
