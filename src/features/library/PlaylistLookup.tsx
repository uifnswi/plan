import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/Button'
import { Progress } from '@/components/Progress'
import { lookupPlaylist, type Catalog } from '@/data/catalog'
import { duration } from '@/lib/date'
import { totalSeconds } from './applyCatalog'

/** 유튜브 주소의 강의를 모두 불러온다. 주소가 바뀌면 key로 새로 만든다. */
export function PlaylistLookup({ url, onApply }: { url: string; onApply: (list: Catalog) => void }) {
  const client = useQueryClient()
  const [list, setList] = useState<Catalog>()
  const [error, setError] = useState<string>()
  const [progress, setProgress] = useState<{ loaded: number; total: number }>()
  const running = useRef<AbortController>(undefined)
  const [pending, setPending] = useState(false)
  useEffect(() => () => running.current?.abort(), [])

  async function find() {
    if (running.current) return
    const controller = new AbortController()
    running.current = controller
    setPending(true)
    setError(undefined)
    setProgress(undefined)
    try {
      // 방금 조회한 주소는 다시 요청하지 않는다.
      const saved = client.getQueryData<Catalog>(['catalog', url])
      const found = saved ?? await lookupPlaylist(url, (loaded, total) => setProgress({ loaded, total }), controller.signal)
      if (controller.signal.aborted) return
      client.setQueryData(['catalog', url], found)
      setList(found)
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : '재생목록을 조회하지 못했어요.')
    } finally {
      if (running.current === controller) running.current = undefined
      if (!controller.signal.aborted) setPending(false)
    }
  }
  const sections = list?.sections ?? []
  const seconds = totalSeconds(sections)
  return (
    <div className="space-y-3">
      <Button variant="outline" disabled={!url || pending} onClick={() => void find()}>{pending ? '불러오는 중' : '강의 목록 불러오기'}</Button>
      {pending && <Progress label={progress ? `강의 ${progress.total.toLocaleString('ko')}개 중 ${progress.loaded.toLocaleString('ko')}개를 읽었어요` : '재생목록을 확인하고 있어요'} ratio={progress && progress.total ? progress.loaded / progress.total : undefined} />}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {list && !pending && (
        <div className="border-y border-ink py-4">
          <p className="text-item font-semibold">{list.title}</p>
          <p className="mt-1">강의 {sections.length.toLocaleString('ko')}개{seconds > 0 && `, 모두 ${duration(Math.round(seconds / 60))}`}</p>
          {Boolean(list.unavailable) && <p className="mt-1 text-caption text-muted">비공개이거나 삭제된 영상 {list.unavailable}개는 뺐어요.</p>}
          {list.partial && <p className="mt-1 text-caption text-muted">너무 긴 재생목록이라 일부만 불러왔어요.</p>}
          <p className="mt-1 text-caption text-muted">이미 있는 목차의 완료 표시와 진도는 그대로 두고, 없는 강의만 더해요.</p>
          <Button className="mt-4" onClick={() => onApply(list)}>목차에 넣기</Button>
        </div>
      )}
    </div>
  )
}
