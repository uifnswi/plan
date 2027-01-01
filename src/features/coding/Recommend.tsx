import { RefreshCw, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field } from '@/components/Field'
import { Select } from '@/components/Select'
import { Sheet } from '@/components/Sheet'
import { TimePicker } from '@/components/TimePicker'
import { ANY_TYPE, KINDS, choosePicks, estimateLevel, findSlots, levelName, pickProblem, planProblems, problemName, tierName, typeNames, typeRecords, usesTier, weakTypes, type PlannedProblem, type ProblemChoice } from '@/data/coding'
import { useActiveProject, useAssignProblems, useFindLinks, useFindProblems, useKnownProblems, useRepeatSource, useToday } from '@/data/hooks'
import type { BaekjoonProblem, CodingSettings, ProblemAttempt, ProblemPool, ProblemSearch, SolvedAccount } from '@/data/types'
import { clockTime, dateParts, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'
import { HiddenTypes } from './HiddenTypes'
import { solvedReasons } from './solvedReasons'

const sameQuery = (a: ProblemPool, b: ProblemPool) => a.tag === b.tag && a.low === b.low && a.high === b.high && a.page === b.page
/** 한 번에 고르는 최대 문제 수 */
const LIMIT = 20

interface Props { settings: CodingSettings; problems: BaekjoonProblem[]; attempts: ProblemAttempt[]; solved: SolvedAccount | null; onSettings: () => void; onClose: () => void }

/** 문제를 추천받아 확인한 다음 일정에 넣는다. 등록하기 전에는 아무것도 저장하지 않는다. */
export function Recommend({ settings, problems, attempts, solved, onSettings, onClose }: Props) {
  const project = useActiveProject()
  const today = useToday()
  const source = useRepeatSource()
  const known = useKnownProblems()
  const find = useFindProblems()
  const links = useFindLinks()
  const assign = useAssignProblems()
  const goal = Math.max(project.dailyProblemMinimum ?? 0, 1)
  const [from, setFrom] = useState(today < project.startDate ? project.startDate : today)
  const [days, setDays] = useState('1')
  const [startTime, setStartTime] = useState(settings.startTime)
  const [choices, setChoices] = useState<ProblemChoice[] | null>(null)
  const [notes, setNotes] = useState<string[]>([])
  const [reason, setReason] = useState<ProblemSearch['reason']>(null)
  /** 찾으려던 문제 수. 0이면 넣을 자리가 없었던 것이다. */
  const [planned, setPlanned] = useState(0)
  const [busy, setBusy] = useState(false)
  const pools = useRef<ProblemPool[]>([])
  /** 이미 있거나, 이 창에서 보여 줬거나, 바꾼 문제 */
  const seen = useRef(new Set<number>())
  const subjectId = source.data?.subjects.find((s) => s.id === settings.subjectId && !s.archivedAt)?.id
  const level = Math.min(Math.round(estimateLevel(settings, problems, attempts, solved)), settings.targetLevel)
  const noWeak = settings.mode === 'weak' && !weakTypes(typeRecords(problems, attempts)).length
  const stale = pools.current.filter((p) => p.stale && p.problems.length)

  const load = async (plans: Pick<PlannedProblem, 'query'>[]) => {
    const unique = plans.map((p) => p.query).filter((q, i, all) => all.findIndex((x) => x.tag === q.tag && x.low === q.low && x.high === q.high && x.page === q.page) === i)
    const found = await find.mutateAsync(unique)
    pools.current = [...pools.current.filter((p) => !found.pools.some((x) => sameQuery(x, p))), ...found.pools]
    setReason(found.reason)
  }
  /** 백준이 아닌 문제는 원본 사이트의 주소를 찾은 것만 쓴다. */
  const withLinks = async (picks: ProblemChoice[]) => {
    const ids = picks.flatMap(({ problem }) => (problem.label && !problem.link && problem.solvedId ? [problem.solvedId] : []))
    if (!ids.length) return picks
    const found = new Map((await links.mutateAsync(ids)).map((l) => [l.solvedId, l]))
    return picks.flatMap((pick) => {
      if (!pick.problem.label || pick.problem.link) return [pick]
      const link = found.get(pick.problem.solvedId ?? 0)
      return link ? [{ ...pick, problem: { ...pick.problem, label: link.label, link: link.link } }] : []
    })
  }
  const nextPage = <T extends Pick<PlannedProblem, 'query'>>(plan: T): T => {
    const pages = pools.current.filter((p) => p.tag === plan.query.tag && p.low === plan.query.low && p.high === plan.query.high).map((p) => p.page)
    return { ...plan, query: { ...plan.query, page: Math.min(Math.max(1, ...pages) + 1, 10) } }
  }

  const recommend = async () => {
    setBusy(true)
    try {
      const [{ data }, numbers] = await Promise.all([source.refetch({ throwOnError: true }), known.mutateAsync()])
      if (!data || !subjectId) return
      const assigned = new Map<string, number>()
      const taskIds = new Set(problems.map((p) => p.taskId))
      for (const t of data.tasks) if (taskIds.has(t.id)) assigned.set(t.date, (assigned.get(t.date) ?? 0) + 1)
      const { slots, missing } = findSlots(data, { subjectId, from, days: Number(days), perDay: goal, startTime, minutes: settings.minutes, assigned })
      const plans = planProblems({ settings, problems, attempts, solved, slots: slots.slice(0, LIMIT) })
      pools.current = []
      seen.current = new Set(numbers)
      setReason(null)
      if (plans.length) await load(plans)
      let picks = choosePicks(plans, pools.current, seen.current)
      const short = plans.filter((plan) => !picks.some((p) => p.date === plan.date && p.startTime === plan.startTime))
      // 앞쪽 문제를 이미 다 풀었으면 다음 쪽에서 한 번 더 찾는다.
      if (short.length && !pools.current.some((p) => p.stale)) {
        await load(short.map(nextPage))
        picks = [...picks, ...choosePicks(short, pools.current, [...seen.current, ...picks.map((p) => p.problem.number)])]
      }
      // 그래도 모자라면 난이도만 맞는 문제에서 고른다. 유형을 직접 고른 사람에게는 다른 유형을 섞지 않는다.
      const left = plans.filter((plan) => !picks.some((p) => p.date === plan.date && p.startTime === plan.startTime))
      let widened = 0
      if (left.length && settings.mode !== 'pick' && !pools.current.some((p) => p.stale)) {
        await load(left.map(({ query }) => ({ query: { ...query, tag: ANY_TYPE, page: 1 } })))
        const more = choosePicks(left, pools.current, [...seen.current, ...picks.map((p) => p.problem.number)])
        widened = more.length
        picks = [...picks, ...more]
      }
      for (const p of picks) seen.current.add(p.problem.number)
      picks = await withLinks(picks)
      const lost = plans.length - picks.length
      setPlanned(plans.length)
      setNotes([
        !slots.length && !missing && '고른 기간에 새로 넣을 문제가 없어요. 이미 하루 목표만큼 배정했거나 쉬는 날이에요.',
        missing > 0 && `빈 시간이 모자라 ${missing}문제는 넣지 못했어요. 시작 시각이나 공부 가능 시간을 바꿔 주세요.`,
        slots.length > LIMIT && `한 번에 ${LIMIT}문제까지 골라요.`,
        widened > 0 && picks.length > 0 && '고른 유형의 새 문제가 모자라 난이도가 맞는 다른 유형도 넣었어요.',
        lost > 0 && picks.length > 0 && `조건에 맞는 새 문제를 ${lost}개 찾지 못했어요.`,
      ].filter((x): x is string => Boolean(x)))
      setChoices(picks.sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)))
    } catch (error) {
      notify(error instanceof Error && /요\.$/.test(error.message) ? error.message : '문제를 추천하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.')
    } finally { setBusy(false) }
  }
  const swap = async (choice: ProblemChoice) => {
    setBusy(true)
    try {
      let problem = pickProblem(choice, pools.current, seen.current)
      if (!problem) { await load([nextPage(choice)]); problem = pickProblem(choice, pools.current, seen.current) }
      if (!problem) return notify('바꿀 수 있는 다른 문제를 찾지 못했어요.')
      seen.current.add(problem.number)
      const [next] = await withLinks([{ ...choice, problem }])
      if (!next) return notify('고른 문제의 원본 주소를 찾지 못했어요. 한 번 더 바꿔 주세요.')
      setChoices((list) => list?.map((c) => (c === choice ? next : c)) ?? null)
    } catch { notify('다른 문제를 찾지 못했어요. 다시 시도해 주세요.') }
    finally { setBusy(false) }
  }
  /** 조회는 됐는데 고를 문제가 없는 까닭 */
  const emptyWhy = () => {
    const asked = pools.current.filter((p) => !p.stale)
    const received = asked.reduce((sum, p) => sum + (p.received ?? p.problems.length), 0)
    if (!received) return 'solved.ac에 이 난이도와 유형에 맞는 문제가 없었어요.'
    if (asked.some((p) => p.problems.length) || asked.every((p) => (p.solved ?? 0) >= (p.received ?? 0))) return `찾은 ${received}문제를 모두 이미 풀었거나 등록했어요.`
    return `찾은 ${received}문제 가운데 한국어 제목이 있고 아직 풀지 않은 문제가 없었어요.`
  }
  const register = () => assign.mutate(choices!.map(({ problem, kind, date, startTime: at }) => ({
    ...problem, kind, subjectId: subjectId!, date, startTime: at, plannedMinutes: settings.minutes,
    difficulty: levelName(problem.level), category: typeNames(problem.tags).slice(0, 120), scope: `${levelName(problem.level)}, ${settings.language}`,
  })), { onSuccess: () => { notify(`${choices!.length}문제를 일정에 넣었어요`); onClose() } })

  return (
    <Sheet title="문제 추천" onClose={onClose}>
      {!choices ? (
        <div className="space-y-6">
          <p>{levelName(level)} 안팎에서 하루 {goal}문제를 골라요.{usesTier(settings, solved) ? ` solved.ac 티어(${tierName(solved!.tier)})를 기준으로 해요.` : settings.currentLevel ? ` 직접 정한 실력(${levelName(settings.currentLevel)})을 기준으로 해요.` : ''}{noWeak && ' 아직 취약 유형을 알 만큼 기록이 없어 자동으로 골라요.'}</p>
          <Field label="시작하는 날"><DatePicker required min={today} period={project} value={from} onChange={setFrom} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="며칠 치"><Select value={days} onChange={setDays} options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: `${n}일` }))} /></Field>
            <Field label="시작 시각"><TimePicker required value={startTime} onChange={setStartTime} /></Field>
          </div>
          <p className="text-caption text-muted">쉬는 날은 건너뛰고, 다른 일정과 겹치지 않는 시간에 {settings.minutes}분씩 잡아요. 한 주를 기준으로 복습 20%, 적정 60%, 도전 20%에 맞춰요.</p>
          {source.data && !subjectId && <p role="alert" className="text-danger">일정을 넣을 과목이 없거나 보관됐어요. 학습 설정에서 과목을 골라 주세요.</p>}
          {source.isError && <p role="alert">일정을 확인하지 못했어요. <button type="button" className="underline underline-offset-4" onClick={() => void source.refetch()}>다시 확인하기</button></p>}
          <div className="flex flex-wrap gap-2">
            <Button size="lg" className="grow" disabled={busy || !subjectId} onClick={() => void recommend()}>{busy ? '고르는 중이에요' : '추천받기'}</Button>
            <Button size="lg" variant="outline" onClick={onSettings}>학습 설정</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {(reason || stale.length > 0) && (
            <p role="status" className="bg-butter px-4 py-3">
              {reason && solvedReasons[reason]}{stale.length > 0 && ` 저장해 둔 문제에서 골랐어요. 가장 오래된 것은 ${shortDate(new Intl.DateTimeFormat('sv-SE').format(new Date(stale.map((p) => p.savedAt!).sort()[0]!)))}에 저장했어요.`}
              {reason && !choices.length && !stale.length && ' 저장해 둔 문제도 없어서 추천하지 못했어요. 문제 번호를 알면 직접 등록할 수 있어요.'}
            </p>
          )}
          {!choices.length && planned > 0 && (
            <div>
              <p className="text-item font-semibold">추천할 문제를 찾지 못했어요</p>
              {!reason && !stale.length && <p className="mt-2">{emptyWhy()} {settings.mode === 'pick' ? '공부할 유형을 더 고르거나 목표 난이도를 올려 보세요.' : '현재 실력이나 목표 난이도를 올려 보세요.'}</p>}
              {!reason && stale.length > 0 && <p className="mt-2">저장해 둔 문제는 모두 이미 풀었거나 등록했어요.</p>}
            </div>
          )}
          {notes.map((note) => <p key={note}>{note}</p>)}
          {choices.length > 0 && <ol className="border-t border-ink">
            {choices.map((choice) => {
              const { problem, kind, date } = choice
              return (
                <li key={`${date}${choice.startTime}`} className="border-b border-line py-4">
                  <p className="text-caption text-muted">{shortDate(date)} {dateParts(date).weekday} {clockTime(choice.startTime)}</p>
                  <a href={problem.link ?? `https://www.acmicpc.net/problem/${problem.number}`} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">{problemName(problem)} {problem.title}</a>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
                    <div className="min-w-0 text-caption"><p>{levelName(problem.level)}, {KINDS[kind].name}</p><HiddenTypes key={problem.number} text={typeNames(problem.tags)} label={`${problemName(problem)} 유형 보기`} /></div>
                    <div className="flex">
                      <Button variant="quiet" className="!px-3" aria-label={`${problemName(problem)} 다른 문제로 바꾸기`} disabled={busy || assign.isPending} onClick={() => void swap(choice)}><RefreshCw size={18} />바꾸기</Button>
                      <Button variant="quiet" size="icon" aria-label={`${problemName(problem)} 빼기`} disabled={busy || assign.isPending} onClick={() => setChoices(choices.filter((c) => c !== choice))}><X size={19} /></Button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>}
          <div className="flex flex-wrap gap-2">
            {choices.length > 0 && <Button size="lg" className="grow" disabled={busy || assign.isPending} onClick={register}>{choices.length}문제 일정에 넣기</Button>}
            {!choices.length && planned > 0 && (reason && reason !== 'key_required'
              ? <Button size="lg" disabled={busy} onClick={() => void recommend()}>{busy ? '고르는 중이에요' : '다시 시도하기'}</Button>
              : <Button size="lg" onClick={onSettings}>학습 설정 바꾸기</Button>)}
            <Button size="lg" variant="outline" disabled={busy || assign.isPending} onClick={() => setChoices(null)}>{choices.length || !planned ? '다시 고르기' : '날짜 다시 고르기'}</Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
