import { Check, Play } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { readerPath } from '@/app/routes'
import { Button } from '@/components/Button'
import { TextInput } from '@/components/Field'
import { useSetSectionsDone, useUpdateMaterial } from '@/data/hooks'
import { PAGE_UNIT } from '@/data/pages'
import { doneIds, lessonsOf } from '@/data/progress'
import type { Material, Subject } from '@/data/types'
import { colorVar } from '@/lib/colors'
import { notify } from '@/lib/notify'
import { clock, duration } from '@/lib/date'
import { totalSeconds } from './applyCatalog'
import type { Lessons } from './useLessons'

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

/** lessons가 있으면 제목을 눌러 그 강의를 재생한다. */
export function Contents({ material: m, subject, lessons }: { material: Material; subject: Subject; lessons?: Lessons | null }) {
  const mark = useSetSectionsDone()
  const linked = new Set(m.completedByTask)
  const finished = doneIds(m)
  const playable = new Set(lessonsOf(m).map((s) => s.id))
  const next = m.sections.find((s) => !finished.has(s.id))
  const count = m.sections.filter((s) => finished.has(s.id)).length
  const seconds = totalSeconds(m.sections)
  const list = useRef<HTMLOListElement>(null)
  const currentId = lessons?.current.id
  // 긴 목차에서 지금 강의가 보이게 목차 안에서만 움직인다.
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-current]')
    const box = row?.closest('aside')
    if (!row || !box || box.scrollHeight <= box.clientHeight) return
    const [a, b] = [row.getBoundingClientRect(), box.getBoundingClientRect()]
    if (a.top < b.top || a.bottom > b.bottom) box.scrollTop += a.top - b.top - b.height / 3
  }, [currentId])
  return (
    <div>
      <h2 className="border-b border-ink pb-3 text-item font-semibold">목차</h2>
      {m.sections.length > 0 && <p className="py-2 text-caption text-muted">{m.sections.length}개 중 {count}개 완료, {Math.round(count / m.sections.length * 100)}%{seconds > 0 && `. 전체 ${duration(Math.round(seconds / 60))}`}</p>}
      {m.sections.length === 0 && <p className="py-4 text-muted">목차를 적지 않은 자료예요.</p>}
      <ol ref={list}>
        {m.sections.map((s) => {
          const done = finished.has(s.id)
          const current = s.id === currentId
          const video = playable.has(s.id)
          const toggle = () => (lessons ? lessons.toggle(s.id) : mark.mutate({ id: m.id, sectionIds: [s.id], done: !done }))
          const box = <span className={`grid size-6 shrink-0 place-items-center rounded-full border ${done ? 'border-ink bg-ink text-paper' : 'border-ink/50'}`}>{done && <Check size={15} strokeWidth={2.5} />}</span>
          const check = { type: 'button' as const, role: 'checkbox', 'aria-checked': done, 'aria-label': `${s.title} 완료`, disabled: linked.has(s.id), onClick: toggle }
          const text = (
            <>
              <span className={`min-w-0 flex-1 ${current || (s === next && !lessons) ? 'font-semibold' : done ? 'text-muted' : ''}`}>
                {s.title}{s === next && !lessons && <span className="ml-3 rounded-full px-2.5 py-1 text-caption font-medium whitespace-nowrap" style={{ background: colorVar(subject.color) }}>지금 여기</span>}
                {current && <span className="mt-0.5 flex items-center gap-1.5 text-caption font-medium"><Play size={12} fill="currentColor" />지금 보는 강의</span>}
              </span>
              <span className={`shrink-0 ${current ? '' : 'text-muted'}`}>{[linked.has(s.id) ? '일정 완료' : s.range, s.durationSeconds === undefined ? '' : clock(s.durationSeconds)].filter(Boolean).join(' · ')}</span>
            </>
          )
          return (
            <li key={s.id} aria-current={current ? 'true' : undefined} style={current ? { background: colorVar(subject.color) } : undefined}
              className="flex border-b border-line hover:border-ink aria-[current]:rounded-2xl aria-[current]:border-transparent">
              {video ? (
                <>
                  <button {...check} className="grid w-12 shrink-0 place-items-center">{box}</button>
                  {lessons
                    ? <button type="button" aria-label={`${s.title} 재생`} onClick={() => { lessons.select(s.id); window.scrollTo({ top: 0 }) }} className="flex min-w-0 flex-1 items-center gap-3 py-4 pr-3 text-left">{text}</button>
                    : <Link to={readerPath(m.id)} state={{ sectionId: s.id }} aria-label={`${s.title} 재생`} className="flex min-w-0 flex-1 items-center gap-3 py-4 pr-3">{text}<Play size={18} className="shrink-0 text-muted" /></Link>}
                </>
              ) : <button {...check} className="flex min-w-0 flex-1 items-center gap-4 py-4 text-left">{box}{text}</button>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
