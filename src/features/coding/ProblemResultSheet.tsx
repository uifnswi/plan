import { useState } from 'react'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { Sheet } from '@/components/Sheet'
import { RESULTS, problemName } from '@/data/coding'
import { useActiveProject, useAttempts, useRecordProblem, useRemoveAttempt, useSaveProblem, useToday } from '@/data/hooks'
import type { BaekjoonProblem, ProblemResult, StudyTask } from '@/data/types'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { duration, shortDate } from '@/lib/date'
import { notify } from '@/lib/notify'

/** 풀이 결과를 적는다. 연결된 일정이 남아 있으면 함께 끝낸다. */
export function ProblemResultSheet({ problem, task, onClose }: { problem: BaekjoonProblem; task?: StudyTask; onClose: () => void }) {
  const today = useToday()
  const project = useActiveProject()
  const timer = useTimer()
  const { data: attempts } = useAttempts()
  const record = useRecordProblem()
  const remove = useRemoveAttempt()
  const save = useSaveProblem()
  const [result, setResult] = useState<ProblemResult | null>(null)
  const [triedOn, setTriedOn] = useState(task?.doneOn ?? (problem.solvedSynced ? problem.solvedOn! : today))
  const open = task && !task.done ? task : undefined
  const studied = useStudiedSeconds(open ?? null)
  const own = (attempts ?? []).filter((a) => a.number === problem.number).sort((a, b) => b.triedOn.localeCompare(a.triedOn) || b.createdAt.localeCompare(a.createdAt))

  return (
    <Sheet title="풀이 결과" onClose={onClose}>
      <form className="space-y-6" onSubmit={(event) => {
        event.preventDefault()
        if (!result) return
        const minutes = open ? Number(new FormData(event.currentTarget).get('minutes')) : 0
        // 계정 모드에서는 서버가 재던 시간을 남기고, 예시 모드에서는 먼저 멈춰야 시간이 남는다.
        if (open && import.meta.env.VITE_DATA_SOURCE !== 'supabase' && timer.hasRunningSession && timer.task?.id === open.id) timer.pause()
        record.mutate({ number: problem.number, result, triedOn, loggedSeconds: minutes * 60 }, { onSuccess: () => { notify(open ? '결과를 적고 일정을 끝냈어요' : '결과를 적었어요'); onClose() } })
      }}>
        <div className="border-y border-line py-4">
          <a href={problem.url} target="_blank" rel="noreferrer" className="text-item font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">{problemName(problem)} {problem.title}</a>
          <p className="text-muted">{problem.difficulty}</p>
        </div>
        <fieldset>
          <legend className="border-b border-ink pb-2 font-medium">어떻게 풀었어요?</legend>
          {(Object.keys(RESULTS) as ProblemResult[]).map((value) => (
            <label key={value} className="flex cursor-pointer items-start gap-3 border-b border-line py-3">
              <input type="radio" name="result" required checked={result === value} onChange={() => setResult(value)} className="mt-0.5 size-5 shrink-0 accent-ink" />
              <span className="min-w-0"><span className="block font-semibold">{RESULTS[value].name}</span><span className="text-caption text-muted">{RESULTS[value].about}</span></span>
            </label>
          ))}
        </fieldset>
        <Field label="푼 날"><DatePicker required max={today} period={project} value={triedOn} onChange={setTriedOn} /></Field>
        {open && (
          <Field label={studied >= 60 ? '더 공부한 시간(분)' : '공부한 시간(분)'} hint={studied >= 60 ? `타이머로 잰 ${duration(studied / 60)}에 더해져요.` : '연결된 일정도 함께 끝내요.'}>
            <TextInput name="minutes" type="number" inputMode="numeric" min={0} max={600} required defaultValue={studied >= 60 ? 0 : open.plannedMinutes} />
          </Field>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={!result || record.isPending}>{open ? '적고 일정 끝내기' : '결과 적기'}</Button>
      </form>
      {own.length > 0 && (
        <section className="mt-10">
          <h3 className="border-b border-ink pb-2 font-medium">지난 기록</h3>
          <ul>
            {own.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 border-b border-line py-1.5">
                <span>{shortDate(a.triedOn)}, {RESULTS[a.result].name}</span>
                <Button variant="quiet" className="-mr-3 !px-3" aria-label={`${shortDate(a.triedOn)} ${RESULTS[a.result].name} 기록 지우기`} disabled={remove.isPending} onClick={() => remove.mutate(a.id)}>지우기</Button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-caption text-muted">기록을 지워도 끝낸 일정과 공부한 시간은 그대로예요.</p>
        </section>
      )}
      {attempts && !own.length && problem.solvedOn && (
        <div className="mt-8 flex items-center justify-between gap-3 border-y border-line py-3">
          <p>{shortDate(problem.solvedOn)}에 {problem.solvedSynced ? '풀었어요. solved.ac에서 불러온 날짜예요.' : '풀었다고 표시했어요.'}</p>
          {!problem.solvedSynced && <Button variant="quiet" className="-mr-3 !px-3" disabled={save.isPending} onClick={() => save.mutate({ number: problem.number, data: { solvedOn: null } }, { onSuccess: onClose })}>완료 취소</Button>}
        </div>
      )}
    </Sheet>
  )
}
