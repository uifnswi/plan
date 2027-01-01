import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// 문제를 추천받아 일정에 넣고 결과를 적는다. 예시 데이터로 화면을, 대체 응답으로 solved.ac 장애와 저장 요청을 확인한다.
const shots = process.env.PLANNER_SCREENSHOTS
const output = await mkdtemp(join(process.cwd(), '.planner-browser-coding-'))
const port = Number(process.env.PLANNER_PORT || 4187)
const servers = []
let browser
async function serve(mode, offset) {
  Object.assign(process.env, { VITE_DATA_SOURCE: mode, VITE_SUPABASE_URL: 'https://planner-coding-test.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'browser-fixture' })
  const outDir = join(output, mode)
  await build({ logLevel: 'error', build: { outDir } })
  servers.push(await preview({ logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: port + offset, strictPort: true } }))
  return `http://127.0.0.1:${port + offset}`
}
const tools = (page, width) => {
  const dialog = page.getByRole('dialog').last()
  return {
    dialog,
    button: (name, exact = true) => page.getByRole('button', { name, exact }),
    inside: (name, exact = true) => dialog.getByRole('button', { name, exact }),
    closed: () => page.locator('dialog[open]').waitFor({ state: 'hidden' }),
    shot: async (name) => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('dialog[open]')].every((d) => d.scrollWidth <= d.clientWidth + 1)), `${name} fits ${width}px`)
      if (shots) await page.screenshot({ path: join(shots, `coding-${width}-${name}.png`) })
    },
  }
}
const choose = async (page, dialog, label, option) => { await dialog.getByRole('button', { name: label }).click(); await page.getByRole('option', { name: option, exact: true }).click() }

async function example(origin, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' })
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const { dialog, button, inside, closed, shot } = tools(page, width)
  const go = async (path) => { await page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')) }, path); await page.waitForTimeout(300) }

  // 처음에는 설정부터 묻고, 과목에 적어 둔 "백준 실버 3"을 읽어 온다.
  await page.goto(`${origin}/library`)
  await button('코딩테스트').click()
  await button('문제 추천받기').click()
  await dialog.getByRole('button', { name: /^현재 실력.*실버 III/ }).waitFor()
  assert.equal(await dialog.getByRole('radio', { name: /자동 추천/ }).isChecked(), true)
  await dialog.getByRole('radio', { name: /유형 직접 선택/ }).check()
  assert.equal(await inside('저장하기').isDisabled(), true, 'picking types needs at least one')
  await dialog.getByText('작은 문제의 답을 적어 두고').waitFor()
  await dialog.getByRole('radio', { name: /자동 추천/ }).check()
  await choose(page, dialog, /^목표 난이도/, '실버 V')
  await dialog.getByText('목표 난이도를 현재 실력과 같거나 높게 골라 주세요.').waitFor()
  await choose(page, dialog, /^현재 실력/, '잘 모르겠어요')
  await dialog.getByText(/브론즈 II의 쉬운 문제부터/).waitFor()
  await choose(page, dialog, /^현재 실력/, '실버 III')
  await choose(page, dialog, /^목표 난이도/, '골드 IV')
  await shot('settings')
  await dialog.getByLabel('하루 목표 문제 수').fill('2')
  await inside('저장하기').click()

  // 추천을 보기만 하고 닫으면 아무것도 남지 않는다.
  await choose(page, dialog, /^며칠 치/, '3일')
  await inside('추천받기').click()
  const items = dialog.locator('ol > li')
  await items.first().waitFor()
  assert.equal(await items.count(), 6)
  assert.equal(await dialog.getByText('1월 24일 일요일').count(), 0, 'rest days are skipped')
  const titles = () => items.locator('a').allTextContents()
  const first = await titles()
  assert.equal(new Set(first).size, 6)
  assert.equal(await inside(/유형 보기$/).count(), 6, 'types stay hidden')
  await inside(/유형 보기$/).first().click()
  assert.equal(await inside(/유형 보기$/).count(), 5)
  await shot('recommend')
  await inside(/다른 문제로 바꾸기/).first().click()
  await page.waitForFunction((old) => document.querySelector('dialog[open] ol a')?.textContent !== old, first[0])
  assert.ok(!first.includes((await titles())[0]), 'a replacement is new')
  await inside(/빼기$/).last().click()
  await inside('5문제 일정에 넣기').waitFor()
  await inside('닫기').click()
  await closed()
  await page.getByText('등록한 문제가 없어요.').waitFor()

  await button('문제 추천받기').click()
  await inside('추천받기').click()
  await items.first().waitFor()
  const chosen = await titles()
  await inside('2문제 일정에 넣기').click()
  await closed()
  await page.getByText('2문제를 일정에 넣었어요').waitFor()
  for (const title of chosen) await page.getByRole('link', { name: title }).waitFor()
  // 오늘 목표를 채웠으면 더 넣지 않는다.
  await button('문제 추천받기').click()
  await inside('추천받기').click()
  await dialog.getByText('고른 기간에 새로 넣을 문제가 없어요.', { exact: false }).waitFor()
  await inside('닫기').click()
  await closed()

  // 결과를 적으면 일정이 끝나고 유형이 드러난다.
  const number = chosen[0].match(/^\d+번/)[0]
  await button(`${number} 결과 적기`).click()
  await dialog.getByRole('radio', { name: /힌트 참고/ }).check()
  assert.equal(await dialog.getByLabel('공부한 시간(분)').inputValue(), '40')
  await shot('result')
  await inside('적고 일정 끝내기').click()
  await closed()
  await button(`${number} 풀이 완료`).waitFor()
  await page.getByRole('heading', { name: '유형별 기록' }).waitFor()
  await page.getByText('모두 1번 풀어 1번 성공했어요.').waitFor()
  await shot('list')

  // 일정에서도 문제를 열고 결과를 적는다.
  const second = chosen[1]
  await go('/calendar')
  await button('일간').click()
  await button('오늘').click()
  await page.waitForTimeout(200)
  await page.locator('main .cursor-pointer.text-ink').filter({ hasText: second.replace(/번 .*/, '번') }).first().click()
  await page.getByRole('link', { name: /번 문제 열기/ }).waitFor()
  await button('결과 적기').click()
  await dialog.getByRole('radio', { name: /해결 실패/ }).check()
  await shot('task-result')
  await inside('적고 일정 끝내기').click()
  await page.getByText('해결 실패', { exact: true }).first().waitFor()
  await page.keyboard.press('Escape')
  await closed()
  await go('/')
  await page.getByRole('checkbox', { name: new RegExp(`${number} .*완료`) }).first().waitFor()
  await go('/report')
  await page.getByRole('heading', { name: '코딩테스트 1문제' }).scrollIntoViewIfNeeded()
  await page.getByText(/하루 2문제 목표를 \d+일 중 0일 채웠어요/).waitFor()
  await shot('report')
  assert.deepEqual(errors, [])
  await page.close()
}

async function account(origin) {
  const uid = '00000000-0000-0000-0000-000000000001'
  const user = { id: uid, email: 'test@example.test', user_metadata: { name: '테스트' } }
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const expiry = Math.floor(Date.now() / 1000) + 3600
  const session = { access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: expiry })}.x`, refresh_token: 'x', expires_at: expiry, expires_in: 3600, token_type: 'bearer', user }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Seoul', serviceWorkers: 'block', reducedMotion: 'reduce' })
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
  const old = { number: 1000, title: 'A+B', difficulty: '브론즈 V', category: '수학', url: 'https://www.acmicpc.net/problem/1000', solvedOn: now, level: null, tags: [], kind: null, assignedFor: null, taskId: null }
  const tables = {
    projects: [{ id: 'project', name: '계획', startDate: '2026-01-01', endDate: '2028-12-31', status: 'active', autoReplan: false, dailyProblemMinimum: 1 }],
    subjects: [{ id: 'subject', projectId: 'project', name: '코딩테스트', goal: '', currentLevel: '', examDate: null, priority: 1, minimumFrequency: '', note: '', color: 'lilac', shape: 'hexagon', archivedAt: null }],
    planner_settings: [{ current_project: 'project', notifications: {}, restWeekdays: [], restDates: [] }],
    baekjoon_problems: [old],
    coding_settings: [{ subjectId: 'subject', language: 'Python', currentLevel: 8, targetLevel: 12, mode: 'pick', tags: ['dp'], minutes: 40, startTime: '19:00', levelSetAt: `${now}T00:00:00Z` }],
  }
  const calls = []
  let search = { reason: 'key_required', problems: [] }
  let assignFails = true
  await context.route(/planner-coding-test\.supabase\.co/, (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile,x-supabase-api-version' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const name = url.pathname.split('/').at(-1)
    if (name === 'user') return route.fulfill({ json: user, headers })
    if (name === 'solved-problems') {
      const { queries } = request.postDataJSON()
      return route.fulfill({ json: { reason: search.reason, pools: queries.map((q) => ({ ...q, problems: search.problems.filter((p) => p.level >= q.low && p.level <= q.high), stale: Boolean(search.reason), savedAt: search.problems.length ? '2026-12-20T00:00:00Z' : null })) }, headers })
    }
    if (url.pathname.includes('/rpc/')) {
      calls.push([name, request.postDataJSON()])
      return name === 'assign_problems' && assignFails ? route.fulfill({ status: 400, json: { message: 'Plan conflicts' }, headers }) : route.fulfill({ status: 200, json: null, headers })
    }
    const rows = tables[name] ?? []
    return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows, headers })
  })
  await context.addInitScript((value) => localStorage.setItem('sb-planner-coding-test-auth-token', value), JSON.stringify(session))
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const { dialog, button, inside, shot } = tools(page, 390)
  await page.goto(`${origin}/library`)
  await button('코딩테스트').click()
  await button('1000번 풀이 완료').waitFor()
  await page.getByText('브론즈 V · 수학').waitFor()

  // 키가 없고 저장한 문제도 없으면 연결되지 않았다고 말한다.
  await button('문제 추천받기').click()
  await inside('추천받기').click()
  await dialog.getByText(/solved\.ac 연결이 아직 설정되지 않았어요/).waitFor()
  await dialog.getByText(/저장해 둔 문제도 없어서/).waitFor()
  assert.equal(await inside(/일정에 넣기$/).count(), 0)
  await shot('not-connected')

  // 장애 때는 저장한 문제로 추천하고, 이미 푼 1000번은 나오지 않는다.
  search = { reason: 'unavailable', problems: [{ ...old, level: 8, tags: ['dp'] }, { number: 1463, title: '1로 만들기', level: 8, tags: ['dp'] }] }
  await inside('다시 고르기').click()
  await inside('추천받기').click()
  await dialog.getByText(/solved\.ac가 응답하지 않아.*12월 20일에 저장했어요/).waitFor()
  assert.deepEqual(await dialog.locator('ol a').allTextContents(), ['1463번 1로 만들기'])
  await shot('saved-problems')
  await inside('1문제 일정에 넣기').click()
  await page.getByText('일정에 넣지 못해 아무것도 바꾸지 않았어요', { exact: false }).waitFor()
  assertEntry(calls.at(-1))
  assignFails = false
  await inside('1문제 일정에 넣기').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  function assertEntry([name, body]) {
    assert.equal(name, 'assign_problems')
    assert.equal(body.project_id, 'project')
    const { date, startTime, ...rest } = body.entries[0]
    assert.deepEqual(rest, { number: 1463, title: '1로 만들기', level: 8, tags: ['dp'], kind: 'fit', subjectId: 'subject', plannedMinutes: 40, difficulty: '실버 III', category: '동적 계획법', scope: '실버 III, Python' })
    assert.deepEqual([date, startTime], [now, '19:00'])
  }
  // 예전에 표시한 완료는 풀이 결과 없이도 그대로 보인다.
  await button('1000번 풀이 완료').click()
  await dialog.getByText('풀었다고 표시했어요', { exact: false }).waitFor()
  await dialog.getByRole('radio', { name: /혼자 해결/ }).check()
  await inside('결과 적기').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  assert.deepEqual(calls.at(-1), ['record_problem_result', { project_id: 'project', problem_number: 1000, outcome: 'alone', tried_on: now, logged_seconds: 0 }])
  await context.close()
}

try {
  const mock = await serve('mock', 0)
  const server = await serve('supabase', 1)
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  const done = await Promise.allSettled([...[390, 820, 1440].map((width) => example(mock, width)), account(server)])
  for (const result of done) if (result.status === 'rejected') throw result.reason
  console.log('ok   recommendation, replacement, hidden types, results and saved problems (390, 820, 1440px)')
} finally {
  await browser?.close()
  await Promise.all(servers.map((s) => new Promise((resolve) => s.httpServer.close(resolve))))
  await rm(output, { recursive: true, force: true })
}
