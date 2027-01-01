import { useState } from 'react'
import { Button } from '@/components/Button'
import { RESULTS, problemName } from '@/data/coding'
import { useAttempts, useProblems } from '@/data/hooks'
import type { StudyTask } from '@/data/types'
import { shortDate } from '@/lib/date'
import { ProblemResultSheet } from './ProblemResultSheet'

/** 일정에 연결된 코딩테스트 문제. 일정을 열었을 때만 읽는다. */
export function TaskProblem({ task }: { task: StudyTask }) {
  const { data: problems } = useProblems()
  const problem = problems?.find((p) => p.taskId === task.id)
  const { data: attempts } = useAttempts(Boolean(problem))
  const [recording, setRecording] = useState(false)
  if (!problem) return null
  const last = attempts?.filter((a) => a.number === problem.number).at(-1)
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-y border-line py-3">
      <div className="min-w-0 flex-1 basis-40">
        <a href={problem.url} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-4 [overflow-wrap:anywhere]">{problemName(problem)} 문제 열기</a>
        <p className="text-caption text-muted">{last ? RESULTS[last.result].name : problem.solvedSynced ? `solved.ac에서 ${shortDate(problem.solvedOn!)}에 풀었어요` : '아직 결과를 적지 않았어요'}</p>
      </div>
      <Button variant="outline" onClick={() => setRecording(true)}>결과 적기</Button>
      {recording && <ProblemResultSheet problem={problem} task={task} onClose={() => setRecording(false)} />}
    </div>
  )
}
