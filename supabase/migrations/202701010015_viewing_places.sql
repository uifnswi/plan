-- PDF와 유튜브에서 마지막으로 보던 곳. 공부를 끝낸 분량(materials.completed, sections.done)과는 따로 둔다.
-- 기존 표의 구조와 행은 바꾸지 않는다.
create table public.viewing_places (
  "materialId" uuid not null references public.materials(id) on delete cascade,
  owner uuid not null references auth.users on delete cascade,
  -- PDF는 'pdf', 유튜브는 'video:영상 ID'
  item text not null check (item = 'pdf' or item ~ '^video:[A-Za-z0-9_-]{11}$'),
  -- PDF는 쪽 번호, 유튜브는 재생 시간(초)
  place integer not null check (place between 0 and 10000000),
  "seenAt" timestamptz not null,
  primary key ("materialId",item)
);
create index viewing_places_owner on public.viewing_places(owner);
alter table public.viewing_places enable row level security;
revoke all on public.viewing_places from anon, authenticated;
-- 쓰기는 아래 함수로만 한다. 직접 쓰면 오래된 기록이 최신 기록을 덮을 수 있다.
grant select on public.viewing_places to authenticated;
create policy read_own_viewing_places on public.viewing_places for select to authenticated
using (owner = (select auth.uid()));

-- 기기마다 시계가 다르므로 본 시각 대신 본 지 얼마나 지났는지를 받아 서버 시각으로 계산한다.
-- 저장된 것보다 먼저 본 기록과, 지웠거나 남의 것인 자료의 기록은 조용히 무시한다.
create function public.save_viewing_place(material_id uuid, viewed_item text, viewed_place integer, age_ms bigint)
returns void language sql security definer set search_path = ''
as $$
  insert into public.viewing_places as saved ("materialId",owner,item,place,"seenAt")
  select m.id, m.owner, viewed_item, viewed_place,
    clock_timestamp() - make_interval(secs => least(greatest(age_ms, 0), 315360000000) / 1000.0)
  from public.materials m where m.id = material_id and m.owner = auth.uid()
  on conflict ("materialId",item) do update
  set place = excluded.place, "seenAt" = excluded."seenAt"
  where saved."seenAt" <= excluded."seenAt";
$$;
revoke all on function public.save_viewing_place(uuid,text,integer,bigint) from public, anon;
grant execute on function public.save_viewing_place(uuid,text,integer,bigint) to authenticated;
