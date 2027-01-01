import { RESULTS, codingReport } from '@/data/coding'
import { useActiveProject, useAttempts, useCodingSettings, useExternalSolves, useProblems, useSettings, useSolvedAccount, useSubjects } from '@/data/hooks'
import type { Report } from '@/data/types'
import { shortDate, weekdayOf } from '@/lib/date'
import { TypeList } from './TypeRecords'

/** 리포트의 코딩테스트. 읽는 동안이나 푼 기록이 없으면 보이지 않는다. 공부 시간은 과목별 시간에 이미 들어 있다. */
export function CodingReport({ report }: { report: Report }) {
  const project = useActiveProject()
  const settings = useSettings()
  const { subjects, archived } = useSubjects()
  const { data: problems } = useProblems()
  const { data: attempts } = useAttempts()
  const { data: coding } = useCodingSettings()
  const { data: solves = [] } = useExternalSolves()
  const startedOn = useSolvedAccount().data?.startedOn
  if (!problems || !attempts || (!attempts.length && !solves.length && !problems.some((p) => p.solvedOn))) return null
  const goal = project.dailyProblemMinimum ?? 0
  const isRest = (date: string) => settings.restDates.includes(date) || settings.restWeekdays.includes(weekdayOf(date))
  const { solved, results, types, days, met } = codingReport({ problems, attempts, solves, startedOn, goal, from: report.from, to: report.until, isRest })
  const color = [...subjects, ...archived].find((s) => s.id === coding?.subjectId)?.color
  return (
    <section aria-labelledby="coding" className="mt-20">
      <h2 id="coding" className="border-b border-ink pb-4 text-heading font-semibold">코딩테스트 {solved}문제</h2>
      <div className="mt-5 grid gap-x-20 gap-y-8 lg:grid-cols-2">
        <div>
          <p>{goal ? `하루 ${goal}문제 목표를 ${days}일 중 ${met}일 채웠어요.` : '하루 목표 문제 수를 정하면 채운 날을 세요.'}</p>
          {goal > 0 && <p className="text-caption text-muted">쉬는 날에 풀지 않았으면 세지 않아요. 예전 목표는 저장하지 않아 지금 목표와 비교해요.</p>}
          {startedOn && report.from < startedOn && <p className="text-caption text-muted">solved.ac를 처음 연결한 {shortDate(startedOn)}보다 먼저 밖에서 푼 문제는 지난 기록이 바뀌지 않게 세지 않아요.</p>}
          <dl className="mt-5 grid grid-cols-2 gap-x-6">
            {results.map(({ result, count }) => <div key={result} className="flex justify-between gap-3 border-b border-line py-2.5"><dt>{RESULTS[result].name}</dt><dd className="font-semibold">{count}번</dd></div>)}
          </dl>
        </div>
        {types.length > 0 && <div><h3 className="border-b border-ink pb-3 text-item font-semibold">유형별 성공률</h3><TypeList records={types} color={color} /></div>}
      </div>
    </section>
  )
}
