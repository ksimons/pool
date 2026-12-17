-- "Reviewed": approved by a reviewer (agent or person), waiting for a person to merge and
-- move it to Done. Kept in its own migration: a new enum value cannot be used in the
-- transaction that adds it.
alter type public.task_status add value if not exists 'reviewed' before 'done';
