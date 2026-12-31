-- 무료 플랜의 파일당 최대 크기. 프로젝트 전체 한도(Storage 설정)가 더 낮으면 그 값이 먼저 적용된다.
update storage.buckets set file_size_limit = 52428800 where id = 'study-materials';

-- 무료 용량은 프로젝트 전체가 함께 쓰므로 합계만 알려 준다. 다른 계정의 파일 이름과 개수는 드러내지 않는다.
create function public.storage_usage()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'usedBytes', coalesce(sum((o.metadata->>'size')::bigint), 0),
    'ownBytes', coalesce(sum((o.metadata->>'size')::bigint) filter (
      where o.bucket_id = 'study-materials' and split_part(o.name, '/', 1) = auth.uid()::text), 0),
    'quotaBytes', 1000000000,
    'fileLimitBytes', (select b.file_size_limit from storage.buckets b where b.id = 'study-materials')
  )
  from storage.objects o;
$$;
revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;

-- 어느 자료에도 연결되지 않은 본인 파일. 방금 올려 아직 연결 중인 파일은 한 시간 동안 제외한다.
-- SQL로 행만 지우면 파일이 남으므로 실제 삭제는 앱이 Storage API로 한다.
create function public.unused_material_files()
returns setof text language sql stable security definer set search_path = ''
as $$
  select o.name from storage.objects o
  where o.bucket_id = 'study-materials'
    and split_part(o.name, '/', 1) = auth.uid()::text
    and o.updated_at < now() - interval '1 hour'
    and not exists (
      select 1 from public.materials m
      where m.owner = auth.uid() and m.content->>'type' = 'file' and not m.content ? 'local'
        and o.name = coalesce(m.content->>'path', m.owner::text || '/' || m.id::text)
    )
  limit 1000;
$$;
revoke all on function public.unused_material_files() from public, anon;
grant execute on function public.unused_material_files() to authenticated;
