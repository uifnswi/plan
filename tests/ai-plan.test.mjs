import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { buildBrief, checkPlan, INSTRUCTIONS, methodOnly, readAnswer, schedule } from '../supabase/functions/study-plan/plan.ts'
import { AiError, askWorkersAi, DAILY_NEURONS, DEFAULT_MODEL, errorOf, MODELS, mostNeurons, neurons } from '../supabase/functions/study-plan/workersAi.ts'
import { gemmaAnswer, ids, options, sample } from './ai/sample.mjs'

const addDays = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)
const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const answer = (brief, { learn = 200, review = 30, days = 3, items } = {}) => readAnswer(JSON.stringify({
  summary: '방향', reasons: [{ r: 'S1', text: '시험이 가까워요' }, { r: 'S99', text: '없는 과목' }], pace: [{ r: 'M1', minutes: 4 }],
  items: items ?? brief.periods.flatMap(({ index: p }) => [...[...brief.materials.keys()].map((r) => ({ p, r, k: 'learn', m: learn, d: days })), ...[...brief.subjects.keys()].map((r) => ({ p, r, k: 'review', m: review, d: 1 }))]),
}), brief)
const make = (data = sample(), rest = {}, how = {}) => {
  const o = { ...options, ...rest }
  const brief = buildBrief(data, o)
  return { data, o, brief, plan: schedule(data, o, brief, answer(brief, how)) }
}
const of = (plan, id) => plan.entries.filter((e) => e.materialId === id)
const pages = (entries) => entries.flatMap((e) => { const [, a, b] = /(\d+)(?:~(\d+))?쪽/.exec(e.scope); return Array.from({ length: Number(b ?? a) - Number(a) + 1 }, (_, i) => Number(a) + i) })

test('a full plan reaches the end and passes the same checks as saving', () => {
  const { data, o, plan } = make()
  assert.equal(checkPlan(data, o, plan.entries), null)
  assert.ok(plan.entries.at(-1).date >= '2027-03-03')
  assert.deepEqual(plan.leftovers, [])
  const spent = plan.entries.filter((e) => e.subjectId === ids.history)
  const minutes = spent.reduce((n, e) => n + e.plannedMinutes, 0)
  assert.equal(plan.reasons.find((r) => r.subjectId === ids.history).text, `우선순위가 높아요. 시험은 2월 13일이에요. ${spent.length}번, ${Math.floor(minutes / 60)}시간${minutes % 60 ? ` ${minutes % 60}분` : ''}을 넣었어요. 남은 분량을 모두 넣었어요.`, 'numbers come from the calculated plan')
  assert.ok(plan.entries.every((e) => e.subjectId !== ids.history || e.date < '2027-02-13'), 'nothing for the exam on or after the exam day')
  assert.ok(plan.entries.every((e) => new Date(e.date).getUTCDay() !== 0 && e.date !== '2027-02-06'))
  const problemDays = plan.entries.filter((e) => e.scope === '1문제').map((e) => e.date)
  assert.equal(new Set(problemDays).size, problemDays.length)
  assert.deepEqual([...new Set(plan.entries.map((e) => e.date))].filter((d) => !problemDays.includes(d)), [], 'the daily problem goal is placed on every study day')
})

test('pages and lectures come from what is really left, in order and once', () => {
  const { data, plan } = make()
  const book = pages(of(plan, ids.book))
  assert.deepEqual(book, Array.from({ length: 420 - 206 }, (_, i) => 207 + i), 'starts after the pages already scheduled')
  assert.ok(of(plan, ids.book).every((e) => !/조선 후기/.test(e.scope) || pages([e]).at(-1) <= 250), 'a task stays inside one chapter')
  assert.deepEqual(pages(of(plan, ids.rc)), Array.from({ length: 520 - 158 }, (_, i) => 159 + i))
  const lectures = of(plan, ids.lecture)
  assert.deepEqual(lectures.map((e) => e.sectionId), Array.from({ length: 15 }, (_, i) => `v${i + 10}`))
  for (const e of lectures) assert.ok(e.plannedMinutes * 60 >= data.materials[1].sections.find((s) => s.id === e.sectionId).durationSeconds, 'long enough for the real video')
  assert.ok(of(plan, ids.notes).every((e) => e.scope === '이어서 공부하기'), 'no pages are made up for a material without an amount')
})

test('an exam after the project end is not rushed into the project', () => {
  const data = sample()
  data.subjects.find((x) => x.id === ids.history).examDate = '2027-06-20'
  const far = make(data)
  const goal = far.plan.goals.find((g) => g.subjectId === ids.history)
  assert.ok(goal.laterMinutes > 0, 'the rest is left for after the project')
  assert.equal(goal.shortMinutes, 0)
  assert.match(far.plan.summary, /시험일까지 이어서 공부/)
  assert.match(far.plan.reasons.find((r) => r.subjectId === ids.history).text, /이번 기간의 몫만/)
  assert.match(far.brief.text, /examAfterPlan/)
  assert.ok(of(far.plan, ids.book).length < of(make().plan, ids.book).length)
})

test('AI sentences about amounts or results are dropped', () => {
  assert.equal(methodOnly('틀린 문제를 다시 풀어 보세요. 30쪽을 모두 끝낼 수 있어요.'), '틀린 문제를 다시 풀어 보세요.')
  assert.equal(methodOnly('모든 일정을 마쳤어요.'), '')
})

test('random plans never break dates, availability or existing entries', () => {
  let seed = 7
  const random = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let round = 0; round < 60; round++) {
    const data = sample()
    data.project.availableMinutes = Array.from({ length: 7 }, () => random(9) * 45)
    data.settings.restWeekdays = [random(7)]
    data.project.dailyProblemMinimum = random(4)
    data.events = Array.from({ length: 20 }, () => { const at = random(20); return { date: addDays('2027-01-08', random(50)), startTime: `${String(at).padStart(2, '0')}:15`, endTime: `${String(at + 1 + random(3)).padStart(2, '0')}:05` } })
    data.tasks.push(...Array.from({ length: 30 }, () => ({ subjectId: ids.ncs, materialId: null, sectionId: null, date: addDays('2027-01-08', random(50)), startTime: `${String(6 + random(16)).padStart(2, '0')}:${random(2) ? '00' : '35'}`, scope: '', plannedMinutes: 20 + random(5) * 10, studiedSeconds: 0, loggedSeconds: 0, done: false, doneOn: null })))
    const { o, plan } = make(data, { dailyMinutes: 60 + random(8) * 40, startTime: `${String(6 + random(14)).padStart(2, '0')}:00`, from: addDays('2027-01-08', random(20)) }, { learn: 20 + random(900), review: random(200) + 1, days: 1 + random(7) })
    if (plan.entries.length) assert.equal(checkPlan(data, o, plan.entries), null, `round ${round}`)
    assert.ok(plan.entries.every((e) => minutesOf(e.startTime) >= minutesOf(o.startTime)))
    const book = pages(of(plan, ids.book))
    assert.deepEqual(book, book.map((_, i) => 207 + i))
  }
})

test('short days split long lectures and only the last part finishes them', () => {
  const data = sample()
  data.project.availableMinutes = Array(7).fill(60)
  data.project.dailyProblemMinimum = 0
  data.tasks = []
  data.materials = data.materials.filter((m) => m.id === ids.lecture)
  data.materials[0].sections = [{ id: 'long', title: '긴 강의', done: false, durationSeconds: 9000 }]
  const { plan } = make(data, {}, { review: 1 })
  assert.deepEqual(of(plan, ids.lecture).map((e) => [e.plannedMinutes, e.scope, e.sectionId]), [[60, '긴 강의 (3번 중 1번째)', undefined], [60, '긴 강의 (3번 중 2번째)', undefined], [30, '긴 강의 (3번 중 3번째)', 'long']])
})

test('work that does not fit is reported instead of hidden', () => {
  const { plan } = make(sample(), { dailyMinutes: 60 })
  assert.ok(plan.leftovers.some((l) => l.materialId === ids.rc && /^\d+쪽$/.test(l.amount)))
  assert.ok(plan.lowFrequency.length > 0)
  const data = sample()
  data.coding = null
  assert.equal(make(data).plan.noCodingSubject, true)
})

test('the minimum frequency gets its place before the days fill up', () => {
  const data = sample()
  const brief = buildBrief(data, options)
  // 고치기 전에는 이 답에서 다섯 주가 최소 빈도보다 모자랐다.
  const plan = schedule(data, options, brief, readAnswer(gemmaAnswer, brief))
  assert.deepEqual([plan.lowFrequency, plan.leftovers, checkPlan(data, options, plan.entries)], [[], [], null])
  assert.deepEqual(pages(of(plan, ids.book)), Array.from({ length: 420 - 206 }, (_, i) => 207 + i))
  assert.deepEqual(of(plan, ids.lecture).map((e) => e.sectionId), Array.from({ length: 15 }, (_, i) => `v${i + 10}`))
})

const prepOf = (plan, id, from) => plan.entries.filter((e) => e.subjectId === id && !e.materialId && e.date >= from)

test('review and practice before an exam are kept even when the AI leaves them out', () => {
  const data = sample()
  const brief = buildBrief(data, options)
  // 이 답은 시험 직전 세 구간에 한능검을 넣지 않았다.
  const plan = schedule(data, options, brief, readAnswer(gemmaAnswer, brief))
  const goal = plan.goals.find((g) => g.subjectId === ids.history)
  assert.deepEqual([goal.until, goal.shortMinutes], ['2027-02-12', 0])
  assert.ok(goal.prepMinutes >= 600)
  const last = prepOf(plan, ids.history, '2027-02-08')
  assert.deepEqual([...new Set(last.map((e) => e.date))], ['08', '09', '10', '11', '12'].map((d) => `2027-02-${d}`))
  assert.ok(last.some((e) => /실전 연습/.test(e.title)) && last.some((e) => /복습/.test(e.title)))
  assert.ok(plan.goals.filter((g) => !g.examDate).every((g) => g.prepMinutes === null))
})

test('a goal that cannot be reached says how much time and work is missing', () => {
  const data = sample()
  const { o, plan } = make(data, { dailyMinutes: 120 })
  assert.equal(checkPlan(data, o, plan.entries), null)
  const goal = plan.goals.find((g) => g.subjectId === ids.history)
  assert.ok(goal.shortMinutes > 0 && goal.extraPerDay > 0 && goal.prepMinutes > 0, 'the exam keeps its review although the book is not finished')
  assert.ok(plan.leftovers.some((l) => l.materialId === ids.book))
  for (const g of plan.goals) assert.equal(g.shortMinutes > 0, plan.leftovers.some((l) => data.materials.find((m) => m.id === l.materialId).subjectId === g.subjectId))
})

test('a material the AI forgot goes only into free time', () => {
  const data = sample()
  const brief = buildBrief(data, options)
  const items = gemmaAnswer.items.filter((i) => i.r !== 'M4')
  const plan = schedule(data, options, brief, readAnswer({ ...gemmaAnswer, items }, brief))
  assert.ok(of(plan, ids.practice).length > 0)
  assert.equal(checkPlan(data, options, plan.entries), null)
})

test('a plan far above the real study record is pointed out', () => {
  const data = sample()
  assert.equal(make(data).plan.heavy, null, 'two days are not enough to judge')
  for (let n = 1; n <= 6; n++) data.tasks.push({ ...data.tasks[0], materialId: null, date: addDays('2026-12-20', n), doneOn: addDays('2026-12-20', n) })
  const { heavy } = make(data).plan
  assert.ok(heavy.actualMinutes < 70 && heavy.plannedMinutes > heavy.actualMinutes * 1.5)
})

test('review or practice written with a material is read as its subject', () => {
  const brief = buildBrief(sample(), options)
  const read = answer(brief, { items: [{ p: 1, r: 'M3', k: 'practice', m: 60, d: 2 }, { p: 1, r: 'M99', k: 'practice', m: 60, d: 2 }] })
  assert.deepEqual([read.items.map((i) => i.ref), read.dropped], [['S2'], 1])
})

test('archived subjects, passed exams and finished materials are left out', () => {
  const data = sample()
  data.subjects.find((s) => s.id === ids.ncs).archivedAt = '2027-01-01T00:00:00Z'
  data.subjects.find((s) => s.id === ids.history).examDate = '2027-01-03'
  data.materials.find((m) => m.id === ids.rc).completed = 520
  const { brief, plan } = make(data)
  assert.deepEqual([...brief.subjects.values()].map((s) => s.name), ['토익', '컴활', '코딩테스트'])
  assert.ok(![...brief.materials.values()].some((m) => m.id === ids.rc))
  assert.ok(plan.entries.every((e) => ![ids.ncs, ids.history].includes(e.subjectId)))
})

test('the brief carries no account data, IDs or schedule titles', () => {
  const data = sample()
  data.tasks[0].title = '비밀 일정'
  data.events[0].title = '병원'
  const { text } = buildBrief(data, options)
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-|비밀 일정|병원|13:00|@|https?:/)
  assert.match(text, /문법이 약해서/)
  assert.ok(text.length < 6000)
  const year = buildBrief(data, { ...options, to: '2027-12-31' })
  assert.ok(year.periods.length <= 16)
  assert.equal(year.periods.at(-1).to, '2027-12-31')
  for (let i = 1; i < year.periods.length; i++) assert.equal(year.periods[i].from, addDays(year.periods[i - 1].to, 1))
})

test('answers with unknown references or broken JSON are not used', () => {
  const brief = buildBrief(sample(), options)
  const read = (items) => answer(brief, { items })
  assert.equal(read([{ p: 1, r: 'M99', k: 'learn', m: 60, d: 1 }]), null)
  const mixed = read([{ p: 1, r: 'M1', k: 'learn', m: 60, d: 9 }, { p: 1, r: 'S1', k: 'learn', m: 60, d: 1 }, { p: 99, r: 'M1', k: 'learn', m: 60, d: 1 }, { p: 1, r: 'M1', k: 'learn', m: -5, d: 1 }, null])
  assert.deepEqual([mixed.items.length, mixed.items[0].days, mixed.dropped], [1, 7, 4])
  for (const broken of ['', '{"items":[', 'null', null, 3, '{"items":"x"}']) assert.equal(readAnswer(broken, brief), null)
  assert.ok(readAnswer('```json\n{"summary":"","items":[{"p":1,"r":"M1","k":"learn","m":60,"d":1}]}\n```', brief))
})

test('saving rejects anything that changed since the preview', () => {
  const { data, o, plan } = make()
  const lecture = plan.entries.find((e) => e.sectionId)
  const check = (edit, entries = plan.entries) => { const next = structuredClone(data); edit(next); return checkPlan(next, o, entries) }
  assert.equal(check((d) => { d.materials[1].sections.find((s) => s.id === lecture.sectionId).done = true }), 'finished')
  assert.equal(check((d) => { d.materials[0].completed = 300 }), 'finished')
  assert.equal(check((d) => { d.materials[0].total = 230 }), 'material')
  assert.equal(check((d) => { d.materials = d.materials.filter((m) => m.id !== ids.rc) }), 'material')
  assert.equal(check((d) => { d.subjects[0].archivedAt = '2027-01-07' }), 'subject')
  assert.equal(check((d) => { d.settings.restDates.push(lecture.date) }), 'rest')
  assert.equal(check((d) => { d.events.push({ date: lecture.date, startTime: '00:00', endTime: '23:00' }) }), 'overlap')
  assert.equal(check((d) => { d.project.availableMinutes = Array(7).fill(30) }), 'capacity')
  assert.equal(check((d) => { d.project.status = 'completed' }), 'range')
  assert.equal(check(() => {}, [{ ...lecture, subjectId: 'x' }]), 'format')
  assert.equal(check(() => {}, [lecture, { ...lecture, date: addDays(lecture.date, 1) }]), 'finished')
})

test('only free models are called, and failures give back what was not used', async () => {
  assert.ok(MODELS[DEFAULT_MODEL])
  assert.ok(Object.keys(MODELS).every((name) => !/kimi|glm-5|deepseek|inkling/.test(name)))
  const brief = buildBrief(sample(), options).text
  for (const model of Object.keys(MODELS)) assert.ok(mostNeurons(model, brief) < DAILY_NEURONS / 8, `${model} leaves room for several plans a day`)
  assert.equal(neurons(DEFAULT_MODEL, { input: 2000, output: 3000 }), 101)
  const seen = []
  const ask = (status, body) => askWorkersAi({ account: 'acc', token: 'secret', model: DEFAULT_MODEL, brief, send: async (url, init) => { seen.push([url, init]); return Response.json(body, { status }) } })
  const reply = await ask(200, { choices: [{ message: { content: '{}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 2000, completion_tokens: 3000 } })
  assert.deepEqual(reply, { content: '{}', finished: true, input: 2000, output: 3000, neurons: 101 })
  assert.equal(seen[0][0], 'https://api.cloudflare.com/client/v4/accounts/acc/ai/v1/chat/completions')
  assert.ok(!seen[0][1].body.includes('secret') && seen[0][1].body.includes(JSON.stringify(INSTRUCTIONS).slice(1, 40)))
  assert.equal((await ask(200, { choices: [{ message: { content: '{}' } }] })).neurons, mostNeurons(DEFAULT_MODEL, brief), 'unknown usage counts as the most')
  const failure = async (status, body) => { try { await ask(status, body) } catch (e) { assert.ok(e instanceof AiError); return [e.reason, e.billed] } }
  assert.deepEqual(await failure(429, { errors: [{ code: 3036 }] }), ['limit', false])
  assert.deepEqual(await failure(429, { errors: [{ code: 3040 }] }), ['busy', false])
  assert.deepEqual(await failure(401, null), ['key_invalid', false])
  assert.deepEqual(await failure(500, null), ['unavailable', true])
  assert.deepEqual([errorOf(408, {}).reason, errorOf(403, { errors: [{ code: 5035 }] }).billed], ['timeout', false])
})

test('the function checks the user first and never logs or returns the key', async () => {
  const code = await readFile(new URL('../supabase/functions/study-plan/index.ts', import.meta.url), 'utf8')
  assert.ok(code.indexOf('auth.getUser(jwt)') < code.indexOf("Deno.env.get('CLOUDFLARE_AI_TOKEN')"))
  for (const line of code.split('\n').filter((l) => /console\.|json\(\{/.test(l))) assert.doesNotMatch(line, /\btoken\b|\baccount\b(?!:)|reply\.content|brief\.text/)
  assert.doesNotMatch(code, /replace_ids|\.delete\(|\.update\(/)
})
