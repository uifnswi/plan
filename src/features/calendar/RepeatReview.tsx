import { useState, type ReactNode } from 'react'
import { Button } from '@/components/Button'
import {
  useChangeRepeatedEvents, useChangeRepeatedTasks, useCreateFixedEvents, useCreateRepeatedTasks, useRepeatSource,
} from '@/data/hooks'
import {
  planEvents, planNewEvents, planNewTasks, planTasks,
  type BulkScope, type EventChange, type RepeatPlan, type RepeatReason, type RepeatScope, type RepeatSource, type TaskChange,
} from '@/data/repeats'
import type { FixedEvent, NewFixedEvent, NewTask, StudyTask } from '@/data/types'
import { dateParts, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'

type Action = 'add' | 'change' | 'delete'
const words = {
  add: { title: '만들 일정', kept: '제외할 날짜', verb: '추가하기', none: '만들 수 있는 날이 없어요. 시간이나 기간을 바꿔 주세요.', done: '추가했어요' },
  change: { title: '바꿀 일정', kept: '그대로 둘 일정', verb: '바꾸기', none: '이 범위에는 바꿀 수 있는 일정이 없어요.', done: '바꿨어요' },
  delete: { title: '삭제할 일정', kept: '그대로 둘 일정', verb: '삭제하기', none: '이 범위에는 삭제할 수 있는 일정이 없어요.', done: '삭제했어요' },
} as const
const reasons: Record<RepeatReason, string> = {
  done: '완료한 일정', recorded: '공부 기록이 있는 일정', locked: '잠긴 일정', replanned: '자동 재조정으로 옮긴 일정', past: '지난 일정',
  rest: '쉬는 날', outside: '프로젝트 기간 밖이나 지난 날짜', exam: '시험일이 지남', midnight: '자정을 넘김', overlap: '다른 일정과 겹침', capacity: '하루 공부 가능 시간을 넘음',
}
const scopes: { value: RepeatScope; label: string }[] = [
  { value: 'one', label: '이 일정만' }, { value: 'following', label: '이 일정 및 이후 일정' }, { value: 'all', label: '전체 반복 일정' },
]
const dayName = (date: string) => `${shortDate(date)} ${dateParts(date).weekday}`

/** 대상과 제외를 개수와 날짜로 보여 준다. */
function PlanSummary({ plan, action }: { plan: RepeatPlan<unknown>; action: Action }) {
  const { title, kept, none } = words[action]
  const list = 'max-h-56 overflow-y-auto border-t border-line'
  return (
    <div className="space-y-4">
      <dl aria-live="polite" className="grid grid-cols-2 gap-3 border-t border-ink pt-4">
        {[[title, plan.targets.length], [kept, plan.excluded.length]].map(([label, count]) => (
          <div key={label} className="min-w-0"><dt className="text-caption text-muted">{label}</dt><dd className="text-heading font-semibold">{count}개</dd></div>
        ))}
      </dl>
      {plan.targets.length === 0 && <p role="alert">{none}</p>}
      {plan.excluded.length > 0 && (
        <details open>
          <summary className="min-h-11 cursor-pointer py-2.5 font-medium">{kept}</summary>
          <ul className={list}>
            {plan.excluded.map((x, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-4 border-b border-line py-2">
                <span>{dayName(x.date)}</span>
                <span className="min-w-0 text-muted [overflow-wrap:anywhere]">{reasons[x.reason]}{x.with && `: ${x.with}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {plan.targets.length > 0 && (
        <details open={action === 'add'}>
          <summary className="min-h-11 cursor-pointer py-2.5 font-medium">{title}</summary>
          <ul className={list}>
            {plan.targets.map((x) => <li key={x.from} className="border-b border-line py-2">{dayName(x.from)}{x.to !== x.from && ` → ${dayName(x.to)}`}</li>)}
          </ul>
        </details>
      )}
    </div>
  )
}

interface ReviewProps<T> {
  action: Action
  /** 반복으로 만든 일정을 바꿀 때 묶음. 새로 만들 때는 없다. */
  repeatId?: string | null
  plan: (source: RepeatSource, scope: BulkScope, allowOverlap: boolean) => RepeatPlan<T>
  save: (targets: T[]) => Promise<unknown>
  saving: boolean
  failed: boolean
  /** 이 일정만 바꾸거나 지운다. */
  onOne?: () => void
  /** 이 일정만 바꾸거나 지울 때 알릴 것 */
  oneNote?: string
  /** 겹치는 날도 넣을 수 있는 고정 일정 */
  canOverlap?: boolean
  onBack?: () => void
  onClose: () => void
}

/** 반복 일정을 저장하기 전에 범위를 고르고, 바뀌는 것과 바뀌지 않는 것을 확인한다. */
function Review<T>({ action, repeatId, plan, save, saving, failed, onOne, oneNote, canOverlap, onBack, onClose }: ReviewProps<T>) {
  const [scope, setScope] = useState<RepeatScope>(onOne ? 'one' : 'all')
  const [allowOverlap, setAllowOverlap] = useState(false)
  const source = useRepeatSource(repeatId)
  const ready = source.data && !source.isFetching ? source.data : undefined
  const plans = ready && { following: plan(ready, 'following', allowOverlap), all: plan(ready, 'all', allowOverlap) }
  const now = scope === 'one' ? null : plans?.[scope]
  const { verb, done } = words[action]
  const count = now?.targets.length ?? 0

  const submit = () => {
    if (scope === 'one') return onOne?.()
    if (!now) return
    // 실패하면 서버는 모두 되돌린다. 달라진 값을 다시 읽어 미리보기를 고친다.
    save(now.targets.map((x) => x.target)).then(() => { notify(`반복 일정 ${count}개를 ${done}`); onClose() }, () => void source.refetch())
  }

  let body: ReactNode = null
  if (now) body = <PlanSummary plan={now} action={action} />
  else if (scope === 'one') body = oneNote && <p>{oneNote}</p>
  else if (source.isError && !source.isFetching) body = (
    <div role="alert" className="space-y-3"><p>다른 일정을 확인하지 못했어요.</p><Button variant="outline" onClick={() => void source.refetch()}>다시 확인하기</Button></div>
  )
  else body = <p role="status" className="text-muted">다른 일정을 확인하고 있어요.</p>

  return (
    <div className="space-y-5">
      {onOne && (
        <fieldset disabled={saving}>
          <legend className="mb-3 font-medium">{action === 'delete' ? '어디까지 삭제할까요?' : '어디까지 바꿀까요?'}</legend>
          {scopes.map(({ value, label }, i) => (
            <label key={value} className="flex min-h-13 cursor-pointer items-center gap-3 border-b border-line first-of-type:border-t">
              <input type="radio" name="repeat-scope" autoFocus={i === 0} checked={scope === value} onChange={() => setScope(value)} className="size-5 shrink-0 accent-ink" />
              <span className={`min-w-0 flex-1 ${scope === value ? 'font-semibold' : ''}`}>{label}</span>
              <span className="text-caption text-muted">{value === 'one' ? '1개' : plans && `${plans[value].targets.length}개`}</span>
            </label>
          ))}
        </fieldset>
      )}
      {body}
      {canOverlap && now && (allowOverlap || now.excluded.some((x) => x.reason === 'overlap')) && (
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={allowOverlap} disabled={saving} onChange={(e) => setAllowOverlap(e.target.checked)} className="size-5 shrink-0 accent-ink" />
          <span>다른 일정과 겹치는 날도 {action === 'add' ? '추가하기' : '바꾸기'}</span>
        </label>
      )}
      {failed && <p role="alert" className="text-danger">저장하지 못해 아무것도 바꾸지 않았어요. 달라진 일정이 있는지 다시 확인해 주세요.</p>}
      <div className="flex gap-2 pt-2">
        <Button variant="outline" size="lg" autoFocus={!onOne} disabled={saving} onClick={onBack ?? onClose}>{onBack ? '돌아가기' : '그대로 두기'}</Button>
        <Button size="lg" className={`min-w-0 flex-1 !px-4 ${action === 'delete' ? '!bg-danger' : ''}`} disabled={saving || (scope !== 'one' && !count)} onClick={submit}>
          {scope === 'one' ? `이 일정만 ${verb}` : count ? `${count}개 ${verb}` : verb}
        </Button>
      </div>
    </div>
  )
}

interface ScopeProps { onOne: () => void; oneNote?: string; onBack?: () => void; onClose: () => void }

/** 반복 학습 일정의 수정과 삭제. change가 null이면 삭제다. */
export function TaskScope({ task, change, ...rest }: ScopeProps & { task: StudyTask; change: TaskChange | null }) {
  const bulk = useChangeRepeatedTasks()
  // 저장하는 동안 목록이 새로 바뀌어도 미리 본 기준을 지킨다.
  const [anchor] = useState(task)
  return <Review action={change ? 'change' : 'delete'} repeatId={anchor.repeatId} plan={(source, scope) => planTasks(source, anchor, scope, change)}
    save={(targets) => bulk.mutateAsync({ targets, change })} saving={bulk.isPending} failed={bulk.isError} {...rest} />
}
/** 반복 고정 일정의 수정과 삭제 */
export function EventScope({ event, change, ...rest }: ScopeProps & { event: FixedEvent; change: EventChange | null }) {
  const bulk = useChangeRepeatedEvents()
  const [anchor] = useState(event)
  return <Review action={change ? 'change' : 'delete'} repeatId={anchor.repeatId} canOverlap plan={(source, scope, allow) => planEvents(source, anchor, scope, change, allow)}
    save={(targets) => bulk.mutateAsync({ targets, change })} saving={bulk.isPending} failed={bulk.isError} {...rest} />
}

interface NewProps { dates: string[]; onBack: () => void; onClose: () => void }
export function NewTasksReview({ input, dates, ...rest }: NewProps & { input: NewTask }) {
  const create = useCreateRepeatedTasks()
  return <Review action="add" plan={(source) => planNewTasks(source, input, dates)}
    save={(targets) => create.mutateAsync({ input, dates: targets })} saving={create.isPending} failed={create.isError} {...rest} />
}
export function NewEventsReview({ input, dates, ...rest }: NewProps & { input: NewFixedEvent }) {
  const create = useCreateFixedEvents()
  return <Review action="add" canOverlap plan={(source, _scope, allow) => planNewEvents(source, input, dates, allow)}
    save={(targets) => create.mutateAsync({ input, dates: targets })} saving={create.isPending} failed={create.isError} {...rest} />
}
