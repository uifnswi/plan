-- 과목을 지우지 않고 보관한다. 프로젝트 보관은 기존 상태 'completed'를 그대로 쓴다.
-- 기존 행은 바꾸지 않는다. 열은 비어 있고(보관하지 않음), 접근 정책과 외래키도 그대로다.
alter table public.subjects add column "archivedAt" timestamptz;

-- 보관하는 순간 그 과목이나 프로젝트에서 재던 타이머를 멈춰 시간을 남긴다. 보관한 시각은 서버가 정한다.
create function public.archive_subject() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare running uuid;
begin
  if new."archivedAt" is null then return new; end if;
  if old."archivedAt" is not null then new."archivedAt" := old."archivedAt"; return new; end if;
  new."archivedAt" := now();
  select q.task_id into running from public.study_sessions q join public.study_tasks t on t.id = q.task_id
  where q.owner = new.owner and q.ended_at is null and t."subjectId" = new.id;
  if running is not null then perform public.control_study_timer('pause', running); end if;
  return new;
end;
$$;
revoke all on function public.archive_subject() from public, anon, authenticated;
create trigger archive_subject before update of "archivedAt" on public.subjects
for each row execute function public.archive_subject();

create function public.archive_project() returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare running uuid;
begin
  select q.task_id into running from public.study_sessions q join public.study_tasks t on t.id = q.task_id
    join public.subjects s on s.id = t."subjectId"
  where q.owner = new.owner and q.ended_at is null and s."projectId" = new.id;
  if running is not null then perform public.control_study_timer('pause', running); end if;
  return new;
end;
$$;
revoke all on function public.archive_project() from public, anon, authenticated;
create trigger archive_project before update of status on public.projects
for each row when (old.status = 'active' and new.status = 'completed') execute function public.archive_project();

-- 보관한 곳에는 새 일정을 넣거나 옮겨 오지 못한다. 이미 있는 일정의 기록은 고칠 수 있다.
create function public.refuse_archived_subject() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new."subjectId" = old."subjectId" then return new; end if;
  if exists (
    select 1 from public.subjects s join public.projects p on p.id = s."projectId"
    where s.id = new."subjectId" and s.owner = new.owner and (s."archivedAt" is not null or p.status <> 'active')
  ) then raise exception 'Archived subjects cannot receive new schedules'; end if;
  return new;
end;
$$;
revoke all on function public.refuse_archived_subject() from public, anon, authenticated;
create trigger refuse_archived_subject before insert or update of "subjectId" on public.study_tasks
for each row execute function public.refuse_archived_subject();

-- 아래 네 함수는 보관한 과목을 빼는 조건만 더했다. 권한은 그대로 이어진다.
-- 보관한 과목의 남은 일정은 화면에 보이지 않으므로 빈 시간을 막지 않는다. 끝낸 일정은 실제로 쓴 시간이라 그대로 센다.
create or replace function public.import_study_plan(project_id uuid, entries jsonb, daily_minutes integer)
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
    join public.subjects s on s.id = t."subjectId" and s."projectId" = project.id and (s."archivedAt" is null or t.done)
    where t.date in (select date from incoming)
  )
  select exists (
    select 1 from incoming i
    left join public.subjects s on s.id = i."subjectId" and s."projectId" = project.id and s."archivedAt" is null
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

-- 보관한 과목의 일정은 기간 교체로도 지우지 않는다.
create or replace function public.apply_study_plan(
  project_id uuid, entries jsonb, daily_minutes integer,
  from_date date, to_date date, replace_ids uuid[] default '{}'
) returns void language plpgsql security invoker set search_path = ''
as $$
declare
  changed integer;
begin
  if from_date is null or to_date is null or from_date > to_date or not exists (
    select 1 from public.projects p where p.id = project_id and p.status = 'active'
      and from_date >= p."startDate" and to_date <= p."endDate"
  ) then raise exception 'Invalid plan range'; end if;

  if jsonb_typeof(entries) is distinct from 'array' or octet_length(entries::text) > 1500000 then
    raise exception 'Invalid plan input';
  end if;
  if exists (
    select 1 from jsonb_array_elements(entries) e
    where (e->>'date')::date is null or (e->>'date')::date not between from_date and to_date
      or (e->>'sectionId' is not null and e->>'materialId' is null)
  ) then raise exception 'Plan entry outside selected range'; end if;

  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));
  lock table public.study_tasks in share row exclusive mode;
  if cardinality(replace_ids) > 0 then
    delete from public.study_tasks t using public.subjects s
    where s.id = t."subjectId" and s."projectId" = project_id and s."archivedAt" is null and t.id = any(replace_ids)
      and t.date between from_date and to_date and not t.done and not t.locked
      and t."studiedSeconds" = 0 and not exists (select 1 from public.study_sessions q where q.task_id = t.id);
    get diagnostics changed = row_count;
    if changed <> cardinality(replace_ids) then raise exception 'Some schedules changed; preview again'; end if;
  end if;
  perform public.import_study_plan(project_id, entries, daily_minutes);
  update public.study_tasks t set "sectionId" = e->>'sectionId', locked = coalesce((e->>'locked')::boolean,false)
  from jsonb_array_elements(entries) e
  where (e->>'sectionId' is not null or e->>'locked' is not null)
    and t."subjectId" = (e->>'subjectId')::uuid
    and t.date = (e->>'date')::date
    and t."startTime" = e->>'startTime';
end;
$$;

create or replace function public.replan_missed_tasks(project_id uuid, today date)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  project public.projects;
  prefs public.planner_settings;
  missed record;
  candidate date;
  first_day date;
  limit_day date;
  capacity integer;
  slot integer;
  moves jsonb := '[]';
  unplaced integer := 0;
begin
  if account is null then raise exception 'Authentication required'; end if;
  if today is null or abs(today - (now() at time zone 'UTC')::date) > 1 then
    raise exception 'Invalid local date';
  end if;
  select * into project from public.projects where owner = account and id = project_id;
  if not found then raise exception 'Project not found'; end if;
  if not project."autoReplan" or project.status <> 'active' then return '{"moved":0,"unplaced":0}'; end if;

  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  lock table public.study_tasks in share row exclusive mode;
  select * into prefs from public.planner_settings where owner = account;
  first_day := greatest(today, project."startDate");
  for missed in
    select t.*, s."examDate", s.priority
    from public.study_tasks t
    join public.subjects s on s.id = t."subjectId"
    where t.owner = account and s."projectId" = project.id and s."archivedAt" is null and t.date < today
      and not t.done and not t.locked and t."studiedSeconds" = 0
      and not exists (select 1 from public.study_sessions q where q.task_id = t.id and q.ended_at is null)
    order by s."examDate" nulls last, s.priority, t.date, t."startTime", t.id
  loop
    limit_day := least(project."endDate", missed."examDate", today + 365);
    candidate := first_day;
    slot := null;
    -- 순서를 확인할 수 없는 기존 자료 일정이 있으면 그 앞에서만 빈 시간을 찾는다.
    while candidate <= limit_day and slot is null and not exists (
      select 1 from public.study_tasks t
      where t."materialId" = missed."materialId" and not t.done and t.date < today
        and (t.date, t."startTime", t.id) < (missed.date, missed."startTime", missed.id)
    ) loop
      capacity := project."availableMinutes"[extract(dow from candidate)::int + 1];
      if coalesce(candidate = any(prefs."restDates"),false) or
        coalesce(extract(dow from candidate)::int = any(prefs."restWeekdays"),false) then capacity := 0; end if;

      if missed."plannedMinutes" <= capacity then
        with slots as (
          select n as start_min from generate_series(0, 1439 - missed."plannedMinutes", 5) n
        ), existing as (
          select t.*, extract(epoch from t."startTime"::time)::int / 60 as start_min
          from public.study_tasks t join public.subjects s on s.id = t."subjectId"
          where s."projectId" = project.id and t.date = candidate and (s."archivedAt" is null or t.done)
        )
        select p.start_min into slot from slots p
        where missed."plannedMinutes" + coalesce((select sum("plannedMinutes") from existing),0) <= capacity
          and not exists (
            select 1 from existing e where p.start_min < e.start_min + e."plannedMinutes"
              and p.start_min + missed."plannedMinutes" > e.start_min
          )
          and not exists (
            select 1 from public.personal_events e where e.owner = account and e.date = candidate
              and p.start_min < extract(epoch from e."endTime"::time) / 60
              and p.start_min + missed."plannedMinutes" > extract(epoch from e."startTime"::time) / 60
          )
          and not exists (
            select 1 from public.study_tasks t
            where t."materialId" = missed."materialId" and t.id <> missed.id and not t.done and t.date >= today
              and (t.date, t."startTime", t.id) > (missed.date, missed."startTime", missed.id)
              and (t.date, t."startTime"::time) < (candidate, make_time(p.start_min / 60, p.start_min % 60, 0))
              and not exists (select 1 from jsonb_array_elements(moves) m
                where m->>'id' = t.id::text and (m->>'date', m->>'time', m->>'id') < (missed.date::text, missed."startTime", missed.id::text))
          )
          and not exists (
            select 1 from jsonb_array_elements(moves) m
            where m->>'material' = missed."materialId"::text
              and (m->>'date', m->>'time', m->>'id') < (missed.date::text, missed."startTime", missed.id::text)
              and ((m->>'afterDate')::date, (m->>'afterTime')::time) >= (candidate, make_time(p.start_min / 60, p.start_min % 60, 0))
          )
        order by abs(p.start_min - extract(epoch from missed."startTime"::time) / 60), p.start_min
        limit 1;
      end if;
      if slot is null then candidate := candidate + 1; end if;
    end loop;
    if slot is null then
      unplaced := unplaced + 1;
    else
      update public.study_tasks set date = candidate, "startTime" = to_char(make_time(slot / 60, slot % 60, 0), 'HH24:MI')
      where id = missed.id;
      moves := moves || jsonb_build_object('id', missed.id, 'material', missed."materialId", 'date', missed.date, 'time', missed."startTime",
        'afterDate', candidate, 'afterTime', to_char(make_time(slot / 60, slot % 60, 0), 'HH24:MI'));
    end if;
  end loop;

  if jsonb_array_length(moves) > 0 then
    insert into public.plan_revisions (owner,project_id,task_ids,kind,moves)
    values (account, project.id, array(select (m->>'id')::uuid from jsonb_array_elements(moves) m), 'replan', moves);
  end if;
  return jsonb_build_object('moved',jsonb_array_length(moves),'unplaced',unplaced);
end;
$$;

create or replace function public.claim_push_notifications(at_time timestamptz default now())
returns table (endpoint text, p256dh text, auth_key text, kind text)
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.push_deliveries where created_at < now() - interval '14 days';
  return query
  with devices as (
    select d.*, timezone(z.name, at_time) as local_time,
      coalesce(pref.notifications,'{"exam":true,"schedule":true,"missed":true,"replan":true}'::jsonb) as flags
    from public.push_subscriptions d
    join pg_timezone_names z on z.name = d.time_zone
    left join public.planner_settings pref on pref.owner = d.owner
  ), candidates as (
    select d.endpoint, d.p256dh, d.auth_key, event.kind,
      d.local_time::date::text || ':' || event.kind || ':' || event.detail as event_key
    from devices d
    cross join lateral (
      select 'daily' as kind, '' as detail where d.flags->>'schedule' = 'true'
        and d.local_time between d.local_time::date + d.daily_time and d.local_time::date + d.daily_time + interval '9 minutes'
        and exists (select 1 from public.study_tasks t join public.subjects s on s.id = t."subjectId"
          join public.projects p on p.id = s."projectId" where t.owner = d.owner and p.status = 'active' and s."archivedAt" is null
          and t.date = d.local_time::date and not t.done)
      union all
      select 'start', t.id::text from public.study_tasks t join public.subjects s on s.id = t."subjectId"
        join public.projects p on p.id = s."projectId"
        where d.flags->>'schedule' = 'true' and t.owner = d.owner and not t.done and p.status = 'active' and s."archivedAt" is null
          and t.date = d.local_time::date and d.local_time between t.date + t."startTime"::time
          and t.date + t."startTime"::time + interval '9 minutes'
      union all
      select 'exam', s.id::text from public.subjects s join public.projects p on p.id = s."projectId"
        where d.flags->>'exam' = 'true' and s.owner = d.owner and p.status = 'active' and s."archivedAt" is null
          and s."examDate" - d.local_time::date in (0,1,3,7)
          and d.local_time between d.local_time::date + d.daily_time and d.local_time::date + d.daily_time + interval '9 minutes'
      union all
      select 'missed', '' where d.flags->>'missed' = 'true'
        and d.local_time::time between '23:45' and '23:54'
        and exists (select 1 from public.study_tasks t join public.subjects s on s.id = t."subjectId"
          join public.projects p on p.id = s."projectId" where t.owner = d.owner and p.status = 'active' and s."archivedAt" is null
          and t.date = d.local_time::date and not t.done)
      union all
      select 'weekly', '' where d.weekly and extract(isodow from d.local_time) = 7
        and d.local_time between d.local_time::date + d.daily_time and d.local_time::date + d.daily_time + interval '9 minutes'
      union all
      select 'replan', r.id::text from public.plan_revisions r where d.flags->>'replan' = 'true'
        and r.owner = d.owner and r.kind = 'replan' and r.restored_at is null
        and r.created_at > at_time - interval '10 minutes' and r.created_at <= at_time
        and exists (select 1 from public.study_tasks t join public.subjects s on s.id = t."subjectId"
          join public.projects p on p.id = s."projectId" where t.id = any(r.task_ids) and t.owner = r.owner
          and p.status = 'active' and s."archivedAt" is null)
    ) event
  ), pending as (
    select c.* from candidates c where not exists (
      select 1 from public.push_deliveries h where h.endpoint = c.endpoint and h.event_key = c.event_key
    ) order by c.endpoint, c.event_key limit 100
  ), inserted as (
    insert into public.push_deliveries as h (endpoint,event_key)
    select p.endpoint,p.event_key from pending p on conflict on constraint push_deliveries_pkey do nothing
    returning h.endpoint,h.event_key
  )
  select p.endpoint,p.p256dh,p.auth_key,p.kind from pending p join inserted i using (endpoint,event_key);
end;
$$;
