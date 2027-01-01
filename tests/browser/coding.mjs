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
const form = 'https://docs.google.com/forms/d/e/browser-fixture/viewform'
async function serve(mode, offset) {
  Object.assign(process.env, { VITE_DATA_SOURCE: mode, VITE_SUPABASE_URL: 'https://planner-coding-test.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'browser-fixture', VITE_PRIVACY_FORM_URL: mode === 'supabase' ? form : 'someone@example.com' })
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
  await page.getByText('오늘 일정에 넣은 추천 문제가 없어요.').waitFor()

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
    coding_settings: [{ subjectId: 'subject', language: 'Python', currentLevel: 8, targetLevel: 12, mode: 'pick', tags: ['dp'], useTier: true, minutes: 40, startTime: '19:00', levelSetAt: `${now}T00:00:00Z` }],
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
    if (name === 'solved-ac') {
      const { action, queries } = request.postDataJSON()
      assert.equal(action, 'search')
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
  await button('1000번 풀이 기록').waitFor()
  await page.getByText('solved.ac 연결 안 됨').waitFor()
  await page.getByText('브론즈 V · 수학').waitFor()

  // 키가 없고 저장한 문제도 없으면 연결되지 않았다고 말한다.
  await button('문제 추천받기').click()
  await inside('추천받기').click()
  await dialog.getByText(/solved\.ac 연결이 아직 설정되지 않았어요/).waitFor()
  await dialog.getByText(/저장해 둔 문제도 없어서/).waitFor()
  assert.equal(await inside(/일정에 넣기$/).count(), 0)
  await shot('not-connected')

  // 조회는 됐지만 고를 문제가 없으면 까닭과 할 일을 알려 준다.
  await inside('학습 설정 바꾸기').waitFor()
  search = { reason: null, problems: [] }
  await inside('날짜 다시 고르기').click()
  await inside('추천받기').click()
  await dialog.getByText('추천할 문제를 찾지 못했어요').waitFor()
  await dialog.getByText(/이 난이도와 유형에 맞는 문제가 없었어요.*유형을 더 고르거나/).waitFor()
  await inside('학습 설정 바꾸기').waitFor()
  await shot('nothing-found')
  search = { reason: 'busy', problems: [] }
  await inside('날짜 다시 고르기').click()
  await inside('추천받기').click()
  await dialog.getByText(/조회가 몰려 불러오지 못했어요/).waitFor()
  await inside('다시 시도하기').click()
  await dialog.getByText(/조회가 몰려 불러오지 못했어요/).waitFor()
  assert.equal(await page.getByText('이 종류의 자료가 없어요').count(), 0)

  // 장애 때는 저장한 문제로 추천하고, 이미 푼 1000번은 나오지 않는다.
  search = { reason: 'unavailable', problems: [{ ...old, level: 8, tags: ['dp'] }, { number: 1463, title: '1로 만들기', level: 8, tags: ['dp'] }] }
  await inside('날짜 다시 고르기').click()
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
  await button('1000번 풀이 기록').click()
  await dialog.getByText('풀었다고 표시했어요', { exact: false }).waitFor()
  await dialog.getByRole('radio', { name: /혼자 해결/ }).check()
  await inside('결과 적기').click()
  await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  assert.deepEqual(calls.at(-1), ['record_problem_result', { project_id: 'project', problem_number: 1000, outcome: 'alone', tried_on: now, logged_seconds: 0 }])
  await context.close()
}

/** solved.ac 연결부터 해제까지. solved.ac와 Edge Function은 대체 응답이다. */
async function connection(origin, width) {
  const uid = '00000000-0000-0000-0000-000000000001'
  const user = { id: uid, email: 'test@example.test', user_metadata: { name: '테스트' } }
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const expiry = Math.floor(Date.now() / 1000) + 3600
  const session = { access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: expiry })}.x`, refresh_token: 'x', expires_at: expiry, expires_in: 3600, token_type: 'bearer', user }
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: 'Asia/Seoul', serviceWorkers: 'block', reducedMotion: 'reduce' })
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
  const assigned = { number: 2000, solvedId: 2000, label: null, link: null, title: '추천한 문제', difficulty: '실버 III', category: '동적 계획법', url: 'https://www.acmicpc.net/problem/2000', solvedOn: null, solvedSynced: false, level: 8, tags: ['dp'], kind: 'fit', assignedFor: now, taskId: null }
  const tables = {
    projects: [{ id: 'project', name: '계획', startDate: '2026-01-01', endDate: '2028-12-31', status: 'active', autoReplan: false, dailyProblemMinimum: 3 }],
    subjects: [{ id: 'subject', projectId: 'project', name: '코딩테스트', goal: '', currentLevel: '', examDate: null, priority: 1, minimumFrequency: '', note: '', color: 'lilac', shape: 'hexagon', archivedAt: null }],
    planner_settings: [{ current_project: 'project', notifications: {}, restWeekdays: [], restDates: [] }],
    baekjoon_problems: [assigned],
    coding_settings: [{ subjectId: 'subject', language: 'Python', currentLevel: 3, targetLevel: 20, mode: 'auto', tags: [], useTier: true, minutes: 40, startTime: '19:00', levelSetAt: `${now}T00:00:00Z` }],
    solved_accounts: [], solved_settings: [], solved_solves: [],
  }
  const calls = []
  const saved = []
  let ends = false
  const answer = (body) => {
    calls.push(body)
    if (body.action === 'start') return { reason: null, url: 'https://solved.ac/oauth/authorize?state=state-1' }
    if (body.action === 'finish') {
      tables.solved_accounts = [{ handle: 'tester', tier: null, tierAt: `${now}T00:00:00Z`, rating: null, solvedCount: null, tagSolved: {}, syncedAt: null }]
      tables.solved_settings = [{ autoSync: calls.findLast((c) => c.action === 'start').autoSync, startedOn: now }]
      return { reason: null }
    }
    if (body.action === 'sync') {
      if (ends) { tables.solved_accounts = []; tables.solved_solves = []; return { reason: 'ended' } }
      Object.assign(tables.solved_accounts[0], { tier: 12, rating: 1234, solvedCount: 321, syncedAt: new Date().toISOString() })
      tables.solved_solves = [
        { problemId: 2000, subId: '', number: 2000, title: '추천한 문제', label: null, link: null, level: 8, solvedOn: now },
        { problemId: 31_000, subId: '', number: 1_000_031_000, title: '다른 사이트 문제', label: '정올 1234', link: 'https://jungol.co.kr/problem/1234', level: 9, solvedOn: now },
        { problemId: 1003, subId: '', number: 1003, title: '예전에 푼 문제', label: null, link: null, level: 9, solvedOn: '2025-03-02' },
        { problemId: 1004, subId: '', number: 1004, title: '날짜 모르는 문제', label: null, link: null, level: 3, solvedOn: null },
      ]
      tables.baekjoon_problems = [{ ...assigned, solvedOn: now, solvedSynced: true }]
      return { reason: null, more: false, completed: 1, events: 3, listed: 4 }
    }
    if (body.action === 'disconnect') {
      tables.solved_accounts = []; tables.solved_solves = []; tables.solved_settings[0].autoSync = false
      tables.baekjoon_problems = [assigned]
      return { reason: null, revoked: true }
    }
    throw new Error(`unexpected action ${body.action}`)
  }
  await context.route(/^https:\/\/solved\.ac\//, (route) => route.fulfill({ contentType: 'text/html', body: `<script>location.replace('${origin}/solved/callback?code=code-1&state=state-1')</script>` }))
  await context.route(/planner-coding-test\.supabase\.co/, (route) => {
    const request = route.request()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile,x-supabase-api-version' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const name = new URL(request.url()).pathname.split('/').at(-1)
    if (name === 'user') return route.fulfill({ json: user, headers })
    if (name === 'solved-ac') return route.fulfill({ json: answer(request.postDataJSON()), headers })
    if (name === 'coding_settings' && request.method() === 'POST') { saved.push(request.postDataJSON()); Object.assign(tables.coding_settings[0], request.postDataJSON()); return route.fulfill({ status: 201, json: null, headers }) }
    if (request.method() === 'PATCH' && name !== 'projects') { assert.equal(name, 'solved_settings'); Object.assign(tables[name][0], request.postDataJSON()) }
    const rows = tables[name] ?? []
    return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows, headers })
  })
  await context.addInitScript((value) => localStorage.setItem('sb-planner-coding-test-auth-token', value), JSON.stringify(session))
  const page = await context.newPage()
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const { dialog, button, inside, closed, shot } = tools(page, width)
  const synced = () => calls.filter((c) => c.action === 'sync').length

  await page.goto(`${origin}/library`)
  await button('코딩테스트').click()
  await page.getByText('오늘 0문제 해결').waitFor()
  await button('solved.ac 연결').click()
  assert.equal(await dialog.getByRole('switch', { name: '자동 동기화' }).getAttribute('aria-checked') ?? String(await dialog.getByRole('switch', { name: '자동 동기화' }).isChecked()), 'false', 'auto sync starts off')
  await shot('connect')
  await inside('동의하고 solved.ac로 이동하기').click()

  // 돌아오면 한 번 불러오고, 인증 코드는 주소에 남지 않는다.
  await page.getByText('tester, 골드 IV').waitFor()
  assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/library')
  assert.deepEqual(calls.map((c) => c.action), ['start', 'finish', 'sync'])
  assert.deepEqual(calls[0], { action: 'start', redirectUri: `${origin}/solved/callback`, autoSync: false })
  assert.deepEqual(calls[1], { action: 'finish', code: 'code-1', state: 'state-1' })
  await page.getByText('기록을 불러오고 일정 1개를 끝냈어요.').waitFor()
  await page.getByText(/^마지막 동기화 /).waitFor()
  await page.getByText('레이팅 1,234, solved.ac에서 321문제 해결').waitFor()
  await page.getByText(/직접 정한 실력 브론즈 III.*solved\.ac 티어\(골드 IV\)를 기준으로/).waitFor()
  await page.getByText(/1문제는 solved\.ac가 푼 날짜를 알려 주지 않아/).waitFor()

  // 밖에서 푼 문제도 오늘 목표에 들어가고, 같은 문제는 한 번만 보인다.
  await page.getByText('오늘 2문제 해결').waitFor()
  const today = page.getByRole('region', { name: '오늘의 추천 문제' })
  const history = page.getByRole('region', { name: /^전체 풀이 기록 4문제/ })
  assert.deepEqual(await today.getByRole('link').allTextContents(), ['2000번 추천한 문제'])
  assert.deepEqual((await history.getByRole('link').allTextContents()).sort(), ['1003번 예전에 푼 문제', '1004번 날짜 모르는 문제', '2000번 추천한 문제', '정올 1234 다른 사이트 문제'])
  assert.equal(await history.getByRole('link', { name: /정올 1234/ }).getAttribute('href'), 'https://jungol.co.kr/problem/1234')
  await shot('connected')
  await button('지금 동기화').click()
  await page.waitForFunction(() => !document.body.innerText.includes('불러오는 중이에요'))
  assert.equal(synced(), 2)
  assert.equal(await history.getByRole('link').count(), 4)

  // 자동 동기화를 끈 동안에는 새로고침해도 불러오지 않는다.
  const reopen = async () => { await page.goto(`${origin}/library`); await button('코딩테스트').click(); await page.getByText('tester, 골드 IV').waitFor(); await page.waitForTimeout(400) }
  tables.solved_accounts[0].syncedAt = '2026-12-01T00:00:00Z'
  await page.reload()
  await page.getByText('tester, 골드 IV').waitFor()
  await page.waitForTimeout(400)
  await reopen()
  assert.equal(synced(), 2)
  await button('연결 관리').click()
  await dialog.getByRole('switch', { name: '자동 동기화' }).click()
  await page.getByText(/자동 동기화 켜짐/).waitFor()
  await shot('manage')
  await inside('닫기').click()
  await closed()
  await reopen()
  assert.equal(synced(), 3, 'auto sync runs when the screen opens')
  await reopen()
  assert.equal(synced(), 3, 'and not again within five minutes')

  // 티어를 실력으로 쓸지 직접 고른다.
  await button('학습 설정 바꾸기').click()
  assert.equal(await dialog.getByRole('radio', { name: /^solved\.ac 티어, 골드 IV/ }).isChecked(), true)
  await dialog.getByRole('button', { name: /^현재 실력.*브론즈 III/ }).waitFor()
  await shot('tier-setting')
  // 직접 정한 실력을 기준으로 바꾸면 티어와 상관없이 그 실력으로 저장한다.
  await dialog.getByRole('radio', { name: /^직접 정한 실력/ }).check()
  await inside('저장하기').click()
  await closed()
  const own = saved.at(-1)
  assert.deepEqual([own.currentLevel, own.useTier, own.targetLevel], [3, false, 20])
  await page.getByText(/직접 정한 실력 브론즈 III.*직접 정한 실력을 기준으로 지금 브론즈 III 안팎을 추천해요/).waitFor()

  // 끊으면 불러온 것이 화면에서도 사라지고 배정한 문제는 남는다.
  await button('연결 관리').click()
  await inside('연결 끊기').click()
  await shot('disconnect')
  await inside('연결 끊고 지우기').click()
  await page.getByText('연결을 끊고 불러온 기록을 지웠어요.').first().waitFor()
  await closed()
  await page.getByText('solved.ac 연결 안 됨').waitFor()
  await page.getByText('오늘 0문제 해결').waitFor()
  assert.equal(await page.getByText('정올 1234').count(), 0)
  await today.getByRole('link', { name: '2000번 추천한 문제' }).waitFor()

  // 만료된 연결은 끝났다고 알린다. 동의를 취소하면 연결하지 않는다.
  await button('solved.ac 연결').click()
  await dialog.getByRole('switch', { name: '자동 동기화' }).click()
  await inside('동의하고 solved.ac로 이동하기').click()
  await page.getByText(/자동 동기화 켜짐/).waitFor()
  assert.equal(calls.filter((c) => c.action === 'start').at(-1).autoSync, true)
  ends = true
  await button('지금 동기화').click()
  await page.getByText(/solved\.ac 연결이 끝나 불러온 기록을 지웠어요/).waitFor()
  await page.getByText('solved.ac 연결 안 됨').waitFor()
  const before = calls.length
  await page.goto(`${origin}/solved/callback?error=access_denied`)
  await page.getByText('solved.ac 연결을 취소했어요.').waitFor()
  await button('코딩테스트로 돌아가기').click()
  await page.getByText('solved.ac 연결 안 됨').waitFor()
  assert.equal(calls.length, before)
  assert.deepEqual(errors, [])
  await context.close()
}

/** 처리방침은 로그인하지 않아도 열린다. */
async function privacy(origin, without) {
  for (const width of [390, 820, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, serviceWorkers: 'block' })
    page.setDefaultTimeout(8_000)
    await page.goto(`${origin}/`)
    await page.getByRole('link', { name: '개인정보 처리방침' }).click()
    await page.getByRole('heading', { name: '개인정보 처리방침' }).waitFor()
    await page.goto(`${origin}/privacy`)
    await page.getByRole('heading', { name: 'solved.ac 계정을 연결하면' }).waitFor()
    const link = page.getByRole('link', { name: '문의 양식 열기' })
    assert.equal(await link.getAttribute('href'), form)
    await tools(page, width).shot('privacy')
    await link.scrollIntoViewIfNeeded()
    await tools(page, width).shot('privacy-contact')
    // 이메일을 잘못 넣어도 공개하지 않는다.
    await page.goto(`${without}/privacy`)
    await page.getByText('문의 양식을 아직 등록하지 않았어요.').waitFor()
    assert.equal(await link.count(), 0)
    assert.equal((await page.content()).includes('someone@example.com'), false)
    await page.close()
  }
}

try {
  const mock = await serve('mock', 0)
  const server = await serve('supabase', 1)
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  const done = await Promise.allSettled([...[390, 820, 1440].map((width) => example(mock, width)), account(server), ...[390, 820, 1440].map((width) => connection(server, width)), privacy(server, mock)])
  for (const result of done) if (result.status === 'rejected') throw result.reason
  console.log('ok   recommendation, replacement, hidden types, results and saved problems (390, 820, 1440px)')
  console.log('ok   solved.ac connect, sync, outside solves, disconnect and public privacy page (fixture API)')
} finally {
  await browser?.close()
  await Promise.all(servers.map((s) => new Promise((resolve) => s.httpServer.close(resolve))))
  await rm(output, { recursive: true, force: true })
}
