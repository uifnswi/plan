import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { routes } from '@/app/routes'
import { Button } from '@/components/Button'
import { TextArea } from '@/components/Field'
import { SubjectShape } from '@/components/SubjectShape'
import { useAiPlanStatus, useChatMessages, useChats, useDeleteChat, useSendChat, useSubjects, useToday } from '@/data/hooks'
import type { AiChatMessage, AiForecast, Project, Subject } from '@/data/types'
import { dateParts, duration, shortDate } from '@/lib/date'
import { aiReasons, unusableReasons } from './aiReasons'
import { ChangeReview, UndoOffer } from './ChangeReview'

const MAX = 500

export function ChatPanel({ project, subjects, onFullPlan }: { project: Project; subjects: Subject[]; onFullPlan: () => void }) {
  const today = useToday()
  const status = useAiPlanStatus()
  const chats = useChats()
  const send = useSendChat()
  const remove = useDeleteChat()
  /** undefined면 가장 최근 대화, null이면 새 대화 */
  const [picked, setPicked] = useState<string | null>()
  const chatId = picked === undefined ? chats.data?.[0]?.id ?? null : picked
  const messages = useChatMessages(chatId)
  const [text, setText] = useState('')
  const [asking, setAsking] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const chat = chats.data?.find((c) => c.id === chatId)
  const list = chatId ? messages.data ?? [] : []
  const reason = send.isError ? 'unavailable' : send.data?.reason ?? null
  const unusable = unusableReasons.includes(status?.reason ?? null)
  const ended = project.endDate < today
  const last = list.at(-1)?.id
  const previous = useRef<string>(undefined)
  // 새 말이 더해졌을 때만 내려간다. 처음 열 때는 화면을 움직이지 않는다.
  useEffect(() => {
    if (asking || (previous.current && last && previous.current !== last)) end.current?.scrollIntoView({ block: 'nearest' })
    previous.current = last
  }, [last, asking])

  const open = (id: string | null) => { setPicked(id); setDeleting(null); send.reset(); previous.current = undefined }
  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const said = text.trim()
    if (!said || send.isPending) return
    setAsking(said)
    setText('')
    send.mutate({ text: said, chatId }, {
      onSuccess: (r) => { if (r.reason) setText((now) => now || said); else setPicked(r.chatId) },
      onError: () => setText((now) => now || said),
      onSettled: () => setAsking(null),
    })
  }
  const first = subjects[0]?.name
  const examples = [
    '내일은 약속이 있어서 1시간밖에 공부 못 해', '이번 주말은 쉴래', '밀린 공부를 다음 주까지 다시 배치해 줘', ...(first ? [`${first} 비중을 늘려 줘`] : []), '지금 공부 속도로 목표를 달성할 수 있을까?',
  ]

  if (ended) return <p className="mt-6 text-muted">프로젝트 기간이 끝나 일정을 바꿀 수 없어요.</p>
  if (unusable) return <p className="mt-6">{aiReasons[status!.reason!]}</p>
  if (!subjects.length) return <p className="mt-6"><Link to={routes.goals.path} className="underline underline-offset-4">과목을 먼저 추가해 주세요.</Link></p>
  return (
    <section aria-labelledby="chat" className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink pb-3">
        <h2 id="chat" className="min-w-0 flex-1 basis-40 text-item font-semibold break-words">{chat?.title ?? '새 대화'}</h2>
        {chatId && <Button variant="outline" disabled={send.isPending} onClick={() => { open(null); input.current?.focus() }}>새 대화</Button>}
      </div>
      {(chats.data?.length ?? 0) > 0 && (
        <details className="border-b border-line">
          <summary className="cursor-pointer py-3 text-muted">저장한 대화 {chats.data!.length}개</summary>
          <ul className="pb-3">
            {chats.data!.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 border-t border-line py-1">
                <button type="button" aria-current={c.id === chatId || undefined} disabled={send.isPending} onClick={() => open(c.id)} className="min-h-11 min-w-0 flex-1 basis-40 text-left break-words aria-[current]:font-semibold">
                  {c.title} <span className="text-caption font-medium text-muted">{shortDate(new Intl.DateTimeFormat('sv-SE').format(new Date(c.updatedAt)))}</span>
                </button>
                {deleting === c.id ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-caption">승인한 일정은 남아요.</span>
                    <Button className="bg-danger" disabled={remove.isPending} onClick={() => remove.mutate(c.id, { onSuccess: () => { if (c.id === chatId) open(null); setDeleting(null) } })}>대화 삭제</Button>
                    <Button variant="quiet" onClick={() => setDeleting(null)}>취소</Button>
                  </span>
                ) : <Button variant="quiet" aria-label={`${c.title} 대화 삭제`} disabled={send.isPending} onClick={() => setDeleting(c.id)}>삭제</Button>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {chat && chat.memory.length > 0 && (
        <details className="border-b border-line">
          <summary className="cursor-pointer py-3 text-muted">이 대화에서 기억하는 내용 {chat.memory.length}개</summary>
          <ul className="pb-3">{chat.memory.map((m) => <li key={m} className="py-0.5 break-words">{m}</li>)}</ul>
          <p className="pb-3 text-caption text-muted">앞선 말이 길어지면 이 내용과 최근 대화만 AI에 보내요. 대화를 지우면 함께 지워져요.</p>
        </details>
      )}

      {(chats.isError || messages.isError) && <p role="alert" className="mt-5 text-danger">대화를 불러오지 못했어요. 일정은 그대로예요. 인터넷 연결을 확인해 주세요.</p>}
      <div role="log" aria-label="대화" aria-busy={send.isPending} className="mt-5 space-y-6">
        {!list.length && !asking && !messages.isLoading && !chats.isLoading && (
          <div>
            <p className="text-pretty text-muted">사정이 바뀌었거나 궁금한 것을 적어 주세요. 바꿀 일정은 먼저 보여 주고, 승인해야 반영해요.</p>
            <ul className="mt-4 flex flex-col items-start gap-2">
              {examples.map((x) => <li key={x} className="max-w-full"><Button variant="outline" className="!h-auto min-h-11 max-w-full !shrink py-2 text-left" onClick={() => { setText(x); input.current?.focus() }}>{x}</Button></li>)}
            </ul>
          </div>
        )}
        {list.map((m) => <Message key={m.id} message={m} onFullPlan={onFullPlan} />)}
        {asking && <><Said text={asking} /><Waiting /></>}
      </div>
      {reason && <p role="alert" className="mt-5 text-danger">{aiReasons[reason]}</p>}
      <div ref={end} />

      <form className="mt-6" onSubmit={submit}>
        <TextArea ref={input} value={text} maxLength={MAX} onChange={(e) => setText(e.target.value)} aria-label="AI 매니저에게 할 말" placeholder="예: 컴활 시험이 2주 미뤄졌어"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() } }} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-40 text-caption text-muted">{status && !status.reason && `오늘 무료 사용량의 ${Math.round(status.used * 100)}%를 썼어요.`}{text.length > MAX - 100 && ` ${text.length}/${MAX}자`}</p>
          <Button type="submit" size="lg" disabled={!text.trim() || send.isPending}>{send.isPending ? '답하는 중' : '보내기'}</Button>
        </div>
      </form>
      <p className="mt-4 text-caption text-pretty text-muted">
        보내면 적은 말과 최근 대화, 과목의 목표와 실력, 자료 제목과 남은 분량, 공부 시간 합계, 가까운 일정의 날짜와 범위를 Cloudflare Workers AI로 보내요. 이름, 이메일, 파일, 일정 제목은 보내지 않아요. 이메일이나 전화번호를 적으면 가려요. <Link to={routes.privacy.path} className="underline underline-offset-4">자세히 보기</Link>
      </p>
    </section>
  )
}

const Said = ({ text }: { text: string }) => <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-wash px-4 py-2.5 break-words whitespace-pre-line"><span className="sr-only">나: </span>{text}</p>

/** 답을 기다리는 동안. 보통 몇 초면 오고, 늦어지면 늦어진다고 말한다. */
function Waiting() {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const timer = setTimeout(() => setSlow(true), 10_000); return () => clearTimeout(timer) }, [])
  return <p className="text-pretty text-muted">{slow ? '평소보다 오래 걸리고 있어요. 1분 안에 답이 없으면 멈추고 알려 드려요. 일정은 그대로예요.' : '요청을 읽고 일정을 계산하고 있어요.'}</p>
}

function Message({ message: m, onFullPlan }: { message: AiChatMessage; onFullPlan: () => void }) {
  if (m.role === 'user') return <Said text={m.text} />
  return (
    <div>
      <p className="break-words whitespace-pre-line"><span className="sr-only">AI 매니저: </span>{m.text}</p>
      {m.detail?.kind === 'change' && <ChangeReview message={m} change={m.detail} />}
      {m.detail?.kind === 'undo' && <UndoOffer revisionId={m.detail.revisionId} />}
      {m.detail?.kind === 'forecast' && <Forecasts rows={m.detail.rows} />}
      {m.detail?.kind === 'full_plan' && <Button variant="outline" className="mt-3" onClick={onFullPlan}>전체 계획 만들기</Button>}
      {m.detail?.kind === 'advice' && <p className="mt-1 text-caption text-muted">AI가 쓴 답이에요. 틀릴 수 있어요.</p>}
    </div>
  )
}

const verdicts: Record<AiForecast['verdict'], string> = { enough: '지금 속도로 끝낼 수 있어요', short: '시간이 모자라요', unknown: '아직 판단할 수 없어요', passed: '시험일이 지났어요' }
function Forecasts({ rows }: { rows: AiForecast[] }) {
  const { subjects, archived } = useSubjects()
  if (!rows.length) return null
  return (
    <div className="mt-4 border-t border-ink">
      <ul>
        {rows.map((r) => {
          const s = [...subjects, ...archived].find((x) => x.id === r.subjectId)
          return (
            <li key={r.subjectId} className="flex items-start gap-3 border-b border-line py-3">
              {s && <SubjectShape shape={s.shape} color={s.color} fill={r.expectedMinutes !== null && r.neededMinutes ? r.expectedMinutes / r.neededMinutes : 0} size={28} className="mt-0.5 shrink-0" />}
              <div className="min-w-0">
                <p><b className="font-semibold">{s?.name ?? '지운 과목'}</b> {verdicts[r.verdict]}</p>
                {r.verdict !== 'passed' && (
                  <p className="text-caption text-muted">
                    {shortDate(r.until)} {dateParts(r.until).weekday.slice(0, 1)}({r.basis === 'exam' ? '시험 전날' : '프로젝트 마지막 날'})까지 {r.neededMinutes ? `필요한 시간 약 ${duration(r.neededMinutes)}` : r.verdict === 'enough' ? '남은 분량 없음' : '남은 분량을 알 수 없음'}{r.expectedMinutes !== null && `, 지금 속도로 공부할 시간 약 ${duration(r.expectedMinutes)}`}{r.availableMinutes !== undefined && `, 쓸 수 있는 시간 약 ${duration(r.availableMinutes)}`}{!r.measured && r.neededMinutes > 0 && ' (걸리는 시간은 어림한 값)'}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-caption text-muted">최근 4주에 실제로 공부한 시간으로 계산했어요. 합격이나 점수를 보장하지 않아요.</p>
    </div>
  )
}
