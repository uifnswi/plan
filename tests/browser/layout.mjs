import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { build, preview } from 'vite'

// 아주 긴 글과 많은 데이터를 넣고 모든 화면과 창이 화면 폭 안에 들어오는지 잰다.
// node tests/browser/layout.mjs [폭x높이,...] [화면 이름,...]
const ref = 'planner-layout-test'
process.env.VITE_DATA_SOURCE = 'supabase'
process.env.VITE_SUPABASE_URL = `https://${ref}.supabase.co`
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'browser-fixture'
process.env.VITE_PUSH_VAPID_PUBLIC_KEY = 'browser-fixture'
process.env.VITE_PRIVACY_FORM_URL = 'https://docs.google.com/forms/d/e/browser-fixture/viewform'
const shots = process.env.PLANNER_SCREENSHOTS
if (shots) await mkdir(shots, { recursive: true })

// 1280px 창을 200% 확대하면 640px, 1920px 창을 75%로 축소하면 2560px 폭이 된다.
const sizes = ['320x568', '375x667', '390x844', '430x932', '640x360', '768x1024', '853x600', '1024x768', '1280x720', '1440x900', '1920x1080', '2560x1440']
const [askedSizes, askedScreens] = process.argv.slice(2).map((value) => value.split(',').filter(Boolean))
const wanted = askedSizes?.length ? askedSizes : sizes

const DAY = 86_400_000
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const LONG = '컴퓨터활용능력 1급 실기 스프레드시트와 데이터베이스 기출문제 완전정복 최신개정판 특별부록 포함 종합편'
const UNBROKEN = 'Data_Structures_And_Algorithms_In_Python_Complete_Interview_Preparation_2027_final_v12'
const ADDRESS = `https://lectures.example.test/${UNBROKEN}/${UNBROKEN}?session=${'a1b2c3d4'.repeat(12)}`

const uid = '00000000-0000-0000-0000-000000000001'
const user = { id: uid, email: `${UNBROKEN.toLowerCase()}@example.test`, user_metadata: { name: LONG } }
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expiry = Math.floor(Date.now() / 1000) + 3600
const session = { access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: uid, exp: expiry })}.x`, refresh_token: 'x', expires_at: expiry, expires_in: 3600, token_type: 'bearer', user }

const project = { id: 'project', name: `${LONG} ${UNBROKEN}`, startDate: day(-20), endDate: day(40), status: 'active', availableMinutes: [600, 60, 60, 60, 60, 60, 600], autoReplan: false, dailyProblemMinimum: 1 }
const exams = [day(15), day(400), day(-5), null, day(40), day(41), day(-20), day(-60), day(4000), day(-400)]
const subjects = exams.map((examDate, i) => ({
  id: `subject-${i}`, projectId: 'project', examDate, name: [LONG, UNBROKEN, '토익', '한능검'][i % 4], goal: [UNBROKEN, LONG, '800점', '1급'][i % 4], currentLevel: i % 2 ? LONG : '입문',
  priority: i % 3 + 1, minimumFrequency: '주 5회', note: i % 2 ? `${LONG} ${UNBROKEN}` : '', color: ['sky', 'lime', 'pink', 'lilac', 'apricot', 'butter'][i % 6], shape: ['scallop', 'blossom', 'clover', 'pebble', 'hexagon'][i % 5],
  archivedAt: i > 7 ? `${day(-3)}T01:00:00Z` : null,
}))
const lessons = Array.from({ length: 160 }, (_, i) => ({ id: `lesson-${i}`, title: `${i + 1}강 ${i % 2 ? UNBROKEN : LONG}`, range: `${i + 1}강`, done: i < 3, durationSeconds: 36_000 + i, videoId: 'aaaaaaaaaaa', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' }))
const chapters = lessons.slice(0, 40).map(({ id, title, done }, i) => ({ id, title, done, range: `${i * 10 + 1}~${i * 10 + 10}쪽` }))
const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Kids[${'3 0 R '.repeat(400)}]/Count 400>>`, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]>>']
let pdf = '%PDF-1.4\n'
const offsets = objects.map((object, i) => { const at = pdf.length; pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; return at })
pdf += `xref\n0 4\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 4/Root 1 0 R>>\nstartxref\n${pdf.length}\n%%EOF`
const base = { subjects: { projectId: 'project' }, source: LONG, unit: '쪽', total: 400, completed: 90, sections: chapters, content: null }
const materials = [
  { id: 'pdf', kind: 'textbook', title: `${LONG} PDF`, content: { type: 'file', name: `${UNBROKEN}.pdf`, mimeType: 'application/pdf', size: pdf.length, path: `${uid}/pdf/v1` } },
  { id: 'playlist', kind: 'youtube', title: `${UNBROKEN} 강의`, unit: '강', total: 160, completed: 3, sections: lessons, content: { type: 'link', url: 'https://www.youtube.com/playlist?list=PLaaaaaaaaaaaaaaaa' } },
  { id: 'video', kind: 'youtube', title: '짧은 강의', content: { type: 'link', url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa' } },
  { id: 'site', kind: 'course', title: `${LONG} 인터넷 강의`, content: { type: 'link', url: ADDRESS.replace('lectures.', `${'very-long-subdomain-name.'.repeat(4)}`) } },
  { id: 'empty', kind: 'workbook', title: UNBROKEN },
  ...Array.from({ length: 24 }, (_, i) => ({ id: `extra-${i}`, kind: ['textbook', 'workbook', 'course', 'coding', 'custom'][i % 5], title: i % 2 ? LONG : UNBROKEN, unit: i % 5 === 3 ? '문제' : '쪽', total: 12_345, completed: 12_000 })),
].map((m, i) => ({ ...base, ...m, subjectId: `subject-${i % subjects.length}` }))
const task = { materialId: null, sectionId: null, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0, locked: false, subjects: { projectId: 'project' } }
const tasks = Array.from({ length: 90 }, (_, i) => ({
  ...task, id: `task-${i}`, subjectId: `subject-${i % subjects.length}`, materialId: i % 3 ? null : 'pdf', date: i < 12 ? today : day((i % 40) - 18), title: i % 2 ? LONG : UNBROKEN, scope: i % 2 ? UNBROKEN : LONG,
  startTime: `${String(8 + (i % 13)).padStart(2, '0')}:30`, plannedMinutes: 30 + (i % 5) * 60, studiedSeconds: i % 4 === 0 ? 5400 : 0, done: i % 6 === 5, doneOn: i % 6 === 5 ? day(i < 12 ? 0 : (i % 40) - 18) : null, repeatId: 'group',
}))
const tables = {
  projects: [project, { ...project, id: 'other', name: UNBROKEN }, { ...project, id: 'finished', status: 'completed', name: LONG }],
  subjects, materials, study_tasks: tasks,
  // 쉬는 요일을 고정하면 토요일에는 오늘과 내일이 모두 쉬는 날이 되어 추천을 넣을 자리가 없다.
  planner_settings: [{ current_project: 'project', notifications: { exam: true, schedule: true, missed: true, replan: true }, restWeekdays: [new Date(day(3)).getUTCDay()], restDates: Array.from({ length: 12 }, (_, i) => day(i * 3)) }],
  personal_events: Array.from({ length: 10 }, (_, i) => ({ id: `event-${i}`, title: LONG, date: day(i - 3), startTime: '12:00', endTime: '13:00', repeatId: null })),
  study_sessions: tasks.slice(0, 40).map((t, i) => ({ taskId: t.id, startedAt: `${day(-(i % 14))}T01:00:00Z`, endedAt: `${day(-(i % 14))}T05:00:00Z`, creditedSeconds: 14_000 })),
  plan_revisions: Array.from({ length: 8 }, (_, i) => ({ id: `revision-${i}`, created_at: `${day(-i)}T01:00:00Z`, task_ids: ['a', 'b'], kind: i % 2 ? 'replan' : 'import', restored_at: null, moves: [] })),
  ai_chats: Array.from({ length: 6 }, (_, i) => ({ id: `chat-${i}`, title: i % 2 ? LONG : UNBROKEN, updatedAt: `${day(-i)}T01:00:00Z`, memory: [LONG, UNBROKEN] })),
  ai_chat_messages: [
    { id: 'm1', role: 'user', text: `${UNBROKEN} ${LONG}`, detail: null, status: null },
    { id: 'm2', role: 'assistant', text: LONG, status: null, detail: { kind: 'forecast', rows: ['enough', 'short', 'unknown', 'passed'].map((verdict, i) => ({ subjectId: `subject-${i}`, until: day(40), basis: i % 2 ? 'exam' : 'project', neededMinutes: 99_999, measured: false, expectedMinutes: 88_888, verdict })) } },
    { id: 'm3', role: 'user', text: UNBROKEN, detail: null, status: null },
    { id: 'm4', role: 'assistant', text: UNBROKEN, status: 'pending', detail: {
      kind: 'change', today, ops: [{ op: 'weight', subjectId: 'subject-0', percent: 30, assumed: true, others: true }], label: LONG, scope: 'lasting',
      changes: ['move', 'resize', 'add', 'remove'].flatMap((kind, k) => [0, 1, 2].map((i) => ({ kind, taskId: `${kind}-${i}`, subjectId: `subject-${i}`, title: i % 2 ? UNBROKEN : LONG, why: LONG,
        before: kind === 'add' ? null : { date: day(k), startTime: '19:30', plannedMinutes: 720, scope: UNBROKEN }, after: kind === 'remove' ? null : { date: day(k + 1), startTime: '09:00', plannedMinutes: 715, scope: LONG } }))),
      subjects: [{ subjectId: 'subject-0', field: 'note', before: UNBROKEN, after: `${LONG}\n${UNBROKEN}` }, { subjectId: 'subject-1', field: 'examDate', before: null, after: day(90) }],
      restDates: { add: [day(3)], remove: [day(4)] }, dayLimits: [{ date: day(1), before: 1435, after: 715 }],
      days: Array.from({ length: 9 }, (_, i) => ({ date: day(i), before: 1435, after: 715, limit: 1439 })), minutes: Array.from({ length: 8 }, (_, i) => ({ subjectId: `subject-${i}`, before: 99_999, after: 88_888 })), notes: [LONG, UNBROKEN],
    } },
  ],
  archive_periods: [
    { id: 'a', projectId: null, subjectId: 'subject-8', startedAt: `${day(-3)}T01:00:00Z`, endedAt: null, recordedAt: `${day(-3)}T01:00:00Z` },
    { id: 'b', projectId: null, subjectId: 'subject-1', startedAt: `${day(-15)}T01:00:00Z`, endedAt: `${day(-1)}T01:00:00Z`, recordedAt: `${day(-15)}T01:00:00Z` },
    { id: 'c', projectId: 'project', subjectId: null, startedAt: null, endedAt: `${day(-1)}T01:00:00Z`, recordedAt: `${day(-12)}T01:00:00Z` },
  ],
  baekjoon_problems: Array.from({ length: 30 }, (_, i) => ({ number: 30_000 + i, title: i % 2 ? LONG : UNBROKEN, difficulty: '플래티넘 V', category: LONG, url: 'https://www.acmicpc.net/problem/1000', solvedOn: i % 3 ? null : today,
    solvedId: null, label: i % 7 === 2 ? UNBROKEN.slice(0, 80) : null, link: null, solvedSynced: i % 2 === 0, level: i % 2 ? 18 : null, tags: ['dp', 'bfs', 'shortest_path'], kind: ['fit', 'review', 'stretch', null][i % 4], assignedFor: i % 4 === 3 ? null : today, taskId: i % 4 === 3 ? null : `task-${i}` })),
  coding_settings: [{ subjectId: 'subject-0', language: UNBROKEN.slice(0, 30), currentLevel: null, targetLevel: 20, mode: 'pick', tags: ['dp', 'bfs'], useTier: true, minutes: 40, startTime: '19:00', levelSetAt: `${day(-30)}T00:00:00Z` }],
  baekjoon_attempts: Array.from({ length: 20 }, (_, i) => ({ id: `attempt-${i}`, number: 30_000 + i, result: ['alone', 'hint', 'solution', 'failed'][i % 4], triedOn: day(-(i % 5)), taskId: null, createdAt: `${day(-(i % 5))}T01:00:00Z` })),
  solved_accounts: [{ handle: UNBROKEN.slice(0, 64), tier: 31, tierAt: `${day(-3)}T00:00:00Z`, rating: 3_000, solvedCount: 12_345, tagSolved: { dp: 300 }, syncedAt: `${day(-1)}T01:00:00Z` }],
  solved_settings: [{ autoSync: false, startedOn: day(-20) }],
  solved_solves: Array.from({ length: 30 }, (_, i) => ({ problemId: 50_000 + i, subId: '', number: 1_000_050_000 + i, title: i % 2 ? LONG : UNBROKEN, label: UNBROKEN.slice(0, 80), link: i % 2 ? 'https://example.com/1' : null, level: i, solvedOn: i % 4 ? day(-i) : null })),
  push_subscriptions: [{ daily_time: '08:30:00', weekly: true }],
}
async function open(browser, viewport, signedIn = true) {
  const context = await browser.newContext({ timezoneId: 'Asia/Seoul', serviceWorkers: 'block', viewport, reducedMotion: 'reduce' })
  await context.route(/youtube/, (route) => route.fulfill({ contentType: route.request().url().includes('iframe_api') ? 'text/javascript' : 'text/html', body: '' }))
  await context.route(/planner-layout-test\.supabase\.co/, (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info,cache-control,prefer,accept-profile,content-profile,x-supabase-api-version' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.pathname.startsWith('/storage/')) return route.fulfill({ body: pdf, contentType: 'application/pdf', headers })
    const name = url.pathname.split('/').at(-1)
    if (name === 'user') return route.fulfill({ json: user, headers })
    if (name === 'storage_usage') return route.fulfill({ json: { usedBytes: 900_000_000, ownBytes: 900_000_000, quotaBytes: 1_000_000_000, fileLimitBytes: 52_428_800 }, headers })
    if (name === 'solved-ac') return route.fulfill({ json: { reason: 'unavailable', pools: request.postDataJSON().queries.map((q, n) => ({ ...q, stale: true, savedAt: `${day(-9)}T00:00:00Z`, problems: Array.from({ length: 12 }, (_, i) => ({ number: 40_000 + n * 100 + i, solvedId: 40_000 + n * 100 + i, label: null, link: null, title: i % 2 ? LONG : UNBROKEN, level: q.low, tags: [q.tag] })) })) }, headers })
    if (name === 'study-plan') return route.fulfill({ json: { reason: null, used: 1, plan: {
      entries: Array.from({ length: 12 }, (_, i) => ({ subjectId: `subject-${i % 8}`, date: day(1 + Math.floor(i / 2)), startTime: i % 2 ? '19:30' : '09:00', title: i % 2 ? LONG : UNBROKEN, scope: i % 2 ? UNBROKEN : LONG, plannedMinutes: 120 })),
      summary: `${LONG} ${UNBROKEN}`, advice: [LONG, UNBROKEN], reasons: [{ subjectId: 'subject-1', text: UNBROKEN }, { subjectId: 'subject-0', text: LONG }], leftovers: [{ materialId: 'empty', amount: '12345쪽' }], lowFrequency: [{ subjectId: 'subject-1', weeks: 12 }], shortProblemDays: 30, noCodingSubject: false,
      goals: [{ subjectId: 'subject-0', examDate: day(9), until: day(8), shortMinutes: 99_999, extraPerDay: 1000, prepMinutes: 9999, laterMinutes: null }, { subjectId: 'subject-1', examDate: day(9), until: day(8), shortMinutes: 0, extraPerDay: 0, prepMinutes: 0, laterMinutes: 99_999 }], heavy: { actualMinutes: 61, plannedMinutes: 1439 },
    } }, headers })
    let rows = tables[name] ?? []
    const id = url.searchParams.get('id')
    if (id?.startsWith('eq.')) rows = rows.filter((row) => row.id === id.slice(3))
    if (name === 'study_tasks') {
      if (url.searchParams.get('done') === 'eq.true') rows = rows.filter((row) => row.done && row.sectionId)
      for (const limit of url.searchParams.getAll('date')) rows = rows.filter((row) => limit.startsWith('gte.') ? row.date >= limit.slice(4) : limit.startsWith('lte.') ? row.date <= limit.slice(4) : true)
    }
    if (name === 'study_sessions' && !url.searchParams.has('kind')) rows = []
    return route.fulfill({ json: request.headers().accept?.includes('vnd.pgrst.object') ? rows[0] ?? null : rows, headers })
  })
  if (signedIn) await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [`sb-${ref}-auth-token`, JSON.stringify(session)])
  await context.addInitScript(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' })
    const subscription = { endpoint: 'https://push.example.test/1', toJSON: () => ({ endpoint: 'x', keys: {} }) }
    navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: async () => subscription } })
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => problems.add(`page error: ${error.message}`))
  return { context, page }
}

/** 화면에서 넘친 요소, 잘린 글, 겹친 글과 버튼을 찾는다. root를 주면 그 창 안만 본다. */
const measure = (page, root) => page.evaluate((selector) => {
  const found = []
  const width = document.documentElement.clientWidth
  const scope = selector ? [...document.querySelectorAll(selector)].at(-1) : document.body
  if (!scope) return [`${selector} is missing`]
  const say = (el) => `<${el.tagName.toLowerCase()}> "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 36)}" .${String(el.className?.baseVal ?? el.className).slice(0, 70)}`
  if (document.documentElement.scrollWidth > width) found.push(`document scrolls sideways: ${document.documentElement.scrollWidth} > ${width}`)
  if (scope !== document.body && scope.scrollWidth > scope.clientWidth + 1) found.push(`window scrolls sideways: ${scope.scrollWidth} > ${scope.clientWidth}`)
  const style = new Map()
  const css = (el) => { if (!style.has(el)) style.set(el, getComputedStyle(el)); return style.get(el) }
  const visible = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('.sr-only, svg')
  /** 스스로 스크롤하거나 안을 잘라 내는 부모 안에서 보이는 부분 */
  const clip = (el, box) => {
    let { left, right, top, bottom } = box
    let scrolls = false
    for (let up = el.parentElement; up && up !== document.documentElement; up = up.parentElement) {
      const { overflowX, overflowY } = css(up)
      if (overflowX === 'visible' && overflowY === 'visible') continue
      const r = up.getBoundingClientRect()
      if (overflowX === 'auto' || overflowX === 'scroll') scrolls = true
      left = Math.max(left, r.left); right = Math.min(right, r.right); top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom)
    }
    return { left, right, top, bottom, scrolls }
  }
  const layer = (el) => { for (let up = el; up; up = up.parentElement) if (['fixed', 'sticky'].includes(css(up).position)) return up; return null }
  const pieces = []
  for (const el of scope.querySelectorAll('*')) {
    if (!visible(el)) continue
    const box = el.getBoundingClientRect()
    if (box.width < 2 || box.height < 2) continue
    const seen = clip(el, box)
    if (seen.right <= seen.left || seen.bottom <= seen.top) continue
    if (seen.right > width + 1 || seen.left < -1) found.push(`outside the screen by ${Math.round(Math.max(seen.right - width, -seen.left))}px: ${say(el)}`)
    const text = [...el.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
    const control = el.matches('button, a, input, textarea')
    if (text.length && css(el).overflowX !== 'visible' && css(el).overflowX !== 'auto' && el.scrollWidth > el.clientWidth + 1 && !el.closest('[title], button[aria-haspopup=listbox]')) found.push(`text is cut without a way to read it: ${say(el)}`)
    if (control) pieces.push({ el, control: true, ...seen })
    for (const node of text) {
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const line of range.getClientRects()) {
        // 글꼴 상자가 줄 높이보다 크면 실제 줄 높이로 잰다.
        const extra = Math.max(0, (line.height - (parseFloat(css(el).lineHeight) || line.height)) / 2)
        const r = { left: line.left, right: line.right, top: line.top + extra, bottom: line.bottom - extra }
        const part = clip(node, r)
        if (part.right - part.left < 2 || part.bottom - part.top < 2) continue
        if (part.right > width + 1 || part.left < -1) found.push(`text outside the screen: ${say(el)}`)
        // 글이 자기 버튼이나 입력창 밖으로 나가는지
        const holder = el.closest('button, a.rounded-full, [role=option]')
        const h = holder?.getBoundingClientRect()
        if (h && scope.contains(holder) && (part.right > h.right + 1 || part.left < h.left - 1 || part.bottom > h.bottom + 3 || part.top < h.top - 3)) found.push(`text spills out of its button: ${say(holder)}`)
        if (!el.closest('[aria-hidden=true]')) pieces.push({ el, node, ...part })
      }
    }
  }
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const [a, b] = [pieces[i], pieces[j]]
      if (a.node === b.node && a.node) continue
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left)
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (x > 3 && y > 5 && layer(a.el) === layer(b.el)) found.push(`overlap ${Math.round(x)}x${Math.round(y)}: ${say(a.el)} / ${say(b.el)}`)
    }
  }
  return [...new Set(found)].slice(0, 12)
}, root)

/** 뜨는 창이 화면 안에 있고 끝까지 내려 마지막 버튼을 누를 수 있는지 본다. */
const reachable = (page, selector) => page.evaluate((s) => {
  const el = [...document.querySelectorAll(s)].at(-1)
  if (!el) return [`${s} is missing`]
  const r = el.getBoundingClientRect()
  const found = []
  if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) found.push(`window is off screen: ${JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round))} in ${innerWidth}x${innerHeight}`)
  el.scrollTop = el.scrollHeight
  const last = [...el.querySelectorAll('button, a, input, li, textarea')].filter((x) => x.checkVisibility({ visibilityProperty: true, opacityProperty: true })).at(-1)
  last?.scrollIntoView({ block: 'nearest' })
  const b = last?.getBoundingClientRect()
  if (b && (b.bottom > Math.min(innerHeight, r.bottom) + 1 || b.top < Math.max(0, r.top) - 1)) found.push(`the end of the window cannot be reached: ${Math.round(b.top)}~${Math.round(b.bottom)}`)
  el.scrollTop = 0
  return found
}, selector)

const problems = new Map()
problems.add = (text) => problems.set(text, '')
async function run(browser, size) {
  const [width, height] = size.split('x').map(Number)
  const signed = await open(browser, { width, height })
  const { page } = signed
  const note = (where, list) => { for (const text of list) { const key = `${where} | ${text}`; problems.set(key, `${problems.get(key) ?? ''} ${size}`) } }
  const check = async (name, root) => {
    note(name, await measure(page, root))
    if (shots) await page.screenshot({ path: join(shots, `${size}-${name.replace(/[^\w가-힣]+/g, '-')}.png`), fullPage: !root })
  }
  const inDialog = async (name, pickers = false) => {
    await page.locator('dialog[open]').waitFor()
    await check(name, 'dialog[open]')
    note(name, await reachable(page, 'dialog[open]'))
    for (const button of pickers ? await page.locator('dialog[open] button[aria-haspopup]').all() : []) {
      await button.scrollIntoViewIfNeeded()
      await button.click()
      await page.waitForTimeout(80)
      note(`${name} picker`, await measure(page, '.picker:popover-open'))
      note(`${name} picker`, await reachable(page, '.picker:popover-open'))
      await page.keyboard.press('Escape')
    }
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
  }
  const button = (name, exact = false) => page.getByRole('button', { name, exact }).first()
  const go = async (path) => { await page.goto(origin + path); await page.locator('h1').first().waitFor(); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150) }
  /** 맨 아래까지 내렸을 때 하단 메뉴가 마지막 내용을 가리지 않는지 */
  const bottom = async (name) => note(name, await page.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight)
    const nav = [...document.querySelectorAll('nav')].find((n) => getComputedStyle(n).position === 'fixed' && n.checkVisibility())
    const over = document.querySelector('main').getBoundingClientRect().bottom - (nav?.getBoundingClientRect().top ?? Infinity)
    scrollTo(0, 0)
    return over > 0 ? [`bottom menu covers ${Math.round(over)}px`] : []
  }))
  const permanent = async (name) => { await button(/영구 삭제$/).click(); await page.getByText('공부 시간과 타이머 기록').waitFor(); await inDialog(name) }
  const screens = {
    async today() {
      await go('/')
      await check('today'); await bottom('today')
      await button('오늘 일정 추가').click(); await inDialog('today editor', true)
      const day = page.getByRole('checkbox', { name: /월 \d+일 .* 완료/ }).first()
      await day.click(); await inDialog('today log', true)
      if (width < 768) { await button('전체', true).click(); await inDialog('menu') }
    },
    async calendar() {
      await go('/calendar')
      for (const view of ['일간', '주간', '월간']) { await button(view, true).click(); await page.waitForTimeout(250); await check(`calendar ${view}`); await bottom(`calendar ${view}`) }
      // 월간 보기는 일정을 접지 않고 그 주의 칸을 늘린다.
      note('calendar 월간', await page.evaluate((today) => {
        const shown = [...document.querySelectorAll(`[data-date="${today}"] [role=listitem]`)].filter((e) => e.checkVisibility({ visibilityProperty: true })).length
        const out = [...document.querySelectorAll('[data-date] [role=listitem]')].filter((e) => e.getBoundingClientRect().bottom > e.closest('[data-date]').getBoundingClientRect().bottom + 1).length
        return [...(shown < 8 ? [`only ${shown} plans are shown on a busy day`] : []), ...(out ? [`${out} plans spill out of their day`] : [])]
      }, today))
      // 일정이 적은 달은 스크롤하지 않아도 마지막 주까지 보인다.
      if (width >= 768 && height >= 720) {
        for (let i = 0; i < 2; i++) await button('다음', true).click()
        await page.waitForTimeout(250)
        await check('calendar 월간 한눈에')
        note('calendar 월간 한눈에', await page.evaluate(() => {
          const cells = [...document.querySelectorAll('[role=cell][data-date]')]
          const end = Math.max(...cells.map((e) => e.getBoundingClientRect().bottom))
          return !cells.length || end > innerHeight || end < innerHeight - 60 ? [`the month ends at ${Math.round(end)}px in a ${innerHeight}px window`] : []
        }))
        await button('오늘', true).click()
      }
      await button('일정 추가').click()
      await page.locator('dialog[open]').getByRole('button', { name: '고정 일정' }).click(); await inDialog('calendar fixed', true)
      await button('일간', true).click(); await page.waitForTimeout(200)
      await page.locator('main .cursor-pointer.text-ink').first().click(); await inDialog('calendar editor', true)
      for (const action of ['change', 'delete']) {
        await page.locator('main .cursor-pointer.text-ink').first().click()
        if (action === 'change') { await page.getByLabel('할 공부').fill(UNBROKEN); await page.locator('dialog[open] input[name=plannedMinutes]').fill('600') }
        await page.locator('dialog[open]').getByRole('button', { name: action === 'change' ? '저장하기' : '일정 삭제', exact: true }).click()
        await page.getByRole('radio', { name: /전체 반복 일정/ }).check()
        await page.locator('dialog[open] dl').waitFor()
        await inDialog(`calendar repeat ${action}`)
      }
    },
    async goals() { await go('/goals'); await check('goals'); await bottom('goals'); await button(/목표 수정/).click(); await inDialog('goals editor', true); await button(/목표 수정/).click(); await permanent('goals delete') },
    async projects() { await go('/projects'); await check('projects'); await bottom('projects'); await button(/ 수정$/).click(); await inDialog('projects editor', true); await button(/ 수정$/).click(); await permanent('projects delete') },
    async library() {
      await go('/library'); await check('library'); await bottom('library')
      await button(new RegExp(`${LONG} PDF, `)).click(); await check('library detail')
      await button(/PDF 수정$/).click(); await inDialog('library editor', true)
      await button(/_final_v12 강의, /).click(); await check('library lessons')
      await button(/강의 수정$/).click(); await inDialog('library lessons editor')
      await button('자료 추가').click(); await inDialog('library new', true)
      await button('보관한 과목', true).click(); await check('library archived')
      await button('코딩테스트', true).click(); await page.getByText('30000번').first().waitFor(); await check('library coding')
      await button('문제 등록').click(); await inDialog('library problem')
      await button('학습 설정 바꾸기').click(); await page.locator('dialog[open] summary').first().click().catch(() => {}); await inDialog('coding settings', true)
      await button(/번 결과 적기$/).click(); await inDialog('coding result', true)
      await button(/번 풀이 기록$/).click(); await inDialog('coding solved')
      await button('연결 관리').click(); await button('연결 끊기', true).click(); await inDialog('coding connection', true)
      await button('20문제 더 보기').click(); await check('library coding history')
      await button('문제 추천받기').click(); await inDialog('coding recommend', true)
      await button('문제 추천받기').click(); await button('추천받기', true).click(); await page.locator('dialog[open] ol > li').first().waitFor()
      for (const types of await page.locator('dialog[open]').getByRole('button', { name: /유형 보기$/ }).all()) await types.click().catch(() => {})
      await inDialog('coding picks')
    },
    async reader() {
      for (const id of ['pdf', 'playlist', 'video', 'site', 'empty']) {
        await go(`/library/${id}`)
        if (id === 'pdf') await page.getByRole('img', { name: /쪽$/ }).locator('canvas').waitFor().catch(async () => { throw new Error((await page.locator('main').innerText()).slice(0, 300).replaceAll('\n', ' / ')) })
        await check(`reader ${id}`)
        if (id === 'pdf') { await button('크게').click(); await button('크게').click(); await page.waitForTimeout(300); await check('reader pdf zoom'); await button('본문 검색').click(); await page.getByLabel('본문에서 찾을 말').fill(UNBROKEN); await page.getByText(/^글자 정보가 없는 스캔 PDF/).waitFor(); await check('reader pdf search') }
        note(`reader ${id}`, await page.evaluate(() => [...document.querySelectorAll('iframe, canvas')].filter((el) => el.tagName === 'IFRAME' && el.getBoundingClientRect().height > innerHeight).map((el) => `player is taller than the screen: ${Math.round(el.getBoundingClientRect().height)} > ${innerHeight}`)))
      }
    },
    async report() {
      await go('/report')
      const look = async (name) => { await page.waitForTimeout(250); await page.locator('main summary').first().click(); await check(`report ${name}`); await page.locator('main summary').first().click() }
      for (const range of ['일간', '주간', '월간', '직접 선택']) { await button(range, true).click(); await look(range); await button(/^이전 /).click(); await look(`${range} past`) }
      for (const name of ['시작하는 날', '끝나는 날']) { await button(new RegExp(name)).click(); await page.waitForTimeout(80); note('report picker', await measure(page, '.picker:popover-open')); note('report picker', await reachable(page, '.picker:popover-open')); await page.keyboard.press('Escape') }
      await bottom('report')
    },
    async manager() {
      await go('/manager')
      await page.getByLabel('변경 미리보기').waitFor()
      for (const s of await page.locator('main summary').all()) await s.click().catch(() => {})
      await check('manager chat'); await bottom('manager chat')
      await button('전체 계획 만들기', true).click()
      await page.getByLabel('학습 계획 JSON').fill(JSON.stringify([{ subjectId: uid, date: today, startTime: '09:00', title: LONG, scope: UNBROKEN, plannedMinutes: 60 }, { subjectId: uid, date: today, startTime: '11:00', title: UNBROKEN, scope: LONG, plannedMinutes: 60 }]))
      await button('미리 보기').click(); await page.getByText('추가할 일정 2개').waitFor()
      await button('AI로 계획 만들기').click(); await page.getByText('일정 12개를 추가할까요?').waitFor()
      await check('manager'); await bottom('manager')
    },
    async settings() { await go('/settings'); await page.getByText('당일 일정과 시험 알림 시간').waitFor(); await check('settings'); await bottom('settings') },
    async focus() {
      await go('/focus'); await check('focus')
      await button(/공부할 일정/).click(); await page.waitForTimeout(80)
      note('focus picker', await measure(page, '.picker:popover-open')); note('focus picker', await reachable(page, '.picker:popover-open'))
    },
    async privacy() { await go('/privacy'); await page.getByText('solved.ac 계정을 연결하면').waitFor(); await check('privacy') },
    async missing() { await page.goto(`${origin}/nowhere`); await page.locator('h1').waitFor(); await check('missing') },
  }
  for (const [name, screen] of Object.entries(screens)) {
    if (askedScreens && !askedScreens.includes(name)) continue
    await screen().catch((error) => note(name, [`could not finish: ${error.message.split('\n').slice(0, 3).join(' ')}`]))
  }
  await signed.context.close()
  if (!askedScreens || askedScreens.includes('login')) {
    const guest = await open(browser, { width, height }, false)
    await guest.page.goto(`${origin}/?error=access_denied&error_code=signup_disabled&error_description=x`)
    await guest.page.getByText('이 Google 계정으로는').waitFor()
    note('login', await measure(guest.page))
    if (shots) await guest.page.screenshot({ path: join(shots, `${size}-login.png`), fullPage: true })
    await guest.context.close()
  }
}

const output = await mkdtemp(join(process.cwd(), '.planner-browser-layout-'))
const port = Number(process.env.PLANNER_PORT || 4179)
const origin = `http://127.0.0.1:${port}`
let server
let browser
try {
  await build({ logLevel: 'error', build: { outDir: output } })
  server = await preview({ logLevel: 'error', build: { outDir: output }, preview: { host: '127.0.0.1', port, strictPort: true } })
  const engine = { firefox, webkit }[process.env.PLANNER_ENGINE]
  browser = await (engine ? engine.launch() : chromium.launch({ channel: process.env.PLANNER_CHROME_CHANNEL || 'chrome', headless: true }))
  const queue = [...wanted]
  await Promise.all(Array.from({ length: 4 }, async () => { for (let size = queue.shift(); size; size = queue.shift()) await run(browser, size) }))
  for (const [text, where] of problems) console.log(`FAIL ${text}${where && ` [${where.trim()}]`}`)
  console.log(problems.size ? `${problems.size} layout problems` : `ok   every screen and window fits: ${wanted.join(', ')}`)
  if (problems.size) process.exitCode = 1
} finally {
  await browser?.close()
  await new Promise((resolve) => server ? server.httpServer.close(resolve) : resolve())
  await rm(output, { recursive: true, force: true })
}
