import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

const output = await mkdtemp(join(process.cwd(), '.planner-browser-'))
const userId = '00000000-0000-0000-0000-000000000001'
const user = { id: userId, email: 'test@example.test', user_metadata: { name: '브라우저 테스트' } }
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expiry = Math.floor(Date.now() / 1000) + 3600
const session = {
  access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, exp: expiry })}.fixture`,
  refresh_token: 'browser-fixture', expires_at: expiry, expires_in: 3600, token_type: 'bearer', user,
}

process.env.VITE_DATA_SOURCE = 'supabase'
process.env.VITE_SUPABASE_URL = 'https://planner-browser-test.supabase.co'
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'browser-fixture'
process.env.VITE_PUSH_VAPID_PUBLIC_KEY = ''

let server
let browser
try {
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port: 4177, strictPort: true } })
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  const context = await browser.newContext({ timezoneId: 'Asia/Seoul', viewport: { width: 390, height: 844 } })
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
  const project = { id: 'project', name: '브라우저 검증 프로젝트', startDate: '2026-01-01', endDate: '2028-12-31', status: 'active', autoReplan: false }
  const subject = { id: 'subject', projectId: project.id, name: '한국사', goal: '목표', currentLevel: '입문', examDate: null, priority: 1,
    minimumFrequency: '', note: '', color: 'sky', shape: 'clover' }
  const task = { id: 'task', subjectId: subject.id, date: now, title: '첫 단원', scope: '1장', startTime: '09:00', plannedMinutes: 30,
    studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0 }
  const previousDay = new Date(Date.parse(now) - 86_400_000).toISOString().slice(0, 10)
  const completedEarly = { ...task, id: 'other-day-task', date: previousDay, title: '다른 날 단원', done: true, doneOn: now, loggedSeconds: 900 }
  const settings = { current_project: project.id, notifications: { exam: true, schedule: true, missed: true, replan: true }, restWeekdays: [], restDates: [] }
  let completionRequests = 0
  const reads = []
  const problems = []

  await context.route('https://planner-browser-test.supabase.co/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS', 'Access-Control-Allow-Headers': '*' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const resource = url.pathname.split('/').at(-1)
    if (request.method() === 'GET') reads.push(url)
    if (resource === 'user') return route.fulfill({ json: user, headers })
    let rows = []
    if (resource === 'projects') rows = [project]
    if (resource === 'subjects') rows = [subject]
    if (resource === 'planner_settings') rows = [settings]
    if (resource === 'baekjoon_problems') {
      if (request.method() === 'POST') {
        const item = request.postDataJSON()
        problems.push({ ...item, url: `https://www.acmicpc.net/problem/${item.number}`, solvedOn: null })
      }
      if (request.method() === 'PATCH') {
        const number = Number(url.searchParams.get('number')?.slice(3))
        Object.assign(problems.find((problem) => problem.number === number), request.postDataJSON())
      }
      rows = problems
    }
    if (resource === 'record_problem_result') {
      const { problem_number, outcome, tried_on } = request.postDataJSON()
      if (outcome !== 'failed') problems.find((problem) => problem.number === problem_number).solvedOn = tried_on
      return route.fulfill({ json: null, headers })
    }
    if (resource === 'study_tasks') {
      if (request.method() === 'PATCH') {
        completionRequests++
        Object.assign(task, request.postDataJSON())
      }
      const equalDate = url.searchParams.getAll('date')
      rows = (request.method() === 'PATCH' ? [task] : [task, completedEarly]).filter((entry) =>
        !equalDate.some((condition) => condition.startsWith('gte.') && entry.date < condition.slice(4)
          || condition.startsWith('lte.') && entry.date > condition.slice(4)
          || condition === `neq.${entry.date}`))
      if (url.searchParams.has('sectionId')) rows = []
    }
    const single = request.method() === 'PATCH' || request.headers().accept?.includes('vnd.pgrst.object')
    return route.fulfill({ json: single ? rows[0] ?? null : rows, headers })
  })
  const page = await context.newPage()
  const origin = 'http://127.0.0.1:4177'
  await page.goto(origin)
  await page.getByRole('heading', { name: '로그인' }).waitFor()
  await page.goto(origin + '/signup')
  await page.waitForURL('**/login')
  assert.equal(await page.locator('input').count(), 0, 'Google is the only way to sign in')
  await page.goto(origin + '/?error=access_denied&error_code=signup_disabled&error_description=Signups+not+allowed+for+this+instance')
  await page.getByText('이 Google 계정으로는 들어올 수 없어요').waitFor()
  if (process.env.PLANNER_SCREENSHOTS) await page.screenshot({ path: join(process.env.PLANNER_SCREENSHOTS, 'login-390.png') })
  const [authorize] = await Promise.all([
    page.waitForRequest((request) => request.url().includes('/auth/v1/authorize')),
    page.getByRole('button', { name: 'Google로 로그인' }).click(),
  ])
  const sent = new URL(authorize.url()).searchParams
  assert.deepEqual([sent.get('provider'), sent.get('prompt'), sent.get('redirect_to')], ['google', 'select_account', origin])
  await page.goto(origin + '/login')
  await page.evaluate((value) => localStorage.setItem('sb-planner-browser-test-auth-token', JSON.stringify(value)), session)
  reads.length = 0
  await page.goto(origin)
  const checkbox = page.getByRole('checkbox', { name: '한국사 첫 단원 완료' })
  await checkbox.waitFor()
  await page.getByText('30분 중 15분 공부했어요').waitFor()
  assert.equal(reads.filter((url) => url.pathname.endsWith('/projects')).length, 1, 'project bootstrap shares its list query')
  assert.equal(reads.filter((url) => url.pathname.endsWith('/materials')).length, 0, 'today has no linked materials')
  const taskReads = reads.filter((url) => url.pathname.endsWith('/study_tasks'))
  assert.equal(taskReads.filter((url) => url.searchParams.has('or')).length, 1, 'other-day rows have a single filtered query')
  assert.equal(taskReads.filter((url) => url.searchParams.has('date') && url.searchParams.get('select')?.includes('title') && !url.searchParams.has('or')).length, 1, 'today opens with a single unfiltered day range')
  await page.goto(origin + '/settings')
  await page.getByRole('switch', { name: '이 기기에 오프라인 학습 정보 저장' }).click()
  await page.goto(origin)
  await checkbox.waitFor()
  await page.waitForFunction(() => {
    const storage = Object.entries(localStorage).find(([key]) => key.endsWith(':snapshot'))
    return storage && storage[1].includes('첫 단원') && navigator.serviceWorker.controller
  })

  await context.setOffline(true)
  await page.reload()
  await checkbox.waitFor()
  await checkbox.click()
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.endsWith(':task:task')))
  assert.equal(completionRequests, 0)
  await page.reload()
  await page.waitForFunction(() => document.querySelector('[role=checkbox][aria-label="한국사 첫 단원 완료"]')?.getAttribute('aria-checked') === 'true')
  await context.setOffline(false)
  await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.endsWith(':task:task')))
  assert.equal(completionRequests, 1)
  assert.equal(task.done, true)

  await page.goto(origin + '/library')
  await page.getByRole('button', { name: '코딩테스트', exact: true }).click()
  await page.getByRole('button', { name: '문제 등록', exact: true }).click()
  await page.getByLabel('문제 번호').fill('1000')
  await page.getByLabel('제목').fill('A+B')
  await page.getByLabel('난이도').fill('브론즈 V')
  await page.getByLabel('유형').fill('수학')
  await page.getByRole('dialog').getByRole('button', { name: '저장', exact: true }).click()
  const problem = page.getByRole('link', { name: '1000번 A+B' })
  await problem.waitFor()
  assert.equal(await problem.getAttribute('href'), 'https://www.acmicpc.net/problem/1000')
  await page.getByRole('button', { name: '1000번 결과 적기' }).click()
  await page.getByRole('radio', { name: /혼자 해결/ }).check()
  await page.getByRole('dialog').getByRole('button', { name: '결과 적기', exact: true }).click()
  await page.getByRole('button', { name: '1000번 풀이 기록' }).waitFor()
  assert.equal(problems[0].solvedOn, now)
  console.log('Chromium mobile viewport: auth gate, offline reload and reconnect, and Baekjoon registration and completion passed (fixture API).')
} finally {
  await browser?.close()
  await new Promise((resolve) => server ? server.httpServer.close(resolve) : resolve())
  const resolved = await realpath(output)
  if (dirname(resolved) === await realpath(process.cwd()) && basename(resolved).startsWith('.planner-browser-')) {
    await rm(resolved, { recursive: true, force: true })
  }
}
