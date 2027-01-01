-- AI 학습 계획: 하루 사용량 장부, 저장 직전의 완료 진도 검사, 변경 기록의 구분. 기존 행은 바꾸지 않는다.

-- 요청마다 한 줄. 글이나 AI의 답은 저장하지 않는다.
create table public.ai_requests (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,
  model text not null,
  -- 부르기 전에는 잡아 둔 최댓값, 끝나면 실제로 쓴 값
  neurons integer not null check (neurons >= 0),
  "startedAt" timestamptz not null default now(),
  "finishedAt" timestamptz
);
create index ai_requests_started on public.ai_requests("startedAt");
alter table public.ai_requests enable row level security;
revoke all on public.ai_requests from anon, authenticated, service_role;

-- Workers AI의 무료 한도는 계정 전체에 하나이고 UTC 0시에 돌아온다. 그래서 모든 사용자의 사용량을 더한다.
create function public.ai_neurons_today() returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce(sum(neurons), 0)::integer from public.ai_requests
  where "startedAt" >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
$$;

-- 한도 안이면 미리 잡고 id를 준다. 한도를 넘으면 'limit', 같은 사용자의 요청이 진행 중이면 'running'
create function public.reserve_ai_neurons(account uuid, model_name text, amount integer, daily_limit integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  request uuid;
begin
  if amount is null or amount < 1 or daily_limit is null or daily_limit not between 1 and 10000 then raise exception 'Invalid amount'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai_requests', 3));
  delete from public.ai_requests where "startedAt" < now() - interval '60 days';
  if exists (select 1 from public.ai_requests r where r.owner = account and r."finishedAt" is null and r."startedAt" > now() - interval '3 minutes') then
    return jsonb_build_object('reason', 'running');
  end if;
  if public.ai_neurons_today() + amount > daily_limit then return jsonb_build_object('reason', 'limit'); end if;
  insert into public.ai_requests (owner, model, neurons) values (account, model_name, amount) returning id into request;
  return jsonb_build_object('id', request);
end;
$$;

-- used가 null이면 얼마나 썼는지 모르므로 잡아 둔 값을 그대로 둔다.
create function public.settle_ai_neurons(request uuid, used integer) returns void
language sql security definer set search_path = ''
as $$
  update public.ai_requests set neurons = case when used is null then neurons else greatest(used, 0) end, "finishedAt" = now() where id = request and "finishedAt" is null;
$$;

revoke all on function public.ai_neurons_today(), public.reserve_ai_neurons(uuid,text,integer,integer), public.settle_ai_neurons(uuid,integer) from public, anon, authenticated;
grant execute on function public.ai_neurons_today(), public.reserve_ai_neurons(uuid,text,integer,integer), public.settle_ai_neurons(uuid,integer) to service_role;

-- 변경 기록에서 AI 계획과 JSON 가져오기를 구분한다. 기존 행은 모두 'import'가 된다.
alter table public.plan_revisions add column source text not null default 'import' check (source in ('import','ai'));
alter table public.plan_revisions alter column source set default coalesce(nullif(current_setting('planner.plan_source', true), ''), 'import');

-- AI 계획은 더하기만 한다. 기간, 쉬는 날, 충돌, 하루 한도는 apply_study_plan이 그대로 검사한다.
create function public.apply_ai_plan(project_id uuid, entries jsonb, daily_minutes integer, from_date date, to_date date) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(entries) is distinct from 'array' then raise exception 'Invalid plan input'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));
  lock table public.study_tasks in share row exclusive mode;
  -- 미리보기를 만든 뒤에 끝낸 강의나 단원을 다시 넣지 않는다.
  if exists (
    select 1 from jsonb_array_elements(entries) e
    join public.materials m on m.id = (e->>'materialId')::uuid
    cross join lateral jsonb_array_elements(m.sections) section
    where section->>'id' = e->>'sectionId' and coalesce((section->>'done')::boolean, false)
  ) or exists (
    select 1 from jsonb_array_elements(entries) e
    join public.study_tasks t on t."materialId" = (e->>'materialId')::uuid and t."sectionId" = e->>'sectionId'
    where t.done
  ) or exists (
    select 1 from jsonb_array_elements(entries) e where e->>'sectionId' is not null
    group by e->>'materialId', e->>'sectionId' having count(*) > 1
  ) then raise exception 'Study unit is already finished'; end if;
  perform set_config('planner.plan_source', 'ai', true);
  perform public.apply_study_plan(project_id, entries, daily_minutes, from_date, to_date, '{}');
  perform set_config('planner.plan_source', '', true);
end;
$$;
revoke all on function public.apply_ai_plan(uuid,jsonb,integer,date,date) from public, anon;
grant execute on function public.apply_ai_plan(uuid,jsonb,integer,date,date) to authenticated;
