create table public.resource_metadata (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (length(trim(title)) between 1 and 300),
  refreshed_at timestamptz not null default now(),
  primary key (owner,video_id)
);
alter table public.resource_metadata enable row level security;
revoke all on public.resource_metadata from anon, authenticated;
grant select, insert, update on public.resource_metadata to authenticated;
create policy own_resource_metadata on public.resource_metadata for all to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
