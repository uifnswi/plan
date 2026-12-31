alter table public.projects
  add column "availableMinutes" integer[] check (
    array_ndims("availableMinutes") = 1 and cardinality("availableMinutes") = 7
    and array_position("availableMinutes", null) is null
    and 0 <= all("availableMinutes") and 1440 >= all("availableMinutes")
  ),
  add column "autoReplan" boolean not null default false,
  add check (not "autoReplan" or "availableMinutes" is not null);

alter table public.study_tasks add column locked boolean not null default false;
alter table public.plan_revisions
  add column kind text not null default 'import' check (kind in ('import','replan')),
  add column moves jsonb not null default '[]',
  add column restored_at timestamptz;

create function public.replan_missed_tasks(project_id uuid, today date)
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
    where t.owner = account and s."projectId" = project.id and t.date < today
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
          where s."projectId" = project.id and t.date = candidate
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
revoke all on function public.replan_missed_tasks(uuid,date) from public, anon;
grant execute on function public.replan_missed_tasks(uuid,date) to authenticated;

create function public.restore_replan(revision_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  revision public.plan_revisions;
  changed integer;
begin
  if account is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  select * into strict revision from public.plan_revisions
  where id = revision_id and owner = account and kind = 'replan' and restored_at is null for update;
  update public.study_tasks t
  set date = (m->>'date')::date, "startTime" = m->>'time', locked = true
  from jsonb_array_elements(revision.moves) m
  where t.id = (m->>'id')::uuid and t.owner = account and t.date = (m->>'afterDate')::date
    and t."startTime" = m->>'afterTime' and not t.done and not t.locked and t."studiedSeconds" = 0
    and not exists (select 1 from public.study_sessions q where q.task_id = t.id and q.ended_at is null);
  get diagnostics changed = row_count;
  if changed <> jsonb_array_length(revision.moves) then raise exception 'The schedule changed after replanning'; end if;
  update public.plan_revisions set restored_at = now() where id = revision.id;
end;
$$;
revoke all on function public.restore_replan(uuid) from public, anon;
grant execute on function public.restore_replan(uuid) to authenticated;
