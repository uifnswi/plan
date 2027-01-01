import { useState } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { Field, TextInput } from '@/components/Field'
import { Sheet } from '@/components/Sheet'
import { KINDS, RESULTS, estimateLevel, levelName, problemName, solvedByDate, solvedRecords, tierName, usesTier } from '@/data/coding'
import { useActiveProject, useAttempts, useCodingSettings, useDeleteProblem, useExternalSolves, useProblems, useProjectTasks, useSaveProblem, useSolvedAccount, useSubjects, useToday } from '@/data/hooks'
import type { BaekjoonProblem } from '@/data/types'
import { CodingSettingsSheet } from '@/features/coding/CodingSettingsSheet'
import { HiddenTypes } from '@/features/coding/HiddenTypes'
import { ProblemResultSheet } from '@/features/coding/ProblemResultSheet'
import { Recommend } from '@/features/coding/Recommend'
import { SolvedConnection } from '@/features/coding/SolvedConnection'
import { TypeRecords } from '@/features/coding/TypeRecords'
import { clockTime, duration, shortDate } from '@/lib/date'

type Open = { kind: 'edit'; problem?: BaekjoonProblem } | { kind: 'result'; number: number } | { kind: 'settings'; then?: 'recommend' } | { kind: 'recommend' }

/** 풀이 기록을 한 번에 보여 주는 수 */
const PAGE = 20

/** 코딩테스트 탭. 연결한 계정, 오늘의 추천 문제, 다음에 풀 문제, 전체 풀이 기록을 나눠 보여 준다. */
export function BaekjoonProblems({ connected = false }: { connected?: boolean }) {
  const project = useActiveProject()
  const today = useToday()
  const { subjects } = useSubjects()
  const tasks = useProjectTasks({ archived: true })
  const problemsQuery = useProblems()
  const attemptsQuery = useAttempts()
  const settingsQuery = useCodingSettings()
  const solved = useSolvedAccount().data ?? null
  const solves = useExternalSolves().data ?? []
  const save = useSaveProblem()
  const remove = useDeleteProblem()
  const [open, setOpen] = useState<Open | null>(null)
  const [shown, setShown] = useState(PAGE)
  const queries = [problemsQuery, attemptsQuery, settingsQuery]
  const problems = problemsQuery.data
  const attempts = attemptsQuery.data
  const settings = settingsQuery.data
  const close = () => setOpen(null)
  const goal = project.dailyProblemMinimum ?? 0
  const active = project.status === 'active' && subjects.length > 0
  const ready = problems && attempts && settings !== undefined
  // 추천한 문제의 유형은 풀기 전까지 숨긴다. 직접 적은 유형은 이미 아는 것이다.
  const hides = (p: BaekjoonProblem) => Boolean(p.kind && !p.solvedOn && !attempts?.some((a) => a.number === p.number))
  const taskOf = (p: BaekjoonProblem) => tasks.find((t) => t.id === p.taskId)
  const order = (p: BaekjoonProblem) => `${taskOf(p)?.date ?? '9999'}${taskOf(p)?.startTime ?? ''}`
  const byTime = (a: BaekjoonProblem, b: BaekjoonProblem) => order(a).localeCompare(order(b)) || a.number - b.number
  const isToday = (p: BaekjoonProblem) => Boolean(p.kind) && (taskOf(p)?.date ?? p.assignedFor) === today
  const forToday = problems?.filter(isToday).sort(byTime) ?? []
  const waiting = problems?.filter((p) => !p.solvedOn && !isToday(p)).sort(byTime) ?? []
  const records = solvedRecords(problems ?? [], solves)
  const todayCount = solvedByDate({ problems: problems ?? [], attempts, solves, startedOn: solved?.startedOn }, today, today).get(today)?.size ?? 0
  const undated = solves.filter((s) => !s.solvedOn).length
  /** solved.ac의 푼 문제 목록에는 있지만 날짜를 몰라 푼 날을 채우지 못한 문제 */
  const listed = new Set(solves.flatMap((s) => (!s.solvedOn && s.number !== null ? [s.number] : [])))
  const recording = open?.kind === 'result' ? problems?.find((p) => p.number === open.number) : undefined
  const editing = open?.kind === 'edit' ? open.problem : undefined
  const color = subjects.find((s) => s.id === settings?.subjectId)?.color
  const dated = (date: string) => `${date.slice(0, 4) === today.slice(0, 4) ? '' : `${date.slice(0, 4)}년 `}${shortDate(date)}`

  const row = (problem: BaekjoonProblem, history = false) => {
    const task = taskOf(problem)
    const last = attempts?.filter((a) => a.number === problem.number).at(-1)
    const studied = task ? task.studiedSeconds + task.loggedSeconds : 0
    const hidden = hides(problem)
    const name = problemName(problem)
    const action = history && !(task && !task.done) ? '풀이 기록' : problem.solvedOn && (!task || task.done) ? '풀이 완료' : '결과 적기'
    return (
      <li key={problem.number} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3">
        <div className="min-w-0 flex-1 basis-56">
          <a href={problem.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">{name} {problem.title}</a>
          <p className="text-caption text-muted">{problem.difficulty}{problem.kind && `, ${KINDS[problem.kind].name}`}{!hidden && ` · ${problem.category}`}</p>
          <p className="text-caption text-muted">{[
            problem.solvedOn && `${dated(problem.solvedOn)} 해결${problem.solvedSynced ? '(solved.ac)' : ''}`,
            !problem.solvedOn && listed.has(problem.number) && 'solved.ac에서 해결, 푼 날짜 모름',
            last && RESULTS[last.result].name, task && `${shortDate(task.date)} ${clockTime(task.startTime)} 일정`, studied >= 60 && `${duration(studied / 60)} 공부`,
            problem.solvedSynced && task && !task.done && '결과를 적으면 일정을 끝내요', task?.done && !last && '어떻게 풀었는지 적어 주세요',
          ].filter(Boolean).join(', ')}</p>
          {hidden && <HiddenTypes text={problem.category} label={`${name} 유형 보기`} />}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" aria-label={`${name} ${action}`} onClick={() => setOpen({ kind: 'result', number: problem.number })}>{action}</Button>
          <Button variant="quiet" aria-label={`${name} ${history ? '기록에서 수정' : '수정'}`} onClick={() => setOpen({ kind: 'edit', problem })}>수정</Button>
        </div>
      </li>
    )
  }

  return (
    <section className="mt-12 border-t border-ink pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-heading font-semibold">코딩테스트</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setOpen({ kind: 'edit' })}>문제 등록</Button>
          {active && <Button disabled={!ready} onClick={() => setOpen(settings ? { kind: 'recommend' } : { kind: 'settings', then: 'recommend' })}>문제 추천받기</Button>}
        </div>
      </div>
      <SolvedConnection connected={connected} />
      {ready && active && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="min-w-0 text-muted">{settings
            ? `${settings.language}, 직접 정한 실력 ${settings.currentLevel ? levelName(settings.currentLevel) : '잘 모르겠어요'}, 목표 ${levelName(settings.targetLevel)}. ${usesTier(settings, solved) ? `solved.ac 티어(${tierName(solved!.tier)})를 기준으로` : '직접 정한 실력을 기준으로'} 지금 ${levelName(Math.round(estimateLevel(settings, problems, attempts, solved)))} 안팎을 추천해요.`
            : '실력과 목표를 정하면 맞는 문제를 골라 일정에 넣어 드려요. 유형을 몰라도 괜찮아요.'}</p>
          <Button variant="quiet" className="-mx-3 !px-3" onClick={() => setOpen({ kind: 'settings' })}>{settings ? '학습 설정 바꾸기' : '학습 설정'}</Button>
        </div>
      )}
      {queries.some((q) => q.isPending) && !queries.some((q) => q.isError) && <p className="mt-4 text-muted">문제를 불러오는 중이에요.</p>}
      {queries.some((q) => q.isError) && <Button variant="outline" className="mt-4" onClick={() => queries.forEach((q) => { if (q.isError) void q.refetch() })}>문제 목록 다시 불러오기</Button>}
      {problems && <>
        <p className="mt-4 text-item font-semibold">오늘 {todayCount}문제 해결{goal > 0 && <span className="font-medium text-muted"> / 목표 {goal}문제</span>}</p>
        <section aria-labelledby="today-problems" className="mt-8">
          <h3 id="today-problems" className="border-b border-ink pb-3 text-item font-semibold">오늘의 추천 문제</h3>
          {forToday.length ? <ul>{forToday.map((p) => row(p))}</ul> : <p className="mt-3 text-muted">오늘 일정에 넣은 추천 문제가 없어요.</p>}
        </section>
        {waiting.length > 0 && (
          <section aria-labelledby="waiting-problems" className="mt-10">
            <h3 id="waiting-problems" className="border-b border-ink pb-3 text-item font-semibold">다음에 풀 문제</h3>
            <ul>{waiting.map((p) => row(p))}</ul>
          </section>
        )}
        <section aria-labelledby="solved-records" className="mt-10">
          <h3 id="solved-records" className="border-b border-ink pb-3 text-item font-semibold">전체 풀이 기록{records.length > 0 && ` ${records.length}문제`}</h3>
          {!records.length && <p className="mt-3 text-muted">{solved?.solvedCount
            ? `solved.ac에서 ${solved.solvedCount.toLocaleString('ko-KR')}문제를 풀었지만 아직 기록을 받지 못했어요. 위의 지금 동기화를 눌러 주세요.`
            : '아직 푼 문제가 없어요.'}</p>}
          {undated > 0 && <p className="mt-3 text-caption text-muted">{undated.toLocaleString('ko-KR')}문제는 solved.ac가 푼 날짜를 알려 주지 않아 날짜 없이 보여 드려요. 추천에서는 빼고, 날마다 센 목표에는 넣지 않아요.</p>}
          <ul>
            {records.slice(0, shown).map(({ key, solvedOn, problem, external }) => (problem ? row(problem, true) : external && (
              <li key={key} className="border-b border-line py-3">
                {external.link ?? !external.label
                  ? <a href={external.link ?? `https://www.acmicpc.net/problem/${external.number}`} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">{problemName(external)} {external.title}</a>
                  : <p className="font-semibold [overflow-wrap:anywhere]">{problemName(external)} {external.title}</p>}
                <p className="text-caption text-muted">{external.level ? levelName(Math.min(external.level, 30)) : '난이도 없음'}, {solvedOn ? `${dated(solvedOn)} 해결` : '푼 날짜 모름'}(solved.ac)</p>
              </li>
            )))}
          </ul>
          {records.length > shown && <Button variant="outline" className="mt-4" onClick={() => setShown(shown + PAGE)}>{Math.min(PAGE, records.length - shown)}문제 더 보기</Button>}
        </section>
        {attempts && <TypeRecords problems={problems} attempts={attempts} color={color} />}
      </>}
      <p className="mt-8 text-caption text-muted">난이도와 유형은 solved.ac의 데이터예요. 이 서비스는 solved.ac와 제휴하지 않았어요.</p>
      {open?.kind === 'settings' && <CodingSettingsSheet settings={settings ?? null} solved={solved} onClose={close} onSaved={() => { if (open.then) setOpen({ kind: 'recommend' }) }} />}
      {open?.kind === 'recommend' && ready && settings && <Recommend settings={settings} problems={problems} attempts={attempts} solved={solved} onSettings={() => setOpen({ kind: 'settings', then: 'recommend' })} onClose={close} />}
      {recording && <ProblemResultSheet problem={recording} task={taskOf(recording)} onClose={close} />}
      {open?.kind === 'edit' && <Sheet title={editing ? '문제 수정' : '백준 문제 등록'} onClose={close}>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const read = (key: string) => String(form.get(key) ?? '').trim()
          save.mutate({ number: editing?.number, data: {
            number: editing?.number ?? Number(form.get('number')),
            title: read('title'), difficulty: read('difficulty'), category: read('category'),
          } }, { onSuccess: close })
        }}>
          {editing?.label ? <p className="font-semibold">{editing.label}</p> : <Field label="백준 문제 번호"><TextInput name="number" type="number" min={1} max={999999999} required readOnly={Boolean(editing)} defaultValue={editing?.number} /></Field>}
          <Field label="제목"><TextInput name="title" required maxLength={300} defaultValue={editing?.title} /></Field>
          <Field label="난이도"><TextInput name="difficulty" required maxLength={60} placeholder="예: 실버 III" defaultValue={editing?.difficulty} /></Field>
          {editing && hides(editing)
            ? <div><input type="hidden" name="category" value={editing.category} /><HiddenTypes text={editing.category} label={`${problemName(editing)} 유형 보기`} /></div>
            : <Field label="유형"><TextInput name="category" required maxLength={120} placeholder="예: 그래프 탐색" defaultValue={editing?.category} /></Field>}
          <Button type="submit" className="w-full" disabled={save.isPending}>저장</Button>
        </form>
        {editing && <DeleteButton label="문제 삭제" warning={`이 문제와 풀이 기록을 삭제해요.${taskOf(editing) ? ' 연결된 일정은 남아요.' : ''}`} pending={remove.isPending}
          onDelete={() => remove.mutate(editing.number, { onSuccess: close })} />}
      </Sheet>}
    </section>
  )
}
