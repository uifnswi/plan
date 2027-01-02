import { Button } from '@/components/Button'
import { Select } from '@/components/Select'
import { SubjectShape } from '@/components/SubjectShape'
import { usePlanChange, usePlanHistory, useSubjects } from '@/data/hooks'
import type { AiChange, AiChatMessage, AiTaskChange, GoalField, Subject, TaskPlace } from '@/data/types'
import { clockTime, dateParts, duration, fullDate, koreaToday, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'
import { aiReasons } from './aiReasons'

const kinds: { kind: AiTaskChange['kind']; title: string }[] = [
  { kind: 'move', title: '옮기는 일정' }, { kind: 'resize', title: '시간이 바뀌는 일정' }, { kind: 'add', title: '새로 넣는 일정' }, { kind: 'remove', title: '빼는 일정' },
]
const fields: Record<GoalField, string> = { goal: '목표', currentLevel: '현재 실력', note: '추가 요구사항', priority: '우선순위', minimumFrequency: '최소 학습 빈도', examDate: '시험일' }
const closed: Record<NonNullable<AiChatMessage['status']>, string> = {
  pending: '', applied: '승인해서 반영했어요.', dismissed: '취소했어요. 일정은 바뀌지 않았어요.', replaced: '새 변경안이 나와 쓰지 않은 변경안이에요.', undone: '반영했다가 되돌렸어요.',
}
const day = (date: string) => `${shortDate(date)} ${dateParts(date).weekday.slice(0, 1)}`
const valueOf = (field: GoalField, value: string | number | null) =>
  value === null || value === '' ? '없음' : field === 'examDate' ? fullDate(String(value)) : field === 'priority' ? ['높음', '보통', '낮음'][Number(value) - 1] : String(value)
const signed = (minutes: number) => `${minutes > 0 ? '+' : '-'}${duration(Math.abs(minutes))}`

/** 대화에서 나온 변경안. 승인하기 전에는 아무것도 바뀌지 않는다. */
export function ChangeReview({ message, change }: { message: AiChatMessage; change: AiChange }) {
  const { subjects, archived } = useSubjects()
  const today = koreaToday()
  const act = usePlanChange()
  const undo = usePlanHistory().find((h) => h.messageId === message.id && h.canUndo)
  const find = (id: string) => [...subjects, ...archived].find((s) => s.id === id)
  const pending = message.status === 'pending'
  const reason = act.isError ? 'unavailable' : act.data?.reason ?? null
  const old = pending && (change.today !== today || reason === 'changed')
  const run = (what: 'apply' | 'dismiss' | 'recalculate' | 'undo', done: string, id = message.id, weight?: { index: number; percent: number }) =>
    act.mutate({ do: what, id, ...(weight ? { weight } : {}) }, { onSuccess: (r) => { if (!r.reason) notify(done) } })

  const body = (
    <>
      <p className="mt-2 text-muted">{change.scope === 'lasting' ? '과목의 목표 설정도 바뀌어요. 다음 계획에도 계속 반영돼요.' : '이번 일정만 바꿔요. 과목의 목표와 시험일은 그대로예요.'}</p>
      {pending && <Weights change={change} find={find} disabled={act.isPending} onPick={(weight) => run('recalculate', '고른 비율로 다시 계산했어요.', message.id, weight)} />}
      <Settings change={change} find={find} />
      {kinds.map(({ kind, title }) => {
        const rows = change.changes.filter((c) => c.kind === kind)
        return rows.length > 0 && (
          <details key={kind} open={rows.length <= 8} className="border-b border-line first-of-type:mt-4 first-of-type:border-t first-of-type:border-t-ink">
            <summary className="cursor-pointer py-3"><span className="font-semibold">{title}</span> <span className="text-muted">{rows.length}개</span></summary>
            <ul className="pb-3">{rows.map((c) => <Row key={c.taskId} change={c} subject={find(c.subjectId)} />)}</ul>
          </details>
        )
      })}
      {change.minutes.length > 0 && (
        <div className="mt-5">
          <h4 className="font-semibold">과목별 남은 계획 시간</h4>
          <ul className="mt-1">
            {change.minutes.map((m) => {
              const s = find(m.subjectId)
              return (
                <li key={m.subjectId} className="flex flex-wrap items-center gap-x-3 py-1">
                  {s && <SubjectShape shape={s.shape} color={s.color} fill={1} size={20} className="shrink-0" />}
                  <span className="min-w-0 font-medium">{s?.name ?? '지운 과목'}</span>
                  <span className="tnum ml-auto text-right">{duration(m.before)} → {duration(m.after)} <span className="text-muted">({signed(m.after - m.before)})</span></span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {change.days.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer py-2 font-semibold">날마다 달라지는 공부 시간 <span className="font-medium text-muted">{change.days.length}일</span></summary>
          <ul>{change.days.map((d) => <li key={d.date} className="flex flex-wrap justify-between gap-x-4 py-1"><span>{day(d.date)}</span><span className="tnum">{duration(d.before)} → {duration(d.after)}{d.limit > 0 && <span className="text-muted">, 한도 {duration(d.limit)}</span>}</span></li>)}</ul>
        </details>
      )}
      {change.notes.length > 0 && <ul className="mt-4 space-y-1 rounded-xl bg-butter px-4 py-3">{change.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
    </>
  )

  if (!pending) return (
    <div className="mt-3 border-y border-line py-3">
      <p className="font-medium">{message.status && closed[message.status]}</p>
      <details><summary className="cursor-pointer py-2 text-muted">변경 내용 보기</summary>{body}</details>
      {undo && <Button variant="outline" className="mt-2" disabled={act.isPending} onClick={() => run('undo', '바꾸기 전으로 되돌렸어요.', undo.id)}>{act.isPending ? '되돌리는 중' : '되돌리기'}</Button>}
      {reason && <p role="alert" className="mt-3 text-danger">{reason === 'changed' ? undoFailure : aiReasons[reason]}</p>}
    </div>
  )
  return (
    <section aria-label="변경 미리보기" className="mt-4 border-t-2 border-ink pt-4">
      <h3 className="text-item font-semibold">{change.changes.length ? `일정 ${change.changes.length}개를 바꿀까요?` : '설정을 바꿀까요?'}</h3>
      {body}
      {old && <p role="alert" className="mt-5 text-danger">{change.today !== today ? '다른 날에 계산한 변경안이라 그대로 쓸 수 없어요.' : '미리 본 뒤에 일정이나 진도가 바뀌었어요. 아무것도 바꾸지 않았어요.'} 지금 일정으로 다시 계산해 주세요. AI 사용량은 들지 않아요.</p>}
      {reason && reason !== 'changed' && <p role="alert" className="mt-5 text-danger">{aiReasons[reason]}</p>}
      <div className="mt-5 flex flex-wrap gap-2">
        {old ? <Button size="lg" disabled={act.isPending} onClick={() => run('recalculate', '지금 일정으로 다시 계산했어요.')}>{act.isPending ? '계산하는 중' : '다시 계산하기'}</Button>
          : <Button size="lg" disabled={act.isPending} onClick={() => run('apply', '승인한 대로 바꿨어요.')}>{act.isPending ? '처리하는 중' : '승인하고 반영하기'}</Button>}
        <Button size="lg" variant="outline" disabled={act.isPending} onClick={() => run('dismiss', '변경안을 취소했어요. 일정은 그대로예요.')}>취소</Button>
      </div>
    </section>
  )
}
const percents = [10, 15, 20, 30, 40, 50, 70, 90, 100, 150, 200]
/** 비중을 얼마나 바꿀지 고른다. 고르면 AI 없이 다시 계산할 뿐 일정은 그대로다. */
function Weights({ change, find, disabled, onPick }: { change: AiChange; find: (id: string) => Subject | undefined; disabled: boolean; onPick: (weight: { index: number; percent: number }) => void }) {
  const rows = change.ops.flatMap((op, index) => (op.op === 'weight' && op.percent && op.subjectId ? [{ index, name: `${find(op.subjectId)?.name ?? '과목'}${op.others ? '을 뺀 과목' : ''}`, percent: Math.abs(op.percent), more: op.percent > 0, assumed: op.assumed }] : []))
  if (!rows.length) return null
  return (
    <fieldset disabled={disabled} className="mt-4 space-y-3 disabled:opacity-50">
      {rows.map((w) => (
        <div key={w.index} className="max-w-sm">
          <p id={`weight-${w.index}`} className="mb-1.5 break-words"><span className="font-semibold">{w.name} 공부 시간을 얼마나 {w.more ? '늘릴까요' : '줄일까요'}?</span>{w.assumed && <span className="text-muted"> (기본값)</span>}</p>
          <Select label={`${w.name} 비율`} value={String(w.percent)} onChange={(v) => { if (Number(v) !== w.percent) onPick({ index: w.index, percent: Number(v) }) }}
            options={[...new Set([...percents, w.percent])].sort((a, b) => a - b).filter((n) => w.more || n <= 90).map((n) => ({ value: String(n), label: `${n}% ${w.more ? '늘리기' : '줄이기'}` }))} />
        </div>
      ))}
    </fieldset>
  )
}
/** 말로 되돌려 달라고 했을 때. 눌러야 되돌린다. */
export function UndoOffer({ revisionId }: { revisionId: string }) {
  const act = usePlanChange()
  const undo = usePlanHistory().find((h) => h.id === revisionId)
  const reason = act.isError ? 'unavailable' : act.data?.reason ?? null
  if (!undo) return null
  if (!undo.canUndo) return <p className="mt-2 text-muted">되돌렸어요.</p>
  return (
    <>
      <Button variant="outline" className="mt-3" disabled={act.isPending} onClick={() => act.mutate({ do: 'undo', id: revisionId }, { onSuccess: (r) => { if (!r.reason) notify('바꾸기 전으로 되돌렸어요.') } })}>{act.isPending ? '되돌리는 중' : '이 변경 되돌리기'}</Button>
      {reason && <p role="alert" className="mt-3 text-danger">{reason === 'changed' ? undoFailure : aiReasons[reason]}</p>}
    </>
  )
}
export const undoFailure = '승인한 뒤에 공부했거나 다시 고친 일정이 있어 되돌리지 않았어요. 일정은 지금 그대로예요.'

function Settings({ change, find }: { change: AiChange; find: (id: string) => Subject | undefined }) {
  const rows = [
    ...change.subjects.map((x) => ({ label: `${find(x.subjectId)?.name ?? '과목'} ${fields[x.field]}`, before: valueOf(x.field, x.before), after: valueOf(x.field, x.after) })),
    ...change.restDates.add.map((d) => ({ label: day(d), before: '공부하는 날', after: '쉬는 날' })),
    ...change.restDates.remove.map((d) => ({ label: day(d), before: '쉬는 날', after: '공부하는 날' })),
    ...change.dayLimits.map((d) => ({ label: `${day(d.date)} 하루 한도`, before: d.before === null ? '평소대로' : duration(d.before), after: d.after === null ? '평소대로' : duration(d.after) })),
  ]
  if (!rows.length) return null
  return (
    <dl className="mt-4 border-t border-ink">
      {rows.map((r) => (
        <div key={r.label} className="grid gap-x-4 border-b border-line py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <dt className="text-muted">{r.label}</dt>
          <dd className="min-w-0 break-words whitespace-pre-line"><s className="text-muted decoration-1">{r.before}</s> → <b className="font-semibold">{r.after}</b></dd>
        </div>
      ))}
    </dl>
  )
}

function Row({ change: c, subject: s }: { change: AiTaskChange; subject?: Subject }) {
  const place = (p: TaskPlace) => [`${day(p.date)}, ${clockTime(p.startTime)}`, duration(p.plannedMinutes), ...(c.before?.scope !== c.after?.scope && p.scope ? [p.scope] : [])].join(', ')
  const scope = (c.after ?? c.before)!.scope
  return (
    <li className="flex items-start gap-3 py-2.5">
      {s && <SubjectShape shape={s.shape} color={s.color} fill={c.after ? 1 : 0} size={24} className="mt-0.5 shrink-0" />}
      <div className="min-w-0 flex-1">
        <p className="font-medium break-words">{c.title}{c.before?.scope === c.after?.scope && scope && <span className="text-muted">, {scope}</span>}</p>
        {c.before && <p className="text-caption text-muted"><span className="sr-only">지금 </span><s className="decoration-1">{place(c.before)}</s></p>}
        {c.after && <p className="text-caption font-semibold"><span className="sr-only">바뀐 뒤 </span>{place(c.after)}</p>}
        {c.why && <p className="text-caption text-muted">{c.why}</p>}
      </div>
    </li>
  )
}
