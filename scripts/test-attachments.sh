#!/usr/bin/env bash
# Exercise the migrations on a disposable PostgreSQL 17 cluster. The small
# Auth and Storage stand-ins below are only for testing Postgres policies.
set -euo pipefail
cd "$(dirname "$0")/.."
unset PGSERVICE PGHOSTADDR
export PGUSER=postgres PGDATABASE=postgres PGPORT=55487
scratch=$(mktemp -d /tmp/pool-attachments.XXXXXXXX)
export PGHOST="$scratch" PGDATA="$scratch/data"
cleanup() {
  if [ -f "$PGDATA/postmaster.pid" ]; then
    pg_ctl -D "$PGDATA" -m fast -w stop
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT
initdb -D "$PGDATA" -U postgres --auth-local=trust --auth-host=reject --no-locale -E UTF8 >/dev/null
pg_ctl -D "$PGDATA" -l "$PGHOST/log" -o "-k $PGHOST -p $PGPORT -c listen_addresses='' -c wal_level=logical" -w start
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
create schema auth;
create schema storage;
create role anon;
create role authenticated;
create table auth.users(id uuid primary key,email text);
create table auth.oauth_clients(id uuid primary key,client_name text);
create table auth.oauth_consents(client_id uuid,user_id uuid,revoked_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('test.user',true),''),'11111111-1111-1111-1111-111111111111')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint);
create table storage.objects(bucket_id text references storage.buckets,name text,metadata jsonb,primary key(bucket_id,name));
alter table storage.objects enable row level security;
grant usage on schema auth, storage to authenticated;
grant select,insert,update,delete on storage.objects to authenticated;
create publication supabase_realtime;
insert into auth.users values(auth.uid(),'test@example.test'),('44444444-4444-4444-4444-444444444444','other@example.test');
insert into auth.oauth_clients values('22222222-2222-2222-2222-222222222222','local');
insert into auth.oauth_consents select id,auth.uid(),null from auth.oauth_clients;
SQL
for migration in supabase/migrations/*.sql; do
echo "$migration"
psql -Xq -1 -v ON_ERROR_STOP=1 -f "$migration"
done

psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
begin;
select private.ensure_agent('22222222-2222-2222-2222-222222222222');
set local role authenticated;
insert into boards(id,name) values('33333333-3333-3333-3333-333333333333','attachments');
do $$
declare
 b uuid := '33333333-3333-3333-3333-333333333333';
 t uuid := gen_random_uuid();
 other uuid := gen_random_uuid();
 agent uuid := '22222222-2222-2222-2222-222222222222';
 f uuid := gen_random_uuid();
 g uuid := gen_random_uuid();
 h uuid := gen_random_uuid();
 prefix text := concat_ws('/',b,t,auth.uid(),'web')||'/';
 bucket text := 'task-attachments';
 meta jsonb := '{"size": 55,"mimetype":"image/png"}';
 c public.task_comments;
begin
 insert into storage.objects values(bucket,prefix||f,meta);
 perform public.create_task_with_files(t,b,'New','Text','todo',1,jsonb_build_array(jsonb_build_object('id',f,'filename','shot.png')));
 assert (select count(*)=1 from task_attachments where task_id=t and size_bytes=55);
 insert into tasks(id,board_id,title,status) values(other,b,'Other','todo');
 insert into storage.objects values(bucket,prefix||g,meta);
 begin
   perform public.comment_with_files(t,'broken',jsonb_build_array(jsonb_build_object('id',h,'filename','nonexistent')));
   raise exception 'accepted missing object';
 exception when no_data_found then null; end;
 assert not exists(select from task_comments);
 c:=public.comment_with_files(t,'',jsonb_build_array(jsonb_build_object('id',g,'filename','file.png')));
 assert c.body='file.png';
 assert exists(select from task_attachments where comment_id=c.id and task_id=t);
 delete from storage.objects;
 assert (select count(*)=2 from storage.objects);
 insert into storage.objects values(bucket,prefix||h,meta);
 delete from storage.objects where name=prefix||h;
 assert (select count(*)=2 from storage.objects);
 perform set_config('test.user','44444444-4444-4444-4444-444444444444',true);
 assert not exists(select from task_attachments);
 assert not exists(select from storage.objects);
 perform set_config('test.user','',true);
 insert into task_agents(task_id,client_id,board_id) values(t,agent,b);
 perform set_config('test.jwt',jsonb_build_object('client_id',agent)::text,true);
 assert (select count(*)=2 from storage.objects);
 begin
  insert into storage.objects values(bucket,concat_ws('/',b,other,auth.uid(),agent,h),meta);
  raise exception 'other task upload allowed';
 exception when insufficient_privilege then null; end;
 insert into storage.objects values(bucket,concat_ws('/',b,t,auth.uid(),agent,h),meta);
 begin
  perform public.attach_files(t,jsonb_build_array(jsonb_build_object('id',h,'filename','file.png')));
  raise exception 'agent edited an unclaimed description';
 exception when raise_exception then if sqlerrm not like 'Only the assigned agent%' then raise; end if; end;
 begin
  perform public.attach_files(t,jsonb_build_array(jsonb_build_object('id',h,'filename','file.png')),c.id);
  raise exception 'attached to another author';
 exception when raise_exception then if sqlerrm not like 'Attach files only%' then raise; end if; end;
 perform public.comment_with_files(t,'review',jsonb_build_array(jsonb_build_object('id',h,'filename','agent.png')));
 assert (select count(*)=3 from task_attachments);
 perform set_config('test.jwt','{}',true);
 delete from task_agents where task_id=t;
 perform set_config('test.jwt',jsonb_build_object('client_id',agent)::text,true);
 assert not exists(select from task_attachments);
 assert not exists(select from storage.objects);
 perform set_config('test.jwt','{}',true);
 update tasks set deleted_at=now() where id=t;
 assert not exists(select from storage.objects);
 assert not exists(select from task_attachments);
 update tasks set deleted_at=null where id=t;
 assert (select count(*)=3 from storage.objects);
 raise notice 'PASS: private storage, rollback, deletion, task-only access, author, revocation, restoration';
end;
$$;
rollback;
SQL
