create table public.catalog_cache (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null check (length(key) between 1 and 130),
  value jsonb not null check (jsonb_typeof(value) = 'object' and octet_length(value::text) < 200000),
  refreshed_at timestamptz not null default now(),
  primary key (owner,key)
);
alter table public.catalog_cache enable row level security;
revoke all on public.catalog_cache from anon, authenticated;
grant select, insert, update on public.catalog_cache to authenticated;
create policy own_catalog_cache on public.catalog_cache for all to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
