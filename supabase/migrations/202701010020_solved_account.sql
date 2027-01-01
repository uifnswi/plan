-- solved.ac 계정 연결: 연결 정보, 토큰, 불러온 풀이 기록, 동기화.
-- 기존 행은 바꾸지 않는다. 아래 세 함수는 Edge Function의 서비스 역할만 부른다.
alter table public.baekjoon_problems
  -- 푼 날짜를 solved.ac에서 불러왔다. 연결을 끊으면 이 날짜만 되돌린다.
  add column "solvedSynced" boolean not null default false,
  -- 일정 완료를 한 번 맞췄다. 사용자가 완료를 취소해도 다시 끝내지 않는다.
  add column "taskSynced" boolean not null default false;

-- 사용자가 정한 것이라 연결을 끊어도 남긴다.
create table public.solved_settings (
  owner uuid primary key references auth.users on delete cascade,
  "autoSync" boolean not null default false,
  -- 처음 연결한 날(한국 시간). 그 전에 밖에서 푼 문제로 지난 목표 달성을 바꾸지 않는다.
  "startedOn" date not null
);

create table public.solved_accounts (
  owner uuid primary key references auth.users on delete cascade,
  "solvedId" integer not null,
  handle text not null check (length(handle) between 1 and 64),
  -- 0은 티어 없음, 1은 브론즈 V, 31은 마스터
  tier integer check (tier between 0 and 31),
  "tierAt" timestamptz not null default now(),
  rating integer,
  "solvedCount" integer,
  -- 유형 이름표마다 푼 문제 수
  "tagSolved" jsonb not null default '{}' check (jsonb_typeof("tagSolved") = 'object'),
  "connectedAt" timestamptz not null default now(),
  -- 끝까지 불러온 마지막 시각
  "syncedAt" timestamptz,
  -- 불러오다 멈춘 곳. 다음 동기화가 이어서 읽는다.
  cursor text
);

-- 토큰은 암호화한 값만 두고 브라우저에서는 읽을 수 없다.
create table public.solved_tokens (
  owner uuid primary key references public.solved_accounts on delete cascade,
  access text not null,
  "accessExpiresAt" timestamptz not null,
  refresh text not null,
  -- 갱신 토큰은 한 번만 쓸 수 있어 한 요청만 갱신한다.
  "refreshingUntil" timestamptz
);
-- 연결을 시작하고 돌아올 때까지만 쓴다.
create table public.solved_states (
  owner uuid primary key references auth.users on delete cascade,
  state text not null,
  verifier text not null,
  "redirectUri" text not null,
  "autoSync" boolean not null,
  "createdAt" timestamptz not null default now()
);

create table public.solved_solves (
  owner uuid not null references public.solved_accounts on delete cascade,
  "problemId" integer not null,
  "subId" text not null default '',
  -- baekjoon_problems.number와 같은 값. 맞출 수 없으면 null
  number integer,
  title text not null,
  label text,
  link text check (link ~ '^https://[^[:space:]]+$'),
  level integer not null,
  "solvedAt" timestamptz,
  -- 재채점 등으로 풀이가 취소된 마지막 시각
  "clearedAt" timestamptz,
  "solvedOn" date generated always as ((timezone('Asia/Seoul', "solvedAt"))::date) stored,
  primary key (owner,"problemId","subId")
);
create index solved_solves_number on public.solved_solves(owner,number);

alter table public.solved_settings enable row level security;
alter table public.solved_accounts enable row level security;
alter table public.solved_tokens enable row level security;
alter table public.solved_states enable row level security;
alter table public.solved_solves enable row level security;
revoke all on public.solved_settings, public.solved_accounts, public.solved_tokens, public.solved_states, public.solved_solves from anon, authenticated;
grant select on public.solved_settings, public.solved_accounts, public.solved_solves to authenticated;
grant update ("autoSync") on public.solved_settings to authenticated;
grant all on public.solved_settings, public.solved_accounts, public.solved_tokens, public.solved_states, public.solved_solves to service_role;
create policy own_solved_settings on public.solved_settings for select to authenticated using (owner = (select auth.uid()));
create policy change_solved_settings on public.solved_settings for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy own_solved_accounts on public.solved_accounts for select to authenticated using (owner = (select auth.uid()));
create policy own_solved_solves on public.solved_solves for select to authenticated using (owner = (select auth.uid()));

-- solved.ac에 풀이가 없는 문제의 불러온 날짜를 직접 적은 기록으로 되돌린다.
create function public.restore_own_solved_dates(account uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  problem record;
  own public.baekjoon_attempts;
begin
  for problem in
    select p."projectId", p.number from public.baekjoon_problems p
    where p.owner = account and p."solvedSynced"
      and not exists (select 1 from public.solved_solves s where s.owner = account and s.number = p.number and s."solvedAt" is not null)
  loop
    select * into own from public.baekjoon_attempts
    where owner = account and "projectId" = problem."projectId" and number = problem.number and result <> 'failed'
    order by "triedOn", "createdAt", id limit 1;
    update public.baekjoon_attempts set "setSolved" = true where id = own.id;
    update public.baekjoon_problems set "solvedOn" = own."triedOn", "solvedSynced" = false
    where owner = account and "projectId" = problem."projectId" and number = problem.number;
  end loop;
end;
$$;

-- 연결을 끊는다. solved.ac에서 받은 것을 모두 지우고 직접 만든 일정, 기록, 공부 시간은 남긴다.
create function public.forget_solved_account(account uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  delete from public.solved_solves where owner = account;
  perform public.restore_own_solved_dates(account);
  delete from public.solved_accounts where owner = account;
  delete from public.solved_states where owner = account;
  delete from public.catalog_cache where owner = account and key like 'solved4:%';
  update public.solved_settings set "autoSync" = false where owner = account;
end;
$$;

-- 연결을 저장한다. 다른 solved.ac 계정으로 바꾸면 앞 계정에서 받은 것을 먼저 지운다.
create function public.connect_solved_account(account uuid, solved_id integer, solved_handle text, access_token text, access_expires_at timestamptz, refresh_token text, auto_sync boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  if exists (select 1 from public.solved_accounts where owner = account and "solvedId" <> solved_id) then
    perform public.forget_solved_account(account);
  end if;
  -- 연결하기 전에 저장한 추천 후보에는 이미 푼 문제가 섞여 있다.
  delete from public.catalog_cache where owner = account and key like 'solved4:%';
  insert into public.solved_accounts (owner,"solvedId",handle) values (account,solved_id,solved_handle)
  on conflict (owner) do update set handle = excluded.handle;
  insert into public.solved_tokens (owner,access,"accessExpiresAt",refresh) values (account,access_token,access_expires_at,refresh_token)
  on conflict (owner) do update set access = excluded.access, "accessExpiresAt" = excluded."accessExpiresAt", refresh = excluded.refresh, "refreshingUntil" = null;
  insert into public.solved_settings (owner,"autoSync","startedOn") values (account,auto_sync,(timezone('Asia/Seoul', now()))::date)
  on conflict (owner) do update set "autoSync" = excluded."autoSync";
end;
$$;

-- 불러온 풀이를 저장하고 문제와 일정에 반영한다. 같은 기록을 다시 보내도 결과가 같다. 새로 끝낸 일정 수를 돌려준다.
-- events: problemId, subId, number, title, label, level, at, solved(취소된 풀이면 false)
create function public.apply_solved_events(account uuid, events jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  today date := (timezone('Asia/Seoul', now()))::date;
  item record;
  finished integer := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  if not exists (select 1 from public.solved_accounts where owner = account) then raise exception 'Not connected'; end if;
  if jsonb_typeof(events) is distinct from 'array' then raise exception 'Invalid events'; end if;

  -- 취소를 먼저 적어야 취소 전의 풀이가 되살아나지 않는다.
  insert into public.solved_solves as s (owner,"problemId","subId",number,title,label,level,"clearedAt")
  select account, e."problemId", e."subId", max(e.number), max(e.title), max(e.label), max(e.level), max(e.at)
  from jsonb_to_recordset(events) as e("problemId" integer,"subId" text,number integer,title text,label text,level integer,at timestamptz,solved boolean)
  where not e.solved group by e."problemId", e."subId"
  on conflict (owner,"problemId","subId") do update set
    "clearedAt" = greatest(s."clearedAt", excluded."clearedAt"),
    "solvedAt" = case when s."solvedAt" > greatest(s."clearedAt", excluded."clearedAt") then s."solvedAt" end;
  insert into public.solved_solves as s (owner,"problemId","subId",number,title,label,level,"solvedAt")
  select account, e."problemId", e."subId", max(e.number), max(e.title), max(e.label), max(e.level), min(e.at)
  from jsonb_to_recordset(events) as e("problemId" integer,"subId" text,number integer,title text,label text,level integer,at timestamptz,solved boolean)
  left join public.solved_solves old on old.owner = account and old."problemId" = e."problemId" and old."subId" = e."subId"
  where e.solved and (old."clearedAt" is null or e.at > old."clearedAt") group by e."problemId", e."subId"
  on conflict (owner,"problemId","subId") do update set
    number = excluded.number, title = excluded.title, label = case when s.link is null then excluded.label else s.label end, level = excluded.level,
    -- 여러 번 맞혔으면 처음 푼 때를 남긴다.
    "solvedAt" = least(s."solvedAt", excluded."solvedAt");

  perform public.restore_own_solved_dates(account);
  -- 이미 있는 푼 날짜는 바꾸지 않는다.
  update public.baekjoon_problems p set "solvedOn" = s."solvedOn", "solvedSynced" = true
  from public.solved_solves s
  where p.owner = account and p."solvedOn" is null and s.owner = account and s.number = p.number and s."solvedAt" is not null;

  -- 일정에 넣은 뒤에 푼 문제만, 오늘과 앞으로의 일정만 끝낸다. 지난 일정은 사용자가 확인해야 지난 달성률이 바뀐다.
  perform set_config('request.jwt.claim.sub', account::text, true);
  for item in
    select p."projectId", p.number, t.id, t.done, s."solvedOn"
    from public.baekjoon_problems p
    join public.solved_solves s on s.owner = p.owner and s.number = p.number and s."solvedAt" >= p."assignedAt"
    join public.study_tasks t on t.owner = p.owner and t.id = p."taskId"
    join public.subjects c on c.owner = t.owner and c.id = t."subjectId" and c."archivedAt" is null
    join public.projects j on j.owner = p.owner and j.id = p."projectId" and j.status = 'active'
    where p.owner = account and not p."taskSynced" and (t.done or t.date >= today)
  loop
    if not item.done then
      perform public.control_study_timer('pause', item.id);
      update public.study_tasks set done = true, "doneOn" = item."solvedOn" where owner = account and id = item.id;
      finished := finished + 1;
    end if;
    update public.baekjoon_problems set "taskSynced" = true where owner = account and "projectId" = item."projectId" and number = item.number;
  end loop;
  return finished;
end;
$$;
revoke all on function public.restore_own_solved_dates(uuid), public.forget_solved_account(uuid),
  public.connect_solved_account(uuid,integer,text,text,timestamptz,text,boolean), public.apply_solved_events(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.forget_solved_account(uuid),
  public.connect_solved_account(uuid,integer,text,text,timestamptz,text,boolean), public.apply_solved_events(uuid,jsonb) to service_role;
