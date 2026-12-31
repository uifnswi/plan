alter table public.study_sessions
  add column kind text not null default 'study' check (kind in ('study','break')),
  add column credited_seconds integer check (credited_seconds is null or (credited_seconds between 0 and 86400 and ended_at is not null));

create or replace function public.control_study_timer(action text, task uuid default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  running public.study_sessions;
  stopped_at timestamptz;
  next_kind text;
begin
  if account is null then raise exception 'Authentication required'; end if;
  if action is null or action not in ('start','pause','break') then raise exception 'Invalid timer action'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  select * into running from public.study_sessions where owner = account and ended_at is null for update;
  if action <> 'pause' then
    if not exists (select 1 from public.study_tasks where owner = account and id = task and not done) then
      raise exception 'An unfinished task is required';
    end if;
    next_kind := case when action = 'break' then 'break' else 'study' end;
    if running.id is not null and running.task_id <> task then raise exception 'Another study timer is running'; end if;
    if running.kind = next_kind then return; end if;
  end if;
  if running.id is not null and running.task_id = task then
    stopped_at := greatest(clock_timestamp(),running.started_at);
    update public.study_sessions set ended_at = stopped_at where id = running.id;
    if running.kind = 'study' then
      update public.study_tasks
      set "studiedSeconds" = "studiedSeconds" + floor(extract(epoch from stopped_at - running.started_at))::integer
      where owner = account and id = task;
    end if;
  end if;
  if next_kind is not null then
    insert into public.study_sessions (owner,task_id,kind) values (account,task,next_kind);
  end if;
end;
$$;

create function public.correct_study_session(session_id uuid, seconds integer, expected_seconds integer)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  session public.study_sessions;
  previous integer;
begin
  if account is null or seconds is null or seconds not between 0 and 86400 then raise exception 'Invalid duration'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  select * into strict session from public.study_sessions
  where id = session_id and owner = account and kind = 'study' and ended_at is not null for update;
  previous := coalesce(session.credited_seconds,floor(extract(epoch from session.ended_at - session.started_at))::integer);
  if expected_seconds is distinct from previous then raise exception 'This record has changed'; end if;
  update public.study_sessions set credited_seconds = seconds where id = session.id;
  update public.study_tasks set "studiedSeconds" = "studiedSeconds" + seconds - previous
  where id = session.task_id and owner = account;
end;
$$;
revoke all on function public.correct_study_session(uuid,integer,integer) from public, anon;
grant execute on function public.correct_study_session(uuid,integer,integer) to authenticated;
