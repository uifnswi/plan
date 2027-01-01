import { useState } from 'react'
import { Button } from '@/components/Button'
import { DeleteButton } from '@/components/DeleteButton'
import { Field, TextInput } from '@/components/Field'
import { Sheet } from '@/components/Sheet'
import { KINDS, RESULTS, estimateLevel, levelName } from '@/data/coding'
import { useActiveProject, useAttempts, useCodingSettings, useDeleteProblem, useProblems, useProjectTasks, useSaveProblem, useSubjects, useToday } from '@/data/hooks'
import type { BaekjoonProblem } from '@/data/types'
import { CodingSettingsSheet } from '@/features/coding/CodingSettingsSheet'
import { HiddenTypes } from '@/features/coding/HiddenTypes'
import { ProblemResultSheet } from '@/features/coding/ProblemResultSheet'
import { Recommend } from '@/features/coding/Recommend'
import { TypeRecords } from '@/features/coding/TypeRecords'
import { clockTime, duration, shortDate } from '@/lib/date'

type Open = { kind: 'edit'; problem?: BaekjoonProblem } | { kind: 'result'; number: number } | { kind: 'settings'; then?: 'recommend' } | { kind: 'recommend' }

export function BaekjoonProblems() {
  const project = useActiveProject()
  const today = useToday()
  const { subjects } = useSubjects()
  const tasks = useProjectTasks({ archived: true })
  const problemsQuery = useProblems()
  const attemptsQuery = useAttempts()
  const settingsQuery = useCodingSettings()
  const save = useSaveProblem()
  const remove = useDeleteProblem()
  const [open, setOpen] = useState<Open | null>(null)
  const [unsolvedOnly, setUnsolvedOnly] = useState(false)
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
  // 아직 풀지 않은 문제를 일정 순서로 먼저 보여 준다.
  const order = (p: BaekjoonProblem) => (p.solvedOn ? `2${99999999 - Number(p.solvedOn.replaceAll('-', ''))}` : `1${taskOf(p)?.date ?? '9999'}${taskOf(p)?.startTime ?? ''}`)
  const shown = problems?.filter((p) => !unsolvedOnly || !p.solvedOn).sort((a, b) => order(a).localeCompare(order(b)) || a.number - b.number)
  const recording = open?.kind === 'result' ? problems?.find((p) => p.number === open.number) : undefined
  const editing = open?.kind === 'edit' ? open.problem : undefined
  const color = subjects.find((s) => s.id === settings?.subjectId)?.color

  return (
    <section className="mt-12 border-t border-ink pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-heading font-semibold">백준 문제</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setOpen({ kind: 'edit' })}>문제 등록</Button>
          {active && <Button disabled={!ready} onClick={() => setOpen(settings ? { kind: 'recommend' } : { kind: 'settings', then: 'recommend' })}>문제 추천받기</Button>}
        </div>
      </div>
      {ready && active && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <p className="min-w-0 text-muted">{settings
            ? `${settings.language}, 지금 ${levelName(Math.round(estimateLevel(settings, problems, attempts)))} 정도에서 목표 ${levelName(settings.targetLevel)}까지`
            : '실력과 목표를 정하면 맞는 문제를 골라 일정에 넣어 드려요. 유형을 몰라도 괜찮아요.'}</p>
          <Button variant="quiet" className="-mx-3 !px-3" onClick={() => setOpen({ kind: 'settings' })}>{settings ? '학습 설정 바꾸기' : '학습 설정'}</Button>
        </div>
      )}
      {queries.some((q) => q.isPending) && !queries.some((q) => q.isError) && <p className="mt-4 text-muted">문제를 불러오는 중이에요.</p>}
      {queries.some((q) => q.isError) && <Button variant="outline" className="mt-4" onClick={() => queries.forEach((q) => { if (q.isError) void q.refetch() })}>문제 목록 다시 불러오기</Button>}
      {problems && shown && <>
        <p className="mt-4 text-muted">오늘 {problems.filter((p) => p.solvedOn === today).length}문제{goal > 0 && ` / 목표 ${goal}문제`} · 전체 {problems.filter((p) => p.solvedOn).length}/{problems.length}문제 완료</p>
        <label className="mt-3 flex w-fit items-center gap-2"><input type="checkbox" checked={unsolvedOnly} onChange={(event) => setUnsolvedOnly(event.target.checked)} />미풀이만 보기</label>
        {!problems.length && <p className="mt-3 text-muted">등록한 문제가 없어요.</p>}
        <ul className="mt-3">
          {shown.map((problem) => {
            const task = taskOf(problem)
            const last = attempts?.filter((a) => a.number === problem.number).at(-1)
            const studied = task ? task.studiedSeconds + task.loggedSeconds : 0
            const hidden = hides(problem)
            return (
              <li key={problem.number} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3">
                <div className="min-w-0 flex-1 basis-56">
                  <a href={problem.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">{problem.number}번 {problem.title}</a>
                  <p className="text-caption text-muted">{problem.difficulty}{problem.kind && `, ${KINDS[problem.kind].name}`}{!hidden && ` · ${problem.category}`}</p>
                  {(task || last) && <p className="text-caption text-muted">{[
                    last && RESULTS[last.result].name, task && `${shortDate(task.date)} ${clockTime(task.startTime)} 일정`, studied >= 60 && `${duration(studied / 60)} 공부`,
                    task?.done && !last && !problem.solvedOn && '결과를 적어 주세요',
                  ].filter(Boolean).join(', ')}</p>}
                  {hidden && <HiddenTypes text={problem.category} label={`${problem.number}번 유형 보기`} />}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" aria-label={`${problem.number}번 ${problem.solvedOn ? '풀이 완료' : '결과 적기'}`} onClick={() => setOpen({ kind: 'result', number: problem.number })}>{problem.solvedOn ? '풀이 완료' : '결과 적기'}</Button>
                  <Button variant="quiet" aria-label={`${problem.number}번 수정`} onClick={() => setOpen({ kind: 'edit', problem })}>수정</Button>
                </div>
              </li>
            )
          })}
        </ul>
        {attempts && <TypeRecords problems={problems} attempts={attempts} color={color} />}
      </>}
      {open?.kind === 'settings' && <CodingSettingsSheet settings={settings ?? null} onClose={close} onSaved={() => { if (open.then) setOpen({ kind: 'recommend' }) }} />}
      {open?.kind === 'recommend' && ready && settings && <Recommend settings={settings} problems={problems} attempts={attempts} onSettings={() => setOpen({ kind: 'settings', then: 'recommend' })} onClose={close} />}
      {recording && <ProblemResultSheet problem={recording} task={taskOf(recording)} onClose={close} />}
      {open?.kind === 'edit' && <Sheet title={editing ? '백준 문제 수정' : '백준 문제 등록'} onClose={close}>
        <form className="space-y-4" onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          const read = (key: string) => String(form.get(key) ?? '').trim()
          save.mutate({ number: editing?.number, data: {
            number: editing?.number ?? Number(form.get('number')),
            title: read('title'), difficulty: read('difficulty'), category: read('category'),
          } }, { onSuccess: close })
        }}>
          <Field label="문제 번호"><TextInput name="number" type="number" min={1} max={999999999} required readOnly={Boolean(editing)} defaultValue={editing?.number} /></Field>
          <Field label="제목"><TextInput name="title" required maxLength={300} defaultValue={editing?.title} /></Field>
          <Field label="난이도"><TextInput name="difficulty" required maxLength={60} placeholder="예: 실버 III" defaultValue={editing?.difficulty} /></Field>
          {editing && hides(editing)
            ? <div><input type="hidden" name="category" value={editing.category} /><HiddenTypes text={editing.category} label={`${editing.number}번 유형 보기`} /></div>
            : <Field label="유형"><TextInput name="category" required maxLength={120} placeholder="예: 그래프 탐색" defaultValue={editing?.category} /></Field>}
          <Button type="submit" className="w-full" disabled={save.isPending}>저장</Button>
        </form>
        {editing && <DeleteButton label="문제 삭제" warning={`이 문제와 풀이 기록을 삭제해요.${taskOf(editing) ? ' 연결된 일정은 남아요.' : ''}`} pending={remove.isPending}
          onDelete={() => remove.mutate(editing.number, { onSuccess: close })} />}
      </Sheet>}
    </section>
  )
}
