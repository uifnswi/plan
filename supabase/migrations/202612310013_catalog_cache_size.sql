-- 강의가 많은 재생목록도 저장할 수 있게 한 항목의 한도를 늘린다.
alter table public.catalog_cache drop constraint catalog_cache_value_check;
alter table public.catalog_cache add constraint catalog_cache_value_check
  check (jsonb_typeof(value) = 'object' and octet_length(value::text) < 2000000);
