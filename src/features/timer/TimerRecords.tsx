import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/Button'
import { TextInput } from '@/components/Field'
import { correctTimerRecord, listTimerRecords } from '@/data/supabaseRepository'
import { duration } from '@/lib/date'
import { notify } from '@/lib/notify'

export function TimerRecords({ taskId }: { taskId: string }) {
  const client = useQueryClient()
  const { data: records, isPending, isError } = useQuery({
    queryKey: ['timer-records', taskId],
    queryFn: () => listTimerRecords(taskId),
  })
  const save = useMutation({
    mutationFn: ({ id, seconds, previous }: { id: string; seconds: number; previous: number }) => correctTimerRecord(id, seconds, previous),
    onSuccess: async () => {
      await Promise.all(['timer-records', 'tasks', 'report'].map((key) => client.invalidateQueries({ queryKey: [key] })))
      notify('타이머 기록을 수정했어요.')
    },
    onError: async () => {
      await client.invalidateQueries({ queryKey: ['timer-records', taskId] })
      notify('기록을 수정하지 못했어요. 최신 기록을 확인해 주세요.')
    },
  })
  return (
    <section className="mb-6 border-y border-line py-3">
      <h3 className="font-semibold">타이머 기록</h3>
      {isPending && <p className="mt-2 text-muted">불러오는 중이에요.</p>}
      {isError && <p role="alert" className="mt-2 text-danger">타이머 기록을 불러오지 못했어요.</p>}
      {records?.length === 0 && <p className="mt-2 text-muted">저장된 타이머 기록이 없어요.</p>}
      {records?.map((record) => {
        const previous = record.credited_seconds ?? Math.max(0, Math.floor((Date.parse(record.ended_at) - Date.parse(record.started_at)) / 1000))
        const when = new Date(record.started_at).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })
        return (
          <div key={record.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2">
            <p>{when} · {record.kind === 'break' ? `휴식 ${duration(previous / 60)}` : '공부'}</p>
            {record.kind === 'study' && <form key={`${record.id}-${previous}`} className="flex items-center gap-2" onSubmit={(event) => {
              event.preventDefault()
              const seconds = Number(new FormData(event.currentTarget).get('seconds'))
              save.mutate({ id: record.id, seconds, previous })
            }}>
              <TextInput name="seconds" type="number" aria-label={`${when} 공부 시간 (초)`} required min={0} max={86400}
                defaultValue={previous} className="!h-10 !w-28" />
              <span className="text-muted">초</span>
              <Button variant="outline" type="submit" disabled={save.isPending}>수정</Button>
            </form>}
          </div>
        )
      })}
    </section>
  )
}
