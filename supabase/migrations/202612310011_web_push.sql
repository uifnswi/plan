create table public.push_subscriptions (
  endpoint text primary key check (length(endpoint) between 20 and 2048),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_=-]{60,120}$'),
  auth_key text not null check (auth_key ~ '^[A-Za-z0-9_=-]{16,40}$'),
  time_zone text not null default 'Asia/Seoul',
  daily_time time not null default '19:00',
  weekly boolean not null default true
);
create index push_subscriptions_owner on public.push_subscriptions(owner);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, delete on public.push_subscriptions to service_role;
create policy own_push_subscriptions on public.push_subscriptions for all to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

create table public.push_deliveries (
  endpoint text not null references public.push_subscriptions on delete cascade,
  event_key text not null,
  created_at timestamptz not null default now(),
  primary key(endpoint,event_key)
);
create index push_delivery_retention on public.push_deliveries(created_at);
alter table public.push_deliveries enable row level security;
revoke all on public.push_deliveries from anon, authenticated;

create function public.claim_push_notifications(at_time timestamptz default now())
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
          join public.projects p on p.id = s."projectId" where t.owner = d.owner and p.status = 'active'
          and t.date = d.local_time::date and not t.done)
      union all
      select 'start', t.id::text from public.study_tasks t join public.subjects s on s.id = t."subjectId"
        join public.projects p on p.id = s."projectId"
        where d.flags->>'schedule' = 'true' and t.owner = d.owner and not t.done and p.status = 'active'
          and t.date = d.local_time::date and d.local_time between t.date + t."startTime"::time
          and t.date + t."startTime"::time + interval '9 minutes'
      union all
      select 'exam', s.id::text from public.subjects s join public.projects p on p.id = s."projectId"
        where d.flags->>'exam' = 'true' and s.owner = d.owner and p.status = 'active'
          and s."examDate" - d.local_time::date in (0,1,3,7)
          and d.local_time between d.local_time::date + d.daily_time and d.local_time::date + d.daily_time + interval '9 minutes'
      union all
      select 'missed', '' where d.flags->>'missed' = 'true'
        and d.local_time::time between '23:45' and '23:54'
        and exists (select 1 from public.study_tasks t join public.subjects s on s.id = t."subjectId"
          join public.projects p on p.id = s."projectId" where t.owner = d.owner and p.status = 'active'
          and t.date = d.local_time::date and not t.done)
      union all
      select 'weekly', '' where d.weekly and extract(isodow from d.local_time) = 7
        and d.local_time between d.local_time::date + d.daily_time and d.local_time::date + d.daily_time + interval '9 minutes'
      union all
      select 'replan', r.id::text from public.plan_revisions r where d.flags->>'replan' = 'true'
        and r.owner = d.owner and r.kind = 'replan' and r.restored_at is null
        and r.created_at > at_time - interval '10 minutes' and r.created_at <= at_time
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
revoke all on function public.claim_push_notifications(timestamptz) from public, anon, authenticated;
grant execute on function public.claim_push_notifications(timestamptz) to service_role;
