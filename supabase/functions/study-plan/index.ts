import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { isDate, isTime, isUuid } from '../_shared/planEntries.ts'
import { buildBrief, checkPlan, readAnswer, schedule, type PlanData, type PlanOptions } from './plan.ts'
import { AiError, askWorkersAi, DAILY_NEURONS, DEFAULT_MODEL, MODELS, mostNeurons } from './workersAi.ts'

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

  const load = async (projectId: string): Promise<PlanData | null> => {
    const project = ok(await supabase.from('projects').select('id,startDate,endDate,status,availableMinutes,dailyProblemMinimum').eq('id', projectId).maybeSingle())
    if (!project) return null
    const [subjects, materials, tasks, events, settings, coding] = await Promise.all([
      pages((a, b) => supabase.from('subjects').select('id,name,goal,currentLevel,examDate,priority,minimumFrequency,note,archivedAt').eq('projectId', projectId).order('id').range(a, b)),
      pages((a, b) => supabase.from('materials').select('id,subjectId,kind,title,unit,total,completed,sections,content,subjects!inner(projectId)').eq('subjects.projectId', projectId).order('id').range(a, b)),
      pages((a, b) => supabase.from('study_tasks').select('subjectId,materialId,sectionId,date,startTime,scope,plannedMinutes,studiedSeconds,loggedSeconds,done,doneOn,subjects!inner(projectId)').eq('subjects.projectId', projectId).order('id').range(a, b)),
      // 개인 일정은 제목을 읽지 않는다.
      pages((a, b) => supabase.from('personal_events').select('date,startTime,endTime').gte('date', project.startDate).lte('date', project.endDate).order('id').range(a, b)),
      supabase.from('planner_settings').select('restWeekdays,restDates').maybeSingle().then(ok),
      supabase.from('coding_settings').select('subjectId,minutes').eq('projectId', projectId).maybeSingle().then(ok),
    ])
    return { project, subjects, materials, tasks, events, settings: settings ?? { restWeekdays: [], restDates: [] }, coding }
  }
  const readOptions = (data: PlanData): PlanOptions | null => {
    const { today, from, dailyMinutes, startTime } = body
    const utc = Date.parse(new Date().toISOString().slice(0, 10))
    if (!isDate(today) || Math.abs(Date.parse(today) - utc) > 86_400_000 || !isDate(from) || !isTime(startTime) || !Number.isInteger(dailyMinutes) || dailyMinutes < 30 || dailyMinutes > 1440) return null
    if (data.project.status !== 'active' || from < today || from < data.project.startDate || from > data.project.endDate) return null
    return { today, from, to: data.project.endDate, dailyMinutes, startTime }
  }

  try {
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
    const reserved = ok(await admin.rpc('reserve_ai_neurons', { account: user.id, model_name: model, amount: mostNeurons(model, brief.text), daily_limit: DAILY_NEURONS })) as { id?: string; reason?: string }
    if (!reserved.id) return json({ reason: reserved.reason, ...await usage() })
    const settle = async (used: number | null) => { const { error } = await admin.rpc('settle_ai_neurons', { request: reserved.id, used }); if (error) console.error('settle_ai_neurons', error.code) }

    let reply
    try { reply = await askWorkersAi({ account: account!, token: token!, model, brief: brief.text }) } catch (error) {
      await settle(error instanceof AiError && !error.billed ? 0 : null)
      throw error
    }
    await settle(reply.neurons)
    // 사용량만 기록한다. 보낸 글과 받은 답은 남기지 않는다.
    console.log('workers-ai', model, reply.input, reply.output, reply.neurons)
    const answer = reply.finished ? readAnswer(reply.content, brief) : null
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
