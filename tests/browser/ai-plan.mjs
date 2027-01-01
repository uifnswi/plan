import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// AI로 계획을 만들고, 미리 보고, 승인해야 저장되는지 본다. AI와 서버는 대체 응답이라 실제 모델의 답은 확인하지 않는다.
const ref = 'planner-ai-test'
const shots = process.env.PLANNER_SCREENSHOTS
if (shots) await mkdir(shots, { recursive: true })
const port = Number(process.env.PLANNER_PORT || 4193)
const output = await mkdtemp(join(process.cwd(), '.planner-browser-ai-'))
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
const entries = Array.from({ length: 20 }, (_, i) => ({ subjectId: i % 2 ? 'history' : 'toeic', ...(i % 2 ? {} : { materialId: 'rc' }), date: day(1 + Math.floor(i / 2)), startTime: i % 2 ? '10:10' : '09:00', title: i % 2 ? '한능검 복습' : '토익 RC 기본서', scope: i % 2 ? '앞에서 공부한 범위' : `${159 + i * 8}~${174 + i * 8}쪽`, plannedMinutes: 60 }))
const plan = { entries, summary: '10일 동안 20시간을 넣었어요.', advice: ['틀린 문제를 모아 다시 풀어 보세요.'], reasons: [{ subjectId: 'toeic', text: '목표 점수까지 차이가 커서 시간을 더 줬어요.' }], leftovers: [{ materialId: 'rc', amount: '42쪽' }], lowFrequency: [{ subjectId: 'history', weeks: 2 }], shortProblemDays: 0, noCodingSubject: false,
  goals: [{ subjectId: 'toeic', examDate: null, until: day(40), shortMinutes: 170, extraPerDay: 5, prepMinutes: null, laterMinutes: null }, { subjectId: 'history', examDate: day(20), until: day(19), shortMinutes: 0, extraPerDay: 0, prepMinutes: 600, laterMinutes: null }, { subjectId: 'license', examDate: day(70), until: day(40), shortMinutes: 0, extraPerDay: 0, prepMinutes: null, laterMinutes: 300 }], heavy: { actualMinutes: 70, plannedMinutes: 200 } }

let browser
let server
async function check(width) {
  const replies = { status: { reason: null, used: 0.04 }, create: { reason: 'limit', used: 0.98 }, save: { reason: 'changed' } }
  const calls = []
  const context = await browser.newContext({ timezoneId: 'Asia/Seoul', serviceWorkers: 'block', viewport: { width, height: 900 }, reducedMotion: 'reduce' })
  await context.route(new RegExp(`${ref}\\.supabase\\.co`), (route) => {
    const request = route.request()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile,x-supabase-api-version' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const name = new URL(request.url()).pathname.split('/').at(-1)
    if (name === 'user') return route.fulfill({ json: user, headers })
    if (name === 'study-plan') { const body = request.postDataJSON(); calls.push(body); return route.fulfill({ json: replies[body.action], headers }) }
    const rows = tables[name] ?? []
    return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows, headers })
  })
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [`sb-${ref}-auth-token`, JSON.stringify(session)])
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits ${width}px`)
    if (shots) await page.screenshot({ path: join(shots, `ai-plan-${width}-${name}.png`), fullPage: true })
  }

  await page.goto(`http://127.0.0.1:${port}/manager`)
  await page.getByText('AI로 만든 계획', { exact: true }).waitFor()
  // JSON 가져오기는 남아 있고 접혀 있다.
  assert.equal(await page.getByLabel('학습 계획 JSON').isVisible(), false)
  await page.getByText('고급 옵션: ChatGPT에서 만들어 가져오기').click()
  await page.getByText('아직 승인 전이에요').waitFor()
  await page.getByLabel('학습 계획 JSON').waitFor()
  await button('전체 계획 만들기').click()
  await page.getByText('오늘 무료 사용량의 4%를 썼어요.').waitFor()
  await shot('start')

  // 한도에 닿으면 안내만 하고 계획을 만들지 않는다.
  await button('AI로 계획 만들기').click()
  await page.getByText('유료로 넘어가지 않고').waitFor()
  await page.getByText('오늘 무료 사용량의 98%를 썼어요.').waitFor()
  assert.equal(await page.getByText('승인하고 추가하기').count(), 0)
  await shot('limit')

  replies.create = { reason: null, used: 0.05, plan }
  await button('AI로 계획 만들기').click()
  await page.getByText('일정 20개를 추가할까요?').waitFor()
  await page.getByText(/약 2시간 50분이 부족해요. 남는 분량: 토익 RC 기본서 42쪽\./).waitFor()
  await page.getByText(/시험 직전 복습과 실전 연습은 10시간이에요/).waitFor()
  await page.getByText(/최근 4주에는 공부한 날 평균 1시간 10분/).waitFor()
  await page.getByText(/이 계획이 끝난 뒤의 시험이라 이번 기간의 몫만 넣었어요\. 남은 약 5시간은 시험일까지/).waitFor()
  await page.getByText('AI가 쓴 공부 방법이에요').waitFor()
  await shot('preview')
  assert.ok(calls.every((c) => c.action !== 'save'), 'nothing is saved before the approval')

  // 미리 본 뒤에 바뀌었으면 저장하지 않고 다시 만들게 한다.
  await button('승인하고 추가하기').click()
  await page.getByText('저장하지 않았어요').waitFor()
  assert.ok(await button('승인하고 추가하기').isDisabled())
  await button('다시 만들기').click()
  await page.getByText('저장하지 않았어요').waitFor({ state: 'hidden' })
  await button('취소').click()
  assert.equal(await page.getByText('일정 20개를 추가할까요?').count(), 0)

  replies.save = { reason: null }
  await button('AI로 계획 만들기').click()
  await button('승인하고 추가하기').click()
  await page.getByText('일정 20개를 캘린더에 추가했어요').waitFor()
  const last = calls.at(-1)
  assert.deepEqual([last.action, last.projectId, last.from, last.dailyMinutes, last.startTime], ['save', 'p', day(1), 240, '09:00'])
  assert.deepEqual(last.entries, entries)
  assert.deepEqual(errors, [])
  await context.close()
}

try {
  Object.assign(process.env, { VITE_DATA_SOURCE: 'supabase', VITE_SUPABASE_URL: `https://${ref}.supabase.co`, VITE_SUPABASE_PUBLISHABLE_KEY: 'browser-fixture' })
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port, strictPort: true } })
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  for (const width of [1440, 820, 390]) { await check(width); console.log(`ai plan ${width}px ok`) }
} finally {
  await browser?.close()
  await server?.close()
  await rm(output, { recursive: true, force: true })
}
