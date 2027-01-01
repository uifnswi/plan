-- 코딩테스트 문제 추천: 학습 설정, 배정한 문제의 일정 연결, 풀이 기록, solved.ac 요청 제한.
-- 기존 문제에는 비어 있는 열만 더한다. 번호, 제목, 난이도, 유형, 푼 날짜는 바꾸지 않는다.
-- number는 백준 번호다. 백준에 없는 문제는 10억에 solved.ac 번호를 더한 값을 쓰고, 이름표와 원본 주소를 label과 link에 적는다.
-- url은 저장한 값이 아니라 계산하는 열이라 지우고 다시 만들어도 기존 문제의 주소가 같다.
alter table public.baekjoon_problems
  drop constraint baekjoon_problems_number_check,
  add constraint baekjoon_problems_number_check check (number between 1 and 2100000000),
  add column "solvedId" integer check ("solvedId" > 0),
  add column label text check (length(trim(label)) between 1 and 80),
  add column link text check (link ~ '^https://[^[:space:]]+$' and length(link) <= 500),
  add constraint baekjoon_problems_source check (case when number < 1000000000 then label is null and link is null else label is not null and link is not null end),
  -- 일정에 넣은 시각. 그 전에 푼 기록으로는 일정을 끝내지 않는다.
  add column "assignedAt" timestamptz,
  add column level integer check (level between 1 and 30),
  add column tags text[] not null default '{}' check (cardinality(tags) <= 40),
  add column kind text check (kind in ('review','fit','stretch')),
  add column "assignedFor" date,
  add column "taskId" uuid,
  add constraint baekjoon_problems_task foreign key (owner,"taskId") references public.study_tasks(owner,id) on delete set null ("taskId");
alter table public.baekjoon_problems drop column url;
alter table public.baekjoon_problems add column url text generated always as (coalesce(link, 'https://www.acmicpc.net/problem/' || number::text)) stored;
create unique index baekjoon_problems_one_task on public.baekjoon_problems(owner,"taskId") where "taskId" is not null;

create table public.coding_settings (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  "projectId" uuid not null,
  "subjectId" uuid,
  language text not null check (length(trim(language)) between 1 and 30),
  -- 모르면 null. 1은 브론즈 V, 30은 루비 I
  "currentLevel" integer check ("currentLevel" between 1 and 30),
  -- solved.ac를 연결했으면 그 티어를 현재 실력으로 쓴다.
  "useTier" boolean not null default true,
  "targetLevel" integer not null check ("targetLevel" between 1 and 30),
  mode text not null default 'auto' check (mode in ('auto','weak','pick')),
  tags text[] not null default '{}' check (cardinality(tags) <= 40),
  minutes integer not null default 40 check (minutes between 5 and 600),
  "startTime" text not null default '19:00' check ("startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  -- 현재 실력을 정한 시각. 그 뒤의 풀이만 난이도 조절에 쓴다.
  "levelSetAt" timestamptz not null default now(),
  primary key (owner,"projectId"),
  foreign key (owner,"projectId") references public.projects(owner,id) on delete cascade,
  foreign key (owner,"subjectId") references public.subjects(owner,id) on delete set null ("subjectId"),
  check (mode <> 'pick' or cardinality(tags) > 0),
  check ("currentLevel" is null or "targetLevel" >= "currentLevel")
);
alter table public.coding_settings enable row level security;
revoke all on public.coding_settings from anon, authenticated;
grant select, insert, update on public.coding_settings to authenticated;
create policy own_coding_settings on public.coding_settings for all to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

create function public.stamp_coding_level() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  new."levelSetAt" := case when tg_op = 'UPDATE' and new."currentLevel" is not distinct from old."currentLevel" then old."levelSetAt" else now() end;
  return new;
end;
$$;
revoke all on function public.stamp_coding_level() from public, anon, authenticated;
create trigger stamp_coding_level before insert or update on public.coding_settings
for each row execute function public.stamp_coding_level();

create table public.baekjoon_attempts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  "projectId" uuid not null,
  number integer not null,
  result text not null check (result in ('alone','hint','solution','failed')),
  "triedOn" date not null,
  "createdAt" timestamptz not null default now(),
  -- 이 기록으로 문제의 푼 날짜가 정해졌다. 기록을 지우면 푼 날짜도 되돌린다.
  "setSolved" boolean not null default false,
  foreign key (owner,"projectId",number) references public.baekjoon_problems(owner,"projectId",number) on delete cascade
);
create index baekjoon_attempts_problem on public.baekjoon_attempts(owner,"projectId",number);
alter table public.baekjoon_attempts enable row level security;
revoke all on public.baekjoon_attempts from anon, authenticated;
grant select on public.baekjoon_attempts to authenticated;
create policy own_baekjoon_attempts on public.baekjoon_attempts for select to authenticated using (owner = (select auth.uid()));

-- 확인한 문제를 일정과 함께 저장한다. 하나라도 넣을 수 없으면 모두 되돌린다.
-- entries: number, solvedId, label, link, title, difficulty, category, level, tags, kind와 일정의 subjectId, date, startTime, plannedMinutes, scope
create function public.assign_problems(project_id uuid, entries jsonb)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  first_day date;
  last_day date;
  changed integer;
begin
  if jsonb_typeof(entries) is distinct from 'array' then raise exception 'Invalid problem input'; end if;
  if jsonb_array_length(entries) not between 1 and 30 then raise exception 'Invalid problem input'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));
  if exists (
    select 1 from jsonb_array_elements(entries) e join public.baekjoon_problems p on p.number = (e->>'number')::integer
    where p.owner = auth.uid()
  ) then raise exception 'Problem already assigned'; end if;

  select min((e->>'date')::date), max((e->>'date')::date) into first_day, last_day from jsonb_array_elements(entries) e;
  -- 기간, 쉬는 날, 겹침, 공부 가능 시간은 기존 함수가 검사한다.
  perform public.apply_study_plan(project_id, (
    select jsonb_agg(jsonb_build_object(
      'subjectId', e->>'subjectId', 'date', e->>'date', 'startTime', e->>'startTime', 'plannedMinutes', (e->>'plannedMinutes')::integer,
      'title', left(coalesce(e->>'label', '백준 ' || (e->>'number') || '번') || ' ' || (e->>'title'), 200), 'scope', e->>'scope'
    )) from jsonb_array_elements(entries) e
  ), 1440, first_day, last_day);

  insert into public.baekjoon_problems ("projectId",number,"solvedId",label,link,"assignedAt",title,difficulty,category,level,tags,kind,"assignedFor","taskId")
  select project_id, (e->>'number')::integer, (e->>'solvedId')::integer, e->>'label', e->>'link', now(), e->>'title', e->>'difficulty', e->>'category', (e->>'level')::integer,
    array(select jsonb_array_elements_text(e->'tags')), e->>'kind', t.date, t.id
  from jsonb_array_elements(entries) e
  -- 시간이 겹치는 일정은 위에서 거절되므로 과목, 날짜, 시각이 같은 일정은 방금 만든 것뿐이다.
  join public.study_tasks t on t.owner = auth.uid() and t."subjectId" = (e->>'subjectId')::uuid
    and t.date = (e->>'date')::date and t."startTime" = e->>'startTime' and not t.done;
  get diagnostics changed = row_count;
  if changed <> jsonb_array_length(entries) then raise exception 'Problems could not be linked'; end if;
end;
$$;
revoke all on function public.assign_problems(uuid,jsonb) from public, anon;
grant execute on function public.assign_problems(uuid,jsonb) to authenticated;

-- 풀이 결과를 남기고 연결된 일정을 끝낸다. 재던 타이머는 멈추고 시간을 남긴다. 이미 있는 푼 날짜는 바꾸지 않는다.
create function public.record_problem_result(project_id uuid, problem_number integer, outcome text, tried_on date, logged_seconds integer default 0)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  problem public.baekjoon_problems;
  solves boolean;
begin
  if account is null then raise exception 'Authentication required'; end if;
  if outcome is null or outcome not in ('alone','hint','solution','failed') or tried_on is null or tried_on > current_date + 1
    or logged_seconds is null or logged_seconds not between 0 and 36000 then raise exception 'Invalid result'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  select * into problem from public.baekjoon_problems where owner = account and "projectId" = project_id and number = problem_number for update;
  if not found then raise exception 'Problem not found'; end if;
  solves := outcome <> 'failed' and problem."solvedOn" is null;
  insert into public.baekjoon_attempts (owner,"projectId",number,result,"triedOn","setSolved")
  values (account,project_id,problem_number,outcome,tried_on,solves);
  if solves then
    update public.baekjoon_problems set "solvedOn" = tried_on where owner = account and "projectId" = project_id and number = problem_number;
  end if;
  if exists (select 1 from public.study_tasks where owner = account and id = problem."taskId" and not done) then
    perform public.control_study_timer('pause', problem."taskId");
    update public.study_tasks set done = true, "doneOn" = tried_on, "loggedSeconds" = logged_seconds
    where owner = account and id = problem."taskId";
  end if;
end;
$$;
revoke all on function public.record_problem_result(uuid,integer,text,date,integer) from public, anon;
grant execute on function public.record_problem_result(uuid,integer,text,date,integer) to authenticated;

-- 잘못 적은 풀이 기록을 지운다. 이 기록이 정한 푼 날짜만 되돌리고, 일정과 공부 시간은 그대로 둔다.
create function public.remove_problem_result(attempt_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  removed public.baekjoon_attempts;
  successor public.baekjoon_attempts;
begin
  if account is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  delete from public.baekjoon_attempts where owner = account and id = attempt_id returning * into removed;
  if removed.id is null then raise exception 'Result not found'; end if;
  if not removed."setSolved" then return; end if;
  select * into successor from public.baekjoon_attempts
  where owner = account and "projectId" = removed."projectId" and number = removed.number and result <> 'failed'
  order by "triedOn", "createdAt", id limit 1;
  update public.baekjoon_attempts set "setSolved" = true where id = successor.id;
  update public.baekjoon_problems set "solvedOn" = successor."triedOn"
  where owner = account and "projectId" = removed."projectId" and number = removed.number;
end;
$$;
revoke all on function public.remove_problem_result(uuid) from public, anon;
grant execute on function public.remove_problem_result(uuid) to authenticated;

-- solved.ac 앱 한도(초당 2 단위 회복, 검색 한 번에 3 단위)를 넘지 않게 분마다 센다.
create table public.solved_requests (
  owner uuid not null references auth.users on delete cascade,
  minute timestamptz not null,
  used integer not null,
  primary key (owner,minute)
);
alter table public.solved_requests enable row level security;
revoke all on public.solved_requests from anon, authenticated;

create function public.take_solved_requests(amount integer)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  this_minute timestamptz := date_trunc('minute', clock_timestamp());
  mine integer;
  everyone integer;
begin
  if account is null then raise exception 'Authentication required'; end if;
  if amount is null or amount not between 1 and 12 then raise exception 'Invalid amount'; end if;
  perform pg_advisory_xact_lock(hashtextextended('solved_requests', 2));
  delete from public.solved_requests where minute < this_minute - interval '1 hour';
  select coalesce(sum(used) filter (where owner = account), 0), coalesce(sum(used), 0) into mine, everyone
  from public.solved_requests where minute = this_minute;
  if mine + amount > 24 or everyone + amount > 36 then return false; end if;
  insert into public.solved_requests values (account, this_minute, amount)
  on conflict (owner,minute) do update set used = public.solved_requests.used + excluded.used;
  return true;
end;
$$;
revoke all on function public.take_solved_requests(integer) from public, anon;
grant execute on function public.take_solved_requests(integer) to authenticated;
