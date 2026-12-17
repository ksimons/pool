-- Soft delete for tasks. Deleting a card sets deleted_at instead of removing the row.
--
-- Why: Realtime can't apply RLS to DELETE events, so on an RLS table it sends only the
-- primary key and a DELETE filtered on board_id never arrives. Other people's boards kept
-- showing deleted cards. An UPDATE that sets deleted_at goes through the normal filter and
-- RLS check, so every open board removes the card live, and it can be restored.
--
-- Deleted rows stay readable to members (the read policy is unchanged): Realtime only sends an
-- UPDATE to subscribers who can still read the row afterwards. The app filters them out.

alter table public.tasks
  add column deleted_at timestamptz,
  add column deleted_by_user_id uuid references auth.users (id) on delete set null;

-- Catch-up after a reconnect asks for "tasks on this board changed since T".
create index tasks_board_updated_idx on public.tasks (board_id, updated_at);
create index tasks_deleted_by_user_idx on public.tasks (deleted_by_user_id);

-- Hard deletes would bring the invisible-delete problem back, so clients can no longer do them.
drop policy "humans delete tasks" on public.tasks;

create or replace function private.stamp_task()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_client uuid := private.current_client_id();
begin
  if v_client is not null then
    perform private.ensure_agent(v_client);
  end if;

  if tg_op = 'INSERT' then
    new.created_by_user_id := auth.uid();
    new.created_by_agent_id := v_client;
    new.created_at := now();
    new.reviewing := false;
    new.implemented_by_user_id := null;
    new.implemented_by_agent_id := null;
    new.deleted_at := null;
    new.deleted_by_user_id := null;
    -- Agent follow-ups always enter the unclaimed To Do queue.
    if v_client is not null then
      new.status := 'todo';
    end if;
    if v_client is not null or new.status = 'draft' then
      new.assignee_user_id := null;
      new.assignee_agent_id := null;
    end if;
  else
    new.board_id := old.board_id; -- tasks never move between boards
    new.created_by_user_id := old.created_by_user_id;
    new.created_by_agent_id := old.created_by_agent_id;
    new.created_at := old.created_at;
    -- Only the workflow below may change who implemented a task.
    new.implemented_by_user_id := old.implemented_by_user_id;
    new.implemented_by_agent_id := old.implemented_by_agent_id;

    -- Deleting is a flag, so Realtime sends it as an UPDATE that passes the board filter and
    -- RLS (a real DELETE can't be filtered by board under RLS). Only people delete or restore,
    -- the server sets the time, and a deleted task is frozen until it's restored.
    if new.deleted_at is distinct from old.deleted_at then
      if v_client is not null then
        raise exception 'only people can delete or restore task %', old.id using errcode = 'P0001';
      end if;
      if new.deleted_at is not null and old.deleted_at is not null then
        new.deleted_at := old.deleted_at;
      elsif new.deleted_at is not null then
        new.deleted_at := now();
        new.deleted_by_user_id := auth.uid();
      else
        new.deleted_by_user_id := null;
      end if;
    else
      new.deleted_by_user_id := old.deleted_by_user_id;
    end if;
    if old.deleted_at is not null and new.deleted_at is not null then
      raise exception 'task % was deleted; restore it before changing it', old.id
        using errcode = 'P0001';
    end if;

    if v_client is not null then
      -- Agents never touch work someone else has claimed.
      if (old.assignee_agent_id is not null and old.assignee_agent_id <> v_client)
         or old.assignee_user_id is not null then
        raise exception 'task % is claimed by someone else; pick another task', old.id
          using errcode = 'P0001';
      end if;
      -- Drafts aren't ready for work: only people decide when one is.
      if old.status = 'draft' and new.status <> old.status then
        raise exception 'task % is a draft; a person must move it to To Do first', old.id
          using errcode = 'P0001';
      end if;
      -- Agents never review their own work.
      if new.reviewing and not old.reviewing and old.implemented_by_agent_id = v_client then
        raise exception 'you implemented task %, so another agent or a person must review it', old.id
          using errcode = 'P0001';
      end if;
      -- Only the reviewing agent approves.
      if new.status = 'reviewed' and old.status <> 'reviewed'
         and not (old.reviewing and old.assignee_agent_id = v_client) then
        raise exception 'only the agent reviewing task % can move it to reviewed', old.id
          using errcode = 'P0001';
      end if;
      -- Work enters review only from whoever was working on it.
      if new.status in ('auto_review', 'manual_review') and new.status <> old.status
         and not (old.status = 'in_progress' and old.assignee_agent_id = v_client) then
        raise exception 'claim task % and work on it before sending it to review', old.id
          using errcode = 'P0001';
      end if;
      -- Reviewed cards move on only once an agent has claimed them for merging.
      if old.status = 'reviewed' and new.status <> old.status
         and old.assignee_agent_id is distinct from v_client then
        raise exception 'claim task % for merging (next_task) before moving it', old.id
          using errcode = 'P0001';
      end if;
      -- Done means merged: only from Reviewed, by the agent merging it.
      if new.status = 'done' and old.status <> 'done'
         and not (old.status = 'reviewed' and old.assignee_agent_id = v_client) then
        raise exception 'task % must be reviewed and claimed by you for merging before it can be done', old.id
          using errcode = 'P0001';
      end if;
    end if;

    if new.status <> old.status then
      -- Finishing work (not a review) records who implemented it.
      if old.status = 'in_progress' and not old.reviewing
         and new.status in ('auto_review', 'manual_review') then
        new.implemented_by_user_id := auth.uid();
        new.implemented_by_agent_id := v_client;
      end if;
      if new.status <> 'in_progress' then
        new.reviewing := false;
      end if;
      -- Cards waiting in a queue belong to nobody.
      if new.status in ('draft', 'todo', 'auto_review', 'manual_review', 'reviewed') then
        new.assignee_user_id := null;
        new.assignee_agent_id := null;
      end if;
    end if;
  end if;

  new.updated_by_user_id := auth.uid();
  new.updated_by_agent_id := v_client;
  new.updated_at := now();
  return new;
end;
$$;

-- Unchanged from the merge migration, except that deleted tasks are skipped.
create or replace function public.claim_next_task(p_board_id uuid default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_client uuid := private.current_client_id();
  v_task public.tasks;
begin
  if v_client is null then
    raise exception 'claim_next_task is for agents (OAuth client tokens)';
  end if;

  -- 1. Resume my own unfinished work, review or merge.
  select t.* into v_task
  from public.tasks t
  where t.assignee_agent_id = v_client
    and t.status in ('in_progress', 'reviewed')
    and (p_board_id is null or t.board_id = p_board_id)
    and t.deleted_at is null
  order by t.updated_at
  limit 1;
  if found then
    return jsonb_build_object(
      'mode', case
        when v_task.status = 'reviewed' then 'merge'
        when v_task.reviewing then 'review'
        else 'work' end,
      'resumed', true,
      'task', to_jsonb(v_task));
  end if;

  -- 2. Merge a reviewed (approved) card.
  select t.* into v_task
  from public.tasks t
  where t.status = 'reviewed'
    and t.assignee_agent_id is null
    and t.assignee_user_id is null
    and (p_board_id is null or t.board_id = p_board_id)
    and t.deleted_at is null
  order by (t.implemented_by_agent_id is not distinct from v_client) desc, t.position
  limit 1
  for update skip locked;
  if found then
    update public.tasks
      set assignee_agent_id = v_client
      where id = v_task.id
      returning * into v_task;
    return jsonb_build_object('mode', 'merge', 'resumed', false, 'task', to_jsonb(v_task));
  end if;

  -- 3. Review someone else's work waiting for automatic review.
  select t.* into v_task
  from public.tasks t
  where t.status = 'auto_review'
    and t.assignee_agent_id is null
    and t.assignee_user_id is null
    and t.implemented_by_agent_id is distinct from v_client
    and (p_board_id is null or t.board_id = p_board_id)
    and t.deleted_at is null
  order by t.position
  limit 1
  for update skip locked;
  if found then
    update public.tasks
      set status = 'in_progress', reviewing = true, assignee_agent_id = v_client
      where id = v_task.id
      returning * into v_task;
    return jsonb_build_object('mode', 'review', 'resumed', false, 'task', to_jsonb(v_task));
  end if;

  -- 4. Pick up the next to-do, preferring cards sent back to me for changes.
  select t.* into v_task
  from public.tasks t
  where t.status = 'todo'
    and t.assignee_agent_id is null
    and t.assignee_user_id is null
    and (p_board_id is null or t.board_id = p_board_id)
    and t.deleted_at is null
  order by (t.implemented_by_agent_id is not distinct from v_client) desc, t.position
  limit 1
  for update skip locked;
  if found then
    update public.tasks
      set status = 'in_progress', reviewing = false, assignee_agent_id = v_client
      where id = v_task.id
      returning * into v_task;
    return jsonb_build_object('mode', 'work', 'resumed', false, 'task', to_jsonb(v_task));
  end if;

  return jsonb_build_object('mode', 'idle');
end;
$$;
