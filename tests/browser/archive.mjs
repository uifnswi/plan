import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// 예시 데이터로 과목과 프로젝트의 보관, 다시 활성화, 영구 삭제를 눌러 본다.
process.env.VITE_DATA_SOURCE = 'mock'
const shots = process.env.PLANNER_SCREENSHOTS
const output = await mkdtemp(join(process.cwd(), '.planner-browser-archive-'))
const port = Number(process.env.PLANNER_PORT || 4181)
let server
let browser
try {
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port, strictPort: true } })
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  await Promise.all([390, 820, 1440].map(async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const shot = async (name) => { if (shots) await page.screenshot({ path: join(shots, `archive-${width}-${name}.png`), fullPage: true }) }
    const button = (name, exact = true) => page.getByRole('button', { name, exact })
    // 새로고침하면 예시 데이터가 처음으로 돌아가므로 앱 안에서만 옮겨 다닌다.
    const go = async (path) => { await page.evaluate((to) => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate')) }, path); await page.waitForTimeout(250) }
    await page.goto(`http://127.0.0.1:${port}/`)
    const task = page.getByRole('checkbox', { name: /^토익 / })
    await task.first().waitFor()
    const studied = await page.getByText(/중 .* 공부했어요$/).textContent()

    // 이번 주의 최소 학습 빈도. 일요일은 쉬는 날이라 매일 목표에서 빠진다.
    await go('/goals')
    const goal = (name) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name, exact: true }) })
    await goal('토익').getByText('매일, 주 6회 중 4회 달성', { exact: true }).waitFor()
    await goal('NCS').getByText('주 3회 중 1회 달성', { exact: true }).waitFor()
    assert.equal(await goal('NCS').getByRole('listitem', { name: /공부함$/ }).count(), 1)
    await go('/')
    await page.getByRole('checkbox', { name: /^NCS / }).click()
    await go('/goals')
    await goal('NCS').getByText('주 3회 중 2회 달성', { exact: true }).waitFor()
    await shot('frequency')

    // 과목 보관
    await button('토익 목표 수정').click()
    await button('과목 보관하기').click()
    await page.getByRole('heading', { name: '보관한 과목' }).waitFor()
    assert.equal(await goal('토익').getByText(/회 달성/).count(), 0, 'an archived subject is not checked')
    await shot('goals')
    await go('/')
    assert.equal(await task.count(), 0, 'an archived subject leaves the list for today')
    assert.equal((await page.getByText(/중 .* 공부했어요$/).textContent()).split('중 ')[1], studied.split('중 ')[1], 'time studied today stays')
    await button('오늘 일정 추가').click()
    await page.getByRole('dialog').getByRole('button', { name: /과목/ }).first().click()
    assert.equal(await page.getByRole('option', { name: '토익' }).count(), 0, 'new schedules cannot use it')
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape')

    await go('/library')
    assert.equal(await page.getByRole('region', { name: '토익', exact: true }).count(), 0)
    await button('보관한 과목').click()
    await page.getByRole('region', { name: '토익', exact: true }).waitFor()
    await shot('library')
    await go('/report')
    for (const part of ['과목별 시간', '학습 빈도']) await page.getByRole('region', { name: part }).getByRole('listitem').filter({ hasText: '토익 보관함' }).waitFor()
    await shot('report')
    await go('/calendar')
    const events = page.locator('main').getByText(/Part \d/)
    await page.waitForTimeout(300)
    assert.equal(await events.count(), 0)
    await button('보관한 과목').click()
    await events.first().waitFor()
    await shot('calendar')

    // 다시 활성화
    await go('/goals')
    await button('토익 다시 활성화').click()
    await page.getByRole('heading', { name: '보관한 과목' }).waitFor({ state: 'hidden' })
    await go('/')
    await task.first().waitFor()

    // 영구 삭제는 범위를 보여 주고, 확인하는 말을 적어야 한다.
    await go('/goals')
    await button('NCS 목표 수정').click()
    await button('과목 영구 삭제').click()
    await page.getByText('공부 시간과 타이머 기록').waitFor()
    assert.ok(await button('영구 삭제하기').isDisabled())
    await page.getByLabel(/계속하려면/).fill('삭제')
    assert.ok(await button('영구 삭제하기').isDisabled())
    await page.getByLabel(/계속하려면/).press('Enter')
    assert.equal(await page.getByRole('dialog').count(), 1, 'Enter does not skip the check')
    await page.getByLabel(/계속하려면/).fill('영구 삭제')
    await shot('delete')
    await button('영구 삭제하기').click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(await button('NCS 목표 수정').count(), 0)

    // 프로젝트 보관: 진행 중인 다른 프로젝트가 없으면 보관한 프로젝트를 보고 있다고 알린다.
    await go('/projects')
    await button('프로젝트 보관하기').click()
    await page.getByText('보관한 프로젝트', { exact: true }).first().waitFor()
    await go('/')
    await page.getByText('보관한 프로젝트를 보고 있어요.', { exact: false }).waitFor()
    assert.equal(await button('오늘 일정 추가').count(), 0)
    assert.equal(await task.count(), 0)
    assert.equal(await page.getByText(/밀림$/).count(), 0)
    await shot('project-today')
    await go('/goals')
    await goal('한능검').waitFor()
    await page.waitForTimeout(200)
    assert.equal(await page.getByText(/회 달성/).count(), 0, 'an archived project is not checked')
    await go('/calendar')
    assert.ok(await button('일정 추가').isDisabled())

    // 다른 프로젝트를 활성화한 뒤 보관하면 그 프로젝트로 옮겨 간다.
    await go('/projects')
    await button('2026 여름방학 학습 계획 다시 활성화').click()
    await button('2026 여름방학 학습 계획 전환하기').waitFor()
    await shot('projects')
    await button('다시 활성화').click()
    await button('프로젝트 보관하기').click()
    await page.getByRole('heading', { level: 1, name: '2026 여름방학 학습 계획' }).waitFor()
    await button('2027 겨울방학 학습 계획 열어 보기').waitFor()
    assert.deepEqual(errors, [])
    await page.close()
  }))
  console.log('Archive, reactivate and permanent deletion passed at 390, 820 and 1440px (example data).')
} finally {
  await browser?.close()
  await new Promise((resolve) => server ? server.httpServer.close(resolve) : resolve())
  await rm(output, { recursive: true, force: true })
}
