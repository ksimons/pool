-- "Draft": a card that isn't ready to be worked on yet. Sits before To Do; agents never pick
-- it up. Kept in its own migration: a new enum value cannot be used in the transaction that
-- adds it.
alter type public.task_status add value if not exists 'draft' before 'todo';
