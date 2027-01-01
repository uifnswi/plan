import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { isDate, isTime, isUuid } from '../_shared/planEntries.ts'
import { buildBrief, checkPlan, readAnswer, schedule, type PlanOptions } from './plan.ts'
import type { ChatData } from './adjust.ts'
import { answerCancel, answerChange, answerOf, buildChatBrief, CHAT_PROMPT, MAX_TEXT, currentOps, isCancel, readReply, redact, withPercent, type Answer, type Turn } from './chat.ts'
import { seoulToday } from './words.ts'
import { AiError, askWorkersAi, DAILY_NEURONS, DEFAULT_MODEL, MODELS, mostNeurons, PLAN_PROMPT } from './workersAi.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const json = (data: object, status = 200) => Response.json(data, { status, headers: cors })

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json({ code: 'method' }, 405)
  const jwt = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!jwt) return json({ code: 'unauthenticated' }, 401)
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user } } = await supabase.auth.getUser(jwt)
  if (!user) return json({ code: 'unauthenticated' }, 401)

  const text = await request.text()
  const body = text.length > 1_500_000 ? null : (() => { try { return JSON.parse(text) } catch { return null } })()
  const account = Deno.env.get('CLOUDFLARE_ACCOUNT_ID')
  const token = Deno.env.get('CLOUDFLARE_AI_TOKEN')
  const model = Deno.env.get('WORKERS_AI_MODEL') || DEFAULT_MODEL
  const configured = Boolean(account && token && MODELS[model])
  // 사용량 장부만 서비스 역할로 쓴다. 학습 데이터는 로그인한 사용자의 권한으로만 읽고 쓴다.
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  const ok = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data }
  // deno-lint-ignore no-explicit-any
  const pages = async (read: (from: number, to: number) => any): Promise<any[]> => {
    const rows = []
    for (let from = 0; ; from += 500) {
      const { data: next, error } = await read(from, from + 499)
      if (error) throw error
      rows.push(...next)
      if (next.length < 500) return rows
    }
  }
  const usage = async () => ({ used: Math.min(1, ok(await admin.rpc('ai_neurons_today')) / DAILY_NEURONS) })

  const load = async (projectId: string): Promise<ChatData | null> => {
    const project = ok(await supabase.from('projects').select('id,startDate,endDate,status,availableMinutes,dailyProblemMinimum,dayLimits').eq('id', projectId).maybeSingle())
    if (!project) return null
    const [subjects, materials, tasks, sessions, events, settings, coding] = await Promise.all([
      pages((a, b) => supabase.from('subjects').select('id,name,goal,currentLevel,examDate,priority,minimumFrequency,note,archivedAt').eq('projectId', projectId).order('id').range(a, b)),
      pages((a, b) => supabase.from('materials').select('id,subjectId,kind,title,unit,total,completed,sections,content,subjects!inner(projectId)').eq('subjects.projectId', projectId).order('id').range(a, b)),
      pages((a, b) => supabase.from('study_tasks').select('id,title,locked,subjectId,materialId,sectionId,date,startTime,scope,plannedMinutes,studiedSeconds,loggedSeconds,done,doneOn,subjects!inner(projectId)').eq('subjects.projectId', projectId).order('id').range(a, b)),
      pages((a, b) => supabase.from('study_sessions').select('id,task_id,study_tasks!inner(done,subjects!inner(projectId))').eq('study_tasks.done', false).eq('study_tasks.subjects.projectId', projectId).order('id').range(a, b)),
      // 개인 일정은 제목을 읽지 않는다.
      pages((a, b) => supabase.from('personal_events').select('date,startTime,endTime').gte('date', project.startDate).lte('date', project.endDate).order('id').range(a, b)),
      supabase.from('planner_settings').select('restWeekdays,restDates').maybeSingle().then(ok),
      supabase.from('coding_settings').select('subjectId,minutes').eq('projectId', projectId).maybeSingle().then(ok),
    ])
    const recorded = new Set(sessions.map((x) => x.task_id))
    return { project, subjects, materials, tasks: tasks.map((t) => ({ ...t, recorded: recorded.has(t.id) })), events, settings: settings ?? { restWeekdays: [], restDates: [] }, coding }
  }
  const isToday = (day: unknown): day is string => isDate(day) && Math.abs(Date.parse(day) - Date.parse(new Date().toISOString().slice(0, 10))) <= 86_400_000
  const readOptions = (data: ChatData): PlanOptions | null => {
    const { today, from, dailyMinutes, startTime } = body
    if (!isToday(today) || !isDate(from) || !isTime(startTime) || !Number.isInteger(dailyMinutes) || dailyMinutes < 30 || dailyMinutes > 1440) return null
    if (data.project.status !== 'active' || from < today || from < data.project.startDate || from > data.project.endDate) return null
    return { today, from, to: data.project.endDate, dailyMinutes, startTime }
  }

  /** 사용량을 먼저 잡고 부른 뒤 실제로 쓴 값으로 바꾼다. 전체 계획과 대화가 하루 한도를 함께 쓴다. */
  const ask = async (brief: string, prompt = PLAN_PROMPT) => {
    const safe = redact(brief)
    const reserved = ok(await admin.rpc('reserve_ai_neurons', { account: user.id, model_name: model, amount: mostNeurons(model, safe, prompt), daily_limit: DAILY_NEURONS })) as { id?: string; reason?: string }
    if (!reserved.id) return { reason: reserved.reason! }
    const settle = async (used: number | null) => { const { error } = await admin.rpc('settle_ai_neurons', { request: reserved.id, used }); if (error) console.error('settle_ai_neurons', error.code) }
    try {
      const reply = await askWorkersAi({ account: account!, token: token!, model, brief: safe, prompt })
      await settle(reply.neurons)
      // 사용량만 기록한다. 보낸 글과 받은 답은 남기지 않는다.
      console.log('workers-ai', prompt.name, model, reply.input, reply.output, reply.neurons)
      return { content: reply.finished ? reply.content : null }
    } catch (error) {
      await settle(error instanceof AiError && !error.billed ? 0 : null)
      throw error
    }
  }

  const chat = async () => {
    const { projectId, chatId } = body
    // 오늘은 기기의 시계가 아니라 서버가 한국 시간으로 정한다.
    const today = seoulToday()
    const said = typeof body.text === 'string' ? redact(body.text.trim()) : ''
    if (!isUuid(projectId) || (chatId != null && !isUuid(chatId)) || !said || said.length > MAX_TEXT) return json({ code: 'invalid' }, 400)
    if (!configured) return json({ reason: 'key_required' })
    // 데이터보다 먼저 읽는다. 그사이 바뀌면 승인할 때 거절된다.
    const state = ok(await supabase.rpc('plan_state', { project_id: projectId }))
    const data = await load(projectId)
    if (!data || data.project.status !== 'active' || data.project.endDate < today) return json({ code: 'invalid' }, 400)
    if (!data.subjects.some((s) => !s.archivedAt)) return json({ reason: 'nothing' })
    const found = chatId ? ok(await supabase.from('ai_chats').select('memory').eq('id', chatId).eq('projectId', projectId).maybeSingle()) as { memory: string[] } | null : null
    if (chatId && !found) return json({ code: 'invalid' }, 400)
    const history: Turn[] = chatId ? (ok(await supabase.from('ai_chat_messages').select('role,text,status,label:detail->>label,ops:detail->ops,createdAt').eq('chatId', chatId).order('seq', { ascending: false }).limit(6)) as unknown as (Turn & { createdAt: string })[]).reverse().map((t) => ({ ...t, day: seoulToday(new Date(t.createdAt)) })) : []
    const save = async (answer: Answer, remembered = '') => json({ reason: null, chatId: ok(await admin.rpc('save_chat_turn', {
      account: user.id, project: projectId, chat: chatId ?? null, question: said, answer: answer.text, detail: { ...answer.detail, state }, remembered,
    })), ...await usage() })
    /** 승인하지 않은 변경안만 바로 취소한다. 승인한 변경은 되돌리기 단추를 보여 주기만 한다. */
    const cancel = async () => {
      const waiting = ok(await supabase.from('ai_chat_messages').select('id,label:detail->>label,ai_chats!inner(projectId)').eq('ai_chats.projectId', projectId).eq('status', 'pending').limit(1).maybeSingle()) as unknown as { id: string; label: string } | null
      const last = ok(await supabase.from('plan_revisions').select('id,label').eq('project_id', projectId).eq('kind', 'chat').is('restored_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle()) as { id: string; label: string } | null
      if (waiting) ok(await supabase.rpc('dismiss_plan_change', { message_id: waiting.id }))
      return save(answerCancel(waiting?.label ?? null, last))
    }
    if (isCancel(said, data, today)) return await cancel()
    const brief = buildChatBrief(data, today, said, history, found?.memory ?? [])
    const reply = await ask(brief.text, CHAT_PROMPT)
    if (reply.reason) return json({ reason: reply.reason, ...await usage() })
    const understood = readReply(reply.content, brief, data, today)
    // 새 변경안은 승인하지 않은 앞선 변경안을 대신하므로, 취소와 새 요청을 함께 말했으면 새 요청만 계산한다.
    if (understood?.cancel && !understood.ops.length) return await cancel()
    const answer = understood && answerOf(data, today, understood, brief.text)
    // 답을 쓸 수 없으면 대화에도 남기지 않는다.
    if (!answer || answer === 'rejected') return json({ reason: 'bad_answer', ...await usage() })
    return await save(answer, understood!.remember)
  }

  /** 미리 본 뒤에 일정이 바뀌었을 때, 같은 요청을 지금 일정으로 다시 계산한다. AI를 부르지 않는다. */
  const recalculate = async () => {
    const { messageId } = body
    const today = seoulToday()
    if (!isUuid(messageId)) return json({ code: 'invalid' }, 400)
    const message = ok(await supabase.from('ai_chat_messages').select('status,detail,ai_chats!inner(projectId)').eq('id', messageId).maybeSingle())
    if (message?.status !== 'pending') return json({ reason: 'changed' })
    const projectId = (message.ai_chats as unknown as { projectId: string }).projectId
    const asked = body.percent === undefined ? message.detail.ops : withPercent(message.detail.ops, body.index, body.percent)
    if (!asked) return json({ code: 'invalid' }, 400)
    const state = ok(await supabase.rpc('plan_state', { project_id: projectId }))
    const data = await load(projectId)
    const ops = data && currentOps(asked, data, today)
    if (!data || data.project.status !== 'active' || !ops?.length) return json({ reason: 'outdated' })
    const answer = answerChange(data, today, ops)
    if (answer === 'rejected') return json({ reason: 'outdated' })
    ok(await admin.rpc('replace_chat_change', { account: user.id, message: messageId, answer: answer.text, detail: { ...answer.detail, state } }))
    return json({ reason: null })
  }

  try {
    if (body?.action === 'chat') return await chat()
    if (body?.action === 'recalculate') return await recalculate()
    if (body?.action === 'status') return json({ reason: configured ? null : 'key_required', ...(configured ? await usage() : { used: 0 }) })
    if ((body?.action !== 'create' && body?.action !== 'save') || !isUuid(body.projectId)) return json({ code: 'invalid' }, 400)
    const data = await load(body.projectId)
    const options = data && readOptions(data)
    if (!data || !options) return json({ code: 'invalid' }, 400)

    if (body.action === 'save') {
      const problem = checkPlan(data, options, body.entries)
      if (problem) return json({ reason: 'changed', problem })
      const { error } = await supabase.rpc('apply_ai_plan', {
        project_id: data.project.id, entries: body.entries, daily_minutes: options.dailyMinutes, from_date: options.from, to_date: options.to,
      })
      // 검사한 뒤에 다른 기기에서 바뀌었으면 DB가 거절하고 하나도 저장하지 않는다.
      if (error) { console.error('apply_ai_plan', error.code); return json({ reason: error.code === 'P0001' ? 'changed' : 'unavailable' }) }
      return json({ reason: null })
    }

    if (!configured) return json({ reason: 'key_required' })
    const brief = buildBrief(data, options)
    if (!brief.subjects.size) return json({ reason: 'nothing' })
    const reply = await ask(brief.text)
    if (reply.reason) return json({ reason: reply.reason, ...await usage() })
    const answer = readAnswer(reply.content, brief)
    if (!answer) return json({ reason: 'bad_answer', ...await usage() })
    const plan = schedule(data, options, brief, answer)
    if (!plan.entries.length) return json({ reason: 'no_room', ...await usage() })
    const problem = plan.entries.length > 1000 ? 'format' : checkPlan(data, options, plan.entries)
    if (problem) { console.error('plan rejected', problem); return json({ reason: 'bad_answer', ...await usage() }) }
    return json({ reason: null, plan: { ...plan, model }, ...await usage() })
  } catch (error) {
    if (!(error instanceof AiError)) console.error('study-plan', (error as { code?: string }).code ?? (error as Error).name)
    return json({ reason: error instanceof AiError ? error.reason : 'unavailable' })
  }
})
