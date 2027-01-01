import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { TextArea } from '@/components/Field'
import { FilterTabs } from '@/components/FilterTabs'
import { useActiveProject, useAiConnection, useExampleRequests, useFixedEvents, useMaterials, usePlanChange, usePlanHistory, useProjectTasks, useRequestProposal, useSettings, useSubjects } from '@/data/hooks'
import type { PlanProposal } from '@/data/types'
import { restoreReplan } from '@/data/supabaseRepository'
import { aiReasons } from '@/features/manager/aiReasons'
import { AiPlanMaker } from '@/features/manager/AiPlanMaker'
import { undoFailure } from '@/features/manager/ChangeReview'
import { ChatPanel } from '@/features/manager/ChatPanel'
import { ProposalReview } from '@/features/manager/ProposalReview'
import { PlanImport } from '@/features/manager/PlanImport'
import { shortDate, weekdayName } from '@/lib/date'
import { notify } from '@/lib/notify'

const fullPlanRequest = '지금 목표와 자료로 전체 학습 계획을 새로 만들어 줘'
/** 접어 둔 기록에서 먼저 보여 주는 수 */
const RECENT = 5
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
  const [view, setView] = useState<'chat' | 'plan'>('chat')
  const [all, setAll] = useState(false)
  const undo = usePlanChange()
  const undated = subjects.filter((s) => !s.examDate).length

  const unused = (
    <p className="text-muted">{supportsImport ? 'ChatGPT와 직접 연결하는 기능은 아직 승인 전이에요. 프롬프트를 복사해 ChatGPT에서 계획을 만든 뒤 JSON을 가져올 수 있어요.' : 'ChatGPT가 연결되지 않았어요. 지금은 예시로 흐름을 볼 수 있어요.'}</p>
  )

  return (
    <div className="grid gap-16 pt-2 md:pt-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:gap-20">
      <div className="min-w-0">
        <h1 className="text-title font-semibold">무엇을 바꿀까요?</h1>
        {!open ? <p className="mt-6">보관한 프로젝트의 일정은 바꿀 수 없어요. 다시 활성화하면 쓸 수 있어요.</p> : (
          <>
            <div className="mt-6"><FilterTabs label="할 일" value={view} onChange={setView} options={[{ value: 'chat', label: '대화로 바꾸기' }, { value: 'plan', label: '전체 계획 만들기' }]} /></div>
            {view === 'chat' ? <ChatPanel key={project.id} project={project} subjects={subjects} onFullPlan={() => setView('plan')} /> : <AiPlanMaker key={project.id} project={project} subjects={subjects} />}
          </>
        )}
        {connected && open && (
          <form className="mt-12" onSubmit={(e) => { e.preventDefault(); submit(text.trim()) }}>
            <TextArea value={text} onChange={(e) => setText(e.target.value)} aria-label="ChatGPT에게 요청" placeholder="예: 다음 주 수요일은 쉬고 싶어" />
            <Button type="submit" className="mt-3" disabled={!text.trim() || ask.isPending}>{ask.isPending ? '수정안 만드는 중' : 'ChatGPT에서 수정안 받기'}</Button>
          </form>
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

      <div className="min-w-0 space-y-14">
        <section aria-labelledby="history">
          <h2 id="history" className="border-b border-ink pb-3 text-heading font-semibold">바꾼 기록</h2>
          {history.length === 0 ? <p className="mt-4 text-muted">승인해서 바꾼 일정이 여기에 남아요.</p> : (
            <ul>
              {(all ? history : history.slice(0, RECENT)).map((h) => (
                <li key={h.id} className="border-b border-line py-4">
                  <p className="font-medium break-words">{h.request}</p>
                  <p className="text-caption text-muted">{shortDate(h.date)}, {h.result === 'approved' ? h.changeCount ? `일정 ${h.changeCount}개 변경` : '설정 변경' : '취소함'}{h.source === 'example' && ', 예시'}</p>
                  {h.canRestore && <Button variant="outline" className="mt-2" disabled={restore.isPending} onClick={() => restore.mutate(h.id)}>이전 날짜로 복구하고 잠그기</Button>}
                  {h.canUndo && <Button variant="outline" className="mt-2" disabled={undo.isPending} onClick={() => undo.mutate({ do: 'undo', id: h.id }, {
                    onSuccess: ({ reason }) => notify(!reason ? '바꾸기 전으로 되돌렸어요.' : reason === 'changed' ? undoFailure : aiReasons[reason]), onError: () => notify(aiReasons.unavailable),
                  })}>되돌리기</Button>}
                </li>
              ))}
            </ul>
          )}
          {history.length > RECENT && <Button variant="quiet" className="mt-3" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '최근 기록만 보기' : `기록 ${history.length}개 모두 보기`}</Button>}
          {history.some((h) => h.result === 'approved') && <div><ButtonLink to={routes.calendar.path} variant="outline" className="mt-5">캘린더에서 보기</ButtonLink></div>}
        </section>
        <section aria-labelledby="full-plan">
          <h2 id="full-plan" className="border-b border-ink pb-3 text-heading font-semibold">계획에 쓰는 내용</h2>
          <dl>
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
        </section>
        {open && (
          <details className="border-y border-ink">
            <summary className="cursor-pointer py-4 text-item font-semibold">고급 옵션: ChatGPT에서 만들어 가져오기</summary>
            <div className="pb-6">
              {!connected && unused}
              {supportsImport ? <ProjectPlanImport project={project} subjects={subjects} materials={materials} settings={settings} />
                : <Button className="mt-5" disabled={!connected || ask.isPending} onClick={() => submit(fullPlanRequest)}>전체 계획 만들기</Button>}
            </div>
          </details>
        )}
      </div>
    </div>
  )
}
