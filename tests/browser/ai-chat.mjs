import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// 대화, 변경 미리보기, 승인, 취소, 다시 계산, 되돌리기, 대화 삭제를 본다. AI와 서버는 대체 응답이라 실제 모델의 답은 확인하지 않는다.
const ref = 'planner-chat-test'
const shots = process.env.PLANNER_SCREENSHOTS
if (shots) await mkdir(shots, { recursive: true })
const port = Number(process.env.PLANNER_PORT || 4194)
const output = await mkdtemp(join(process.cwd(), '.planner-browser-chat-'))
const DAY = 86_400_000
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const uid = '00000000-0000-0000-0000-000000000001'
const user = { id: uid, email: 'me@example.test', user_metadata: { name: '사용자' } }
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expiry = Math.floor(Date.now() / 1000) + 3600
const session = { access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: expiry })}.x`, refresh_token: 'x', expires_at: expiry, expires_in: 3600, token_type: 'bearer', user }
const subject = (id, name, color, shape) => ({ id, projectId: 'p', name, goal: '800점', currentLevel: '495점', examDate: null, priority: 1, minimumFrequency: '주 5회', note: '', color, shape, archivedAt: null })
const tables = {
  projects: [{ id: 'p', name: '겨울방학', startDate: day(-5), endDate: day(40), status: 'active', availableMinutes: [0, 240, 240, 240, 240, 240, 120], autoReplan: false, dailyProblemMinimum: 0 }],
  subjects: [subject('toeic', '토익', 'sky', 'scallop'), subject('history', '한능검', 'apricot', 'blossom'), subject('license', '컴활', 'lime', 'clover')],
  materials: [{ id: 'rc', subjectId: 'toeic', kind: 'textbook', title: '토익 RC 기본서', source: '', unit: '쪽', total: 520, completed: 158, sections: [], content: null, subjects: { projectId: 'p' } }],
  planner_settings: [{ current_project: 'p', notifications: {}, restWeekdays: [0], restDates: [] }],
  plan_revisions: [{ id: 'r', created_at: `${today}T01:00:00Z`, task_ids: ['a', 'b'], kind: 'import', source: 'ai', restored_at: null, moves: [] }],
}
const place = (n, startTime, plannedMinutes, scope = '') => ({ date: day(n), startTime, plannedMinutes, scope })
const change = {
  kind: 'change', today, ops: [], label: '내일 1시간까지만 공부', scope: 'once',
  changes: [
    { kind: 'move', taskId: 'a', subjectId: 'toeic', materialId: 'rc', sectionId: null, title: '토익 RC 기본서', before: place(1, '09:00', 90, '159~168쪽'), after: place(2, '10:00', 90, '159~168쪽'), why: '그날 공부할 수 있는 시간을 넘어요' },
    { kind: 'resize', taskId: 'b', subjectId: 'history', materialId: null, sectionId: null, title: '한능검 복습', before: place(1, '11:00', 90, '1~30쪽'), after: place(1, '11:00', 60, '1~20쪽'), why: '하루 한도에 맞춰 줄여요' },
    { kind: 'add', taskId: 'c', subjectId: 'history', materialId: null, sectionId: null, title: '한능검 복습', before: null, after: place(3, '11:00', 30, '21~30쪽'), why: '줄인 분량을 이어서 해요' },
    { kind: 'remove', taskId: 'd', subjectId: 'toeic', materialId: null, sectionId: null, title: '토익 단어', before: place(1, '20:00', 30), after: null, why: '마감 전에 들어갈 빈 시간이 없어요' },
  ],
  subjects: [], restDates: { add: [], remove: [] }, dayLimits: [{ date: day(1), before: null, after: 60 }],
  days: [{ date: day(1), before: 210, after: 60, limit: 60 }], minutes: [{ subjectId: 'toeic', before: 120, after: 90 }], notes: ['일정 1개(30분)는 계획에서 빠져요.'], usualLimit: 240,
}
const weight = { ...change, label: '한능검 비중 30% 늘리기', ops: [{ op: 'rest', from: day(1), to: day(1) }, { op: 'weight', subjectId: 'history', percent: 30, assumed: true, from: today, to: day(40) }], notes: ['얼마나 늘릴지 말하지 않아 기본값 30%로 계산했어요.'] }
const lasting = { ...change, label: '한능검 시험일 변경', scope: 'lasting', changes: [], dayLimits: [], days: [], minutes: [], notes: [], subjects: [{ subjectId: 'history', field: 'examDate', before: day(20), after: day(34) }] }

let browser
let server
async function check(width) {
  const chats = []
  const messages = []
  const history = []
  const calls = []
  let reply = null
  let applying = null
  /** 답을 붙잡아 두는 약속 */
  let hold = null
  let n = 0
  const say = (chatId, role, text, detail = null, status = null) => messages.push({ id: `m${++n}`, chatId, role, text, detail, status })
  const handlers = {
    status: () => ({ reason: null, used: 0.04 }),
    chat: (body) => {
      if (reply.reason) return { reason: reply.reason, used: reply.used ?? 0.05 }
      let id = body.chatId
      if (!id) { id = `chat${++n}`; chats.unshift({ id, title: body.text, updatedAt: new Date().toISOString(), memory: ['수요일 저녁은 알바'] }) }
      if (reply.detail?.kind === 'change') for (const m of messages) if (m.status === 'pending') m.status = 'replaced'
      say(id, 'user', body.text)
      say(id, 'assistant', reply.text, reply.detail, reply.detail?.kind === 'change' ? 'pending' : null)
      return { reason: null, chatId: id, used: 0.05 }
    },
    recalculate: (body) => { const m = messages.find((x) => x.id === body.messageId); m.text = '다시 계산한 변경안이에요.'; m.detail = { ...m.detail, today, ops: m.detail.ops.map((o, i) => (i === body.index ? { ...o, percent: body.percent, assumed: undefined } : o)) }; return { reason: null } },
  }
  const context = await browser.newContext({ timezoneId: 'Asia/Seoul', serviceWorkers: 'block', viewport: { width, height: 900 }, reducedMotion: 'reduce' })
  await context.route(new RegExp(`${ref}\\.supabase\\.co`), async (route) => {
    const request = route.request()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile,x-supabase-api-version' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const url = new URL(request.url())
    const name = url.pathname.split('/').at(-1)
    const json = (value, status = 200) => route.fulfill({ status, json: value, headers })
    if (name === 'user') return json(user)
    if (name === 'study-plan') { const body = request.postDataJSON(); calls.push(body); if (body.action === 'chat' && hold) { await hold; return json(handlers.chat(body)).catch(() => {}) } return json(handlers[body.action](body)) }
    if (name === 'apply_plan_change') {
      calls.push({ action: 'apply', ...request.postDataJSON() })
      if (applying) return json({ code: 'P0001', message: applying }, 400)
      const m = messages.find((x) => x.id === request.postDataJSON().message_id)
      m.status = 'applied'
      history.unshift({ id: `r${++n}`, created_at: new Date().toISOString(), task_ids: ['a', 'b', 'c', 'd'], kind: 'chat', source: 'ai', restored_at: null, label: m.detail.label, messageId: m.id })
      return json(history[0].id)
    }
    if (name === 'dismiss_plan_change') { messages.find((x) => x.id === request.postDataJSON().message_id).status = 'dismissed'; return json(null) }
    if (name === 'undo_plan_change') {
      calls.push({ action: 'undo' })
      if (applying) return json({ code: 'P0001', message: applying }, 400)
      const r = history.find((x) => x.id === request.postDataJSON().revision_id)
      r.restored_at = new Date().toISOString(); messages.find((x) => x.id === r.messageId).status = 'undone'
      return json(null)
    }
    if (name === 'ai_chats') {
      if (request.method() === 'DELETE') { const id = url.searchParams.get('id').slice(3); chats.splice(chats.findIndex((c) => c.id === id), 1); return route.fulfill({ status: 204, headers }) }
      return json(chats)
    }
    if (name === 'ai_chat_messages') return json(messages.filter((m) => `eq.${m.chatId}` === url.searchParams.get('chatId')))
    const rows = name === 'plan_revisions' ? history : tables[name] ?? []
    return json(request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows)
  })
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [`sb-${ref}-auth-token`, JSON.stringify(session)])
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits ${width}px`)
    if (shots) await page.screenshot({ path: join(shots, `ai-chat-${width}-${name}.png`), fullPage: true })
  }
  const input = page.getByLabel('AI 매니저에게 할 말')
  const ask = async (text, answer) => { reply = answer; await input.fill(text); await input.press('Enter') }
  const applied = () => calls.filter((c) => c.action === 'apply').length

  await page.goto(`http://127.0.0.1:${port}/manager`)
  await page.getByText('오늘 무료 사용량의 4%를 썼어요.').waitFor()
  await button('이번 주말은 쉴래').click()
  assert.equal(await input.inputValue(), '이번 주말은 쉴래')
  await shot('start')

  // 한도에 닿거나 AI가 실패하면 적은 말이 남고 일정은 그대로다.
  for (const [reason, text] of [['limit', '유료로 넘어가지 않고'], ['bad_answer', '규칙에 맞지 않아 쓰지 않았어요'], ['timeout', '너무 오래 걸려']]) {
    await ask('내일은 1시간만', { reason })
    await page.getByText(text).waitFor()
    assert.equal(await input.inputValue(), '내일은 1시간만')
  }
  assert.equal(messages.length, 0)

  // 답이 늦으면 늦는다고 말하고, 두 번 보내지 않는다. 서버가 끝내 답하지 않으면 멈추고 알린다.
  await page.clock.install()
  let release
  hold = new Promise((resolve) => { release = resolve })
  await ask('내일은 1시간만', { reason: 'timeout' })
  await page.getByText('요청을 읽고 일정을 계산하고 있어요.').waitFor()
  const sent = calls.filter((c) => c.action === 'chat').length
  await input.press('Enter')
  assert.ok(await button('답하는 중').isDisabled())
  await page.clock.runFor(11_000)
  await page.getByText('평소보다 오래 걸리고 있어요.').waitFor()
  await shot('slow')
  await page.clock.runFor(50_000)
  await page.getByText('너무 오래 걸려').waitFor()
  assert.equal(await input.inputValue(), '내일은 1시간만')
  assert.ok(await button('보내기').isEnabled())
  assert.deepEqual([calls.filter((c) => c.action === 'chat').length, messages.length, applied()], [sent, 0, 0])
  hold = null
  release()
  await page.clock.resume()

  // 모호하면 되묻고, 이어서 말하면 같은 대화로 보낸다.
  await ask('좀 줄여 줘', { text: '며칠을 말하는지 알려 주세요.', detail: { kind: 'question' } })
  await page.getByText('며칠을 말하는지 알려 주세요.').waitFor()
  assert.equal(await input.inputValue(), '')
  await ask('내일은 1시간만', { text: '내일 1시간까지만 공부. 일정 1개를 옮겨요.', detail: change })
  await page.getByText('일정 4개를 바꿀까요?').waitFor()
  assert.deepEqual([calls.at(-1).chatId, calls.at(-1).projectId], [chats[0].id, 'p'])
  for (const text of ['옮기는 일정', '시간이 바뀌는 일정', '새로 넣는 일정', '빼는 일정', '이번 일정만 바꿔요. 과목의 목표와 시험일은 그대로예요.', '그날 공부할 수 있는 시간을 넘어요']) await page.getByText(text, { exact: true }).waitFor()
  await page.getByText('2시간 → 1시간 30분').waitFor()
  await shot('preview')
  assert.equal(applied(), 0, 'nothing is applied before the approval')

  // 다른 기기에서 바뀌었으면 적용하지 않고, AI를 부르지 않고 다시 계산한다.
  applying = 'Plan changed; preview again'
  await button('승인하고 반영하기').click()
  await page.getByText('아무것도 바꾸지 않았어요').waitFor()
  assert.equal(await button('승인하고 반영하기').count(), 0)
  await shot('changed')
  const asked = calls.filter((c) => c.action === 'chat').length
  await button('다시 계산하기').click()
  await page.getByText('다시 계산한 변경안이에요.').waitFor()
  assert.equal(calls.filter((c) => c.action === 'chat').length, asked)
  applying = null
  await button('승인하고 반영하기').click()
  await page.getByText('승인해서 반영했어요.').waitFor()
  await page.getByText('내일 1시간까지만 공부', { exact: true }).waitFor()
  await shot('applied')

  // 그 뒤에 공부했으면 되돌리지 않는다.
  applying = 'The schedule changed after approval'
  await button('되돌리기').first().click()
  await page.getByText('되돌리지 않았어요').first().waitFor()
  applying = null
  await button('되돌리기').first().click()
  await page.getByText('반영했다가 되돌렸어요.').waitFor()
  await page.getByText('내일 1시간까지만 공부 (되돌림)').waitFor()
  assert.equal(await button('되돌리기').count(), 0)

  // 목표가 바뀌는 변경은 따로 알리고, 취소하면 그대로다.
  await ask('한능검 시험이 2주 미뤄졌어', { text: '한능검 시험일 변경. 일정은 그대로 두고 설정만 바꿔요.', detail: lasting })
  await page.getByText('과목의 목표 설정도 바뀌어요').waitFor()
  await page.getByText('한능검 시험일', { exact: true }).waitFor()
  await button('취소').click()
  await page.getByText('취소했어요. 일정은 바뀌지 않았어요.').waitFor()
  assert.equal(applied(), 2)

  // 말하지 않은 비율은 기본값이라고 보여 주고, 고르면 AI 없이 다시 계산한다. 그래도 승인 전에는 바뀌지 않는다.
  await ask('한능검 비중을 늘려 줘', { text: '한능검 비중 30% 늘리기. 일정 4개를 바꿔요.', detail: weight })
  await page.getByText('한능검 공부 시간을 얼마나 늘릴까요? (기본값)').waitFor()
  await shot('weight')
  const chatted = calls.filter((c) => c.action === 'chat').length
  await page.getByRole('button', { name: /30% 늘리기/ }).click()
  await page.getByRole('option', { name: '50% 늘리기', exact: true }).click()
  await page.getByRole('button', { name: /50% 늘리기/ }).waitFor()
  assert.deepEqual(calls.at(-1), { action: 'recalculate', messageId: messages.at(-1).id, index: 1, percent: 50 })
  assert.equal(await page.getByText('(기본값)').count(), 0)
  assert.deepEqual([calls.filter((c) => c.action === 'chat').length, applied()], [chatted, 2])
  await button('승인하고 반영하기').click()
  await page.getByText('승인해서 반영했어요.').waitFor()

  // 말로 취소하면 무엇을 되돌리는지 보여 주고, 눌러야 되돌린다.
  const undone = () => calls.filter((c) => c.action === 'undo').length
  const before = undone()
  await ask('아까 바꾼 계획 취소해 줘', { text: '마지막으로 승인한 변경은 "한능검 비중 30% 늘리기"예요.', detail: { kind: 'undo', revisionId: history[0].id, label: '한능검 비중 30% 늘리기' } })
  await button('이 변경 되돌리기').waitFor()
  await shot('undo')
  assert.equal(undone(), before)
  await button('이 변경 되돌리기').click()
  await page.getByText('되돌렸어요.', { exact: true }).waitFor()
  assert.equal(undone(), before + 1)

  // 어제 만든 변경안은 그대로 승인할 수 없다.
  await ask('내일은 1시간만', { text: '어제 계산한 변경안', detail: { ...change, today: day(-1) } })
  await page.getByText('다른 날에 계산한 변경안이라').waitFor()
  assert.equal(await button('승인하고 반영하기').count(), 0)

  await ask('지금 속도로 될까?', { text: '토익은 지금 속도라면 모자라요.', detail: { kind: 'forecast', rows: [
    { subjectId: 'toeic', until: day(40), basis: 'project', left: '', neededMinutes: 3000, measured: true, plannedMinutes: 0, dailyMinutes: 40, availableMinutes: 4800, expectedMinutes: 1500, missing: [], verdict: 'short' },
    { subjectId: 'history', until: day(19), basis: 'exam', left: '', neededMinutes: 0, measured: false, plannedMinutes: 0, dailyMinutes: null, expectedMinutes: null, verdict: 'unknown' }] } })
  await page.getByText('합격이나 점수를 보장하지 않아요.').waitFor()
  await shot('forecast')

  // 새 대화, 저장한 대화 다시 열기, 삭제
  await button('새 대화').click()
  await ask('전체 계획을 새로 짜 줘', { text: '전체 계획은 시작하는 날을 정하고 만들어요.', detail: { kind: 'full_plan' } })
  await page.getByRole('log').getByRole('button', { name: '전체 계획 만들기' }).waitFor()
  assert.equal(calls.at(-1).chatId, null)
  await page.reload()
  await page.getByText('전체 계획은 시작하는 날을 정하고 만들어요.').waitFor()
  await page.getByText('저장한 대화 2개').click()
  await page.getByRole('button', { name: /^좀 줄여 줘/ }).first().click()
  await page.getByText('며칠을 말하는지 알려 주세요.').waitFor()
  await page.getByText('이 대화에서 기억하는 내용 1개').click()
  await shot('saved')
  await button('좀 줄여 줘 대화 삭제').click()
  await button('대화 삭제').click()
  await page.getByText('저장한 대화 1개').waitFor()
  assert.equal(chats.length, 1)
  assert.equal(history.length, 2, 'the change records stay')
  await page.getByText('내일 1시간까지만 공부 (되돌림)').waitFor()
  assert.deepEqual(errors, [])
  await context.close()
}

try {
  Object.assign(process.env, { VITE_DATA_SOURCE: 'supabase', VITE_SUPABASE_URL: `https://${ref}.supabase.co`, VITE_SUPABASE_PUBLISHABLE_KEY: 'browser-fixture' })
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port, strictPort: true } })
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  for (const width of [1440, 820, 390]) { await check(width); console.log(`ai chat ${width}px ok`) }
} finally {
  await browser?.close()
  await server?.close()
  await rm(output, { recursive: true, force: true })
}
