import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ReactNode } from 'react'
import { readCompletions, readOfflineQueries, removeCompletion, writeOfflineQueries } from '@/data/offline'
import { clearOtherCaches } from '@/data/localFiles'
import { syncPlaces } from '@/data/places'
import { supabaseRepository, syncTaskCompletion } from '@/data/supabaseRepository'
import { notify } from '@/lib/notify'
import { Loading } from './Loading'

export function OfflineGate({ id, children }: { id: string; children: ReactNode }) {
  const client = useQueryClient()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    void clearOtherCaches(id).catch(() => {})
    readOfflineQueries(id, client)
    for (const { completion } of readCompletions(id)) {
      client.setQueriesData<{ id: string; done: boolean; doneOn: string | null }[]>({ queryKey: ['tasks'] },
        (tasks) => tasks?.map((task) => task.id === completion.taskId ? { ...task, done: true, doneOn: completion.date } : task))
    }
    setReady(true)
    let running = false
    let timeout: ReturnType<typeof setTimeout> | undefined
    const sync = async () => {
      if (running || !navigator.onLine) return
      running = true
      // 이어보기 위치는 실패해도 이 기기에 남아 다음에 다시 보낸다.
      void syncPlaces({ store: localStorage, account: id }, supabaseRepository.savePlace).catch(() => {})
      let changed = false
      try {
        for (const entry of readCompletions(id)) {
          const synced = await syncTaskCompletion(entry.completion.taskId, entry.completion.date)
          removeCompletion(entry)
          if (!synced) notify('삭제되거나 접근할 수 없는 일정은 동기화하지 못했어요.')
          changed = true
        }
      } catch {
        notify('오프라인 완료 기록을 아직 동기화하지 못했어요.')
      } finally {
        if (changed) await Promise.all(['tasks', 'materials', 'subjects', 'report'].map((key) => client.invalidateQueries({ queryKey: [key] })))
        running = false
      }
    }
    const stop = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success') return
      clearTimeout(timeout)
      timeout = setTimeout(() => writeOfflineQueries(id, client), 400)
    })
    const resume = () => { void sync() }
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    void sync()
    return () => {
      stop()
      clearTimeout(timeout)
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
    }
  }, [client, id])
  return ready ? children : <Loading />
}
