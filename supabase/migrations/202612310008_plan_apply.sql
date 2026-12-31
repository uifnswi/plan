create function public.apply_study_plan(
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
    where s.id = t."subjectId" and s."projectId" = project_id and t.id = any(replace_ids)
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
revoke all on function public.apply_study_plan(uuid,jsonb,integer,date,date,uuid[]) from public, anon;
grant execute on function public.apply_study_plan(uuid,jsonb,integer,date,date,uuid[]) to authenticated;
