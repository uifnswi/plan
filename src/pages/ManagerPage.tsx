import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { TextArea } from '@/components/Field'
import { useActiveProject, useAiConnection, useExampleRequests, useFixedEvents, useMaterials, usePlanHistory, useProjectTasks, useRequestProposal, useSettings, useSubjects } from '@/data/hooks'
import type { PlanProposal } from '@/data/types'
import { restoreReplan } from '@/data/supabaseRepository'
import { AiPlanMaker } from '@/features/manager/AiPlanMaker'
import { ProposalReview } from '@/features/manager/ProposalReview'
import { PlanImport } from '@/features/manager/PlanImport'
import { shortDate, weekdayName } from '@/lib/date'
import { notify } from '@/lib/notify'

const fullPlanRequest = '지금 목표와 자료로 전체 학습 계획을 새로 만들어 줘'
const supportsImport = import.meta.env.VITE_DATA_SOURCE === 'supabase'

function ProjectPlanImport(props: Pick<Parameters<typeof PlanImport>[0], 'project' | 'subjects' | 'materials' | 'settings'>) {
  // 서버는 보관한 과목에서 이미 끝낸 일정도 쓴 시간으로 센다.
  const existing = useProjectTasks({ archived: true }).filter((t) => t.done || props.subjects.some((s) => s.id === t.subjectId))
  const events = useFixedEvents(props.project.startDate, props.project.endDate)
  return <PlanImport key={props.project.id} {...props} existing={existing} events={events} />
}

export function ManagerPage() {
  const connected = useAiConnection().status === 'connected'
  const { subjects } = useSubjects()
  const project = useActiveProject()
  const materials = useMaterials().filter((m) => subjects.some((s) => s.id === m.subjectId))
  const open = project.status === 'active'
  const settings = useSettings()
  const examples = useExampleRequests()
  const history = usePlanHistory()
  const ask = useRequestProposal()
  const client = useQueryClient()
  const restore = useMutation({
    mutationFn: restoreReplan,
    onSuccess: async () => {
      await Promise.all(['tasks', 'report', 'plan-history'].map((key) => client.invalidateQueries({ queryKey: [key] })))
      notify('이전 날짜로 복구하고 일정을 잠갔어요.')
    },
    onError: () => notify('재조정 후 일정이 변경되어 복구하지 못했어요.'),
  })
  const [text, setText] = useState('')
  const [proposal, setProposal] = useState<PlanProposal | null>(null)
  const submit = (request: string) => ask.mutate(request, { onSuccess: setProposal })
  const undated = subjects.filter((s) => !s.examDate).length

  return (
    <div className="grid gap-16 pt-2 md:pt-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-20">
      <div>
        <h1 className="text-title font-semibold">무엇을 바꿀까요?</h1>
        {open && <AiPlanMaker key={project.id} project={project} subjects={subjects} />}
        {connected ? (
          <form className="mt-8" onSubmit={(e) => { e.preventDefault(); submit(text.trim()) }}>
            <TextArea value={text} onChange={(e) => setText(e.target.value)} aria-label="AI 매니저에게 요청" placeholder="예: 다음 주 수요일은 쉬고 싶어" />
            <Button type="submit" className="mt-3" disabled={!text.trim() || ask.isPending}>{ask.isPending ? '수정안 만드는 중' : '수정안 받기'}</Button>
          </form>
        ) : (
          <div className="mt-8 border-y border-ink py-5">
            <p className="text-item font-semibold">ChatGPT가 연결되지 않았어요</p>
            <p className="mt-1 text-muted">{supportsImport ? '프롬프트를 복사해 ChatGPT에서 계획을 만든 뒤 JSON을 가져올 수 있어요.' : '직접 적어서 요청하는 기능은 연결 기능이 준비되면 쓸 수 있어요. 지금은 예시로 흐름을 볼 수 있어요.'}</p>
          </div>
        )}
        {!proposal && open && examples.length > 0 && subjects.length > 0 && (
          <div className="mt-8">
            <h2 className="font-semibold">예시로 살펴보기</h2>
            <ul className="mt-3 flex flex-col items-start gap-2">
              {examples.map((x) => <li key={x}><Button variant="outline" disabled={ask.isPending} onClick={() => submit(x)} className="!h-auto min-h-12 py-2.5 text-left">“{x}”</Button></li>)}
            </ul>
          </div>
        )}
        {proposal && <ProposalReview key={proposal.id} proposal={proposal} onClose={() => setProposal(null)} />}
      </div>

      <div className="space-y-14">
        <section aria-labelledby="full-plan">
          <h2 id="full-plan" className="border-b border-ink pb-3 text-heading font-semibold">계획에 쓰는 내용</h2>
          <p className="mt-4 text-muted">AI와 ChatGPT 모두 아래 내용을 바탕으로 {shortDate(project.endDate)}까지의 하루 계획을 만들어요.</p>
          <dl className="mt-3">
            {[
              { label: '과목', value: `${subjects.length}개`, to: routes.goals.path },
              { label: '시험일', value: !subjects.length ? '과목을 먼저 추가' : undated ? `${undated}과목은 아직 없음` : '모두 정함', to: routes.goals.path },
              { label: '자료', value: `${materials.length}개`, to: routes.library.path },
              { label: '매주 쉬는 요일', value: settings.restWeekdays.length ? [1, 2, 3, 4, 5, 6, 0].filter((d) => settings.restWeekdays.includes(d)).map((d) => `${weekdayName(d)}요일`).join(', ') : '없음', to: routes.settings.path },
            ].map((r) => (
              <div key={r.label} className="flex justify-between gap-4 border-b border-line py-3">
                <dt>{r.label}</dt><dd className="text-right font-medium"><Link to={r.to} className="underline underline-offset-4">{r.value}</Link></dd>
              </div>
            ))}
          </dl>
          {!open ? <p className="mt-5">보관한 프로젝트에는 새 계획을 넣을 수 없어요. 다시 활성화하면 쓸 수 있어요.</p> : supportsImport
            ? <><h3 className="mt-10 text-item font-semibold">ChatGPT에서 만들어 가져오기</h3><ProjectPlanImport project={project} subjects={subjects} materials={materials} settings={settings} /></>
            : <Button className="mt-5" disabled={!connected || ask.isPending} onClick={() => submit(fullPlanRequest)}>전체 계획 만들기</Button>}
        </section>
        <section aria-labelledby="history">
          <h2 id="history" className="border-b border-ink pb-3 text-heading font-semibold">바꾼 기록</h2>
          {history.length === 0 ? <p className="mt-4 text-muted">수정안을 승인하거나 취소하면 여기에 남아요.</p> : (
            <ul>
              {history.map((h) => (
                <li key={h.id} className="border-b border-line py-4">
                  <p className="font-medium">“{h.request}”</p>
                  <p className="text-caption text-muted">{shortDate(h.date)}, {h.result === 'approved' ? `일정 ${h.changeCount}개 변경` : '취소함'}{h.source === 'example' && ', 예시'}</p>
                  {h.canRestore && <Button variant="outline" className="mt-2" disabled={restore.isPending} onClick={() => restore.mutate(h.id)}>이전 날짜로 복구하고 잠그기</Button>}
                </li>
              ))}
            </ul>
          )}
          {history.some((h) => h.result === 'approved') && <ButtonLink to={routes.calendar.path} variant="outline" className="mt-5">캘린더에서 보기</ButtonLink>}
        </section>
      </div>
    </div>
  )
}
