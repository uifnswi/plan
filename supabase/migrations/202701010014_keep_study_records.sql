-- 일정을 지워도 공부한 시간과 타이머 기록은 남긴다. 기존 표의 구조와 행은 바꾸지 않는다.
create table public.deleted_task_records (
  id uuid primary key,
  owner uuid not null references auth.users on delete cascade,
  "subjectId" uuid not null,
  title text not null,
  scope text not null,
  date date not null,
  "startTime" text not null,
  "plannedMinutes" integer not null,
  "studiedSeconds" integer not null,
  "loggedSeconds" integer not null,
  done boolean not null,
  "doneOn" date,
  -- 지울 때의 study_sessions. id, kind, startedAt, endedAt, creditedSeconds
  sessions jsonb not null default '[]' check (jsonb_typeof(sessions) = 'array'),
  "deletedAt" timestamptz not null default now(),
  -- 과목이나 프로젝트를 지우면 기록도 함께 지운다.
  foreign key (owner,"subjectId") references public.subjects(owner,id) on delete cascade
);
create index deleted_task_records_subject on public.deleted_task_records(owner,"subjectId");
alter table public.deleted_task_records enable row level security;
revoke all on public.deleted_task_records from anon, authenticated;
grant select on public.deleted_task_records to authenticated;
create policy read_own_deleted_records on public.deleted_task_records for select to authenticated
using (owner = (select auth.uid()));

create function public.keep_study_records() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  stopped_at timestamptz := clock_timestamp();
  kept jsonb;
  running integer;
begin
  -- 과목, 프로젝트, 계정을 지우는 중이면 남길 곳이 없다.
  if not exists (select 1 from public.subjects where owner = old.owner and id = old."subjectId")
    or not exists (select 1 from auth.users where id = old.owner) then return old; end if;

  -- 재는 중이던 구간은 지우는 순간에 끝난 것으로 적는다.
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'kind', s.kind, 'startedAt', s.started_at,
      'endedAt', coalesce(s.ended_at, greatest(stopped_at, s.started_at)), 'creditedSeconds', s.credited_seconds
    ) order by s.started_at, s.id), '[]'),
    coalesce(sum(floor(extract(epoch from greatest(stopped_at, s.started_at) - s.started_at)))
      filter (where s.ended_at is null and s.kind = 'study'), 0)
  into kept, running
  from public.study_sessions s where s.owner = old.owner and s.task_id = old.id;

  if kept = '[]' and old."studiedSeconds" = 0 and old."loggedSeconds" = 0 then return old; end if;
  insert into public.deleted_task_records
    (id,owner,"subjectId",title,scope,date,"startTime","plannedMinutes","studiedSeconds","loggedSeconds",done,"doneOn",sessions)
  values (old.id,old.owner,old."subjectId",old.title,old.scope,old.date,old."startTime",old."plannedMinutes",
    old."studiedSeconds" + running,old."loggedSeconds",old.done,old."doneOn",kept);
  return old;
end;
$$;
revoke all on function public.keep_study_records() from public, anon, authenticated;

create trigger keep_study_records before delete on public.study_tasks
for each row execute function public.keep_study_records();
