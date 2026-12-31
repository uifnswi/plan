import { useQuery, useQueryClient } from '@tanstack/react-query'
import { repository } from '@/data'
import { isPdf, savedPages } from '@/data/pages'
import type { Material, MaterialContent } from '@/data/types'

/** 같은 파일이면 같은 값. 쪽수는 파일을 구분하는 데 쓰지 않는다. */
export const fileKey = (content: MaterialContent | null | undefined) =>
  JSON.stringify(content?.type === 'file' ? { ...content, pages: undefined } : content ?? null)
const queryKey = (m?: Pick<Material, 'id' | 'content'>) => ['pdf-pages', m?.id, fileKey(m?.content)]

/** 읽은 쪽수를 자료에 적어 둔다. 전체 분량과 진도는 바꾸지 않는다. */
export function useRecordPages() {
  const client = useQueryClient()
  return async (m: Pick<Material, 'id' | 'content'>, pages: number) => {
    client.setQueryData(queryKey(m), pages)
    // 저장하지 못해도 다음에 열 때 다시 읽는다.
    await repository.recordPdfPages(m, pages).then(() => client.invalidateQueries({ queryKey: ['materials'] }), () => {})
  }
}

/** PDF의 실제 쪽수. 쪽수를 저장하기 전에 올린 파일은 load일 때 한 번 받아서 센다. */
export function usePdfPages(m: Material | undefined, load = true) {
  const record = useRecordPages()
  const saved = savedPages(m?.content)
  const unknown = Boolean(m && isPdf(m.content) && !saved)
  const { data, isFetching, isError } = useQuery({
    queryKey: queryKey(m),
    queryFn: async ({ signal }) => {
      const [file, { countPages }] = await Promise.all([repository.getMaterialFile(m!, { signal }), import('./pdf')])
      const pages = await countPages(file)
      void record(m!, pages)
      return pages
    },
    enabled: unknown && load, staleTime: Infinity, retry: false,
  })
  return { pages: saved ?? (unknown ? data : undefined), checking: unknown && isFetching, failed: unknown && isError }
}
