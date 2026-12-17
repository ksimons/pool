-- Kanban board for coordinating humans and AI agents.
--
-- Identity model
--   * Humans sign in with Supabase Auth (magic link). Their web session JWT has no client_id.
--   * Agents connect to the app's MCP endpoint through Supabase's OAuth 2.1 server. Their
--     access token carries the approving user's `sub` plus the agent's own `client_id`.
--   * An agent can only touch what BOTH its approving user can see AND what it has been
--     granted: a whole board (board_agents) or single tasks (task_agents).

create schema if not exists private;
grant usage on schema private to authenticated;

create type public.task_status as enum (
  'todo',
  'in_progress',
  'auto_review',
  'manual_review',
  'done'
);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.boards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.board_members (
  board_id uuid not null references public.boards (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (board_id, user_id)
);
create index board_members_user_id_idx on public.board_members (user_id);

-- Directory of agents (OAuth clients) so the UI can show who did what.
create table public.agents (
  client_id uuid primary key,
  name text not null,
  created_at timestamptz not null default now()
);

create table public.board_agents (
  board_id uuid not null references public.boards (id) on delete cascade,
  client_id uuid not null references public.agents (client_id) on delete cascade,
  granted_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (board_id, client_id)
);
create index board_agents_client_id_idx on public.board_agents (client_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 500),
  description text not null default '',
  status public.task_status not null default 'todo',
  position double precision not null default extract(epoch from now()),
  assignee_user_id uuid references auth.users (id) on delete set null,
  assignee_agent_id uuid references public.agents (client_id) on delete set null,
  created_by_user_id uuid references auth.users (id) on delete set null,
  created_by_agent_id uuid references public.agents (client_id) on delete set null,
  updated_by_user_id uuid references auth.users (id) on delete set null,
  updated_by_agent_id uuid references public.agents (client_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_board_status_position_idx on public.tasks (board_id, status, position);
create index tasks_assignee_agent_id_idx on public.tasks (assignee_agent_id);

create table public.task_agents (
  task_id uuid not null references public.tasks (id) on delete cascade,
  client_id uuid not null references public.agents (client_id) on delete cascade,
  board_id uuid not null references public.boards (id) on delete cascade,
  granted_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (task_id, client_id)
);
create index task_agents_client_board_idx on public.task_agents (client_id, board_id);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  board_id uuid not null references public.boards (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 20000),
  author_user_id uuid references auth.users (id) on delete set null,
  author_agent_id uuid references public.agents (client_id) on delete set null,
  created_at timestamptz not null default now()
);
create index task_comments_task_created_idx on public.task_comments (task_id, created_at);
create index task_comments_board_id_idx on public.task_comments (board_id);

-- ---------------------------------------------------------------------------
-- Authorization helpers (private schema: not reachable through the Data API)
-- ---------------------------------------------------------------------------

-- The calling agent's OAuth client id, or null for a human web session.
create function private.current_client_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif((select auth.jwt()) ->> 'client_id', '')::uuid;
$$;

create function private.is_board_member(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.board_members m
    where m.board_id = p_board_id and m.user_id = (select auth.uid())
  );
$$;

create function private.is_board_owner(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.board_members m
    where m.board_id = p_board_id and m.user_id = (select auth.uid()) and m.role = 'owner'
  );
$$;

-- Whole-board access: humans who are members; agents also need a board grant.
create function private.can_access_board(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_board_member(p_board_id)
    and (
      private.current_client_id() is null
      or exists (
        select 1 from public.board_agents ba
        where ba.board_id = p_board_id and ba.client_id = private.current_client_id()
      )
    );
$$;

-- Task access: board access, or (for agents) a grant on this specific task.
create function private.can_access_task(p_board_id uuid, p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_access_board(p_board_id)
    or (
      private.current_client_id() is not null
      and private.is_board_member(p_board_id)
      and exists (
        select 1 from public.task_agents ta
        where ta.task_id = p_task_id and ta.client_id = private.current_client_id()
      )
    );
$$;

-- Creating tasks: board access, or an agent holding any task grant on the board.
create function private.can_create_on_board(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_access_board(p_board_id)
    or (
      private.current_client_id() is not null
      and private.is_board_member(p_board_id)
      and exists (
        select 1 from public.task_agents ta
        where ta.board_id = p_board_id and ta.client_id = private.current_client_id()
      )
    );
$$;

-- Make sure an agents row exists for an OAuth client, named after its registration.
create function private.ensure_agent(p_client_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.agents (client_id, name)
  select c.id, coalesce(nullif(c.client_name, ''), 'Agent ' || left(c.id::text, 8))
  from auth.oauth_clients c
  where c.id = p_client_id
  on conflict (client_id) do update set name = excluded.name;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- The creator of a board becomes its owner.
create function private.add_board_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.board_members (board_id, user_id, role)
  values (new.id, new.created_by, 'owner');
  return new;
end;
$$;

create trigger boards_add_owner
  after insert on public.boards
  for each row execute function private.add_board_owner();

-- Stamp who created / last changed a task; never trust client-supplied values.
create function private.stamp_task()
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
  else
    new.board_id := old.board_id; -- tasks never move between boards
    new.created_by_user_id := old.created_by_user_id;
    new.created_by_agent_id := old.created_by_agent_id;
    new.created_at := old.created_at;
  end if;

  new.updated_by_user_id := auth.uid();
  new.updated_by_agent_id := v_client;
  new.updated_at := now();
  return new;
end;
$$;

create trigger tasks_stamp
  before insert or update on public.tasks
  for each row execute function private.stamp_task();

-- An agent that creates a task keeps access to it even without a board grant.
create function private.grant_task_to_creating_agent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by_agent_id is not null then
    insert into public.task_agents (task_id, client_id, board_id, granted_by)
    values (new.id, new.created_by_agent_id, new.board_id, new.created_by_user_id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger tasks_grant_creating_agent
  after insert on public.tasks
  for each row execute function private.grant_task_to_creating_agent();

-- Comment author and board come from the session and the parent task.
create function private.stamp_comment()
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
  new.author_user_id := auth.uid();
  new.author_agent_id := v_client;
  new.created_at := now();
  select t.board_id into new.board_id from public.tasks t where t.id = new.task_id;
  return new;
end;
$$;

create trigger task_comments_stamp
  before insert on public.task_comments
  for each row execute function private.stamp_comment();

-- Grants: fill in the agent directory row and the denormalized board id.
create function private.prepare_agent_grant()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.ensure_agent(new.client_id);
  if tg_table_name = 'task_agents' then
    select t.board_id into new.board_id from public.tasks t where t.id = new.task_id;
  end if;
  return new;
end;
$$;

create trigger board_agents_prepare
  before insert on public.board_agents
  for each row execute function private.prepare_agent_grant();

create trigger task_agents_prepare
  before insert on public.task_agents
  for each row execute function private.prepare_agent_grant();

-- ---------------------------------------------------------------------------
-- RPCs callable from the app
-- ---------------------------------------------------------------------------

-- Called by the MCP endpoint so a connected agent shows up by name right away.
create function public.register_agent()
returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_client uuid := private.current_client_id();
  v_row public.agents;
begin
  if (select auth.uid()) is null or v_client is null then
    raise exception 'register_agent must be called with an agent (OAuth client) token';
  end if;
  perform private.ensure_agent(v_client);
  select * into v_row from public.agents where client_id = v_client;
  return v_row;
end;
$$;

-- Board owners add other humans by email.
create function public.add_board_member(p_board_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  if private.current_client_id() is not null or not private.is_board_owner(p_board_id) then
    raise exception 'only the board owner can add members';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'no user with that email has signed in yet';
  end if;
  insert into public.board_members (board_id, user_id, role)
  values (p_board_id, v_user, 'member')
  on conflict do nothing;
end;
$$;

-- Lets members see each other's emails on the board (auth.users is not exposed).
create function public.board_member_list(p_board_id uuid)
returns table (user_id uuid, email text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text, m.role
  from public.board_members m
  join auth.users u on u.id = m.user_id
  where m.board_id = p_board_id and private.can_access_board(p_board_id)
  order by m.created_at;
$$;

-- Function privileges: nothing for anon, explicit for signed-in users.
revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
revoke execute on function public.register_agent() from public, anon;
revoke execute on function public.add_board_member(uuid, text) from public, anon;
revoke execute on function public.board_member_list(uuid) from public, anon;
grant execute on function public.register_agent() to authenticated;
grant execute on function public.add_board_member(uuid, text) to authenticated;
grant execute on function public.board_member_list(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.boards enable row level security;
alter table public.board_members enable row level security;
alter table public.agents enable row level security;
alter table public.board_agents enable row level security;
alter table public.tasks enable row level security;
alter table public.task_agents enable row level security;
alter table public.task_comments enable row level security;

-- boards: visible to members (agents: granted boards, or boards holding their tasks).
create policy "members read boards" on public.boards
  for select to authenticated
  using (
    private.can_access_board(id)
    or private.can_create_on_board(id)
    -- the creator must see the row returned from insert ... select
    or (created_by = (select auth.uid()) and private.current_client_id() is null)
  );
create policy "humans create boards" on public.boards
  for insert to authenticated
  with check (created_by = (select auth.uid()) and private.current_client_id() is null);
create policy "owners rename boards" on public.boards
  for update to authenticated
  using (private.is_board_owner(id) and private.current_client_id() is null)
  with check (private.is_board_owner(id) and private.current_client_id() is null);
create policy "owners delete boards" on public.boards
  for delete to authenticated
  using (private.is_board_owner(id) and private.current_client_id() is null);

-- board_members: readable by fellow members; owners remove members (adding goes via RPC).
create policy "members read membership" on public.board_members
  for select to authenticated
  using (private.is_board_member(board_id));
create policy "owners remove members" on public.board_members
  for delete to authenticated
  using (
    private.current_client_id() is null
    and (private.is_board_owner(board_id) or user_id = (select auth.uid()))
    and role <> 'owner'
  );

-- agents: a name directory; any signed-in user can read it. Writes happen in triggers/RPCs.
create policy "signed-in users read agents" on public.agents
  for select to authenticated
  using (true);

-- board_agents: humans on the board manage grants; agents can see their own grants.
create policy "board access reads agent grants" on public.board_agents
  for select to authenticated
  using (private.is_board_member(board_id));
create policy "humans grant agents boards" on public.board_agents
  for insert to authenticated
  with check (private.is_board_member(board_id) and private.current_client_id() is null);
create policy "humans revoke agent boards" on public.board_agents
  for delete to authenticated
  using (private.is_board_member(board_id) and private.current_client_id() is null);

-- task_agents: same shape as board_agents.
create policy "board access reads task grants" on public.task_agents
  for select to authenticated
  using (private.is_board_member(board_id));
create policy "humans grant agents tasks" on public.task_agents
  for insert to authenticated
  with check (private.is_board_member(board_id) and private.current_client_id() is null);
create policy "humans revoke agent tasks" on public.task_agents
  for delete to authenticated
  using (private.is_board_member(board_id) and private.current_client_id() is null);

-- tasks
create policy "read accessible tasks" on public.tasks
  for select to authenticated
  using (private.can_access_task(board_id, id));
create policy "create tasks on accessible boards" on public.tasks
  for insert to authenticated
  with check (private.can_create_on_board(board_id));
create policy "update accessible tasks" on public.tasks
  for update to authenticated
  using (private.can_access_task(board_id, id))
  with check (private.can_access_task(board_id, id));
create policy "humans delete tasks" on public.tasks
  for delete to authenticated
  using (private.is_board_member(board_id) and private.current_client_id() is null);

-- task_comments: read/write wherever the task is accessible; authors delete their own.
create policy "read comments on accessible tasks" on public.task_comments
  for select to authenticated
  using (private.can_access_task(board_id, task_id));
create policy "comment on accessible tasks" on public.task_comments
  for insert to authenticated
  with check (private.can_access_task(board_id, task_id));
create policy "authors delete own comments" on public.task_comments
  for delete to authenticated
  using (
    author_user_id = (select auth.uid())
    and author_agent_id is not distinct from private.current_client_id()
  );

-- ---------------------------------------------------------------------------
-- Data API exposure (new tables are not exposed automatically)
-- ---------------------------------------------------------------------------

grant select, insert, update, delete on public.boards to authenticated;
grant select, delete on public.board_members to authenticated;
grant select on public.agents to authenticated;
grant select, insert, delete on public.board_agents to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, delete on public.task_agents to authenticated;
grant select, insert, delete on public.task_comments to authenticated;
grant usage on type public.task_status to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: stream task and comment changes (RLS applies per subscriber)
-- ---------------------------------------------------------------------------

alter publication supabase_realtime add table public.tasks, public.task_comments;
