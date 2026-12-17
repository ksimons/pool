-- Agent nicknames, and immediate cut-off when a user disconnects (revokes) an agent.

-- ---------------------------------------------------------------------------
-- Nicknames
-- ---------------------------------------------------------------------------

-- Shown instead of the self-reported OAuth client name when set.
alter table public.agents
  add column nickname text check (nickname is null or char_length(nickname) between 1 and 80);

-- True when the signed-in human has an active approval for this agent.
create function private.approved_agent(p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.oauth_consents oc
    where oc.client_id = p_client_id
      and oc.user_id = (select auth.uid())
      and oc.revoked_at is null
  );
$$;

-- Only people who approved an agent may rename it, and only from the web app.
-- An RPC rather than an UPDATE policy so it also works before the agent's directory
-- row exists (it is created on first use). Empty nickname clears it.
create function public.rename_agent(p_client_id uuid, p_nickname text)
returns public.agents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.agents;
begin
  if private.current_client_id() is not null or not private.approved_agent(p_client_id) then
    raise exception 'you can only rename agents you have approved';
  end if;
  perform private.ensure_agent(p_client_id);
  update public.agents
    set nickname = nullif(trim(p_nickname), '')
    where client_id = p_client_id
    returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function public.rename_agent(uuid, text) from public, anon;
grant execute on function public.rename_agent(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Revocation: an agent's token only works while its approval is active.
-- Access tokens stay valid until they expire (1 hour), so the database checks the
-- approval on every request rather than trusting the token alone.
-- ---------------------------------------------------------------------------

create function private.agent_approval_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.current_client_id() is null
    or exists (
      select 1 from auth.oauth_consents oc
      where oc.client_id = private.current_client_id()
        and oc.user_id = (select auth.uid())
        and oc.revoked_at is null
    );
$$;

create or replace function private.can_access_board(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_board_member(p_board_id)
    and (
      private.current_client_id() is null
      or (
        private.agent_approval_active()
        and exists (
          select 1 from public.board_agents ba
          where ba.board_id = p_board_id and ba.client_id = private.current_client_id()
        )
      )
    );
$$;

create or replace function private.can_access_task(p_board_id uuid, p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_access_board(p_board_id)
    or (
      private.current_client_id() is not null
      and private.agent_approval_active()
      and private.is_board_member(p_board_id)
      and exists (
        select 1 from public.task_agents ta
        where ta.task_id = p_task_id and ta.client_id = private.current_client_id()
      )
    );
$$;

create or replace function private.can_create_on_board(p_board_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_access_board(p_board_id)
    or (
      private.current_client_id() is not null
      and private.agent_approval_active()
      and private.is_board_member(p_board_id)
      and exists (
        select 1 from public.task_agents ta
        where ta.board_id = p_board_id and ta.client_id = private.current_client_id()
      )
    );
$$;

-- A disconnected agent can no longer register itself either.
create or replace function public.register_agent()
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
  if not private.agent_approval_active() then
    raise exception 'this agent has been disconnected; reconnect it to continue';
  end if;
  perform private.ensure_agent(v_client);
  select * into v_row from public.agents where client_id = v_client;
  return v_row;
end;
$$;

revoke execute on function private.approved_agent(uuid) from public, anon;
revoke execute on function private.agent_approval_active() from public, anon;
grant execute on function private.approved_agent(uuid) to authenticated;
grant execute on function private.agent_approval_active() to authenticated;
