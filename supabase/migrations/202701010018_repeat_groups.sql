-- 함께 만든 반복 학습 일정을 묶어 한 번에 고치고 지운다.
-- 열 하나와 색인, 함수 세 개를 더한다. 기존 행은 바꾸지 않고, 이미 있는 일정은 묶지 않는다(null).
alter table public.study_tasks add column "repeatId" uuid;
create index study_tasks_repeat on public.study_tasks("repeatId") where "repeatId" is not null;

-- 반복 일정을 만들고 같은 묶음 값을 넣는다. 검사는 기존 apply_study_plan이 한다.
create function public.create_repeated_tasks(project_id uuid, entries jsonb)
returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  group_id uuid := gen_random_uuid();
  first_day date;
  last_day date;
  changed integer;
begin
  if jsonb_typeof(entries) is distinct from 'array' then raise exception 'Invalid plan input'; end if;
  select min((e->>'date')::date), max((e->>'date')::date) into first_day, last_day from jsonb_array_elements(entries) e;
  perform public.apply_study_plan(project_id, entries, 1440, first_day, last_day);
  -- 시간이 겹치는 일정은 위에서 거절되므로 과목, 날짜, 시각이 같은 일정은 방금 만든 것뿐이다.
  update public.study_tasks t set "repeatId" = group_id
  from jsonb_array_elements(entries) e
  where t.owner = auth.uid() and t."repeatId" is null and t."subjectId" = (e->>'subjectId')::uuid
    and t.date = (e->>'date')::date and t."startTime" = e->>'startTime';
  get diagnostics changed = row_count;
  if changed <> jsonb_array_length(entries) then raise exception 'Repeated schedules could not be grouped'; end if;
  return group_id;
end;
$$;
revoke all on function public.create_repeated_tasks(uuid,jsonb) from public, anon;
grant execute on function public.create_repeated_tasks(uuid,jsonb) to authenticated;

-- 미리 본 일정만 바꾸거나(change) 지운다(change가 null). 하나라도 미리 본 값과 다르거나 보호 대상이 됐으면 모두 되돌린다.
-- targets: id와 미리 본 date, startTime, plannedMinutes
-- change: dayShift, startTime, plannedMinutes, title, scope, locked, 그리고 함께 보내는 subjectId·materialId·sectionId
create function public.change_repeated_tasks(project_id uuid, targets jsonb, change jsonb, today date)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  account uuid := auth.uid();
  project public.projects;
  prefs public.planner_settings;
  ids uuid[];
  matched integer;
  groups integer;
  links constant text[] := array['subjectId','materialId','sectionId'];
begin
  if account is null then raise exception 'Authentication required'; end if;
  if today is null or abs(today - (now() at time zone 'UTC')::date) > 1 then raise exception 'Invalid local date'; end if;
  if jsonb_typeof(targets) is distinct from 'array' then raise exception 'Invalid repeat targets'; end if;
  if jsonb_array_length(targets) not between 1 and 1000 then raise exception 'Invalid repeat targets'; end if;
  select * into strict project from public.projects p where p.owner = account and p.id = project_id;

  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  lock table public.study_tasks in share row exclusive mode;
  select * into prefs from public.planner_settings where owner = account;

  -- 완료, 잠금, 공부 기록, 자동 재조정으로 옮긴 일정과 지난 일정은 바꾸지 않는다. 지난 리포트가 달라지지 않는다.
  select count(distinct t.id), count(distinct t."repeatId"), array_agg(distinct t.id) into matched, groups, ids
  from jsonb_to_recordset(targets) as x(id uuid, date date, "startTime" text, "plannedMinutes" integer)
  join public.study_tasks t on t.id = x.id and t.date = x.date and t."startTime" = x."startTime" and t."plannedMinutes" = x."plannedMinutes"
  join public.subjects s on s.id = t."subjectId" and s."projectId" = project.id
  where t.owner = account and t."repeatId" is not null and t.date >= today
    and not t.done and not t.locked and t."studiedSeconds" = 0 and t."loggedSeconds" = 0
    and not exists (select 1 from public.study_sessions q where q.task_id = t.id)
    and not exists (select 1 from public.plan_revisions r where r.owner = account and r.kind = 'replan' and r.restored_at is null and t.id = any(r.task_ids));
  if matched <> jsonb_array_length(targets) or groups <> 1 then raise exception 'Some schedules changed; preview again'; end if;

  if change is null or change = 'null' then
    delete from public.study_tasks where owner = account and id = any(ids);
    return;
  end if;

  if jsonb_typeof(change) <> 'object' or change = '{}'
    or exists (select 1 from jsonb_object_keys(change) k where k <> all(links || array['dayShift','startTime','plannedMinutes','title','scope','locked']))
    or (change ?| links and not change ?& links)
    or abs(coalesce((change->>'dayShift')::integer,0)) > 366 or length(change->>'scope') > 2000
  then raise exception 'Invalid repeat change'; end if;

  update public.study_tasks t set
    date = t.date + coalesce((change->>'dayShift')::integer,0),
    "startTime" = coalesce(change->>'startTime',t."startTime"),
    "plannedMinutes" = coalesce((change->>'plannedMinutes')::integer,t."plannedMinutes"),
    title = coalesce(change->>'title',t.title),
    scope = coalesce(change->>'scope',t.scope),
    locked = coalesce((change->>'locked')::boolean,t.locked)
  where t.owner = account and t.id = any(ids);
  if change ?| links then
    if not exists (select 1 from public.subjects s where s.owner = account and s."projectId" = project.id and s.id = (change->>'subjectId')::uuid) then
      raise exception 'Invalid repeat change';
    end if;
    update public.study_tasks t set
      "subjectId" = (change->>'subjectId')::uuid, "materialId" = (change->>'materialId')::uuid, "sectionId" = change->>'sectionId'
    where t.owner = account and t.id = any(ids);
  end if;

  -- 새로 생긴 문제만 막는다. 전부터 겹쳐 있던 일정의 제목을 고치는 것은 막지 않는다. 규칙은 src/data/repeats.ts와 같다.
  if exists (
    with slots as (
      select t.id, x.id is not null as target, s."examDate" as exam, t."plannedMinutes" as minutes,
        t.date as day, extract(epoch from t."startTime"::time)::integer / 60 as start_min,
        coalesce(x.date,t.date) as old_day, coalesce(x."plannedMinutes",t."plannedMinutes") as old_minutes,
        extract(epoch from coalesce(x."startTime",t."startTime")::time)::integer / 60 as old_start
      from public.study_tasks t
      join public.subjects s on s.id = t."subjectId" and s."projectId" = project.id
      left join jsonb_to_recordset(targets) as x(id uuid, date date, "startTime" text, "plannedMinutes" integer) on x.id = t.id
      where t.owner = account and (s."archivedAt" is null or t.done or x.id is not null)
    )
    select 1 from slots c where c.target and (
      (c.start_min + c.minutes >= 1440 and c.start_min + c.minutes > c.old_start + c.old_minutes)
      or (c.day <> c.old_day and (
        c.day < greatest(today, project."startDate") or c.day > project."endDate"
        or coalesce(extract(dow from c.day)::integer = any(prefs."restWeekdays"), false) or coalesce(c.day = any(prefs."restDates"), false)))
      or ((c.day <> c.old_day or change ? 'subjectId') and c.day > c.exam)
      or exists (
        select 1 from slots o where o.id <> c.id and o.day = c.day
          and o.start_min < c.start_min + c.minutes and c.start_min < o.start_min + o.minutes
          and not (o.old_day = c.old_day and o.old_start < c.old_start + c.old_minutes and c.old_start < o.old_start + o.old_minutes))
      or exists (
        select 1 from public.personal_events e
        cross join lateral (select extract(epoch from e."startTime"::time)::integer / 60 as a, extract(epoch from e."endTime"::time)::integer / 60 as b) m
        where e.owner = account and e.date = c.day and m.a < c.start_min + c.minutes and c.start_min < m.b
          and not (c.old_day = c.day and m.a < c.old_start + c.old_minutes and c.old_start < m.b))
      or (select sum(o.minutes) from slots o where o.day = c.day)
        > greatest(least(1440, project."availableMinutes"[extract(dow from c.day)::integer + 1]), (select coalesce(sum(o.old_minutes),0) from slots o where o.old_day = c.day))
    )
  ) then raise exception 'Repeat change conflicts with dates, availability, or existing entries'; end if;
end;
$$;
revoke all on function public.change_repeated_tasks(uuid,jsonb,jsonb,date) from public, anon;
grant execute on function public.change_repeated_tasks(uuid,jsonb,jsonb,date) to authenticated;

-- 고정 일정의 묶음. 겹치는 시간은 화면에서 알리고 막지 않는다. 하나씩 만들거나 고칠 때와 같다.
-- targets: id와 미리 본 date, startTime, endTime. change: dayShift, title, 그리고 함께 보내는 startTime·endTime
create function public.change_repeated_events(targets jsonb, change jsonb)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  account uuid := auth.uid();
  ids uuid[];
  groups integer;
begin
  if account is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(targets) is distinct from 'array' then raise exception 'Invalid repeat targets'; end if;
  if jsonb_array_length(targets) not between 1 and 1000 then raise exception 'Invalid repeat targets'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  lock table public.personal_events in share row exclusive mode;

  select count(distinct e."repeatId"), array_agg(distinct e.id) into groups, ids
  from jsonb_to_recordset(targets) as x(id uuid, date date, "startTime" text, "endTime" text)
  join public.personal_events e on e.id = x.id and e.date = x.date and e."startTime" = x."startTime" and e."endTime" = x."endTime"
  where e.owner = account and e."repeatId" is not null;
  if coalesce(cardinality(ids),0) <> jsonb_array_length(targets) or groups <> 1 then raise exception 'Some schedules changed; preview again'; end if;

  if change is null or change = 'null' then
    delete from public.personal_events where owner = account and id = any(ids);
    return;
  end if;
  if jsonb_typeof(change) <> 'object' or change = '{}'
    or exists (select 1 from jsonb_object_keys(change) k where k <> all(array['dayShift','title','startTime','endTime']))
    or (change ? 'startTime') <> (change ? 'endTime') or abs(coalesce((change->>'dayShift')::integer,0)) > 366
  then raise exception 'Invalid repeat change'; end if;
  update public.personal_events e set
    date = e.date + coalesce((change->>'dayShift')::integer,0), title = coalesce(change->>'title',e.title),
    "startTime" = coalesce(change->>'startTime',e."startTime"), "endTime" = coalesce(change->>'endTime',e."endTime")
  where e.owner = account and e.id = any(ids);
end;
$$;
revoke all on function public.change_repeated_events(jsonb,jsonb) from public, anon;
grant execute on function public.change_repeated_events(jsonb,jsonb) to authenticated;
