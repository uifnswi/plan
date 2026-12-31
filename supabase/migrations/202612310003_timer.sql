alter table public.study_tasks add unique (owner,id);

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  task_id uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  foreign key (owner,task_id) references public.study_tasks(owner,id) on delete cascade,
  check (ended_at >= started_at)
);
create unique index one_running_session on public.study_sessions(owner) where ended_at is null;
create index sessions_task on public.study_sessions(owner,task_id);
alter table public.study_sessions enable row level security;
revoke all on public.study_sessions from anon, authenticated;
grant select on public.study_sessions to authenticated;
create policy own_sessions on public.study_sessions for select to authenticated using (owner = (select auth.uid()));

create function public.control_study_timer(action text, task uuid default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  account uuid := auth.uid();
  running public.study_sessions;
  stopped_at timestamptz;
begin
  if account is null then raise exception 'Authentication required'; end if;
  if action is null or action not in ('start','pause') then raise exception 'Invalid timer action'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account::text, 1));
  select * into running from public.study_sessions where owner = account and ended_at is null for update;
  if action = 'start' then
    if not exists (select 1 from public.study_tasks where owner = account and id = task and not done) then
      raise exception 'An unfinished task is required';
    end if;
    if running.id is not null then
      if running.task_id = task then return; end if;
      raise exception 'Another study timer is running';
    end if;
    insert into public.study_sessions (owner,task_id) values (account,task);
  elsif running.id is not null and running.task_id = task then
    stopped_at := greatest(clock_timestamp(),running.started_at);
    update public.study_sessions set ended_at = stopped_at where id = running.id;
    update public.study_tasks
    set "studiedSeconds" = "studiedSeconds" + floor(extract(epoch from stopped_at - running.started_at))::integer
    where owner = account and id = task;
  end if;
end;
$$;
revoke all on function public.control_study_timer(text,uuid) from public, anon;
grant execute on function public.control_study_timer(text,uuid) to authenticated;
