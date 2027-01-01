import assert from 'node:assert/strict'
import test from 'node:test'
import { adjust, checkAdjustment, focused, forecast, isEmpty } from '../supabase/functions/study-plan/adjust.ts'
import { answerOf, buildChatBrief, CHAT_PROMPT, currentOps, readReply, redact } from '../supabase/functions/study-plan/chat.ts'
import { DAILY_NEURONS, DEFAULT_MODEL, mostNeurons, requestBody } from '../supabase/functions/study-plan/workersAi.ts'
import { chatSample, ids } from './ai/sample.mjs'

const today = '2027-01-07'
const addDays = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10)
let made = 0
const uuid = () => `10000000-0000-4000-8000-${String(++made).padStart(12, '0')}`
const run = (ops, data = chatSample()) => { const change = adjust(data, today, ops, uuid); assert.equal(checkAdjustment(data, change), null, change.label); return { data, change } }
const protectedTask = (t) => t.done || t.locked || t.recorded || t.studiedSeconds > 0
/** 변경을 적용한 뒤의 일정 */
const after = (data, change) => {
  const map = new Map(data.tasks.map((t) => [t.id, t]))
  for (const c of change.changes) if (c.after) map.set(c.taskId, { ...map.get(c.taskId), id: c.taskId, subjectId: c.subjectId, materialId: c.materialId, ...c.after }); else map.delete(c.taskId)
  return [...map.values()]
}
const minutes = (tasks, date) => tasks.filter((t) => t.date === date).reduce((sum, t) => sum + t.plannedMinutes, 0)
const pagesOf = (tasks, materialId) => tasks.filter((t) => t.materialId === materialId && !t.done).sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)).flatMap((t) => { const x = /(\d+)(?:~(\d+))?쪽/.exec(t.scope); return x ? [[Number(x[1]), Number(x[2] ?? x[1])]] : [] })

test('a short day keeps the urgent work and moves the rest', () => {
  const { data, change } = run([{ op: 'limit', from: '2027-01-08', to: '2027-01-08', minutes: 60 }])
  const next = after(data, change)
  assert.equal(minutes(next, '2027-01-08'), 60)
  assert.deepEqual(change.dayLimits, [{ date: '2027-01-08', before: null, after: 60 }])
  assert.equal(change.scope, 'once')
  assert.deepEqual(change.subjects, [], 'goals stay')
  assert.ok(change.changes.some((c) => c.kind === 'move' && c.before.date === '2027-01-08'))
  const total = (list) => list.filter((t) => !t.done && t.date >= today).reduce((sum, t) => sum + t.plannedMinutes, 0)
  assert.equal(total(next), total(data.tasks), 'nothing is lost while there is free time')
  const pages = pagesOf(next, ids.rc)
  for (let i = 1; i < pages.length; i++) assert.ok(pages[i][0] > pages[i - 1][1], 'pages stay in order')
  assert.match(change.label, /1월 8일 1시간까지만 공부/)
})

test('a task is shortened with its pages and the rest continues later', () => {
  const data = chatSample()
  data.tasks = data.tasks.filter((t) => t.done || t.materialId === ids.rc)
  const { change } = run([{ op: 'limit', from: '2027-01-12', to: '2027-01-12', minutes: 45 }], data)
  const cut = change.changes.find((c) => c.kind === 'resize')
  const rest = change.changes.find((c) => c.kind === 'add')
  assert.deepEqual([cut.before.scope, cut.after.scope, cut.after.plannedMinutes], ['189~198쪽', '189~193쪽', 45])
  assert.deepEqual([rest.after.scope, rest.after.plannedMinutes], ['194~198쪽', 45])
  const pages = pagesOf(after(data, change), ids.rc)
  for (let i = 1; i < pages.length; i++) assert.equal(pages[i][0], pages[i - 1][1] + 1, 'no page is lost or repeated')
})

test('rest days move work out and only this time', () => {
  const { data, change } = run([{ op: 'rest', from: '2027-01-09', to: '2027-01-10' }])
  assert.equal(minutes(after(data, change), '2027-01-09'), 0)
  assert.deepEqual(change.restDates, { add: ['2027-01-09'], remove: [] }, 'Sunday is already a weekly rest day')
  const again = structuredClone(data)
  again.settings.restDates.push('2027-01-09')
  assert.deepEqual(adjust(again, today, [{ op: 'open', from: '2027-01-09', to: '2027-01-10' }]).restDates, { add: [], remove: ['2027-01-09'] })
})

test('finished, locked and recorded schedules never change', () => {
  const data = chatSample()
  const day = data.tasks.filter((t) => t.date === '2027-01-09')
  day[0].locked = true
  day[1].recorded = true
  const { change } = run([{ op: 'rest', from: '2027-01-09', to: '2027-01-09' }, { op: 'overdue', from: '2027-01-08', to: '2027-01-20' }, { op: 'move', tasks: [day[0].id], date: '2027-01-12' }], data)
  assert.ok(change.changes.every((c) => c.kind === 'add' || !protectedTask(data.tasks.find((t) => t.id === c.taskId))))
  assert.ok(change.notes.some((n) => /잠긴 일정이나 공부 기록이 있는 일정 2개/.test(n)))
  assert.ok(change.notes.some((n) => /1개는 바꾸지 않았어요/.test(n)))
})

test('overdue work is placed by the date, and what does not fit stays and is reported', () => {
  const { data, change } = run([{ op: 'overdue', from: '2027-01-08', to: '2027-01-15' }])
  const late = data.tasks.filter((t) => t.date < today && !protectedTask(t))
  for (const t of late) { const c = change.changes.find((x) => x.taskId === t.id); assert.ok(c.after.date > today && c.after.date <= '2027-01-15') }
  const lectures = late.filter((t) => t.materialId === ids.course).map((t) => change.changes.find((c) => c.taskId === t.id).after)
  assert.ok(`${lectures[0].date}${lectures[0].startTime}` < `${lectures[1].date}${lectures[1].startTime}`, 'lecture 5 before lecture 6')
  const full = chatSample()
  full.project.availableMinutes = Array(7).fill(150)
  const tight = run([{ op: 'overdue', from: '2027-01-08', to: '2027-01-09' }], full).change
  assert.ok(tight.notes.some((n) => /빈 시간이 없어 그대로 뒀어요/.test(n)))
  assert.ok(tight.changes.every((c) => c.kind !== 'remove'), 'overdue work is never dropped')
})

test('work that is already finished or planned again is not placed twice', () => {
  const data = chatSample()
  data.tasks.push({ ...data.tasks.at(-2), id: uuid(), materialId: ids.rc, subjectId: ids.toeic, scope: '160~165쪽', date: '2027-01-06' })
  const { change } = run([{ op: 'overdue', from: '2027-01-08', to: '2027-01-20' }], data)
  assert.ok(!change.changes.some((c) => c.before?.scope === '160~165쪽'))
  assert.ok(change.notes.some((n) => /이미 끝냈거나/.test(n)))
})

test('weight adds time without touching the goal, and never invents a unit', () => {
  const { data, change } = run([{ op: 'weight', subjectId: ids.history, percent: 30, from: today, to: '2027-03-04' }])
  const history = change.minutes.find((m) => m.subjectId === ids.history)
  assert.ok(history.after > history.before)
  assert.deepEqual(change.subjects, [])
  assert.ok(after(data, change).filter((t) => t.subjectId === ids.history).every((t) => t.date < '2027-02-13'))
  const less = run([{ op: 'weight', subjectId: ids.toeic, percent: -50, from: today, to: '2027-03-04' }]).change
  const toeic = less.minutes.find((m) => m.subjectId === ids.toeic)
  assert.ok(toeic.after <= toeic.before * 0.6)

  data.materials.find((m) => m.id === ids.rc).sections = [{ id: 'g1', title: 'Part 5 문법', range: '300~330쪽' }, { id: 'v1', title: 'Part 5 어휘', range: '331~360쪽' }]
  const topic = run([{ op: 'weight', subjectId: ids.toeic, materialId: ids.rc, topic: '문법', percent: 30, from: today, to: '2027-03-04' }], data).change
  const added = topic.changes.filter((c) => c.kind === 'add' && c.materialId)
  assert.ok(added.length > 0)
  for (const c of added) { const [, a, b] = /(\d+)(?:~(\d+))?쪽/.exec(c.after.scope); assert.ok(Number(a) >= 300 && Number(b ?? a) <= 330, c.after.scope) }
  assert.equal(focused(data, data.materials.find((m) => m.id === ids.rc), '청해'), null)
  const unknown = run([{ op: 'weight', subjectId: ids.toeic, materialId: ids.rc, topic: '청해', percent: 30, from: today, to: '2027-03-04' }], data).change
  assert.ok(unknown.notes.some((n) => /찾지 못해/.test(n)))
})

test('a moved exam changes the goal and follows the project end separately', () => {
  const data = chatSample()
  const earlier = run([{ op: 'goal', subjectId: ids.history, field: 'examDate', value: '2027-01-16' }], data).change
  assert.equal(earlier.scope, 'lasting')
  assert.ok(after(data, earlier).filter((t) => t.subjectId === ids.history).every((t) => t.date <= '2027-01-15'))
  const later = run([{ op: 'goal', subjectId: ids.history, field: 'examDate', value: '2027-03-20' }], data).change
  assert.ok(later.notes.some((n) => /프로젝트가 끝난 뒤에도 시험일까지/.test(n)))
  const note = run([{ op: 'goal', subjectId: ids.toeic, field: 'note', value: '문법 위주' }], data).change
  assert.equal(note.subjects[0].after, '문법이 약해서 RC를 먼저 하고 싶어요\n문법 위주', 'the earlier note is kept')
})

test('a chosen move keeps the chosen time or says why not', () => {
  const data = chatSample()
  const t = data.tasks.find((x) => x.date === '2027-01-12' && x.subjectId === ids.toeic)
  const moved = run([{ op: 'move', tasks: [t.id], date: '2027-01-13', time: '20:30' }], data).change
  assert.deepEqual([moved.changes[0].after.date, moved.changes[0].after.startTime], ['2027-01-13', '20:30'])
  const sunday = run([{ op: 'move', tasks: [t.id], date: '2027-01-10' }], data).change
  assert.ok(isEmpty(sunday))
  assert.match(sunday.notes[0], /넣을 수 없어 그대로/)
})

test('random requests never break the rules', () => {
  let seed = 11
  const random = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const day = (n) => addDays(today, n)
  let changed = 0
  for (let round = 0; round < 250; round++) {
    const data = chatSample()
    data.project.availableMinutes = random(4) ? Array.from({ length: 7 }, () => 60 + random(8) * 45) : null
    data.settings.restWeekdays = [random(7)]
    data.tasks = data.tasks.filter((t) => t.done || !data.settings.restWeekdays.includes(new Date(t.date).getUTCDay()))
    for (const t of data.tasks) if (!random(6)) t.locked = true
    data.events = Array.from({ length: 8 }, () => { const at = 8 + random(12); return { date: day(random(30)), startTime: `${String(at).padStart(2, '0')}:10`, endTime: `${String(at + 1 + random(2)).padStart(2, '0')}:00` } })
    const subjects = data.subjects.map((s) => s.id)
    const span = () => { const a = random(20); return { from: day(a), to: day(Math.min(56, a + random(8))) } }
    const ops = Array.from({ length: 1 + random(3) }, () => [
      () => ({ op: 'limit', ...span(), minutes: 20 + random(20) * 10 }),
      () => ({ op: 'rest', ...span() }),
      () => ({ op: 'overdue', from: day(1), to: day(1 + random(20)) }),
      () => ({ op: 'weight', subjectId: subjects[random(5)], percent: random(2) ? 10 + random(150) : -10 - random(80), ...span() }),
      () => ({ op: 'goal', subjectId: subjects[random(5)], field: 'examDate', value: day(1 + random(80)) }),
      () => ({ op: 'goal', subjectId: subjects[random(5)], field: 'minimumFrequency', value: `주 ${1 + random(7)}회` }),
      () => ({ op: 'move', tasks: [data.tasks[random(data.tasks.length)].id], date: day(random(40)), minutes: 20 + random(10) * 10 }),
      () => ({ op: 'open', ...span() }),
    ][random(8)]())
    const change = adjust(data, today, ops, uuid)
    assert.equal(checkAdjustment(data, change), null, `round ${round} ${JSON.stringify(ops)}`)
    for (const c of change.changes) if (c.before) assert.ok(!protectedTask(data.tasks.find((t) => t.id === c.taskId)))
    changed += change.changes.length
  }
  assert.ok(changed > 400)
})

test('the forecast uses records only and separates the exam from the project end', () => {
  const data = chatSample()
  assert.equal(forecast(data, today).find((r) => r.subjectId === ids.toeic).verdict, 'unknown', 'two days are too few')
  for (let n = 1; n <= 10; n++) data.tasks.push({ ...data.tasks[0], id: uuid(), subjectId: ids.history, materialId: null, date: addDays(today, -n), doneOn: addDays(today, -n), studiedSeconds: 1800 })
  data.subjects[0].examDate = '2027-04-10'
  const row = forecast(data, today).find((r) => r.subjectId === ids.history)
  assert.deepEqual([row.until, row.basis], ['2027-04-09', 'exam'])
  assert.ok(row.expectedMinutes > 0 && row.neededMinutes > 0)
  assert.equal(row.verdict, row.expectedMinutes >= row.neededMinutes ? 'enough' : 'short')
  const { text } = answerOf(data, today, { ops: [], check: true, fullPlan: false, reply: '100% 합격해요', remember: '', question: '' })
  assert.doesNotMatch(text, /합격/)
})

const brief = (data = chatSample(), text = '내일은 1시간만', history = [], memory = []) => buildChatBrief(data, today, text, history, memory)
const read = (answer, data = chatSample()) => readReply(JSON.stringify({ reply: '', question: '', remember: '', ops: [], ...answer }), brief(data), data, today)

test('requests become checked operations, and the server adds the days', () => {
  const ops = (list, data) => read({ ops: list }, data).ops
  assert.deepEqual(ops([{ op: 'limit', from: '2027-01-08', minutes: 60 }]), [{ op: 'limit', from: '2027-01-08', to: '2027-01-08', minutes: 60 }])
  assert.deepEqual(ops([{ op: 'rest', from: '2027-01-05', to: '2027-01-09' }]), [{ op: 'rest', from: today, to: '2027-01-09' }], 'past days are cut')
  assert.deepEqual(ops([{ op: 'exam', ref: 'S1', days: 14 }]), [{ op: 'goal', subjectId: ids.history, field: 'examDate', value: '2027-02-27' }])
  assert.deepEqual(ops([{ op: 'weight', ref: 'M3', topic: '문법' }])[0], { op: 'weight', subjectId: ids.toeic, materialId: ids.rc, topic: '문법', percent: 30, from: today, to: '2027-03-04' })
  assert.deepEqual(ops([{ op: 'goal', ref: 'S2', field: 'priority', value: '높음' }])[0].value, 1)
  assert.equal(read({ ops: [{ op: 'check' }] }).check, true)
})

test('unclear requests are asked back instead of guessed', () => {
  const question = (list) => { const r = read({ ops: list }); assert.deepEqual(r.ops, []); return r.question }
  assert.match(question([{ op: 'limit', minutes: 60 }]), /며칠/)
  assert.match(question([{ op: 'limit', from: '2027-01-08' }]), /몇 시간/)
  assert.match(question([{ op: 'exam', ref: 'S3', days: 14 }]), /컴활의 시험일이 아직/, 'no exam date to shift from')
  assert.match(question([{ op: 'weight', ref: 'S99' }]), /어느 과목/)
  assert.match(question([{ op: 'move', tasks: ['T999'], date: '2027-01-09' }]), /어느 일정/)
  assert.match(question([{ op: 'rest', from: '2027-05-01' }]), /기간이 아니에요/)
  assert.match(question([{ op: 'rest', from: '2027-01-08' }, { op: 'goal', ref: 'S1', field: 'owner', value: 'x' }]), /무엇을/, 'one unclear part stops all of it')
  assert.equal(read({ question: '언제까지요?', ops: [{ op: 'rest', from: '2027-01-08' }] }).ops.length, 0)
  for (const broken of ['', 'null', '{"ops":[{"op":"delete_all"}]}', '{"reply":""}', '[']) assert.equal(readReply(broken, brief(), chatSample(), today), null)
})

test('the explanation always comes from the calculated change', () => {
  const data = chatSample()
  const said = read({ ops: [{ op: 'rest', from: '2027-01-08' }], reply: '일정 99개를 모두 옮겼어요. 짧게 자주 복습해 보세요.' }, data)
  const { text, detail } = answerOf(data, today, said)
  assert.doesNotMatch(text, /99/)
  assert.match(text, /짧게 자주 복습해 보세요/)
  assert.match(text, new RegExp(`${detail.changes.filter((c) => c.kind === 'move').length}개를 옮겨요`))
  assert.match(answerOf(data, today, read({ reply: '내일 일정을 옮겼어요' })).text, /아직 바뀌지 않았어요/)
  assert.equal(answerOf(data, today, read({ ops: [{ op: 'open', from: '2027-01-08' }] })).detail.kind, 'note')
})

test('only what is needed is sent, without account data, titles or secrets', () => {
  const data = chatSample()
  data.tasks.at(-1).title = '비밀 일정'
  data.tasks.at(-4).scope = '문의 me@example.com'
  Object.assign(data.events[0], { title: '병원', startTime: '13:37', endTime: '14:41' })
  data.subjects[1].note = '연락처 010-1234-5678'
  const history = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `${i}번째 말 ${'가'.repeat(500)}` }))
  const { text } = brief(data, '키는 sk-abcdefghijklmnop1234 이고 메일은 you@example.com', history, ['수요일 저녁은 알바'])
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-|비밀 일정|병원|13:37|14:41|@|010-1234|sk-abc/)
  assert.match(text, /수요일 저녁은 알바/)
  assert.ok(!text.includes('23번째 말') && text.includes('24번째 말'), 'only the recent turns are sent')
  assert.ok(text.length < 12_000, String(text.length))
  assert.equal(redact('2027-01-10에 30쪽, 010호'), '2027-01-10에 30쪽, 010호')
  const most = mostNeurons(DEFAULT_MODEL, text, CHAT_PROMPT)
  assert.ok(most < DAILY_NEURONS / 40, `${most} Neurons at most for one message`)
  const body = requestBody(DEFAULT_MODEL, text, CHAT_PROMPT)
  assert.deepEqual([body.max_tokens, body.response_format.json_schema.name], [1200, 'study_chat'])
})

test('a saved request can be calculated again on a later day', () => {
  const data = chatSample()
  const ops = [{ op: 'rest', from: '2027-01-08', to: '2027-01-12' }, { op: 'limit', from: '2027-01-08', to: '2027-01-08', minutes: 30 }, { op: 'move', tasks: ['gone'], date: '2027-01-20' }, { op: 'weight', subjectId: 'gone', percent: 10, from: today, to: '2027-02-01' }]
  assert.deepEqual(currentOps(ops, data, '2027-01-10'), [{ op: 'rest', from: '2027-01-10', to: '2027-01-12' }])
})
