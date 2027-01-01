import { useState } from 'react'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { Button } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Field, TextInput } from '@/components/Field'
import { SubjectShape } from '@/components/SubjectShape'
import { TimePicker } from '@/components/TimePicker'
import { useAiPlanStatus, useCreateAiPlan, useMaterials, useSaveAiPlan, useToday } from '@/data/hooks'
import type { AiPlan, AiPlanReason, AiPlanRequest, NewTask, Project, Subject } from '@/data/types'
import { addDays, clockTime, dateParts, duration, shortDate, weekStart } from '@/lib/date'
import { notify } from '@/lib/notify'

const messages: Record<AiPlanReason, string> = {
  no_server: '예시 모드에서는 AI를 부르지 않아요. 계정으로 로그인하는 실제 서비스에서 쓸 수 있어요.',
  key_required: 'AI가 아직 연결되지 않았어요. 아래의 ChatGPT에서 만들어 가져오기를 써 주세요.',
  key_invalid: 'AI 연결 설정이 올바르지 않아요. 운영자가 Cloudflare 토큰을 확인해야 해요.',
  limit: '오늘 쓸 수 있는 무료 AI 사용량을 다 썼어요. 유료로 넘어가지 않고, 한국 시간 오전 9시에 다시 쓸 수 있어요. 급하면 ChatGPT에서 만들어 가져올 수 있어요.',
  running: '이미 계획을 만들고 있어요. 잠시 뒤에 다시 눌러 주세요.',
  busy: 'AI를 쓰는 사람이 많아 지금은 답을 받지 못했어요. 잠시 뒤에 다시 시도해 주세요.',
  timeout: 'AI의 답이 너무 오래 걸려 멈췄어요. 잠시 뒤에 다시 시도해 주세요.',
  unavailable: 'AI 계획 기능에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  nothing: '계획할 과목이 없어요. 과목을 추가하거나 시험일을 확인해 주세요.',
  no_room: '비어 있는 공부 시간이 없어요. 하루 공부 시간 한도나 시작 시각을 바꿔 주세요.',
  bad_answer: 'AI의 답이 규칙에 맞지 않아 쓰지 않았어요. 다시 만들어 주세요.',
  changed: '미리 본 뒤에 일정이나 진도가 바뀌어 저장하지 않았어요. 기존 일정은 그대로예요. 계획을 다시 만들어 주세요.',
}
const blocked: (AiPlanReason | null)[] = ['no_server', 'key_required']

export function AiPlanMaker({ project, subjects }: { project: Project; subjects: Subject[] }) {
  const today = useToday()
  const status = useAiPlanStatus()
  const create = useCreateAiPlan()
  const first = [addDays(today, 1), project.startDate].sort().at(-1)!
  const [from, setFrom] = useState(first > project.endDate ? project.endDate : first)
  const [minutes, setMinutes] = useState(() => Math.max(...(project.availableMinutes ?? [180])) || 180)
  const [startTime, setStartTime] = useState('09:00')
  const [made, setMade] = useState<{ plan: AiPlan; request: AiPlanRequest } | null>(null)
  const ended = project.endDate < today
  const valid = Boolean(from && startTime) && Number.isInteger(minutes) && minutes >= 30 && minutes <= 1440
  const reason = create.isError ? 'unavailable' : create.data?.reason ?? null
  const unusable = blocked.includes(status?.reason ?? null)
  const forget = () => { setMade(null); create.reset() }

  return (
    <section aria-labelledby="ai-plan" className="mt-8">
      <h2 id="ai-plan" className="border-b border-ink pb-3 text-heading font-semibold">AI로 전체 계획 만들기</h2>
      {ended ? <p className="mt-4 text-muted">프로젝트 기간이 끝나 새 계획을 만들 수 없어요.</p>
        : unusable ? <p className="mt-4">{messages[status!.reason!]}</p> : (
          <>
            <p className="mt-4 text-pretty text-muted">AI가 과목과 자료마다 시간을 나누고, 서버가 남은 쪽수와 강의, 기존 일정에 맞춰 {shortDate(project.endDate)}까지 날짜와 시각을 정해요. 승인하기 전에는 아무것도 저장하지 않아요.</p>
            <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,15.5rem),1fr))] gap-3">
              <Field label="시작하는 날"><DatePicker required period={project} min={today > project.startDate ? today : project.startDate} max={project.endDate} value={from} onChange={(day) => { setFrom(day); forget() }} /></Field>
              <Field label="하루 시작 시각"><TimePicker required value={startTime} onChange={(time) => { setStartTime(time); forget() }} /></Field>
              <Field label="하루 공부 시간 한도 (분)"><TextInput type="number" min={30} max={1440} value={minutes || ''} onChange={(e) => { setMinutes(Number(e.target.value)); forget() }} /></Field>
            </div>
            {!(minutes >= 30 && minutes <= 1440) && <p className="mt-2 text-danger">하루 공부 시간은 30분부터 1,440분까지 적어 주세요.</p>}
            <Button size="lg" variant={made ? 'outline' : 'solid'} className="mt-5" disabled={!valid || !subjects.length || create.isPending}
              onClick={() => { const request = { today, from, dailyMinutes: minutes, startTime }; setMade(null); create.mutate(request, { onSuccess: ({ plan }) => { if (plan) setMade({ plan, request }) } }) }}>
              {create.isPending ? '계획 만드는 중' : made ? '다시 만들기' : 'AI로 계획 만들기'}
            </Button>
            {create.isPending && <p role="status" className="mt-3 text-muted">길면 2분까지 걸려요. 이 화면을 열어 두세요.</p>}
            {!subjects.length && <p className="mt-3"><Link to={routes.goals.path} className="underline underline-offset-4">과목을 먼저 추가해 주세요.</Link></p>}
            <p className="mt-4 text-caption text-muted">
              누르면 과목의 목표와 실력, 추가 요구사항, 자료 제목과 남은 분량, 최근 공부 시간 합계를 Cloudflare Workers AI로 보내요. 이름, 이메일, 파일, 일정 제목은 보내지 않아요. <Link to={routes.privacy.path} className="underline underline-offset-4">자세히 보기</Link>
            </p>
            {status && !status.reason && <p className="mt-1 text-caption text-muted">오늘 무료 사용량의 {Math.round(status.used * 100)}%를 썼어요.</p>}
          </>
        )}
      {reason && !unusable && <p role="alert" className="mt-4 text-danger">{messages[reason]}</p>}
      {made && <AiPlanReview key={create.submittedAt} {...made} subjects={subjects} onClose={forget} />}
    </section>
  )
}

function AiPlanReview({ plan, request, subjects, onClose }: { plan: AiPlan; request: AiPlanRequest; subjects: Subject[]; onClose: () => void }) {
  const save = useSaveAiPlan()
  const materials = useMaterials()
  const nameOf = (id: string) => subjects.find((s) => s.id === id)?.name ?? '과목'
  const weeks = new Map<string, NewTask[]>()
  for (const entry of plan.entries) weeks.set(weekStart(entry.date), [...weeks.get(weekStart(entry.date)) ?? [], entry])
  const total = (entries: NewTask[]) => entries.reduce((sum, e) => sum + e.plannedMinutes, 0)
  const leftOf = (subjectId: string) => plan.leftovers.flatMap((l) => { const m = materials.find((x) => x.id === l.materialId); return m?.subjectId === subjectId ? [`${m.title} ${l.amount}`] : [] }).join(', ')
  const exams = plan.goals.filter((g) => g.examDate && (g.prepMinutes !== null || !g.shortMinutes))
  const warnings = [
    ...plan.goals.filter((g) => g.shortMinutes > 0).map((g) => `${nameOf(g.subjectId)}: ${shortDate(g.until)}까지 모두 끝내려면 약 ${duration(g.shortMinutes)}이 부족해요. 남는 분량: ${leftOf(g.subjectId)}. 공부하는 날마다 약 ${duration(g.extraPerDay)}씩 늘리거나, 목표에 꼭 필요한 부분부터 공부해 주세요.`),
    ...(plan.heavy ? [`최근 4주에는 공부한 날 평균 ${duration(plan.heavy.actualMinutes)}을 공부했는데, 이 계획은 하루 평균 ${duration(plan.heavy.plannedMinutes)}이에요. 지키기 어려우면 하루 공부 시간 한도를 줄여 다시 만들어 주세요.`] : []),
    ...plan.lowFrequency.map((l) => `${nameOf(l.subjectId)}: 시간이 모자라 ${l.weeks}주는 최소 학습 빈도를 채우지 못해요.`),
    ...(plan.shortProblemDays ? [`코딩테스트: ${plan.shortProblemDays}일은 하루 목표 문제를 다 넣지 못했어요.`] : []),
    ...(plan.noCodingSubject ? ['코딩테스트 하루 목표는 넣지 못했어요. 자료의 코딩테스트에서 학습 설정을 먼저 저장해 주세요.'] : []),
  ]
  const problem = save.isError ? 'unavailable' : save.data?.reason ?? null

  return (
    <section aria-labelledby="ai-preview" className="mt-12">
      <h3 id="ai-preview" className="text-heading font-semibold">일정 {plan.entries.length}개를 추가할까요?</h3>
      <p className="mt-1 text-muted">모두 {duration(total(plan.entries))}이에요. 기존 일정과 완료 기록은 그대로 둬요.</p>
      {(plan.summary || plan.reasons.length > 0) && (
        <div className="mt-5 border-y border-line py-4">
          <p className="text-caption text-muted">AI가 쓴 설명이에요. 틀릴 수 있으니 아래 일정을 확인해 주세요.</p>
          {plan.summary && <p className="mt-2">{plan.summary}</p>}
          {plan.reasons.length > 0 && <ul className="mt-2 space-y-1">{plan.reasons.map((r, i) => <li key={i}><b className="font-semibold">{nameOf(r.subjectId)}</b> {r.text}</li>)}</ul>}
        </div>
      )}
      {exams.length > 0 && (
        <div className="mt-5">
          <h4 className="font-semibold">시험 준비</h4>
          <ul className="mt-1 space-y-1">
            {exams.map((g) => (
              <li key={g.subjectId}>
                <b className="font-semibold">{nameOf(g.subjectId)}</b> {shortDate(g.examDate!)} 시험. {g.shortMinutes ? '시험 전에 다 끝내지 못하는 분량이 있어요.' : '남은 분량을 시험 전에 모두 넣었어요.'}
                {g.prepMinutes !== null && (g.prepMinutes ? ` 시험 직전 복습과 실전 연습은 ${duration(g.prepMinutes)}이에요.` : ' 빈 시간이 없어 시험 직전 복습을 넣지 못했어요.')}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-caption text-muted">걸리는 시간은 공부 기록과 영상 길이로 재고, 없으면 AI가 어림한 값이에요. 합격이나 점수를 보장하지 않아요.</p>
        </div>
      )}
      {warnings.length > 0 && <ul className="mt-5 space-y-1 rounded-xl bg-butter px-4 py-3">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      <div className="mt-6 border-t border-ink">
        {[...weeks].map(([monday, entries], i) => (
          <details key={monday} open={i === 0} className="border-b border-line">
            <summary className="cursor-pointer py-3"><span className="font-semibold">{[...new Set([entries[0]!.date, entries.at(-1)!.date])].map(shortDate).join('~')}</span> <span className="text-muted">일정 {entries.length}개, {duration(total(entries))}</span></summary>
            <ul className="pb-4">
              {entries.map((e, n) => {
                const s = subjects.find((x) => x.id === e.subjectId)
                return (
                  <li key={`${e.date}${e.startTime}`}>
                    {entries[n - 1]?.date !== e.date && <p className="pt-3 pb-1 font-semibold">{shortDate(e.date)} {dateParts(e.date).weekday}</p>}
                    <div className="flex items-start gap-3 py-2">
                      {s && <SubjectShape shape={s.shape} color={s.color} fill={1} size={24} className="mt-0.5 shrink-0" />}
                      <div className="min-w-0"><p className="font-medium">{e.title}</p><p className="text-caption text-muted">{nameOf(e.subjectId)}, {clockTime(e.startTime)}, {duration(e.plannedMinutes)}{e.scope && `, ${e.scope}`}</p></div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </details>
        ))}
      </div>
      {problem && <p role="alert" className="mt-5 text-danger">{messages[problem]}</p>}
      <div className="mt-6 flex flex-wrap gap-2">
        <Button size="lg" disabled={save.isPending || problem === 'changed'} onClick={() => save.mutate({ request, entries: plan.entries }, {
          onSuccess: ({ reason }) => { if (!reason) { notify(`일정 ${plan.entries.length}개를 캘린더에 추가했어요.`); onClose() } },
        })}>{save.isPending ? '추가하는 중' : '승인하고 추가하기'}</Button>
        <Button size="lg" variant="outline" disabled={save.isPending} onClick={onClose}>취소</Button>
      </div>
    </section>
  )
}
