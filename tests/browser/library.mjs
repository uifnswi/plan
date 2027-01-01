import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { build, preview } from 'vite'

// 실제 Supabase 대신 메모리 서버로 업로드, 열람, 기기 저장, 로그아웃, 교재와 재생목록 조회를 확인한다.
const ref = 'planner-files-test'
process.env.VITE_DATA_SOURCE = 'supabase'
process.env.VITE_SUPABASE_URL = `https://${ref}.supabase.co`
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'browser-fixture'
process.env.VITE_PUSH_VAPID_PUBLIC_KEY = 'browser-fixture'
const shots = process.env.PLANNER_SCREENSHOTS
if (shots) await mkdir(shots, { recursive: true })

const uid = '00000000-0000-0000-0000-000000000001'
const user = { id: uid, email: 'test@example.test', user_metadata: { name: '파일 테스트' } }
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expiry = Math.floor(Date.now() / 1000) + 3600
const session = { access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: expiry })}.x`, refresh_token: 'x', expires_at: expiry, expires_in: 3600, token_type: 'bearer', user }

function pdf(objects) {
  const chunks = [Buffer.from('%PDF-1.4\n')]
  const offsets = []
  let length = chunks[0].length
  const push = (data) => { chunks.push(data); length += data.length }
  objects.forEach((object, i) => { offsets.push(length); push(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(object), Buffer.from('\nendobj\n')])) })
  const start = length
  push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`))
  return Buffer.concat(chunks)
}
const stream = (data, dict = '') => Buffer.concat([Buffer.from(`<<${dict}/Length ${data.length}>>stream\n`), Buffer.from(data), Buffer.from('\nendstream')])
const head = (pages, resources) => ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${'3 0 R '.repeat(pages)}]/Count ${pages}>>`,
  `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<<${resources}>>>>`]
const plain = pdf([...head(3, '/Font<</F1 5 0 R>>'), stream('BT /F1 40 Tf 60 700 Td (Plain page) Tj ET'), '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'])
const utf16 = [...'글꼴을 넣지 않은 한글'].map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')
const korean = pdf([...head(1, '/Font<</F1 5 0 R>>'), stream(`BT /F1 40 Tf 60 700 Td <${utf16}> Tj ET`),
  '<</Type/Font/Subtype/Type0/BaseFont/HYSMyeongJo-Medium/Encoding/UniKS-UCS2-H/DescendantFonts[6 0 R]>>',
  '<</Type/Font/Subtype/CIDFontType0/BaseFont/HYSMyeongJo-Medium/CIDSystemInfo<</Registry(Adobe)/Ordering(Korea1)/Supplement 1>>/FontDescriptor 7 0 R>>',
  '<</Type/FontDescriptor/FontName/HYSMyeongJo-Medium/Flags 6/FontBBox[0 -148 1001 880]/ItalicAngle 0/Ascent 880/Descent -148/CapHeight 700/StemV 60>>'])

/** 쪽마다 글이 다른 PDF. 글은 [x, y, 글] 줄의 목록이다. */
const book = (pages, extra = '') => pdf(['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]/Count ${pages.length}>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ...pages.flatMap((lines, i) => [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]${extra}/Contents ${5 + i * 2} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`, stream(lines.map(([x, y, text, size = 20]) => `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`).join('\n'))])])

const output = await mkdtemp(join(process.cwd(), '.planner-browser-files-'))
const origin = `http://127.0.0.1:${process.env.PLANNER_PORT || 4178}`
let server
let browser
const failures = []

async function open({ content = null, serviceWorkers = 'block', viewport = { width: 1200, height: 900 }, usedBytes = 1_000_000, files = {}, material: values = {}, tasks = [], lookup, places = [] } = {}) {
  const context = await browser.newContext({ timezoneId: 'Asia/Seoul', serviceWorkers, viewport })
  const material = { id: 'material', subjectId: 'subject', kind: 'textbook', title: '한국사 기본서', source: '교재', unit: '쪽', total: 300, completed: 0, sections: [], content, subjects: { projectId: 'project' }, ...values }
  const state = { material, files: new Map(Object.entries(files)), downloads: 0, removed: [], uploads: new Map(), breakPatch: 0, patches: [], offsets: [], downloadStatus: 0, places, saves: [], failPlaces: false }
  const rows = {
    projects: [{ id: 'project', name: '파일 검증', startDate: '2026-01-01', endDate: '2028-12-31', status: 'active' }],
    subjects: [{ id: 'subject', projectId: 'project', name: '한국사', goal: '', currentLevel: '', examDate: null, priority: 1, minimumFrequency: '', note: '', color: 'sky', shape: 'clover' }],
    planner_settings: [{ current_project: 'project', notifications: {}, restWeekdays: [], restDates: [] }],
    materials: [material],
    study_tasks: tasks,
  }
  await context.route(/planner-files-test(\.storage)?\.supabase\.co/, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,x-upsert,cache-control,prefer,accept-profile,content-profile,tus-resumable,upload-length,upload-metadata,upload-offset,x-supabase-api-version', 'Access-Control-Expose-Headers': '*, Location, Upload-Offset, Upload-Length' }
    const json = (value, status = 200) => route.fulfill({ status, json: value, headers })
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.pathname.includes('/upload/resumable')) {
      const tus = { ...headers, 'Tus-Resumable': '1.0.0' }
      if (method === 'POST') {
        const metadata = Object.fromEntries(request.headers()['upload-metadata'].split(',').map((pair) => pair.split(' ')).map(([k, v]) => [k, Buffer.from(v, 'base64').toString()]))
        const id = String(state.uploads.size + 1)
        const body = request.postDataBuffer() ?? Buffer.alloc(0)
        state.uploads.set(id, { name: metadata.objectName, size: Number(request.headers()['upload-length']), data: body })
        return route.fulfill({ status: 201, headers: { ...tus, Location: `${url.origin}/storage/v1/upload/resumable/${id}`, 'Upload-Offset': String(body.length) } })
      }
      const upload = state.uploads.get(url.pathname.split('/').at(-1))
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { ...tus, 'Upload-Offset': String(upload.data.length), 'Upload-Length': String(upload.size) } })
      if (state.breakPatch) return route.fulfill({ status: 403, headers: tus })
      state.offsets.push(Number(request.headers()['upload-offset']))
      upload.data = Buffer.concat([upload.data, request.postDataBuffer()])
      if (upload.data.length === upload.size) state.files.set(upload.name, upload.data)
      return route.fulfill({ status: 204, headers: { ...tus, 'Upload-Offset': String(upload.data.length) } })
    }
    if (url.pathname.startsWith('/storage/v1/object')) {
      const name = decodeURIComponent(url.pathname.split('/study-materials/')[1] ?? '')
      if (method === 'DELETE') {
        const { prefixes } = request.postDataJSON()
        for (const path of prefixes) { state.files.delete(path); state.removed.push(path) }
        return json([])
      }
      if (method === 'POST') { state.files.set(name, plain); return json({ Key: name, Id: 'x' }) }
      state.downloads++
      if (state.downloadStatus) return json({ statusCode: String(state.downloadStatus), error: 'x', message: 'x' }, 400)
      const body = state.files.get(name)
      return body ? route.fulfill({ body, contentType: 'application/pdf', headers }) : json({ statusCode: '404', error: 'not_found', message: 'Object not found' }, 400)
    }
    if (url.pathname.startsWith('/functions/')) {
      const reply = lookup(request.postDataJSON())
      return reply.events
        ? route.fulfill({ body: reply.events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), headers: { ...headers, 'Content-Type': 'text/event-stream' } })
        : json(reply.json, reply.status)
    }
    const resource = url.pathname.split('/').at(-1)
    if (resource === 'user') return json(user)
    if (resource === 'logout') return route.fulfill({ status: 204, headers })
    if (resource === 'storage_usage') return json({ usedBytes, ownBytes: 1_000_000, quotaBytes: 1_000_000_000, fileLimitBytes: 52_428_800 })
    if (resource === 'unused_material_files') return json([])
    if (/viewing_place/.test(resource) && state.failPlaces) return json({ message: 'x' }, 500)
    if (resource === 'viewing_places') return json(state.places)
    if (resource === 'save_viewing_place') {
      const { viewed_item: item, viewed_place: place, age_ms: age } = request.postDataJSON()
      state.saves.push([item, place])
      const seenAt = new Date(Date.now() - age).toISOString()
      const at = state.places.findIndex((p) => p.item === item)
      if (at < 0) state.places.push({ item, place, seenAt })
      else if (state.places[at].seenAt <= seenAt) state.places[at] = { item, place, seenAt }
      return route.fulfill({ status: 204, headers })
    }
    if (resource === 'materials' && method === 'PATCH' && state.failSaves) return json({ message: 'x' }, 500)
    if (resource === 'materials' && method === 'PATCH') { Object.assign(material, request.postDataJSON()); state.patches.push(request.postDataJSON()) }
    if (resource === 'materials' && method === 'DELETE') rows.materials = []
    if (resource === 'study_tasks' && method === 'PATCH') Object.assign(tasks.find((t) => url.searchParams.get('id') === `eq.${t.id}`), request.postDataJSON())
    if (resource === 'study_tasks' && url.searchParams.get('done') === 'eq.true') return json(tasks.filter((t) => t.done && t.sectionId))
    if (resource === 'study_tasks' && method === 'POST') { tasks.push({ ...taskRow, id: `task-${tasks.length}`, ...request.postDataJSON() }); return json(tasks.at(-1)) }
    if (resource === 'study_tasks' && url.searchParams.get('id')) return json(tasks.find((t) => url.searchParams.get('id') === `eq.${t.id}`))
    const found = method === 'DELETE' ? [{ id: 'material' }] : rows[resource] ?? []
    return json(request.headers().accept?.includes('vnd.pgrst.object') ? found[0] ?? null : found)
  })
  await context.addInitScript(([key, value]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(key, value); sessionStorage.setItem('seeded', '1') } }, [`sb-${ref}-auth-token`, JSON.stringify(session)])
  const page = await context.newPage()
  page.on('pageerror', (error) => failures.push(error.message))
  return { context, page, state }
}
const drawn = (page) => page.waitForFunction(() => {
  const canvas = document.querySelector('canvas')
  if (!canvas?.width) return false
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < data.length; i += 4) if (data[i] < 128) return true
  return false
}, null, { timeout: 15_000 })
const file = (name, data, extra = {}) => ({ content: { type: 'file', name, mimeType: 'application/pdf', size: data.length, path: `${uid}/material/v1`, ...extra }, files: { [`${uid}/material/v1`]: data } })
const shot = (page, name) => shots ? page.screenshot({ path: join(shots, `${name}.png`) }) : undefined
const big = (size) => { const data = Buffer.alloc(size, 32); plain.copy(data); return data }
const edit = async (page) => { await page.goto(`${origin}/library`); await page.getByRole('button', { name: '한국사 기본서 수정' }).click() }

const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
const taskRow = { id: 'task', subjectId: 'subject', materialId: 'material', sectionId: null, date: now, title: '한국사 공부', scope: '', startTime: '09:00', plannedMinutes: 30, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0, locked: false }
const pick = async (page, name) => { const button = page.getByRole('button', { name }); await button.click(); return page.getByRole('option').allInnerTexts() }

const fakeYouTube = async (context) => {
  await context.route(/youtube-nocookie/, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
  await context.route('**/iframe_api', (route) => route.fulfill({ contentType: 'text/javascript', body: `
    window.loads = []
    window.starts = []
    window.seconds = 0
    window.YT = { Player: class {
      constructor(frame, { events }) {
        window.fire = (name, data) => events[name]({ data })
        setTimeout(() => { events.onReady(); window.ready = true })
      }
      getCurrentTime() { return window.seconds }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=' + window.loads.at(-1) }
      loadVideoById({ videoId, startSeconds }) { window.loads.push(videoId); window.starts.push(startSeconds); window.seconds = startSeconds; window.fire(window.blocked ? 'onAutoplayBlocked' : 'onStateChange', 1) }
      playVideo() { window.fire('onStateChange', 1) }
      destroy() {}
    } }
    window.onYouTubeIframeAPIReady()` }))
}

const received = async (page, button) => {
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()])
  return { name: download.suggestedFilename(), data: await readFile(await download.path()) }
}

const cases = {
  async keepsRecords() {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1100 }, { width: 390, height: 844 }]) {
      const tasks = [{ ...taskRow, title: '지울 공부', studiedSeconds: 1800, loggedSeconds: 600, done: true, doneOn: now, sectionId: 'one' }, { ...taskRow, id: 'other', title: '남길 공부', startTime: '11:00' }]
      const { context, page } = await open({ viewport, tasks, material: { sections: [{ id: 'one', title: '1장', range: '', done: false }] } })
      const sessions = [{ id: 'session', kind: 'study', startedAt: `${now}T01:00:00Z`, endedAt: `${now}T01:30:00Z`, creditedSeconds: null }]
      const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
      const kept = []
      let deletes = 0
      let refuse = true
      await context.route(/rest\/v1\/(study_tasks|deleted_task_records|study_sessions)/, (route) => {
        const request = route.request()
        const url = request.url()
        if (url.includes('deleted_task_records') && request.method() === 'GET') return route.fulfill({ json: kept, headers })
        if (url.includes('study_sessions') && url.includes('kind=eq.study')) return route.fulfill({ json: kept.length ? [] : sessions.map((s) => ({ ...s, taskId: 'task' })), headers })
        if (!url.includes('study_tasks') || request.method() !== 'DELETE') return route.fallback()
        deletes++
        if (refuse) return route.fulfill({ status: 500, json: { message: 'x' }, headers })
        kept.push({ ...tasks[0], sessions, deletedAt: `${now}T02:00:00Z` })
        tasks.splice(0, 1)
        return route.fulfill({ json: { id: 'task' }, headers })
      })
      await page.goto(origin)
      await page.getByText('40분 공부했어요').waitFor()
      await page.goto(`${origin}/calendar`)
      const openTask = async () => {
        await page.getByRole('button', { name: '일간', exact: true }).click()
        await page.getByText('지울 공부').first().click()
        await page.getByRole('button', { name: '일정 삭제', exact: true }).click()
      }
      await openTask()
      await page.getByText('공부한 40분과 타이머 기록은 리포트에 남아요.').waitFor()
      await page.getByText('이 일정으로 완료한 단원(1장)은 미완료로 돌아가요.').waitFor()
      await page.getByRole('button', { name: '삭제하기' }).scrollIntoViewIfNeeded()
      await shot(page, `delete-${viewport.width}`)
      await page.getByRole('button', { name: '그대로 두기' }).click()
      assert.equal(deletes, 0, 'nothing is deleted before the learner confirms')
      await page.getByRole('button', { name: '일정 삭제', exact: true }).click()
      await page.getByRole('button', { name: '삭제하기' }).click()
      await page.getByText('저장하지 못해 원래대로 되돌렸어요').waitFor()
      assert.equal(await page.getByText('일정을 삭제했어요').count(), 0)
      refuse = false
      await page.goto(`${origin}/calendar`)
      await openTask()
      await page.getByRole('button', { name: '삭제하기' }).click()
      await page.getByText('일정을 삭제했어요').waitFor()
      await page.goto(origin)
      await page.getByText('30분 중 40분 공부했어요').waitFor()
      await page.goto(`${origin}/report`)
      for (const range of ['일간', '주간', '월간']) {
        await page.getByRole('button', { name: range, exact: true }).click()
        await page.getByRole('heading', { level: 1, name: /40분 공부했어요/ }).waitFor()
        await page.getByText('일정 1개 중 0개를 끝냈어요').waitFor()
      }
      await context.close()
    }
  },
  async exports() {
    const sessions = [{ id: 'session', taskId: 'task', kind: 'study', startedAt: `${now}T01:00:00Z`, endedAt: `${now}T01:20:00Z`, creditedSeconds: null }]
    for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1100 }, { width: 390, height: 844 }]) {
      const { context, page, state } = await open({ viewport, ...file('한국사 원본.pdf', plain), tasks: [{ ...taskRow, studiedSeconds: 1200 }] })
      await context.route(/rest\/v1\/study_sessions/, (route) => route.request().method() === 'GET' && !route.request().url().includes('kind=eq') && !route.request().url().includes('ended_at=is.null')
        ? route.fulfill({ json: sessions, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.fallback())
      await page.goto(`${origin}/settings`)
      const json = await received(page, page.getByRole('button', { name: '전체 데이터 JSON 내보내기' }))
      assert.match(json.name, /^학습플래너_학습데이터_\d{4}-\d\d-\d\d\.json$/)
      const text = json.data.toString()
      const data = JSON.parse(text)
      assert.equal(data.tasks.length, 1)
      assert.equal(data.timerSessions.length, 1)
      assert.equal(data.materials[0].content.name, '한국사 원본.pdf')
      for (const secret of [session.access_token, user.email, uid, 'refresh_token', 'browser-fixture']) assert.ok(!text.includes(secret), `the export must not contain ${secret}`)
      const schedule = await received(page, page.getByRole('button', { name: '일정 CSV 내보내기' }))
      assert.ok(schedule.data.toString().startsWith('\uFEFF종류,날짜'))
      const study = await received(page, page.getByRole('button', { name: '공부 기록 CSV 내보내기' }))
      assert.match(study.data.toString(), /타이머,.*,1200,파일 검증,한국사,한국사 공부/)
      const original = page.getByRole('button', { name: '한국사 기본서 원본 내려받기' })
      const pdfFile = await received(page, original)
      assert.equal(pdfFile.name, '한국사 원본.pdf')
      assert.ok(pdfFile.data.equals(plain))
      await original.scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await page.locator('#backup').evaluate((el) => el.scrollIntoView())
      await shot(page, `export-${viewport.width}`)
      state.downloadStatus = 404
      await original.click()
      await page.getByText('서버에 파일이 없어요').waitFor()
      state.downloadStatus = 0
      await page.goto(`${origin}/library`)
      await page.getByRole('button', { name: /^한국사 기본서, / }).click()
      assert.ok((await received(page, original)).data.equals(plain))
      await shot(page, `export-detail-${viewport.width}`)
      // 하나라도 읽지 못하면 빠진 데이터로 파일을 만들지 않는다.
      await context.route(/rest\/v1\/baekjoon_problems/, (route) => route.fulfill({ status: 500, json: { message: 'x' }, headers: { 'Access-Control-Allow-Origin': '*' } }))
      await page.goto(`${origin}/settings`)
      await page.getByRole('button', { name: '전체 데이터 JSON 내보내기' }).click()
      await page.getByText('데이터를 모두 읽지 못해').waitFor()
      await context.close()
    }
  },
  async pushTime() {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1100 }, { width: 390, height: 844 }]) {
      const { context, page } = await open({ viewport })
      await context.route(/rest\/v1\/push_subscriptions/, (route) => route.request().method() === 'GET'
        ? route.fulfill({ json: { daily_time: '07:00:00', weekly: true }, headers: { 'Access-Control-Allow-Origin': '*' } }) : route.fallback())
      await page.addInitScript(() => {
        Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
        const subscription = { endpoint: 'https://push.example.test/1', toJSON: () => ({ endpoint: 'https://push.example.test/1', keys: { p256dh: 'p', auth: 'a' } }) }
        navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: async () => subscription } })
      })
      await page.goto(`${origin}/settings`)
      const time = page.getByRole('button', { name: /당일 일정과 시험 알림 시간/ })
      await time.click()
      assert.match(await time.innerText(), /오전 7:00/)
      assert.equal(await page.locator('input[type="time"]').count(), 0)
      const panel = page.getByRole('dialog')
      await panel.getByRole('listbox', { name: '오전 오후' }).or(panel.getByRole('spinbutton', { name: '오전 오후' })).press('ArrowDown')
      await page.waitForTimeout(500)
      await shot(page, `push-time-${viewport.width}`)
      await panel.getByRole('button', { name: '이 시간으로 정하기' }).click()
      const saved = page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('push_subscriptions'))
      await page.getByRole('button', { name: '푸시 설정 저장' }).click()
      const [row] = [(await saved).postDataJSON()].flat()
      assert.equal(row.daily_time, '19:00')
      assert.equal(row.weekly, true)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await context.close()
    }
  },
  async renders() {
    const source = await (await browser.newContext()).newPage()
    await source.setContent('<h1 style="font:60px Malgun Gothic,sans-serif">글꼴을 넣은 한글 문서</h1>')
    const embedded = await source.pdf()
    const jpeg = await source.screenshot({ type: 'jpeg' })
    const { width, height } = source.viewportSize()
    const scan = pdf([...head(1, '/XObject<</I 5 0 R>>'), stream('595 0 0 400 0 300 cm /I Do'), stream(jpeg, `/Type/XObject/Subtype/Image/Width ${width}/Height ${height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`)])
    await source.context().close()
    await Promise.all(Object.entries({ plain, korean, embedded, scan }).map(async ([name, data]) => {
      const { context, page } = await open(file(`${name}.pdf`, data))
      await page.goto(`${origin}/library/material`)
      await drawn(page).catch(() => { throw new Error(`${name} PDF was not drawn`) })
      await shot(page, `pdf-${name}`)
      await context.close()
    }))
  },
  async reading() {
    const { context, page, state } = await open({ ...file('a.pdf', plain), viewport: { width: 390, height: 844 } })
    await page.goto(`${origin}/library/material`)
    await drawn(page)
    await page.getByRole('button', { name: '다음 쪽' }).click()
    const width = () => page.getByRole('img', { name: /쪽$/ }).locator('canvas').evaluate((canvas) => canvas.getBoundingClientRect().width)
    const before = await width()
    await page.getByRole('button', { name: '크게' }).click()
    await page.waitForFunction((w) => document.querySelector('canvas').getBoundingClientRect().width > w, before)
    await page.getByRole('button', { name: '작게' }).click()
    await page.getByRole('button', { name: '2쪽까지 공부했어요' }).click()
    await page.getByRole('button', { name: '2쪽까지 저장됨' }).waitFor()
    assert.equal(state.material.completed, 2)
    assert.equal(state.downloads <= 2, true, 'saving progress must not download the file again')
    await shot(page, 'reader-390')
    await context.close()
  },
  async searches() {
    const source = await (await browser.newContext()).newPage()
    await source.setContent(`<style>body{font:28px Malgun Gothic,sans-serif}section{break-after:page}</style>
      <section>조선의 건국 1392년<p>학습 계획을 세운다</section><section>임진왜란 <b>1592</b>년, 조선 수군<p>f(x) = a*b [TOEIC] 100%</section><section>Toeic 시험과 조선 후기</section>`)
    const korean3 = await source.pdf()
    const jpeg = await source.screenshot({ type: 'jpeg' })
    const size = source.viewportSize()
    await source.context().close()
    const scan = pdf([...head(30, '/XObject<</I 5 0 R>>'), stream('595 0 0 400 0 300 cm /I Do'), stream(jpeg, `/Type/XObject/Subtype/Image/Width ${size.width}/Height ${size.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`)])
    const field = (page) => page.getByLabel('본문에서 찾을 말')
    const status = (page) => page.getByRole('search').getByRole('status')
    const says = async (page, text) => status(page).filter({ hasText: text }).waitFor().catch(async () => { throw new Error(`expected "${text}", got "${await status(page).innerText()}"`) })
    const at = (page, n) => page.getByRole('img', { name: `한국사 기본서 ${n}쪽` }).waitFor()
    const ready = (page) => page.locator('.pdf-text span').first().waitFor({ state: 'attached' })

    for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1100 }, { width: 390, height: 844 }]) {
      const { context, page, state } = await open({ ...file('a.pdf', korean3), viewport, material: { total: 3, completed: 1 } })
      await context.grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.goto(`${origin}/library/material`)
      await at(page, 2)
      await ready(page)
      if (viewport.width === 390) await page.getByRole('button', { name: '본문 검색' }).click()
      else await page.keyboard.press('Control+f')
      await says(page, '찾을 말을 적어 주세요')
      assert.equal(await field(page).evaluate((el) => el === document.activeElement), true)
      await field(page).fill('조선')
      await says(page, '3개 중 2번째')
      await at(page, 2)
      await page.locator('.pdf-hit-now').waitFor()
      // 눌러서 연 곳에는 표시가 없고, 키보드로 옮기면 테두리 대신 칠한다.
      const look = () => page.evaluate(() => { const { outlineStyle, backgroundColor } = getComputedStyle(document.activeElement); return [outlineStyle, backgroundColor] })
      await field(page).click()
      const clicked = await look()
      assert.equal(clicked[0], 'none')
      await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab')
      await page.waitForTimeout(250)
      const tabbed = await look()
      assert.equal(tabbed[0], 'none', 'no focus ring from the keyboard')
      assert.notEqual(tabbed[1], clicked[1], 'the keyboard focus is filled instead')
      await shot(page, `pdf-search-${viewport.width}`)
      await field(page).press('Enter')
      await says(page, '3개 중 3번째'); await at(page, 3)
      await page.getByRole('button', { name: '다음 결과' }).click()
      await says(page, '3개 중 1번째'); await at(page, 1)
      await field(page).press('Shift+Enter')
      await says(page, '3개 중 3번째')
      await page.getByRole('button', { name: '이전 결과' }).click()
      await says(page, '3개 중 2번째'); await at(page, 2)
      for (const [query, result] of [['toeic', '2개 중 1번째'], ['1592년', '1개 중 1번째'], ['(x) = a*b [', '1개 중 1번째'], ['100%', '1개 중 1번째'], ['학습 계획', '1개 중 1번째'], ['고려', '일치하는 내용이 없어요'], ['   ', '찾을 말을 적어 주세요']]) {
        await field(page).fill(query)
        await says(page, result)
      }
      assert.equal(await page.locator('.pdf-hit').count(), 0)
      await field(page).fill('고려'); await says(page, '일치하는 내용이 없어요')
      await shot(page, `pdf-search-none-${viewport.width}`)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await field(page).press('Escape')
      await page.getByRole('search').waitFor({ state: 'detached' })
      await page.waitForTimeout(3300)
      assert.deepEqual(state.patches.filter((patch) => 'completed' in patch || 'sections' in patch), [], 'searching and moving does not change study progress')
      assert.equal(state.material.completed, 1)
      assert.ok(state.saves.length > 0 && state.saves.every(([item]) => item === 'pdf'), 'the last viewed page is still saved')
      assert.equal(await page.getByRole('button', { name: /쪽까지 공부했어요$|1쪽까지 저장됨/ }).count(), 1)

      if (viewport.width === 1440) {
        await page.getByLabel('쪽 번호').fill('3'); await page.getByLabel('쪽 번호').press('Enter')
        const words = page.locator('.pdf-text span', { hasText: /Toeic/ })
        await words.waitFor({ state: 'attached' })
        const box = await words.boundingBox()
        await page.mouse.move(box.x + 1, box.y + box.height / 2)
        await page.mouse.down()
        await page.mouse.move(box.x + 300, box.y + 300, { steps: 8 })
        await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 4 })
        await page.mouse.up()
        await page.keyboard.press('Control+c')
        assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^Toeic/)
        // 글자를 고르는 중에 Shift와 방향키를 눌러도 쪽이 넘어가지 않는다.
        await page.keyboard.press('Shift+ArrowLeft')
        await at(page, 3)
      }
      await context.close()
    }

    // Helvetica의 글자 폭으로 계산한 자리와 강조한 자리를 비교한다.
    const place = async (page) => page.evaluate(() => {
      const sheet = document.querySelector('.pdf-text').parentElement.getBoundingClientRect()
      const canvas = document.querySelector('canvas').getBoundingClientRect()
      const hit = document.querySelector('.pdf-hit').getBoundingClientRect()
      return { left: (hit.left - sheet.left) / sheet.width, width: hit.width / sheet.width, middle: (hit.top + hit.height / 2 - sheet.top) / sheet.height, off: Math.abs(canvas.width - sheet.width) + Math.abs(canvas.height - sheet.height), scale: sheet.width }
    })
    const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 0.012, `${label}: ${actual} is not ${expected}`)
    for (const [turned, expected] of [['', { left: 160.04 / 595, width: 88.96 / 595, middle: (842 - 712) / 842 }], ['/Rotate 90', { center: 712 / 842, middle: (160.04 + 44.48) / 595 }]]) {
      const { context, page } = await open({ ...file('a.pdf', book([[[60, 700, 'Plain page', 40]]], turned)), viewport: { width: 390, height: 844 } })
      await page.goto(`${origin}/library/material`)
      await ready(page)
      await page.getByRole('button', { name: '본문 검색' }).click()
      await field(page).fill('page'); await says(page, '1개 중 1번째')
      let scale = 0
      for (let i = 0; i < 4; i++) {
        const now = await place(page)
        assert.ok(now.scale > scale && now.off < 2, 'the page, text and highlight grow together')
        scale = now.scale
        const seen = await page.locator('.pdf-hit-now').boundingBox()
        assert.ok(seen.x + seen.width > 0 && seen.x < 390 && seen.y > 0 && seen.y < 844, 'the current result stays on screen')
        if (expected.width) { near(now.left, expected.left, 'left'); near(now.width, expected.width, 'width') }
        else near(now.left + now.width / 2, expected.center, 'center of a rotated page')
        near(now.middle, expected.middle, `middle ${turned}`)
        await shot(page, `pdf-search-zoom-${turned ? 'rotated-' : ''}${i}`)
        if (i < 3) { await page.getByRole('button', { name: '크게' }).click(); await page.waitForFunction((w) => document.querySelector('.pdf-text').parentElement.getBoundingClientRect().width > w, scale) }
      }
      await page.setViewportSize({ width: 820, height: 844 })
      await page.waitForFunction((w) => document.querySelector('.pdf-text').parentElement.getBoundingClientRect().width > w, scale)
      near((await place(page)).middle, expected.middle, 'middle after resizing')
      await context.close()
    }

    for (const [data, query, result] of [[korean, '넣지 않은 한글', '1개 중 1번째'], [scan, '조선', '글자 정보가 없는 스캔 PDF']]) {
      const { context, page } = await open({ ...file('a.pdf', data), viewport: { width: 390, height: 844 } })
      await page.goto(`${origin}/library/material`)
      await drawn(page)
      await page.getByRole('button', { name: '본문 검색' }).click()
      if (data === scan) await says(page, result)
      await field(page).fill(query); await says(page, result)
      if (data === korean) assert.equal(await page.locator('.pdf-hit').count(), 1, 'pieces on one line are marked together')
      await shot(page, data === scan ? 'pdf-search-scan-390' : 'pdf-search-no-font-390')
      await context.close()
    }
  },
  async marksExactly() {
    // 원본에서 잰 글자 자리와 강조한 자리를 비교한다. 화살표, 공백, 숫자의 폭은 화면의 대체 글꼴과 다르다.
    const source = await (await browser.newContext({ viewport: { width: 794, height: 1123 } })).newPage()
    await source.emulateMedia({ media: 'print' })
    const stops = '승촌 ↔ 대촌119안전센터 ↔ (광주대입구 → ) ↔ 동성고 ↔ 진월대주아파트 ↔ iiii WWWW ↔ 진월동 ↔ 1,234 ↔ 끝'
    const styles = ['', 'word-spacing:4px', 'letter-spacing:0.5px', 'font-family:Batang,serif', 'transform:rotate(8deg);transform-origin:0 0', 'font-family:Arial,Malgun Gothic']
    await source.setContent(`<style>@page{size:794px 1123px;margin:0}body{margin:0;font:13px Malgun Gothic,sans-serif}section{position:relative;height:1123px;overflow:hidden;break-after:page}p{position:absolute;left:24px;margin:0;white-space:pre}</style>
      ${[0, 1, 2].map(() => `<section>${styles.map((style, i) => `<p style="top:${700 + i * 50}px;${style}">${stops}</p>`).join('')}</section>`).join('')}`)
    const wanted = (word) => source.evaluate((word) => [...document.querySelectorAll('section:first-child p')].flatMap((p) => [...p.textContent.matchAll(new RegExp(word, 'g'))].map(({ index }) => {
      const range = document.createRange(); range.setStart(p.firstChild, index); range.setEnd(p.firstChild, index + word.length)
      const box = range.getBoundingClientRect()
      return { left: box.left / 794, right: box.right / 794 }
    })), word)
    const words = ['진월', '동성고', '119', 'WWWW', '1,234', '끝']
    const expected = Object.fromEntries(await Promise.all(words.map(async (word) => [word, await wanted(word)])))
    const data = await source.pdf({ preferCSSPageSize: true, printBackground: true })
    await source.context().close()

    const { context, page } = await open({ ...file('a.pdf', data), viewport: { width: 1000, height: 800 } })
    await page.goto(`${origin}/library/material`)
    await page.locator('.pdf-text span').first().waitFor({ state: 'attached' })
    await page.keyboard.press('Control+f')
    const field = page.getByLabel('본문에서 찾을 말')
    const status = page.getByRole('search').getByRole('status')
    let worst = 0
    const look = async (word) => {
      await field.fill(''); await status.filter({ hasText: '찾을 말을 적어 주세요' }).waitFor()
      await field.fill(word)
    }
    const compare = async (word, on = page) => {
      await on.locator('.pdf-hit-now').waitFor()
      const marks = await on.evaluate(() => { const sheet = document.querySelector('.pdf-text').getBoundingClientRect(); return [...document.querySelectorAll('.pdf-hit')].map((el) => { const box = el.getBoundingClientRect(); return { left: (box.left - sheet.left) / sheet.width, right: (box.right - sheet.left) / sheet.width } }) })
      assert.equal(marks.length, expected[word].length, word)
      marks.forEach((mark, i) => {
        const off = Math.max(Math.abs(mark.left - expected[word][i].left), Math.abs(mark.right - expected[word][i].right)) * 794
        worst = Math.max(worst, off)
        if (off > 2.5) failures.push(`marksExactly ${word} #${i}: ${off.toFixed(1)}px off`)
      })
    }
    for (const word of words) {
      await look(word)
      await status.filter({ hasText: `${expected[word].length * 3}개 중 1번째` }).waitFor()
      await compare(word)
    }
    console.log(`     highlight is at most ${worst.toFixed(1)}px off (13px text)`)
    await shot(page, 'pdf-search-exact')

    // 자간을 맞춘 줄도 한 줄로 복사된다.
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const lines = page.locator('.pdf-text > span', { hasText: stops })
    assert.ok(await lines.first().locator('i').count() > 1, 'the line is fitted in pieces')
    await lines.first().scrollIntoViewIfNeeded()
    const row = await lines.first().boundingBox()
    await page.mouse.move(row.x + 1, row.y + row.height / 2)
    await page.mouse.down()
    await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2, { steps: 4 })
    await page.mouse.move(row.x + row.width - 1, row.y + row.height / 2, { steps: 4 })
    await page.mouse.up()
    await page.keyboard.press('Control+c')
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), stops)

    // 결과가 같은 자리에 있는 다음 쪽으로 넘어갈 때 화면이 움직이지 않는다.
    await look('끝'); await status.filter({ hasText: '18개 중 1번째' }).waitFor()
    await page.locator('.pdf-hit-now').waitFor()
    for (let i = 2; i <= 6; i++) { await field.press('Enter'); await status.filter({ hasText: `18개 중 ${i}번째` }).waitFor() }
    await page.waitForTimeout(300)
    await page.evaluate(() => { window.moves = [scrollY]; addEventListener('scroll', () => window.moves.push(scrollY)) })
    for (let i = 7; i <= 18; i++) {
      await field.press('Enter'); await status.filter({ hasText: `18개 중 ${i}번째` }).waitFor()
      await page.locator('.pdf-hit-now').waitFor()
      const mark = await page.locator('.pdf-hit-now').boundingBox()
      assert.ok(mark.y > 100 && mark.y + mark.height <= 800, 'the current result stays on screen')
    }
    await page.waitForTimeout(300)
    const moves = await page.evaluate(() => window.moves)
    assert.ok(moves[0] > 0, 'the results are below the fold')
    assert.deepEqual([...new Set(moves)], [moves[0]], `the page must not jump: ${moves}`)
    await context.close()

    // 휴대전화 폭에서도, 확대해도 맞는다.
    const phone = await open({ ...file('a.pdf', data), viewport: { width: 390, height: 844 } })
    await phone.page.goto(`${origin}/library/material`)
    await phone.page.locator('.pdf-text span').first().waitFor({ state: 'attached' })
    await phone.page.getByRole('button', { name: '본문 검색' }).click()
    await phone.page.getByLabel('본문에서 찾을 말').fill('진월')
    await phone.page.getByRole('search').getByRole('status').filter({ hasText: '36개 중 1번째' }).waitFor()
    for (let i = 0; i < 3; i++) {
      await compare('진월', phone.page)
      await shot(phone.page, `pdf-search-exact-390-${i}`)
      await phone.page.getByRole('button', { name: '크게' }).click()
      await phone.page.waitForTimeout(400)
    }
    await phone.context.close()
  },
  async searchesLargePdf() {
    const pages = 1500
    const large = book(Array.from({ length: pages }, (_, i) => Array.from({ length: 45 }, (_, n) => [40, 800 - n * 17, `Page ${i + 1} line ${n + 1} the quick brown fox studies ${n === 40 && i % 100 === 99 ? 'needle' : 'history'}`, 11])))
    const { context, page, state } = await open({ ...file('a.pdf', large), viewport: { width: 390, height: 844 } })
    await page.goto(`${origin}/library/material`)
    await drawn(page)
    assert.equal(await page.getByRole('img', { name: /쪽$/ }).locator('canvas').count(), 1, 'only the visible page is drawn')
    await page.evaluate(() => {
      window.gap = 0
      let last = performance.now()
      setInterval(() => { const now = performance.now(); window.gap = Math.max(window.gap, now - last); last = now }, 5)
    })
    const status = page.getByRole('search').getByRole('status')
    const timed = async (query, text) => {
      await page.evaluate(() => { window.gap = 0 })
      const began = Date.now()
      await page.getByLabel('본문에서 찾을 말').fill(query)
      await status.filter({ hasText: text }).waitFor({ timeout: 60_000 })
      return { ms: Date.now() - began, gap: Math.round(await page.evaluate(() => window.gap)) }
    }
    await page.getByRole('button', { name: '본문 검색' }).click()
    const first = await timed('needle', /^15개 중 1번째/)
    await page.getByRole('img', { name: '한국사 기본서 100쪽' }).waitFor()
    const mark = await page.locator('.pdf-hit-now').boundingBox()
    assert.ok(mark.y > 100 && mark.y + mark.height < 844, 'the result is scrolled into view')
    const again = await timed('history', /^67485개 중/)
    console.log(`     ${pages} pages, ${Math.round(large.length / 1024)}KB: first ${first.ms}ms (longest pause ${first.gap}ms), again ${again.ms}ms (${again.gap}ms)`)
    assert.ok(first.gap < 300 && again.gap < 300, 'the screen does not freeze')
    assert.ok(again.ms < first.ms, 'extracted text is reused')
    assert.equal(await page.getByRole('img', { name: /쪽$/ }).locator('canvas').count(), 1)
    assert.ok(state.downloads <= 2)
    await context.close()
  },
  async resumesPdf() {
    const book = pdf([...head(40, '/Font<</F1 5 0 R>>'), stream('BT /F1 40 Tf 60 700 Td (Page) Tj ET'), '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'])
    const shared = []
    const material = { total: 40, completed: 4 }
    const first = await open({ ...file('a.pdf', book), material, places: shared, viewport: { width: 390, height: 844 } })
    const at = (page, n) => page.getByRole('img', { name: `한국사 기본서 ${n}쪽` }).waitFor()
    await first.page.goto(`${origin}/library/material`)
    await drawn(first.page)
    await at(first.page, 5)
    await first.page.waitForTimeout(3500)
    assert.deepEqual(first.state.saves, [], 'opening the file is not reading')
    for (let i = 0; i < 6; i++) await first.page.keyboard.press('ArrowRight')
    await at(first.page, 11)
    await first.page.waitForTimeout(3500)
    assert.deepEqual(first.state.saves, [['pdf', 11]], 'quick turns are saved once')
    assert.equal(first.state.material.completed, 4, 'reading does not change study progress')
    await first.page.keyboard.press('ArrowRight')
    await first.page.reload()
    await at(first.page, 12)
    await shot(first.page, 'resume-pdf-390')

    // 다른 기기에서 이어 보고, 오래 켜 둔 화면은 최신 위치를 덮지 않는다.
    const second = await open({ ...file('a.pdf', book), material, places: shared })
    await second.page.goto(`${origin}/library/material`)
    await at(second.page, 12)
    await second.page.getByLabel('쪽 번호').fill('30')
    await second.page.getByLabel('쪽 번호').press('Enter')
    await second.page.getByRole('link', { name: '책장으로 돌아가기' }).click()
    await second.page.waitForURL(/library$/)
    await second.page.waitForTimeout(300)
    assert.equal(shared[0].place, 30, 'leaving saves without waiting')
    await first.page.goto(`${origin}/library`)
    await first.page.waitForTimeout(300)
    assert.equal(shared[0].place, 30)
    await first.page.goto(`${origin}/library/material`)
    await at(first.page, 30)

    // 서버에 저장하지 못해도 이 기기에서는 이어지고, 나중에 다시 보낸다.
    first.state.failPlaces = true
    await first.page.keyboard.press('ArrowRight')
    await first.page.reload()
    await first.page.getByText('보던 곳을 서버에서 읽지 못해').waitFor()
    await at(first.page, 31)
    first.state.failPlaces = false
    await first.page.reload()
    await at(first.page, 31)
    assert.equal(shared[0].place, 31)
    await first.page.goto(`${origin}/settings`)
    await first.page.getByRole('button', { name: '로그아웃' }).click()
    await first.page.waitForURL('**/login')
    assert.equal(await first.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('planner-places')).length), 0)
    await Promise.all([first.context.close(), second.context.close()])
  },
  async resumesVideo() {
    const sections = Array.from({ length: 4 }, (_, i) => ({ id: `l${i + 1}`, title: `${i + 1}강 이야기`, range: '', done: false, durationSeconds: 1800, videoId: `video${String(i + 1).padStart(6, '0')}` }))
    const content = { type: 'link', url: 'https://www.youtube.com/playlist?list=PL1234567890' }
    const material = { kind: 'youtube', unit: '강', total: 4, sections }
    const places = [{ item: 'video:video000002', place: 600, seenAt: '2026-01-01T00:00:00Z' }]
    const { context, page, state } = await open({ content, material, places })
    await fakeYouTube(context)
    const visit = async (at = page) => { await at.goto(`${origin}/library/material`); await at.waitForFunction(() => window.ready) }
    const current = (n, at = page) => at.getByRole('heading', { level: 2, name: `${n}강 이야기` }).waitFor()
    const saved = (n) => state.places.find((p) => p.item === `video:video${String(n).padStart(6, '0')}`)?.place
    const play = (seconds) => page.evaluate((s) => { window.fire('onStateChange', 1); window.seconds = s }, seconds)
    await visit()
    await current(2)
    assert.match(await page.locator('iframe').getAttribute('src'), /video000002.*start=600/)
    // 플레이어가 시작 위치를 먼저 알려 줘도, 광고가 나오는 동안의 0초는 저장하지 않는다.
    await page.getByRole('button', { name: '1강 이야기 재생' }).click()
    await page.getByRole('button', { name: '2강 이야기 재생' }).click()
    assert.deepEqual(await page.evaluate(() => window.starts), [0, 600])
    await page.waitForTimeout(5300)
    await page.evaluate(() => { window.seconds = 0; window.fire('onStateChange', 2) })
    await page.waitForTimeout(1300)
    assert.equal(saved(2), 600)
    // 일시정지
    await play(700.8)
    await page.evaluate(() => window.fire('onStateChange', 2))
    await page.waitForTimeout(1300)
    assert.equal(saved(2), 700)
    // 재생 중에는 주기적으로 저장한다.
    await play(710)
    const before = state.saves.length
    await page.waitForTimeout(21_000)
    assert.equal(saved(2), 710)
    assert.equal(state.saves.length, before + 1, 'an unchanged place is not saved again')
    // 강의 전환과 완료 후 자동 이동
    await play(720)
    await page.getByRole('button', { name: '완료하고 다음 강의' }).click()
    await current(3)
    await page.waitForTimeout(300)
    assert.deepEqual([saved(2), state.material.sections[1].done], [720, true])
    await play(300)
    await page.reload()
    await page.waitForFunction(() => window.ready)
    await current(3)
    assert.match(await page.locator('iframe').getAttribute('src'), /video000003.*start=300/)
    // 다른 기기
    const other = await open({ content, material: { ...material, sections: state.material.sections }, places: state.places, viewport: { width: 390, height: 844 } })
    await fakeYouTube(other.context)
    await visit(other.page)
    await current(3, other.page)
    assert.match(await other.page.locator('iframe').getAttribute('src'), /start=300/)
    await other.context.close()
    // 끝까지 보면 다음에는 처음부터. 완료로 바꾸지는 않는다.
    await page.evaluate(() => { window.loads.push('video000003'); window.fire('onStateChange', 1); window.seconds = 1799; window.fire('onStateChange', 0) })
    await page.waitForTimeout(300)
    assert.deepEqual([saved(3), state.material.sections[2].done], [0, false])
    await context.close()

    // 영상 하나짜리 자료
    const single = await open({ content: { type: 'link', url: 'https://youtu.be/video000009' }, material: { kind: 'youtube', unit: '강', total: 1 }, places: [{ item: 'video:video000009', place: 90, seenAt: '2026-01-01T00:00:00Z' }] })
    await fakeYouTube(single.context)
    await visit(single.page)
    assert.match(await single.page.locator('iframe').getAttribute('src'), /video000009.*start=90/)
    await single.context.close()
  },
  async pageCount() {
    const pages = (n) => pdf([...head(n), stream('')])
    const upload = { name: 'new.pdf', mimeType: 'application/pdf' }
    const fresh = await open({ material: { total: 200 }, viewport: { width: 390, height: 844 } })
    await edit(fresh.page)
    assert.equal(await fresh.page.getByLabel('전체 분량').inputValue(), '200', 'a book without a PDF keeps the typed total')
    await fresh.page.getByRole('button', { name: '파일', exact: true }).click()
    const picker = fresh.page.getByLabel('PDF나 이미지 파일')
    await picker.setInputFiles({ ...upload, buffer: Buffer.from('%PDF-1.4 broken') })
    await fresh.page.getByText('손상된 PDF라').waitFor()
    await picker.setInputFiles({ ...upload, buffer: pages(31) })
    await fresh.page.getByText('31쪽', { exact: true }).waitFor()
    assert.equal(await fresh.page.getByLabel('전체 분량').count(), 0)
    await fresh.page.getByText('31쪽', { exact: true }).scrollIntoViewIfNeeded()
    await shot(fresh.page, 'pages-editor')
    // 바꾸면 새 파일의 쪽수를 읽는다.
    await picker.setInputFiles({ ...upload, buffer: pages(12) })
    await fresh.page.getByText('12쪽', { exact: true }).waitFor()
    await fresh.page.getByRole('button', { name: '저장하기' }).click()
    await fresh.page.getByRole('dialog').waitFor({ state: 'detached' })
    const saved = fresh.state.material
    assert.deepEqual([saved.total, saved.unit, saved.completed, saved.content.pages], [12, '쪽', 0, 12])
    await fresh.page.goto(`${origin}/calendar`)
    await fresh.page.getByRole('button', { name: '일정 추가' }).first().click()
    await fresh.page.getByRole('button', { name: /^자료/ }).click()
    await fresh.page.getByRole('option', { name: /한국사 기본서/ }).click()
    await fresh.page.getByLabel('범위').fill('10~13쪽')
    await fresh.page.getByText('이 PDF는 12쪽까지 있어요').waitFor()
    assert.equal(await fresh.page.getByLabel('범위').evaluate((input) => input.validity.customError), true)
    await shot(fresh.page, 'pages-scope')
    await fresh.page.getByLabel('범위').fill('10~12쪽')
    assert.equal(await fresh.page.getByLabel('범위').evaluate((input) => input.validity.valid), true)

    // 쪽수를 저장하기 전에 올린 PDF
    const old = await open({ ...file('old.pdf', pages(31)), material: { total: 200, completed: 51 } })
    await old.page.goto(`${origin}/library`)
    await old.page.getByText('이 PDF는 31쪽이에요').waitFor()
    assert.deepEqual([old.state.material.total, old.state.material.completed], [200, 51], 'nothing changes before the learner confirms')
    await old.page.getByRole('form', { name: '전체 분량 고치기' }).scrollIntoViewIfNeeded()
    await shot(old.page, 'pages-fix')
    const fix = old.page.getByRole('form', { name: '전체 분량 고치기' })
    const studied = fix.getByLabel('실제로 공부한 쪽')
    assert.equal(await studied.inputValue(), '')
    await studied.fill('51')
    await fix.getByRole('button').click()
    assert.equal(await studied.evaluate((input) => input.validity.rangeOverflow), true)
    assert.equal(old.state.material.total, 200)
    await studied.fill('20')
    await fix.getByRole('button').click()
    await fix.waitFor({ state: 'detached' })
    assert.deepEqual([old.state.material.total, old.state.material.completed, old.state.material.content.pages], [31, 20, 31])
    assert.equal(await old.page.getByLabel(/어디까지 했나요/).getAttribute('max'), '31')
    const before = old.state.downloads
    await old.page.reload()
    await old.page.getByText('31쪽 중 20쪽').waitFor()
    assert.equal(old.state.downloads, before, 'a counted PDF is not downloaded to count again')
    await Promise.all([fresh.context.close(), old.context.close()])
  },
  async openSections() {
    const sections = ['고대', '고려', '조선', '근대'].map((title, i) => ({ id: `s${i}`, title, range: '', done: i === 0 }))
    const tasks = [{ ...taskRow, sectionId: 's1', done: true, doneOn: now }]
    const { context, page, state } = await open({ material: { sections }, tasks, viewport: { width: 390, height: 844 } })
    const add = async () => {
      await page.goto(`${origin}/calendar`)
      await page.getByRole('button', { name: '일정 추가' }).first().click()
      await page.getByRole('button', { name: /^자료/ }).click()
      await page.getByRole('option', { name: /한국사 기본서/ }).click()
    }
    const names = (texts) => texts.map((text) => text.split('\n')[0])
    await add()
    assert.deepEqual(names(await pick(page, /^단원 또는 강의/)), ['연결 안 함', '조선', '근대'], 'done units and units finished by a schedule are left out')
    await shot(page, 'sections-open')
    await page.keyboard.press('Escape')
    await page.getByLabel('완료한 항목도 보기').check()
    assert.deepEqual(names(await pick(page, /^단원 또는 강의/)), ['연결 안 함', '고대', '고려', '조선', '근대'])
    await shot(page, 'sections-all')
    await page.getByRole('option', { name: /고대/ }).click()
    await page.getByLabel('완료한 항목도 보기').uncheck()
    await page.getByRole('button', { name: /^단원 또는 강의.*고대/ }).waitFor()

    // 완료된 단원에 연결한 일정을 고쳐도 연결이 남는다.
    await page.goto(origin)
    await page.goto(`${origin}/calendar`)
    await page.getByText('한국사 공부').first().click()
    await page.getByRole('button', { name: /^단원 또는 강의.*고려/ }).waitFor()
    await page.getByLabel('할 공부').fill('한국사 복습')
    await page.getByRole('button', { name: '저장하기' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    await page.getByText('한국사 복습').first().waitFor()
    assert.equal(tasks[0].sectionId, 's1')
    // 완료를 취소하면 다시 고를 수 있다.
    await page.getByText('한국사 복습').first().click()
    await page.getByRole('button', { name: '완료 취소' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    await add()
    assert.deepEqual(names(await pick(page, /^단원 또는 강의/)), ['연결 안 함', '고려', '조선', '근대'])
    state.material.sections = sections.map((s) => ({ ...s, done: true }))
    await add()
    await page.getByText('남은 학습 항목이 없어요').waitFor()
    await shot(page, 'sections-none')
    await context.close()
  },
  async openingErrors() {
    const broken = await open(file('broken.pdf', Buffer.from('%PDF-1.4 broken')))
    await broken.page.goto(`${origin}/library/material`)
    await broken.page.getByText('파일은 받았지만 PDF가 손상돼').waitFor()
    const missing = await open({ ...file('a.pdf', plain), files: {} })
    await missing.page.goto(`${origin}/library/material`)
    await missing.page.getByText('서버에 파일이 없어요').waitFor()
    await shot(missing.page, 'open-error')
    missing.state.files.set(`${uid}/material/v1`, plain)
    await missing.page.getByRole('button', { name: '다시 받기' }).click()
    await drawn(missing.page)
    await Promise.all([broken.context.close(), missing.context.close()])
  },
  async outdatedVersion() {
    const { context, page } = await open(file('a.pdf', plain))
    let served = 0
    await context.route(/ReaderPage-[^/]+\.js/, (route) => served++ ? route.continue() : route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
    await page.goto(`${origin}/library`)
    await page.getByRole('link', { name: 'PDF 열기' }).click()
    await drawn(page)
    assert.equal(served, 2)
    await context.close()
  },
  async resumesUpload() {
    const { context, page, state } = await open({ content: { type: 'file', name: 'old.pdf', mimeType: 'application/pdf' }, files: { [`${uid}/material`]: plain } })
    const data = big(14 * 1024 * 1024)
    await edit(page)
    await page.getByLabel('PDF나 이미지 파일').setInputFiles({ name: 'large.pdf', mimeType: 'application/pdf', buffer: data })
    state.breakPatch = 1
    await page.getByRole('button', { name: '저장하기' }).click()
    await page.getByRole('alert').filter({ hasText: '자료는 바꾸지 않았어요' }).waitFor()
    assert.equal(state.material.content.name, 'old.pdf')
    assert.equal(state.files.has(`${uid}/material`), true, 'the old file stays until the new one is linked')
    await shot(page, 'upload-failed')
    state.breakPatch = 0
    await page.getByRole('button', { name: '저장하기' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.equal(state.uploads.size, 1, 'a retry continues the same upload')
    assert.equal(state.offsets[0], 6 * 1024 * 1024)
    const { path } = state.material.content
    assert.equal(state.files.get(path).equals(data), true)
    assert.deepEqual(state.removed, [`${uid}/material`])
    await page.getByRole('button', { name: '한국사 기본서 수정' }).click()
    await page.getByRole('button', { name: '자료 삭제' }).click()
    await page.getByRole('button', { name: '삭제하기' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.equal(state.files.size, 0)
    await context.close()
  },
  async consentAndSignOut() {
    const { context, page, state } = await open(file('a.pdf', plain))
    await page.goto(`${origin}/library/material`)
    await drawn(page)
    await shot(page, 'keep-offer')
    await page.getByRole('button', { name: '저장', exact: true }).first().click()
    await page.getByText('이 기기에 저장했어요').waitFor()
    const before = state.downloads
    await page.reload()
    await drawn(page)
    assert.equal(state.downloads, before, 'a kept file opens without downloading')
    await page.goto(`${origin}/settings`)
    await page.getByText('사본 1개').waitFor()
    await page.getByRole('heading', { name: '자료 파일' }).scrollIntoViewIfNeeded()
    await shot(page, 'settings-storage')
    await page.getByRole('button', { name: '로그아웃' }).click()
    await page.waitForURL('**/login')
    assert.equal(await stored(page), 0)
    await context.close()
  },
  async deviceOnly() {
    const { context, page, state } = await open({ usedBytes: 850_000_000 })
    await edit(page)
    await page.getByRole('button', { name: '파일', exact: true }).click()
    const data = big(53 * 1024 * 1024)
    await page.evaluate((base) => { window.base = base }, plain.toString('base64'))
    await page.getByLabel('PDF나 이미지 파일').evaluate((input, size) => {
      const bytes = new Uint8Array(size).fill(32)
      bytes.set(Uint8Array.from(atob(window.base), (c) => c.charCodeAt(0)))
      const transfer = new DataTransfer()
      transfer.items.add(new File([bytes], 'huge.pdf', { type: 'application/pdf' }))
      input.files = transfer.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }, data.length)
    await page.getByText('서버에 올릴 수 있는 크기를 넘었어요').waitFor()
    assert.equal(await page.getByRole('button', { name: '저장하기' }).isDisabled(), true)
    await page.getByRole('dialog').getByText('서버 저장 공간을 850MB 썼어요').waitFor()
    await shot(page, 'too-large')
    await page.getByRole('button', { name: '이 기기에만 저장' }).click()
    await page.getByRole('button', { name: '저장하기' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    assert.ok(state.material.content.local)
    assert.equal(state.files.size, 0)
    await page.getByRole('link', { name: 'PDF 열기' }).click()
    await drawn(page)
    assert.equal(state.downloads, 0)
    await page.getByRole('button', { name: '1쪽까지 공부했어요' }).click()
    await page.getByRole('button', { name: '1쪽까지 저장됨' }).waitFor()
    assert.equal(state.material.completed, 1, 'progress still goes to the server')
    await page.goto(`${origin}/settings`)
    await page.getByRole('button', { name: '로그아웃' }).click()
    await shot(page, 'sign-out')
    await page.getByRole('button', { name: '남기고 로그아웃' }).click()
    await page.waitForURL('**/login')
    assert.equal(await stored(page), 1)

    const other = await open({ content: state.material.content, viewport: { width: 390, height: 844 } })
    await other.page.goto(`${origin}/library/material`)
    await other.page.getByText('이 기기에는 파일이 없어요').waitFor()
    await shot(other.page, 'other-device')
    await other.page.getByLabel('같은 파일 넣기').setInputFiles({ name: 'huge.pdf', mimeType: 'application/pdf', buffer: plain })
    await other.page.getByText('크기가 달라요').waitFor()
    await Promise.all([context.close(), other.context.close()])
  },
  async playlist() {
    const link = 'https://www.youtube.com/playlist?list=PL1234567890'
    const lesson = (n) => ({ title: `${n}강`, range: '', durationSeconds: 1800, url: `https://www.youtube.com/watch?v=video${String(n).padStart(6, '0')}` })
    let calls = 0
    const { context, page, state } = await open({
      viewport: { width: 390, height: 844 }, content: { type: 'link', url: link },
      material: { kind: 'youtube', unit: '강', total: 50, completed: 7, sections: [{ id: 'kept', title: '2강', range: '', done: true }] },
      lookup: ({ stream }) => {
        assert.equal(stream, true)
        return calls++ ? { events: [{ loaded: 60, total: 180 }, { loaded: 180, total: 180 }, { entry: { title: '긴 강의', source: link, sections: Array.from({ length: 178 }, (_, i) => lesson(i + 1)), total: 178, unavailable: 2, partial: false } }] }
          : { events: [{ loaded: 50, total: 180 }, { code: 'quota' }] }
      },
    })
    await edit(page)
    await page.getByRole('button', { name: '강의 목록 불러오기' }).click()
    await page.getByText('오늘 쓸 수 있는 조회 횟수를 모두 썼어요').waitFor()
    await page.getByRole('button', { name: '강의 목록 불러오기' }).click()
    await page.getByText('강의 178개, 모두 89시간').waitFor()
    await page.getByText('영상 2개는 뺐어요').waitFor()
    await page.getByRole('button', { name: '강의 목록 불러오기' }).click()
    assert.equal(calls, 2, 'the same address is not requested twice')
    await page.getByText('강의 178개').scrollIntoViewIfNeeded()
    await shot(page, 'playlist-390')
    await page.getByRole('button', { name: '목차에 넣기' }).click()
    await page.getByRole('button', { name: '목차 128개 더 보기' }).waitFor()
    await page.getByRole('button', { name: '저장하기' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    const { sections, total, completed } = state.material
    assert.deepEqual([sections.length, total, completed], [178, 178, 7])
    assert.deepEqual([sections[1].id, sections[1].done, sections[1].url], ['kept', true, lesson(2).url])
    assert.equal(sections[2].videoId, 'video000003')
    await page.getByRole('link', { name: '3강 재생', exact: true }).waitFor()
    await page.getByText('178강 중 7강').waitFor()
    await page.getByRole('heading', { name: '목차' }).scrollIntoViewIfNeeded()
    await shot(page, 'contents-390')
    await context.close()
  },
  async lessons() {
    const sections = Array.from({ length: 4 }, (_, i) => ({ id: `l${i + 1}`, title: `${i + 1}강 이야기`, range: '', done: i === 1, durationSeconds: 1800, url: `https://www.youtube.com/watch?v=video${String(i + 1).padStart(6, '0')}` }))
    const material = { kind: 'youtube', title: '한국사 강의', unit: '강', total: 4, completed: 1, sections }
    const content = { type: 'link', url: 'https://www.youtube.com/playlist?list=PL1234567890' }
    const tasks = [{ ...taskRow, title: '3강 듣기', sectionId: 'l3' }]
    const { context, page, state } = await open({ content, material, tasks, viewport: { width: 390, height: 844 } })
    await fakeYouTube(context)
    const visit = async () => { await page.goto(`${origin}/library/material`); await page.waitForFunction(() => window.ready) }
    const loads = () => page.evaluate(() => window.loads)
    const current = (n) => page.getByRole('heading', { level: 2, name: `${n}강 이야기` }).waitFor()
    await visit()
    await current(1)
    assert.match(await page.locator('iframe').getAttribute('src'), /youtube-nocookie\.com\/embed\/video000001/)
    assert.deepEqual(await loads(), [], 'opening the material does not start playing')
    // 끝까지 봐도 완료되지 않는다.
    await page.evaluate(() => window.fire('onStateChange', 0))
    await page.getByText('영상이 끝났어요').waitFor()
    assert.equal(state.patches.length, 0)
    await shot(page, 'lesson-390')
    await page.getByRole('button', { name: '완료하고 다음 강의' }).dblclick()
    await current(3)
    assert.deepEqual(await loads(), ['video000003'], 'a finished lesson is skipped')
    await page.getByText('4개 중 2개 완료').waitFor()
    await page.waitForFunction(() => document.querySelectorAll('[role=checkbox][aria-checked=true]').length === 2)
    assert.deepEqual([state.material.completed, state.material.sections[0].done, state.material.sections[0].videoId], [2, true, 'video000001'])
    assert.equal(tasks[0].done, false, 'schedules are finished only by the learner')
    // 완료한 강의도 골라서 복습한다.
    await page.getByRole('button', { name: '2강 이야기 재생' }).click()
    await current(2)
    assert.equal(await page.locator('[aria-current=true]').innerText().then((text) => text.includes('지금 보는 강의')), true)
    await page.getByRole('button', { name: '다음 미완료 강의' }).click()
    await current(3)
    // 자동 재생이 막히면 버튼을 보여 준다.
    await page.evaluate(() => { window.blocked = true })
    await page.getByRole('checkbox', { name: '3강 이야기 완료' }).click()
    await current(4)
    await page.getByText('브라우저가 자동 재생을 막았어요').waitFor()
    await shot(page, 'lesson-blocked')
    await page.getByRole('button', { name: '재생', exact: true }).click()
    await page.getByText('브라우저가 자동 재생을 막았어요').waitFor({ state: 'detached' })
    await page.evaluate(() => window.fire('onError', 150))
    await page.getByText('앱에서 재생할 수 없는 영상이에요').waitFor()
    // 다시 열면 첫 미완료 강의다.
    await visit()
    await current(4)
    await page.getByRole('button', { name: '완료하기' }).click()
    await page.getByText('모든 강의를 들었어요').waitFor()
    await shot(page, 'lesson-done')
    await page.waitForTimeout(300)
    assert.deepEqual([state.material.completed, state.material.total], [4, 4])
    await page.getByRole('button', { name: '완료 취소' }).click()
    await page.getByText('모든 강의를 들었어요').waitFor({ state: 'detached' })
    await page.goto(`${origin}/library`)
    await page.getByText('4강 중 3강').waitFor()
    await page.getByRole('link', { name: '1강 이야기 재생' }).click()
    await current(1)
    await page.reload()
    await current(4)
    await context.close()

    // 숫자로만 적은 예전 진도, 저장 실패, API 차단, 연속 완료
    const wide = await open({ content, material: { ...material, completed: 3 }, viewport: { width: 1440, height: 900 } })
    await wide.context.route('**/iframe_api', (route) => route.abort())
    await wide.context.route(/youtube-nocookie/, (route) => route.fulfill({ contentType: 'text/html', body: '' }))
    await wide.page.goto(`${origin}/library/material`)
    await wide.page.getByText('전에 3강까지 봤다고').waitFor()
    await shot(wide.page, 'lesson-1440')
    await wide.page.setViewportSize({ width: 820, height: 1100 })
    assert.equal(await wide.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await shot(wide.page, 'lesson-820')
    await wide.page.setViewportSize({ width: 1440, height: 900 })
    await wide.page.getByRole('button', { name: '완료로 표시' }).click()
    await wide.page.getByText('4개 중 3개 완료').waitFor()
    await wide.page.getByRole('button', { name: '4강 이야기 재생' }).click()
    await wide.page.waitForFunction(() => document.querySelector('iframe').src.includes('video000004') && document.querySelector('iframe').src.includes('autoplay=1'))
    for (const n of [1, 2]) await wide.page.getByRole('checkbox', { name: `${n}강 이야기 완료` }).click()
    await wide.page.getByText('4개 중 1개 완료').waitFor()
    await wide.page.waitForTimeout(400)
    assert.deepEqual(wide.state.material.sections.map((s) => s.done), [false, false, true, false], 'quick changes are all kept')
    assert.equal(wide.state.material.completed, 1)
    wide.state.failSaves = true
    await wide.page.getByRole('checkbox', { name: '1강 이야기 완료' }).click()
    await wide.page.getByText('완료 표시를 저장하지 못해').waitFor()
    await wide.page.getByText('4개 중 1개 완료').waitFor()
    await wide.context.close()

    // 강의별 주소 없이 등록한 재생목록
    const list = sections.map(({ title, url }) => ({ title, url, range: '' }))
    const old = await open({ content, material: { ...material, completed: 1, sections: sections.map(({ url: _url, ...s }) => s) }, lookup: () => ({ events: [{ entry: { title: '한국사 강의', source: 'x', sections: list, total: 4 } }] }) })
    await fakeYouTube(old.context)
    await old.page.goto(`${origin}/library/material`)
    await old.page.getByRole('button', { name: '강의 목록 불러오기' }).click()
    await old.page.getByRole('button', { name: '목차에 넣기' }).click()
    await old.page.getByRole('button', { name: '완료하고 다음 강의' }).waitFor()
    assert.deepEqual(old.state.material.sections.map((s) => [s.id, s.done, s.videoId]), sections.map((s, i) => [s.id, s.done, `video00000${i + 1}`]))
    await old.context.close()
  },
  async books() {
    const book = { isbn: '9788900000008', title: '컴퓨터활용능력 1급 실기', author: '홍길동', publisher: '출판사', provider: '국립중앙도서관' }
    const { context, page, state } = await open({
      material: { total: 1 },
      lookup: ({ url, title }) => title ? { json: { korean: 'unconfigured', results: [book, { ...book, isbn: '9788900000015', title: '다른 책' }] } }
        : url === book.isbn ? { json: { ...book, source: 'x', sections: [], korean: 'ready', providers: ['국립중앙도서관'], total: 512 } }
          : { status: 400, json: { code: 'invalid_isbn' } },
    })
    await page.goto(`${origin}/library`)
    await page.getByRole('button', { name: '자료 추가' }).click()
    const query = page.getByRole('textbox', { name: '교재 정보 찾기' }).or(page.getByRole('textbox', { name: 'ISBN이나 책 제목' }))
    await query.fill('978-89-0000-000-1')
    await query.press('Enter')
    await page.getByText('ISBN 숫자가 맞지 않아요').waitFor()
    await query.fill('컴퓨터활용능력')
    await query.press('Enter')
    await page.getByText('국내 교재 조회가 아직 설정되지 않아').waitFor()
    await shot(page, 'book-results')
    await page.getByRole('button', { name: /컴퓨터활용능력 1급 실기/ }).click()
    await page.getByText('제공된 목차 정보가 없어요').waitFor()
    await shot(page, 'book-detail')
    await page.getByRole('button', { name: '이 책으로 채우기' }).click()
    assert.equal(await page.getByLabel('이름', { exact: true }).inputValue(), book.title)
    assert.equal(await page.getByLabel('전체 분량').inputValue(), '512')
    assert.equal(await page.getByLabel('1번째 제목').inputValue(), '')
    assert.equal(state.patches.length, 0, 'nothing is saved before the learner confirms')
    await context.close()
  },
}
const stored = (page) => page.evaluate(() => new Promise((resolve) => {
  const request = indexedDB.open('planner-files')
  request.onsuccess = () => { const count = request.result.transaction('files').objectStore('files').count(); count.onsuccess = () => resolve(count.result) }
}))

try {
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port: Number(process.env.PLANNER_PORT || 4178), strictPort: true } })
  browser = await chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true })
  const only = process.argv[2]?.split(',')
  const names = Object.keys(cases).filter((name) => !only || only.includes(name))
  const results = await Promise.allSettled(names.map((name) => cases[name]()))
  results.forEach((outcome, i) => console.log(outcome.status === 'fulfilled' ? 'ok  ' : 'FAIL', names[i], outcome.reason?.stack?.slice(0, 900) ?? ''))
  if (failures.length) console.log('page errors', failures)
  if (failures.length || results.some((outcome) => outcome.status === 'rejected')) process.exitCode = 1
} finally {
  await browser?.close()
  await new Promise((resolve) => server ? server.httpServer.close(resolve) : resolve())
  await rm(output, { recursive: true, force: true })
}
