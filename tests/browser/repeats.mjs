import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// 반복 일정을 만들고, 범위를 골라 고치고 지운다. 예시 데이터로 화면을, 대체 응답으로 저장 요청과 실패를 확인한다.
const shots = process.env.PLANNER_SCREENSHOTS
const output = await mkdtemp(join(process.cwd(), '.planner-browser-repeats-'))
const port = Number(process.env.PLANNER_PORT || 4183)
const servers = []
let browser
async function serve(mode, offset) {
  Object.assign(process.env, { VITE_DATA_SOURCE: mode, VITE_SUPABASE_URL: 'https://planner-repeat-test.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'browser-fixture' })
  const outDir = join(output, mode)
  await build({ logLevel: 'error', build: { outDir } })
  servers.push(await preview({ logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: port + offset, strictPort: true } }))
  return `http://127.0.0.1:${port + offset}`
}
const tools = (page) => {
  const dialog = page.getByRole('dialog')
  return {
    dialog,
    button: (name, exact = true) => page.getByRole('button', { name, exact }),
    inside: (name, exact = true) => dialog.getByRole('button', { name, exact }),
    count: async (label) => dialog.locator('dl > div').filter({ hasText: label }).locator('dd').textContent(),
    pick: (name) => dialog.getByRole('radio', { name }).check(),
  }
}

async function example(origin, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' })
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const { dialog, button, inside, count, pick } = tools(page)
  const shot = async (name) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open]')].every((d) => d.scrollWidth <= d.clientWidth + 1)), `${name} fits ${width}px`)
    if (shots) await page.screenshot({ path: join(shots, `repeats-${width}-${name}.png`) })
  }
  const go = async (path) => { await page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')) }, path); await page.waitForTimeout(300) }
  const event = (name) => page.locator('main .cursor-pointer.text-ink').filter({ hasText: name })
  const closed = () => dialog.waitFor({ state: 'hidden' })
  const nextDay = async () => { await button('일간').click(); await button('오늘').click(); await button('다음').click(); await page.waitForTimeout(200) }

  // 1월 21일부터 3월 4일까지 43일 가운데 쉬는 날 7일은 빼고 만든다.
  await page.goto(origin)
  await button('오늘 일정 추가').click()
  await dialog.getByRole('button', { name: /^과목/ }).click()
  await page.getByRole('option', { name: '토익' }).click()
  await dialog.getByLabel('할 공부').fill('반복 단어')
  await dialog.getByLabel('공부할 시간(분)').fill('30')
  await dialog.getByRole('button', { name: /^반복/ }).click()
  await page.getByRole('option', { name: '매일' }).click()
  await inside('만들 일정 확인하기').click()
  await inside('36개 추가하기').waitFor()
  assert.equal(await count('제외할 날짜'), '7개')
  await dialog.getByText('1월 24일 일요일').waitFor()
  assert.equal(await dialog.getByText('쉬는 날', { exact: true }).count(), 7)
  await shot('create')
  await inside('돌아가기').click()
  assert.equal(await dialog.getByLabel('할 공부').inputValue(), '반복 단어', 'going back keeps the form')
  await inside('만들 일정 확인하기').click()
  await inside('36개 추가하기').click()
  await closed()
  await page.getByText('반복 일정 36개를 추가했어요').waitFor()
  const today = page.getByRole('checkbox', { name: /반복 단어/ })
  await today.first().waitFor()
  await today.first().click()

  // 이후 일정만 고친다.
  await go('/calendar')
  await nextDay()
  await event('반복 단어').first().click()
  await dialog.getByLabel('할 공부').fill('반복 문법')
  await inside('저장하기').click()
  await dialog.getByRole('radio', { name: /전체 반복 일정.*35개/ }).waitFor()
  await pick(/이 일정 및 이후 일정/)
  await shot('change')
  await inside('35개 바꾸기').click()
  await closed()
  await event('반복 문법').first().waitFor()

  // 하나만 고치면 나머지는 그대로다.
  await event('반복 문법').first().click()
  await dialog.getByLabel('할 공부').fill('하루만')
  await inside('저장하기').click()
  await inside('이 일정만 바꾸기').click()
  await closed()
  await event('하루만').first().waitFor()
  await button('다음').click()
  await event('반복 문법').first().waitFor()

  // 끌면 범위를 고를 때까지 옮기지 않는다.
  if (width === 1440) {
    await button('주간').click()
    await page.waitForTimeout(300)
    await event('하루만').first().evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const from = await event('하루만').first().boundingBox()
    await page.mouse.move(from.x + 20, from.y + 8)
    await page.mouse.down()
    await page.mouse.move(from.x + 20, from.y + 60, { steps: 8 })
    await page.mouse.up()
    await dialog.getByText('어디까지 바꿀까요?').waitFor()
    await inside('그대로 두기').click()
    await closed()
    assert.ok(Math.abs((await event('하루만').first().boundingBox()).y - from.y) < 2, 'the schedule returns to its place')
    await button('일간').click()
  }

  // 완료한 일정은 남기고 모두 지운다.
  await nextDay()
  await event('하루만').first().click()
  await inside('일정 삭제').click()
  await pick(/전체 반복 일정/)
  await dialog.getByText('완료한 일정').waitFor()
  assert.deepEqual([await count('삭제할 일정'), await count('그대로 둘 일정')], ['35개', '1개'])
  await shot('delete')
  await inside('35개 삭제하기').click()
  await closed()
  assert.equal(await event('하루만').count(), 0)
  await button('이전').click()
  await event('반복 단어').first().waitFor()

  // 고정 일정: 겹치는 날은 빼되, 원하면 함께 만든다.
  await button('일정 추가').click()
  await inside('고정 일정').click()
  await dialog.getByLabel('이름').fill('동아리')
  await dialog.getByRole('checkbox', { name: /까지 매주 목요일에 반복/ }).check()
  await inside('만들 일정 확인하기').click()
  await dialog.getByText(/^다른 일정과 겹침/).first().waitFor()
  const all = Number.parseInt(await count('만들 일정')) + Number.parseInt(await count('제외할 날짜'))
  await shot('fixed')
  await dialog.getByRole('checkbox', { name: '다른 일정과 겹치는 날도 추가하기' }).check()
  assert.equal(all, 7)
  await inside('7개 추가하기').click()
  await closed()
  await event('동아리').first().click()
  await inside('일정 삭제').click()
  await pick(/이 일정 및 이후 일정/)
  await inside('7개 삭제하기').click()
  await closed()
  await page.waitForTimeout(200)
  assert.equal(await event('동아리').count(), 0)
  assert.deepEqual(errors, [])
  await page.close()
}

async function account(origin) {
  const uid = '00000000-0000-0000-0000-000000000001'
  const user = { id: uid, email: 'test@example.test', user_metadata: { name: '반복' } }
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const expiry = Math.floor(Date.now() / 1000) + 3600
  const session = { access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: expiry })}.x`, refresh_token: 'x', expires_at: expiry, expires_in: 3600, token_type: 'bearer', user }
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
  const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
  const tasks = [0, 7, 14, 21].map((n, i) => ({
    id: `task-${i}`, subjectId: 'subject', materialId: null, sectionId: null, date: day(n), startTime: '10:00', title: '주간 정리', scope: '', plannedMinutes: 30,
    studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0, locked: i === 1, repeatId: 'group', subjects: { projectId: 'project' },
  }))
  const tables = {
    projects: [{ id: 'project', name: '프로젝트', startDate: day(-10), endDate: day(60), status: 'active', availableMinutes: null, autoReplan: false }],
    subjects: [{ id: 'subject', projectId: 'project', name: '수학', goal: '', currentLevel: '', examDate: null, priority: 1, minimumFrequency: '', color: 'sky', shape: 'clover', archivedAt: null }],
    planner_settings: [{ current_project: 'project', notifications: {}, restWeekdays: [], restDates: [] }], study_tasks: tasks,
    plan_revisions: [{ task_ids: ['task-3'] }],
  }
  const calls = []
  const reads = []
  let fail = true
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce', serviceWorkers: 'block' })
  page.setDefaultTimeout(8_000)
  await page.route('https://planner-repeat-test.supabase.co/**', (route) => {
    const request = route.request()
    const name = new URL(request.url()).pathname.split('/').at(-1)
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile,x-supabase-api-version' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (name === 'user') return route.fulfill({ json: user, headers })
    if (name === 'change_repeated_tasks') {
      calls.push(request.postDataJSON())
      if (fail) return route.fulfill({ status: 400, json: { message: 'Some schedules changed; preview again' }, headers })
      return route.fulfill({ status: 204, headers })
    }
    reads.push(name)
    const rows = tables[name] ?? []
    return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows, headers })
  })
  await page.addInitScript((value) => localStorage.setItem('sb-planner-repeat-test-auth-token', value), JSON.stringify(session))
  const { dialog, inside, count, pick } = tools(page)
  await page.goto(`${origin}/calendar`)
  await page.getByText('주간 정리').first().waitFor()
  assert.ok(!reads.includes('plan_revisions'), 'the calendar opens without reading repeat guards')
  await page.getByText('주간 정리').first().click()
  await dialog.getByLabel('할 공부').fill('주간 복습')
  await inside('저장하기').click()
  await pick(/전체 반복 일정/)
  await dialog.getByText('잠긴 일정').waitFor()
  await dialog.getByText('자동 재조정으로 옮긴 일정').waitFor()
  assert.deepEqual([await count('바꿀 일정'), await count('그대로 둘 일정')], ['2개', '2개'])
  await inside('2개 바꾸기').click()
  await dialog.getByText('저장하지 못해 아무것도 바꾸지 않았어요.', { exact: false }).first().waitFor()
  fail = false
  await inside('2개 바꾸기').click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1], {
    project_id: 'project', today, change: { title: '주간 복습' },
    targets: [0, 2].map((i) => ({ id: `task-${i}`, date: tasks[i].date, startTime: '10:00', plannedMinutes: 30 })),
  })
  await page.close()
}

try {
  const mock = await serve('mock', 0)
  const supabase = await serve('supabase', 1)
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  await Promise.all([...[390, 820, 1440].map((width) => example(mock, width)), account(supabase)])
  console.log('Repeat creation, scoped edits and deletion passed at 390, 820 and 1440px (example data), and a failed save changes nothing (fixture API).')
} finally {
  await browser?.close()
  await Promise.all(servers.map((server) => new Promise((resolve) => server.httpServer.close(resolve))))
  await rm(output, { recursive: true, force: true })
}
