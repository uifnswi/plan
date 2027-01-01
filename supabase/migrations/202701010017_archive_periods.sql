-- 과목과 프로젝트를 보관했던 기간을 남긴다. 기존 표의 구조와 행은 바꾸지 않는다.
create table public.archive_periods (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,
  -- 둘 중 하나만 있다.
  "projectId" uuid,
  "subjectId" uuid,
  -- 보관한 시각. 이 표가 생기기 전에 보관해서 알 수 없으면 null이고, recordedAt에 보관 중이었다는 것만 안다.
  "startedAt" timestamptz,
  -- 다시 활성화한 시각. 아직 보관 중이면 null
  "endedAt" timestamptz,
  "recordedAt" timestamptz not null default now(),
  check (num_nonnulls("projectId","subjectId") = 1),
  check ("endedAt" >= coalesce("startedAt","recordedAt")),
  foreign key (owner,"projectId") references public.projects(owner,id) on delete cascade,
  foreign key (owner,"subjectId") references public.subjects(owner,id) on delete cascade
);
create index archive_periods_project on public.archive_periods(owner,"projectId");
create index archive_periods_subject on public.archive_periods(owner,"subjectId");
create unique index one_open_project_archive on public.archive_periods("projectId") where "endedAt" is null;
create unique index one_open_subject_archive on public.archive_periods("subjectId") where "endedAt" is null;
alter table public.archive_periods enable row level security;
revoke all on public.archive_periods from anon, authenticated;
grant select on public.archive_periods to authenticated;
create policy read_own_archive_periods on public.archive_periods for select to authenticated
using (owner = (select auth.uid()));

-- 이력은 트리거만 쓴다. 보관한 시각은 016의 archive_subject가 정한 값을 따른다.
create function public.record_subject_archive() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new."archivedAt" is null then
    update public.archive_periods set "endedAt" = now()
    where owner = new.owner and "subjectId" = new.id and "endedAt" is null;
  elsif tg_op = 'INSERT' or old."archivedAt" is null then
    insert into public.archive_periods (owner,"subjectId","startedAt")
    values (new.owner, new.id, least(new."archivedAt", now()));
  end if;
  return null;
end;
$$;
revoke all on function public.record_subject_archive() from public, anon, authenticated;
create trigger record_subject_archive after insert or update of "archivedAt" on public.subjects
for each row execute function public.record_subject_archive();

create function public.record_project_archive() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'active' then
    update public.archive_periods set "endedAt" = now()
    where owner = new.owner and "projectId" = new.id and "endedAt" is null;
  elsif tg_op = 'INSERT' or old.status = 'active' then
    insert into public.archive_periods (owner,"projectId","startedAt") values (new.owner, new.id, now());
  end if;
  return null;
end;
$$;
revoke all on function public.record_project_archive() from public, anon, authenticated;
create trigger record_project_archive after insert or update of status on public.projects
for each row execute function public.record_project_archive();

-- 지금 보관 중인 것만 옮긴다. 과목은 보관한 시각을 알고, 프로젝트는 모른다. 이미 재활성화한 이력은 만들지 않는다.
insert into public.archive_periods (owner,"subjectId","startedAt")
select owner, id, least("archivedAt", now()) from public.subjects where "archivedAt" is not null;
insert into public.archive_periods (owner,"projectId")
select owner, id from public.projects where status = 'completed';
