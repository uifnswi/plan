create table public.plan_revisions (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  project_id uuid not null,
  created_at timestamptz not null default now(),
  task_ids uuid[] not null,
  foreign key (owner,project_id) references public.projects(owner,id) on delete cascade
);
create index plan_revisions_owner_date on public.plan_revisions(owner,created_at desc);
alter table public.plan_revisions enable row level security;
revoke all on public.plan_revisions from anon, authenticated;
grant select on public.plan_revisions to authenticated;
create policy read_own_revisions on public.plan_revisions for select to authenticated
using (owner = (select auth.uid()));

create function public.import_study_plan(project_id uuid, entries jsonb, daily_minutes integer)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
  preferences public.planner_settings;
  invalid boolean;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(entries) is distinct from 'array' or octet_length(entries::text) > 1500000
    or daily_minutes is null or daily_minutes not between 1 and 1440 then
    raise exception 'Invalid plan input';
  end if;
  if jsonb_array_length(entries) not between 1 and 1000 then raise exception 'Invalid plan size'; end if;

  lock table public.study_tasks in share row exclusive mode;
  select * into strict project from public.projects where id = project_id and owner = auth.uid() and status = 'active';
  select * into preferences from public.planner_settings where owner = auth.uid();

  with incoming as (
    select row_number() over () as row_id, x.*,
      x."startTime"::time + make_interval(mins => x."plannedMinutes") as end_time,
      extract(epoch from x."startTime"::time) / 60 + x."plannedMinutes" as end_minute
    from jsonb_to_recordset(entries) as x(
      "subjectId" uuid, "materialId" uuid, date date, "startTime" text,
      title text, scope text, "plannedMinutes" int
    )
  ), existing as (
    select t.* from public.study_tasks t
    join public.subjects s on s.id = t."subjectId" and s."projectId" = project.id
    where t.date in (select date from incoming)
  )
  select exists (
    select 1 from incoming i
    left join public.subjects s on s.id = i."subjectId" and s."projectId" = project.id
    left join public.materials m on m.id = i."materialId" and m."subjectId" = i."subjectId"
    where s.id is null or (i."materialId" is not null and m.id is null)
      or i.date not between project."startDate" and least(project."endDate", s."examDate")
      or extract(dow from i.date)::int = any(preferences."restWeekdays")
      or i.date = any(preferences."restDates")
      or i.end_minute >= 1440
      or length(i.scope) > 2000
      or exists (
        select 1 from incoming j where i.row_id <> j.row_id and i.date = j.date
          and i."startTime"::time < j.end_time and j."startTime"::time < i.end_time
      )
      or exists (
        select 1 from existing t where t.date = i.date and t."startTime"::time < i.end_time
          and extract(epoch from t."startTime"::time) / 60 + t."plannedMinutes" > extract(epoch from i."startTime"::time) / 60
      )
      or exists (
        select 1 from public.personal_events e where e.owner = auth.uid() and e.date = i.date
          and e."startTime"::time < i.end_time and e."endTime"::time > i."startTime"::time
      )
  ) or exists (
    select 1 from (
      select date, "plannedMinutes" from incoming union all
      select date, "plannedMinutes" from existing
    ) day_tasks group by date having sum("plannedMinutes") >
      least(daily_minutes, project."availableMinutes"[extract(dow from date)::int + 1])
  ) into invalid;

  if invalid then raise exception 'Plan conflicts with dates, availability, or existing entries'; end if;
  with inserted as (
    insert into public.study_tasks (owner,"subjectId","materialId",date,"startTime",title,scope,"plannedMinutes")
    select auth.uid(), x.* from jsonb_to_recordset(entries) as x(
      "subjectId" uuid, "materialId" uuid, date date, "startTime" text,
      title text, scope text, "plannedMinutes" int
    )
    returning id
  )
  insert into public.plan_revisions (owner,project_id,task_ids)
  select auth.uid(), project.id, array_agg(id) from inserted;
end;
$$;
revoke all on function public.import_study_plan(uuid,jsonb,integer) from public, anon;
grant execute on function public.import_study_plan(uuid,jsonb,integer) to authenticated;
