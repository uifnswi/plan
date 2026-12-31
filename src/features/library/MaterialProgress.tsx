import { Check, Play } from 'lucide-react'
import { Button } from '@/components/Button'
import { TextInput } from '@/components/Field'
import { useUpdateMaterial } from '@/data/hooks'
import { PAGE_UNIT } from '@/data/pages'
import type { Material, Subject } from '@/data/types'
import { colorVar } from '@/lib/colors'
import { notify } from '@/lib/notify'
import { clock, duration } from '@/lib/date'
import { totalSeconds } from './applyCatalog'

export function ProgressForm({ material: m, pages }: { material: Material; pages?: number }) {
  const update = useUpdateMaterial()
  const max = pages && m.unit === PAGE_UNIT ? Math.min(pages, m.total) : m.total
  return (
    <form
      key={`${m.id}-${m.completed}`}
      className="flex max-w-sm items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        update.mutate({ id: m.id, patch: { completed: Number(new FormData(e.currentTarget).get('completed')) } }, { onSuccess: () => notify('진도를 저장했어요') })
      }}
    >
      <label className="flex-1"><span className="mb-1.5 block font-medium">어디까지 했나요? ({m.unit})</span><TextInput type="number" name="completed" required min={0} max={max} defaultValue={m.completed} inputMode="numeric" /></label>
      <Button type="submit" variant="outline" className="!h-12">저장</Button>
    </form>
  )
}

export function Contents({ material: m, subject }: { material: Material; subject: Subject }) {
  const update = useUpdateMaterial()
  const linked = new Set(m.completedByTask)
  const completed = (s: Material['sections'][number]) => s.done || linked.has(s.id)
  const next = m.sections.find((s) => !completed(s))
  const count = m.sections.filter(completed).length
  const seconds = totalSeconds(m.sections)
  return (
    <div>
      <h2 className="border-b border-ink pb-3 text-item font-semibold">목차</h2>
      {m.sections.length > 0 && <p className="py-2 text-caption text-muted">{m.sections.length}개 중 {count}개 완료, {Math.round(count / m.sections.length * 100)}%{seconds > 0 && `. 전체 ${duration(Math.round(seconds / 60))}`}</p>}
      {m.sections.length === 0 && <p className="py-4 text-muted">목차를 적지 않은 자료예요.</p>}
      <ol>
        {m.sections.map((s) => (
          <li key={s.id} className="flex border-b border-line hover:border-ink">
            <button
              type="button" role="checkbox" aria-checked={completed(s)} aria-label={`${s.title} 완료`} disabled={linked.has(s.id)}
              onClick={() => update.mutate({ id: m.id, patch: { sections: m.sections.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) } })}
              className="flex min-w-0 flex-1 items-center gap-4 py-4 text-left"
            >
              <span className={`grid size-6 shrink-0 place-items-center rounded-full border ${completed(s) ? 'border-ink bg-ink text-paper' : 'border-ink/50'}`}>{completed(s) && <Check size={15} strokeWidth={2.5} />}</span>
              <span className={`flex-1 ${completed(s) ? 'text-muted' : s === next ? 'font-semibold' : ''}`}>
                {s.title}{s === next && <span className="ml-3 rounded-full px-2.5 py-1 text-caption font-medium whitespace-nowrap" style={{ background: colorVar(subject.color) }}>지금 여기</span>}
              </span>
              <span className="shrink-0 text-muted">{[linked.has(s.id) ? '일정 완료' : s.range, s.durationSeconds === undefined ? '' : clock(s.durationSeconds)].filter(Boolean).join(' · ')}</span>
            </button>
            {s.url && <a href={s.url} target="_blank" rel="noreferrer" aria-label={`${s.title} 유튜브에서 보기`} className="grid w-11 shrink-0 place-items-center text-muted hover:text-ink"><Play size={18} /></a>}
          </li>
        ))}
      </ol>
    </div>
  )
}
