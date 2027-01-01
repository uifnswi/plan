import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// 예시 데이터로 화면마다 Tab을 눌러, 멈춘 곳이 테두리 없이도 눈에 보이게 바뀌는지 그림으로 비교한다.
process.env.VITE_DATA_SOURCE = 'mock'
const shots = process.env.PLANNER_SCREENSHOTS
if (shots) await mkdir(shots, { recursive: true })
const output = await mkdtemp(join(process.cwd(), '.planner-browser-focus-'))
const port = Number(process.env.PLANNER_PORT || 4191)
const screens = ['/', '/calendar', '/goals', '/library', '/report', '/projects', '/manager', '/settings', '/focus', '/login', '/privacy']
let server
let browser
try {
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port, strictPort: true } })
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  const problems = []
  let total = 0
  const check = async (path) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Seoul', reducedMotion: 'reduce', serviceWorkers: 'block' })
    await page.goto(`http://127.0.0.1:${port}${path}`)
    await page.waitForLoadState('networkidle')
    const seen = new Set()
    for (let i = 0; i < 45; i++) {
      await page.keyboard.press('Tab')
      // 나타나는 움직임이 끝난 다음에 잰다.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      const at = await page.evaluate(() => {
        const el = document.activeElement
        if (!el || el === document.body) return null
        el.scrollIntoView({ block: 'center', inline: 'center' })
        window.order ??= new Map()
        if (!window.order.has(el)) window.order.set(el, window.order.size)
        const { x, y, width, height } = el.getBoundingClientRect()
        return { id: window.order.get(el), name: `${el.tagName} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}`, outline: getComputedStyle(el).outlineStyle, clip: { x, y, width, height } }
      })
      if (!at || seen.has(at.id)) break
      seen.add(at.id); total++
      const { x, y, width, height } = at.clip
      const left = Math.max(0, x); const top = Math.max(0, y)
      const clip = { x: left, y: top, width: Math.min(1280, x + width) - left, height: Math.min(900, y + height) - top }
      if (clip.width < 1 || clip.height < 1) { problems.push(`${path} ${at.name}: 화면 밖`); continue }
      const on = await page.screenshot({ clip })
      if (shots && i === (path === '/library' ? 16 : 9)) await page.screenshot({ path: join(shots, `focus-${path.slice(1) || 'today'}.png`) })
      await page.evaluate(() => { document.documentElement.dataset.pointer = '' })
      const off = await page.screenshot({ clip })
      await page.evaluate(() => { delete document.documentElement.dataset.pointer })
      // 얼마나 많은 점이 눈에 띄게 달라졌는지 센다.
      const changed = await page.evaluate(async (images) => {
        const [a, b] = await Promise.all(images.map(async (image) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob())
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
          context.drawImage(bitmap, 0, 0)
          return context.getImageData(0, 0, bitmap.width, bitmap.height).data
        }))
        let n = 0
        for (let p = 0; p < a.length; p += 4) if (Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]) > 40) n++
        return n / (a.length / 4)
      }, [on.toString('base64'), off.toString('base64')])
      if (changed < 0.1) problems.push(`${path} ${at.name}: ${(changed * 100).toFixed(1)}%만 바뀜`)
      if (at.outline !== 'none') problems.push(`${path} ${at.name}: 테두리`)
    }
    if (!seen.size) problems.push(`${path}: Tab으로 갈 곳이 없음`)
    await page.close()
  }
  for (let i = 0; i < screens.length; i += 4) await Promise.all(screens.slice(i, i + 4).map(check))
  console.log(`${total} stops on ${screens.length} screens`)
  if (problems.length) { console.log(problems.join('\n')); process.exitCode = 1 }
} finally {
  await browser?.close()
  await new Promise((resolve) => server ? server.httpServer.close(resolve) : resolve())
  await rm(output, { recursive: true, force: true })
}
