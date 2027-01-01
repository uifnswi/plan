import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// 계정 모드의 대체 응답으로 지난 기간 리포트, 보관 기간과 재조정의 달성률, 시간대를 확인한다. 오늘은 2027-01-20(수)로 고정한다.
const ref = 'planner-report-test'
process.env.VITE_DATA_SOURCE = 'supabase'
process.env.VITE_SUPABASE_URL = `https://${ref}.supabase.co`
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'browser-fixture'
process.env.VITE_PUSH_VAPID_PUBLIC_KEY = ''
const shots = process.env.PLANNER_SCREENSHOTS
const NOW = new Date('2027-01-20T03:00:00Z')

const uid = '00000000-0000-0000-0000-000000000001'
const user = { id: uid, email: 'test@example.test', user_metadata: { name: '브라우저 테스트' } }
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expiry = Math.floor(NOW / 1000) + 36_000
const session = { access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: expiry })}.x`, refresh_token: 'x', expires_at: expiry, expires_in: 36_000, token_type: 'bearer', user }

const subject = (id, name, minimumFrequency, color, shape) => ({ id, name, minimumFrequency, color, shape, projectId: 'project', goal: '목표', currentLevel: '입문', examDate: null, priority: 1, note: '', archivedAt: null })
const task = (id, subjectId, date, values = {}) => ({ id, subjectId, date, title: id, scope: '', startTime: '09:00', plannedMinutes: 60, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0, materialId: null, sectionId: null, locked: false, subjects: { projectId: 'project' }, ...values })
const tables = {
  projects: [{ id: 'project', name: '겨울 계획', startDate: '2026-12-01', endDate: '2027-02-28', status: 'active', availableMinutes: null, autoReplan: false, dailyProblemMinimum: 1 }],
  subjects: [subject('math', '수학', '주 2회', 'sky', 'scallop'), subject('english', '영어', '매일', 'lime', 'clover')],
  study_tasks: [
    task('수학 끝냄', 'math', '2027-01-11', { done: true, doneOn: '2027-01-11', loggedSeconds: 3600 }),
    task('수학 옮김', 'math', '2027-01-19', { done: true, doneOn: '2027-01-19', loggedSeconds: 1800 }),
    task('수학 보관 중', 'math', '2027-01-14'),
    task('수학 밤', 'math', '2027-01-15', { studiedSeconds: 1200 }),
    task('영어', 'english', '2027-01-13', { done: true, doneOn: '2027-01-13', loggedSeconds: 1200 }),
    task('작년', 'english', '2026-12-10', { done: true, doneOn: '2026-12-10', loggedSeconds: 7200 }),
  ],
  // 한국에서는 15일 0시 30분, 뉴욕에서는 14일 오전이다.
  study_sessions: [{ taskId: '수학 밤', startedAt: '2027-01-14T15:30:00Z', endedAt: '2027-01-14T15:50:00Z', creditedSeconds: null }],
  plan_revisions: [{ id: 'r', created_at: '2027-01-18T01:00:00Z', task_ids: ['x'], kind: 'replan', restored_at: null, moves: [{ id: '수학 옮김', date: '2027-01-12', time: '09:00' }] }],
  archive_periods: [{ id: 'a', projectId: null, subjectId: 'math', startedAt: '2027-01-14T01:00:00Z', endedAt: '2027-01-18T01:00:00Z', recordedAt: '2027-01-14T01:00:00Z' }],
  planner_settings: [{ current_project: 'project', notifications: { exam: true, schedule: true, missed: true, replan: true }, restWeekdays: [0], restDates: [] }],
}

const output = await mkdtemp(join(process.cwd(), '.planner-browser-report-'))
const port = Number(process.env.PLANNER_PORT || 4185)
const origin = `http://127.0.0.1:${port}`
let server
let browser
async function open(width, timezoneId) {
  const context = await browser.newContext({ timezoneId, viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
  await context.route(new RegExp(ref), (route) => {
    const request = route.request()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,prefer,accept-profile,content-profile,x-supabase-api-version' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const name = new URL(request.url()).pathname.split('/').at(-1)
    if (name === 'user') return route.fulfill({ json: user, headers })
    const rows = tables[name] ?? []
    return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows, headers })
  })
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [`sb-${ref}-auth-token`, JSON.stringify(session)])
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.clock.setFixedTime(NOW)
  await page.goto(`${origin}/report`)
  return { context, page, errors, button: (name) => page.getByRole('button', { name, exact: true }) }
}
try {
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port, strictPort: true } })
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  await Promise.all([
    ...[390, 820, 1440].map(async (width) => {
      const { context, page, errors, button } = await open(width, 'Asia/Seoul')
      const shot = async (name) => { if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: join(shots, `report-${width}-${name}.png`), fullPage: true }) } }
      const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor()
      const row = (section, name) => page.getByRole('region', { name: section }).getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) })

      // 이번 주: 옮긴 일정은 옮긴 날의 계획이기도 하다.
      await heading('이번 주 30분 공부했어요')
      await heading('계획 달성률 100%')
      assert.ok(await button('다음 주').isDisabled())
      await row('학습 빈도', '수학').getByText('주 2회 중 1회 달성').waitFor()
      await row('학습 빈도', '영어').getByText('매일, 주 6회 중 0회 달성').waitFor()
      await shot('now')

      // 지난주: 끝낸 일정 2개, 옮기기 전 자리 1개와 기록이 있는 미완료 1개. 보관 중이던 14일과 15일의 미완료 일정은 뺀다.
      await button('이전 주').click()
      await heading('지난주 1시간 40분 공부했어요')
      await page.getByText('1월 11일~1월 17일', { exact: true }).waitFor()
      await heading('계획 달성률 67%')
      await page.getByText('수학, 1월 14일부터 1월 17일까지').waitFor()
      await row('학습 빈도', '수학').getByText('2일 공부').waitFor()
      await row('학습 빈도', '수학').getByText('보관한 날이 있는 주라 목표와 비교하지 않아요').waitFor()
      assert.ok(await button('직접 선택').evaluate((el) => { const box = el.parentElement.getBoundingClientRect(); return el.getBoundingClientRect().right <= box.right + 1 }), 'every range is visible')
      await row('학습 빈도', '영어').getByText('매일, 주 6회 중 1회 달성').waitFor()
      await heading('지금 자료 진도')
      await shot('last-week')
      await button('이번 주 보기').click()
      await heading('이번 주 30분 공부했어요')
      await button('이전 주').click()

      // 보던 기간 안에서 보기를 바꾼다.
      await button('일간').click()
      await page.getByText('1월 17일', { exact: true }).waitFor()
      await button('이전 날').click()
      await button('이전 날').click()
      await heading('이날 20분 공부했어요')
      await button('월간').click()
      await heading('이번 달 2시간 10분 공부했어요')
      await heading('계획 달성률 100%')
      await shot('month')
      await button('이전 달').click()
      await heading('지난달 2시간 공부했어요')
      await page.getByText('2026년 12월 1일~2026년 12월 31일', { exact: true }).waitFor()
      await shot('december')

      // 직접 고른 기간
      await button('직접 선택').click()
      await page.getByRole('button', { name: /끝나는 날/ }).click()
      await button('다음 달').last().click()
      await page.getByRole('gridcell', { name: '2027년 1월 13일 수요일' }).click()
      await heading('이 기간에 3시간 20분 공부했어요')
      await page.getByText('막대 하나가 한 주예요').waitFor()
      await shot('custom')
      await page.getByRole('button', { name: /끝나는 날/ }).click()
      assert.ok(await page.getByRole('gridcell', { name: '2027년 1월 21일 목요일' }).isDisabled(), 'the future cannot be chosen')
      await page.keyboard.press('Escape')

      if (width === 1440) {
        await page.goto(`${origin}/settings`)
        const [download] = await Promise.all([page.waitForEvent('download'), button('전체 데이터 JSON 내보내기').click()])
        const data = JSON.parse(await readFile(await download.path(), 'utf8'))
        assert.deepEqual(data.archivePeriods, tables.archive_periods)
      }
      assert.deepEqual(errors, [])
      await context.close()
    }),
    (async () => {
      const { context, page, errors, button } = await open(820, 'America/New_York')
      await button('일간').click()
      await page.getByText('1월 19일', { exact: true }).waitFor()
      for (let i = 0; i < 5; i++) await button('이전 날').click()
      await page.getByText('1월 14일', { exact: true }).waitFor()
      await page.getByRole('heading', { name: '이날 20분 공부했어요' }).waitFor()
      assert.deepEqual(errors, [])
      await context.close()
    })(),
  ])
  console.log('Past reports passed at 390, 820 and 1440px and in two time zones (fixture API).')
} finally {
  await browser?.close()
  await new Promise((resolve) => server ? server.httpServer.close(resolve) : resolve())
  await rm(output, { recursive: true, force: true })
}
