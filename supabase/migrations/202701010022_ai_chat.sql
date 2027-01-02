-- AI 매니저의 대화와 승인한 변경. 기존 행은 바꾸지 않는다.
-- 표 2개와 열 4개를 더하고, replan_missed_tasks가 날짜별 한도를 지키게 한다.

-- 날짜마다 따로 정한 공부 한도(분). {"2027-01-02": 60}. 요일별 한도보다 먼저다.
alter table public.projects add column "dayLimits" jsonb not null default '{}' check (jsonb_typeof("dayLimits") = 'object');

create table public.ai_chats (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,
  "projectId" uuid not null,
  title text not null,
  -- 다음 대화에도 전할 짧은 문장. 오래된 말은 보내지 않고 이것만 보낸다.
  memory text[] not null default '{}',
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  unique (owner, id),
  foreign key (owner, "projectId") references public.projects(owner, id) on delete cascade
);
create index ai_chats_project on public.ai_chats(owner, "projectId", "updatedAt" desc);

create table public.ai_chat_messages (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  "chatId" uuid not null,
  seq bigint generated always as identity,
  role text not null check (role in ('user','assistant')),
  text text not null check (length(text) between 1 and 4000),
  -- 서버가 계산한 미리보기. 사용자는 고칠 수 없다.
  detail jsonb,
  -- 변경 미리보기에만 있다.
  status text check (status in ('pending','applied','dismissed','replaced','undone')),
  "createdAt" timestamptz not null default now(),
  foreign key (owner, "chatId") references public.ai_chats(owner, id) on delete cascade
);
create index ai_chat_messages_chat on public.ai_chat_messages("chatId", seq);

-- 읽기와 대화 삭제만 직접 한다. 글은 서버가, 상태는 아래 함수가 쓴다.
alter table public.ai_chats enable row level security;
alter table public.ai_chat_messages enable row level security;
revoke all on public.ai_chats, public.ai_chat_messages from anon, authenticated, service_role;
grant select, delete on public.ai_chats to authenticated;
grant select on public.ai_chat_messages to authenticated;
create policy read_own_chats on public.ai_chats for select to authenticated using (owner = (select auth.uid()));
create policy delete_own_chats on public.ai_chats for delete to authenticated using (owner = (select auth.uid()));
create policy read_own_messages on public.ai_chat_messages for select to authenticated using (owner = (select auth.uid()));

-- 변경 기록. 대화로 바꾼 것은 kind가 'chat'이고, moves에는 지난 날짜에서 옮긴 것만 적는다(지난 달성률이 달라지지 않게).
alter table public.plan_revisions drop constraint plan_revisions_kind_check;
alter table public.plan_revisions add constraint plan_revisions_kind_check check (kind in ('import','replan','chat'));
alter table public.plan_revisions add column label text;
-- 되돌릴 때 쓰는 바꾸기 전의 값
alter table public.plan_revisions add column undo jsonb;
alter table public.plan_revisions add column "messageId" uuid;

-- 계획에 영향을 주는 모든 값의 지문. 미리 본 뒤에 하나라도 바뀌면 달라진다.
create function public.plan_state(project_id uuid) returns text
language sql stable security invoker set search_path = ''
as $$
  select md5(concat_ws('|',
    (select to_jsonb(p)::text from public.projects p where p.owner = auth.uid() and p.id = project_id),
    coalesce((select string_agg(md5(to_jsonb(s)::text), ',' order by s.id) from public.subjects s where s.owner = auth.uid() and s."projectId" = project_id), '-'),
    coalesce((select string_agg(md5(to_jsonb(m)::text), ',' order by m.id) from public.materials m join public.subjects s on s.id = m."subjectId" where s.owner = auth.uid() and s."projectId" = project_id), '-'),
    coalesce((select string_agg(md5(to_jsonb(t)::text), ',' order by t.id) from public.study_tasks t join public.subjects s on s.id = t."subjectId" where s.owner = auth.uid() and s."projectId" = project_id), '-'),
    coalesce((select string_agg(q.id::text || coalesce(q.ended_at::text, 'open'), ',' order by q.id) from public.study_sessions q join public.study_tasks t on t.id = q.task_id join public.subjects s on s.id = t."subjectId" where s.owner = auth.uid() and s."projectId" = project_id), '-'),
    coalesce((select string_agg(md5(to_jsonb(e)::text), ',' order by e.id) from public.personal_events e join public.projects p on p.owner = e.owner and p.id = project_id where e.owner = auth.uid() and e.date between p."startDate" and p."endDate"), '-'),
    coalesce((select x."restWeekdays"::text || x."restDates"::text from public.planner_settings x where x.owner = auth.uid()), '-')
  ));
$$;
revoke all on function public.plan_state(uuid) from public, anon;
grant execute on function public.plan_state(uuid) to authenticated;

-- 질문과 답을 함께 남긴다. 새 변경안을 만들면 그 프로젝트의 승인하지 않은 변경안은 쓸 수 없게 된다.
create function public.save_chat_turn(account uuid, project uuid, chat uuid, question text, answer text, detail jsonb, remembered text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  room uuid := chat;
begin
  if room is null then
    insert into public.ai_chats (owner, "projectId", title) values (account, project, left(question, 60)) returning id into room;
  else
    perform 1 from public.ai_chats c where c.owner = account and c."projectId" = project and c.id = room for update;
    if not found then raise exception 'Chat not found'; end if;
  end if;
  if detail->>'kind' = 'change' then
    update public.ai_chat_messages m set status = 'replaced' from public.ai_chats c
    where c.id = m."chatId" and c.owner = account and c."projectId" = project and m.status = 'pending';
  end if;
  insert into public.ai_chat_messages (owner, "chatId", role, text) values (account, room, 'user', question);
  insert into public.ai_chat_messages (owner, "chatId", role, text, detail, status)
  values (account, room, 'assistant', left(answer, 4000), detail, case when detail->>'kind' = 'change' then 'pending' end);
  update public.ai_chats c set "updatedAt" = now(),
    -- 최근 12문장만 남긴다.
    memory = case when coalesce(remembered, '') = '' or remembered = any(c.memory) then c.memory
      else (c.memory || remembered)[greatest(1, cardinality(c.memory) - 10):] end
  where c.id = room;
  return room;
end;
$$;

-- 같은 요청을 지금 일정으로 다시 계산한 결과로 바꾼다.
create function public.replace_chat_change(account uuid, message uuid, answer text, detail jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.ai_chat_messages m set text = left(answer, 4000), detail = replace_chat_change.detail,
    status = case when replace_chat_change.detail->>'kind' = 'change' then 'pending' end
  where m.id = message and m.owner = account and m.status = 'pending';
  if not found then raise exception 'Change not found'; end if;
end;
$$;
revoke all on function public.save_chat_turn(uuid,uuid,uuid,text,text,jsonb,text), public.replace_chat_change(uuid,uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.save_chat_turn(uuid,uuid,uuid,text,text,jsonb,text), public.replace_chat_change(uuid,uuid,text,jsonb) to service_role;

create function public.dismiss_plan_change(message_id uuid) returns void
language sql security definer set search_path = ''
as $$
  update public.ai_chat_messages set status = 'dismissed' where id = message_id and owner = auth.uid() and status = 'pending';
$$;

-- 일정끼리 또는 고정 일정과 겹치는가. 보관한 과목의 남은 일정은 화면에 없으므로 보지 않는다.
create function public.task_overlaps(task public.study_tasks) returns boolean
language sql stable security invoker set search_path = ''
as $$
  with me as (select extract(epoch from task."startTime"::time)::integer / 60 as a, extract(epoch from task."startTime"::time)::integer / 60 + task."plannedMinutes" as b)
  select exists (
    select 1 from me, public.study_tasks o join public.subjects s on s.id = o."subjectId"
      join public.subjects mine on mine.id = task."subjectId" and mine."projectId" = s."projectId"
    where o.owner = task.owner and o.id <> task.id and o.date = task.date and (o.done or s."archivedAt" is null)
      and extract(epoch from o."startTime"::time) / 60 < me.b and me.a < extract(epoch from o."startTime"::time) / 60 + o."plannedMinutes"
  ) or exists (
    select 1 from me, public.personal_events e where e.owner = task.owner and e.date = task.date
      and extract(epoch from e."startTime"::time) / 60 < me.b and me.a < extract(epoch from e."endTime"::time) / 60
  );
$$;
revoke all on function public.task_overlaps(public.study_tasks) from public, anon, authenticated;

-- 완료했거나 잠겼거나 공부 기록이 있으면 바꾸지 않는다.
create function public.task_is_free(task public.study_tasks) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select not task.done and not task.locked and task."studiedSeconds" = 0 and task."loggedSeconds" = 0
    and not exists (select 1 from public.study_sessions q where q.task_id = task.id);
$$;
revoke all on function public.task_is_free(public.study_tasks) from public, anon, authenticated;

-- 승인한 변경을 한 번에 적용한다. 미리 본 뒤에 무엇이든 바뀌었거나 날짜가 지났으면 하나도 바꾸지 않는다.
create function public.apply_plan_change(message_id uuid, today date) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  message public.ai_chat_messages;
  project public.projects;
  prefs public.planner_settings;
  d jsonb;
  olds jsonb;
  links jsonb;
  tight uuid[];
  sums jsonb;
  matched integer;
  revision uuid;
begin
  if account is null then raise exception 'Authentication required'; end if;
  if today is null or abs(today - (now() at time zone 'UTC')::date) > 1 then raise exception 'Invalid local date'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  lock table public.study_tasks, public.personal_events in share row exclusive mode;
  select m.* into message from public.ai_chat_messages m where m.id = message_id and m.owner = account for update;
  if message.id is null or message.status is distinct from 'pending' then raise exception 'Plan changed; preview again'; end if;
  select p.* into project from public.projects p join public.ai_chats c on c."projectId" = p.id where c.id = message."chatId" and p.owner = account for update of p;
  perform 1 from public.planner_settings x where x.owner = account for update;
  perform 1 from public.subjects s where s.owner = account and s."projectId" = project.id for update;
  perform 1 from public.materials m join public.subjects s on s.id = m."subjectId" where s.owner = account and s."projectId" = project.id for share of m;
  d := message.detail;
  if project.status <> 'active' or (d->>'today')::date is distinct from today or d->>'state' is distinct from public.plan_state(project.id) then
    raise exception 'Plan changed; preview again';
  end if;

  select count(*), coalesce(jsonb_agg(to_jsonb(t)), '[]'), coalesce(array_agg(t.id) filter (where public.task_overlaps(t)), '{}') into matched, olds, tight
  from jsonb_array_elements(d->'changes') c
  join public.study_tasks t on t.id = (c->>'taskId')::uuid and t.owner = account
  join public.subjects s on s.id = t."subjectId" and s."projectId" = project.id and s."archivedAt" is null
  where c->>'kind' <> 'add' and public.task_is_free(t);
  if matched <> (select count(*) from jsonb_array_elements(d->'changes') c where c->>'kind' <> 'add') then raise exception 'Protected schedules cannot change'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('projectId', b."projectId", 'number', b.number, 'taskId', b."taskId")), '[]') into links
  from public.baekjoon_problems b join jsonb_array_elements(d->'changes') c on c->>'kind' = 'remove' and b."taskId" = (c->>'taskId')::uuid where b.owner = account;
  select coalesce(jsonb_object_agg(x.date, x.total), '{}') into sums from (
    select t.date, sum(t."plannedMinutes") as total from public.study_tasks t join public.subjects s on s.id = t."subjectId"
    where t.owner = account and s."projectId" = project.id and (t.done or s."archivedAt" is null) group by t.date) x;

  -- 목표 설정, 쉬는 날, 날짜별 한도
  if exists (select 1 from jsonb_array_elements(d->'subjects') x where x->>'field' not in ('goal','currentLevel','note','priority','minimumFrequency','examDate')
    or not exists (select 1 from public.subjects s where s.owner = account and s."projectId" = project.id and s."archivedAt" is null and s.id = (x->>'subjectId')::uuid))
  then raise exception 'Invalid goal change'; end if;
  perform public.write_plan_goals(account, d->'subjects', 'after');
  if jsonb_array_length(d->'restDates'->'add') + jsonb_array_length(d->'restDates'->'remove') > 0 then
    insert into public.planner_settings (owner) values (account) on conflict (owner) do nothing;
    update public.planner_settings x set "restDates" = array(
      select v from unnest(x."restDates") v where not (d->'restDates'->'remove') ? v::text
      union select v::date from jsonb_array_elements_text(d->'restDates'->'add') v order by 1)
    where x.owner = account;
  end if;
  update public.projects p set "dayLimits" = jsonb_strip_nulls(p."dayLimits" || coalesce((select jsonb_object_agg(x->>'date', x->'after') from jsonb_array_elements(d->'dayLimits') x), '{}'))
  where p.id = project.id returning p.* into project;
  select * into prefs from public.planner_settings where owner = account;

  -- 일정
  delete from public.study_tasks t using jsonb_array_elements(d->'changes') c where c->>'kind' = 'remove' and t.owner = account and t.id = (c->>'taskId')::uuid;
  update public.study_tasks t set date = (c->'after'->>'date')::date, "startTime" = c->'after'->>'startTime', "plannedMinutes" = (c->'after'->>'plannedMinutes')::integer, scope = c->'after'->>'scope'
  from jsonb_array_elements(d->'changes') c where c->>'kind' in ('move','resize') and t.owner = account and t.id = (c->>'taskId')::uuid;
  insert into public.study_tasks (id, owner, "subjectId", "materialId", "sectionId", title, date, "startTime", "plannedMinutes", scope)
  select (c->>'taskId')::uuid, account, s.id, (c->>'materialId')::uuid, c->>'sectionId', c->>'title', (c->'after'->>'date')::date, c->'after'->>'startTime', (c->'after'->>'plannedMinutes')::integer, c->'after'->>'scope'
  from jsonb_array_elements(d->'changes') c join public.subjects s on s.owner = account and s."projectId" = project.id and s.id = (c->>'subjectId')::uuid
  where c->>'kind' = 'add';

  -- 바뀐 일정을 처음부터 다시 검사한다. 하나라도 어긋나면 모두 되돌린다.
  if exists (
    select 1 from jsonb_array_elements(d->'changes') c
    left join public.study_tasks t on t.id = (c->>'taskId')::uuid
    left join public.subjects s on s.id = t."subjectId"
    where c->>'kind' <> 'remove' and (
      t.id is null or t.date < greatest(today, project."startDate") or t.date > least(project."endDate", s."examDate")
      or coalesce(extract(dow from t.date)::integer = any(prefs."restWeekdays"), false) or coalesce(t.date = any(prefs."restDates"), false)
      or extract(epoch from t."startTime"::time) / 60 + t."plannedMinutes" >= 1440
      -- 전부터 겹쳐 있던 자리에서 줄이기만 한 것은 새로 생긴 문제가 아니다.
      or (public.task_overlaps(t) and not (t.id = any(tight) and c->>'kind' = 'resize' and t."plannedMinutes" <= (c->'before'->>'plannedMinutes')::integer))
      or (select sum(o."plannedMinutes") from public.study_tasks o join public.subjects os on os.id = o."subjectId"
          where o.owner = account and os."projectId" = project.id and o.date = t.date and (o.done or os."archivedAt" is null))
        > greatest(coalesce((project."dayLimits"->>t.date::text)::integer, project."availableMinutes"[extract(dow from t.date)::integer + 1], (d->>'usualLimit')::integer, 0), coalesce((sums->>t.date::text)::integer, 0))
    )
  ) then raise exception 'Plan change conflicts with dates, availability, or existing entries'; end if;

  insert into public.plan_revisions (owner, project_id, task_ids, kind, source, moves, label, undo, "messageId")
  values (account, project.id, array(select (c->>'taskId')::uuid from jsonb_array_elements(d->'changes') c), 'chat', 'ai',
    coalesce((select jsonb_agg(jsonb_build_object('id', c->>'taskId', 'date', c->'before'->>'date', 'time', c->'before'->>'startTime', 'minutes', (c->'before'->>'plannedMinutes')::integer))
      from jsonb_array_elements(d->'changes') c where c->>'kind' = 'move' and (c->'before'->>'date')::date < today), '[]'),
    left(d->>'label', 200),
    jsonb_build_object('tasks', olds, 'tight', to_jsonb(tight), 'problems', links, 'changes', d->'changes', 'subjects', d->'subjects', 'restDates', d->'restDates', 'dayLimits', d->'dayLimits'),
    message.id)
  returning id into revision;
  update public.ai_chat_messages set status = 'applied' where id = message.id;
  return revision;
end;
$$;

-- side는 'before'나 'after'. 적힌 항목만 쓴다.
create function public.write_plan_goals(account uuid, goals jsonb, side text) returns void
language plpgsql security invoker set search_path = ''
as $$
declare x jsonb;
begin
  for x in select * from jsonb_array_elements(goals) loop
    update public.subjects s set
      goal = case when x->>'field' = 'goal' then x->>side else s.goal end,
      "currentLevel" = case when x->>'field' = 'currentLevel' then x->>side else s."currentLevel" end,
      note = case when x->>'field' = 'note' then x->>side else s.note end,
      priority = case when x->>'field' = 'priority' then (x->>side)::integer else s.priority end,
      "minimumFrequency" = case when x->>'field' = 'minimumFrequency' then x->>side else s."minimumFrequency" end,
      "examDate" = case when x->>'field' = 'examDate' then (x->>side)::date else s."examDate" end
    where s.owner = account and s.id = (x->>'subjectId')::uuid;
  end loop;
end;
$$;
revoke all on function public.write_plan_goals(uuid,jsonb,text) from public, anon, authenticated;

-- 승인한 변경을 되돌린다. 그 뒤에 공부했거나 다시 고친 일정이 하나라도 있으면 덮어쓰지 않고 거절한다.
create function public.undo_plan_change(revision_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  revision public.plan_revisions;
  u jsonb;
  wrong boolean;
begin
  if account is null then raise exception 'Authentication required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  lock table public.study_tasks, public.personal_events in share row exclusive mode;
  select * into revision from public.plan_revisions r where r.id = revision_id and r.owner = account and r.kind = 'chat' and r.restored_at is null for update;
  if revision.id is null then raise exception 'Nothing to undo'; end if;
  u := revision.undo;
  perform 1 from public.subjects s where s.owner = account and s."projectId" = revision.project_id for update;
  perform 1 from public.projects p where p.owner = account and p.id = revision.project_id for update;

  select exists (
    select 1 from jsonb_array_elements(u->'changes') c left join public.study_tasks t on t.owner = account and t.id = (c->>'taskId')::uuid
    where case when c->>'kind' = 'remove' then t.id is not null
      else t.id is null or not public.task_is_free(t) or t.date::text <> c->'after'->>'date' or t."startTime" <> c->'after'->>'startTime'
        or t."plannedMinutes" <> (c->'after'->>'plannedMinutes')::integer or t.scope <> c->'after'->>'scope' end
  ) or exists (
    select 1 from jsonb_array_elements(u->'subjects') x left join public.subjects s on s.owner = account and s.id = (x->>'subjectId')::uuid
    where s.id is null or (to_jsonb(s)->>(x->>'field')) is distinct from x->>'after'
  ) or exists (
    select 1 from jsonb_array_elements(u->'dayLimits') x join public.projects p on p.id = revision.project_id
    where p."dayLimits"->>(x->>'date') is distinct from x->>'after'
  ) into wrong;
  if wrong then raise exception 'The schedule changed after approval'; end if;

  perform public.write_plan_goals(account, u->'subjects', 'before');
  update public.planner_settings x set "restDates" = array(
    select v from unnest(x."restDates") v where not (u->'restDates'->'add') ? v::text
    union select v::date from jsonb_array_elements_text(u->'restDates'->'remove') v order by 1)
  where x.owner = account and jsonb_array_length(u->'restDates'->'add') + jsonb_array_length(u->'restDates'->'remove') > 0;
  update public.projects p set "dayLimits" = jsonb_strip_nulls(p."dayLimits" || coalesce((select jsonb_object_agg(x->>'date', x->'before') from jsonb_array_elements(u->'dayLimits') x), '{}'))
  where p.id = revision.project_id;

  delete from public.study_tasks t using jsonb_array_elements(u->'changes') c where c->>'kind' = 'add' and t.owner = account and t.id = (c->>'taskId')::uuid;
  update public.study_tasks t set date = (o->>'date')::date, "startTime" = o->>'startTime', "plannedMinutes" = (o->>'plannedMinutes')::integer, scope = o->>'scope'
  from jsonb_array_elements(u->'tasks') o where t.owner = account and t.id = (o->>'id')::uuid;
  insert into public.study_tasks select (jsonb_populate_record(null::public.study_tasks, o)).* from jsonb_array_elements(u->'tasks') o
  where not exists (select 1 from public.study_tasks t where t.id = (o->>'id')::uuid);
  update public.baekjoon_problems b set "taskId" = (x->>'taskId')::uuid from jsonb_array_elements(u->'problems') x
  where b.owner = account and b."projectId" = (x->>'projectId')::uuid and b.number = (x->>'number')::integer and b."taskId" is null;

  if exists (select 1 from jsonb_array_elements(u->'tasks') o join public.study_tasks t on t.id = (o->>'id')::uuid
    where not (u->'tight') ? (o->>'id') and public.task_overlaps(t)) then raise exception 'The schedule changed after approval'; end if;
  update public.plan_revisions set restored_at = now() where id = revision.id;
  update public.ai_chat_messages set status = 'undone' where id = revision."messageId" and owner = account;
end;
$$;
revoke all on function public.dismiss_plan_change(uuid), public.apply_plan_change(uuid,date), public.undo_plan_change(uuid) from public, anon;
grant execute on function public.dismiss_plan_change(uuid), public.apply_plan_change(uuid,date), public.undo_plan_change(uuid) to authenticated;

-- 자동 재조정도 날짜별 한도를 지킨다. 016의 함수에서 capacity를 정하는 한 줄만 바꿨다. 권한은 그대로 이어진다.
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
      capacity := coalesce((project."dayLimits"->>candidate::text)::integer, project."availableMinutes"[extract(dow from candidate)::int + 1]);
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
