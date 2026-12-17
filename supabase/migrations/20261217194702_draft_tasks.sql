-- Drafts. A card in Draft isn't ready to be worked on: people park ideas there and move them
-- to To Do when they're ready. Agents only ever pick up To Do (public.claim_next_task is
-- unchanged), and may not move a card out of Draft themselves.
--
--   draft -> todo   (people)

-- The board supplies the selected column for both quick and detailed creation.
alter table public.tasks alter column status drop default;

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
