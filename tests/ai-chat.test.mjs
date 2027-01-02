import assert from 'node:assert/strict'
import test from 'node:test'
import { adjust, checkAdjustment, focused, forecast, isEmpty } from '../supabase/functions/study-plan/adjust.ts'
import { answerCancel, answerOf, buildChatBrief, CHAT_PROMPT, currentOps, grounded, isCancel, readReply, redact, withPercent } from '../supabase/functions/study-plan/chat.ts'
import { askWorkersAi, DAILY_NEURONS, DEFAULT_MODEL, mostNeurons, requestBody } from '../supabase/functions/study-plan/workersAi.ts'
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
      () => ({ op: 'focus', subjectId: subjects[random(5)], ...span() }),
      () => ({ op: 'weight', subjectId: subjects[random(5)], others: true, percent: random(2) ? 30 : -30, ...span() }),
      () => ({ op: 'overdue', from: day(1), to: day(2 + random(20)), gentle: true }),
      () => ({ op: 'rest', from: day(0), to: day(20), weekdays: [random(7)] }),
    ][random(12)]())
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
  assert.equal(row.measured, false)
  assert.ok(['short', 'unknown'].includes(row.verdict), 'guessed hours are never enough')
  const { text } = answerOf(data, today, { ops: [], check: true, fullPlan: false, cancel: false, notes: [], reply: '100% 합격해요', remember: '', question: '' })
  assert.doesNotMatch(text, /합격/)
})

const brief = (data = chatSample(), text = '내일은 1시간만', history = [], memory = []) => buildChatBrief(data, today, text, history, memory)
/** text를 말했고 AI가 answer로 답했을 때 서버가 읽은 것 */
const read = (text, answer, { data = chatSample(), history = [] } = {}) => readReply(JSON.stringify({ reply: '', question: '', remember: '', ops: [], ...answer }), brief(data, text, history), data, today)
const pending = (text, ops, label = '') => [{ role: 'user', text, day: today }, { role: 'assistant', text: label, label, status: 'pending', ops, day: today }]
const limit = (from, to, minutes) => ({ op: 'limit', from, to, minutes })
const END = '2027-03-04'

test('requests become checked operations, and the server reads the days', () => {
  const ops = (text, list, rest) => read(text, { ops: list }, rest).ops
  assert.deepEqual(ops('내일은 1시간만', [{ op: 'limit', when: 'D1', minutes: 60 }]), [limit('2027-01-08', '2027-01-08', 60)])
  assert.deepEqual(ops('내일은 1시간만', [{ op: 'limit', when: '2027-01-09', minutes: 90 }]), [limit('2027-01-08', '2027-01-08', 60)], 'a wrong date and time from the model are not used')
  assert.deepEqual(ops('밀린 공부를 다음 주까지 다시 배치해 줘', [{ op: 'overdue', when: '2027-01-14' }]), [{ op: 'overdue', from: '2027-01-08', to: '2027-01-17' }], 'next week ends on Sunday')
  assert.deepEqual(ops('이번 주는 쉴래', [{ op: 'rest', when: 'D1' }]), [{ op: 'rest', from: today, to: '2027-01-10' }], 'past days are cut')
  assert.deepEqual(ops('한능검 시험이 2주 미뤄졌어', [{ op: 'exam', ref: 'S1' }]), [{ op: 'goal', subjectId: ids.history, field: 'examDate', value: '2027-02-27' }])
  assert.deepEqual(ops('한능검 시험이 2월 20일로 바뀌었어', [{ op: 'exam', ref: 'S1', when: 'D1' }])[0].value, '2027-02-20')
  assert.deepEqual(ops('토익 우선순위를 높음으로', [{ op: 'goal', ref: 'S2', field: 'priority', value: '높음' }])[0].value, 1)
  assert.equal(read('될까?', { ops: [{ op: 'check' }] }).check, true)
})

test('the requested sentences', () => {
  const ops = (text, list, rest) => read(text, { ops: list }, rest).ops
  assert.deepEqual(ops('내일부터 3일 동안 1시간만 공부할래.', [{ op: 'limit', when: 'D1', minutes: 60 }]), [limit('2027-01-08', '2027-01-10', 60)])
  for (const list of [[{ op: 'focus', ref: 'S2', when: 'D1' }], [{ op: 'weight', ref: 'S2', direction: 'more', when: 'D1' }]]) assert.deepEqual(ops('이번 주는 토익만 집중하고 싶어.', list), [{ op: 'focus', subjectId: ids.toeic, from: today, to: '2027-01-10' }])
  assert.deepEqual(ops('내일은 쉬고 모레부터 다시 공부할래.', [{ op: 'rest', when: 'D1' }, { op: 'open', when: 'D2' }]), [{ op: 'rest', from: '2027-01-08', to: '2027-01-08' }], 'later rest days are kept')
  for (const op of ['weight', 'focus']) assert.deepEqual(ops('다음 주 월요일부터 금요일까지 컴활을 집중적으로 공부할래.', [{ op, ref: 'S3', direction: 'more', when: 'D1' }]), [{ op: 'weight', subjectId: ids.computer, percent: 50, assumed: true, from: '2027-01-11', to: '2027-01-15' }])
  const others = { op: 'weight', subjectId: ids.history, percent: 30, assumed: true, others: true, from: today, to: END }
  const text = '한능검 시험이 미뤄졌으니 다른 과목 비중을 늘려 줘.'
  assert.deepEqual(ops(text, [{ op: 'weight', ref: 'S1', direction: 'more', others: true }]), [others])
  assert.deepEqual(ops(text, [{ op: 'weight', ref: 'S1', direction: 'more' }]), [others], 'the named subject is not the one to increase')
  const both = read(text, { ops: [{ op: 'exam', ref: 'S1' }, { op: 'weight', ref: 'S1', direction: 'more', others: true }] })
  assert.deepEqual(both.ops, [others])
  assert.match(both.notes.join(), /한능검의 새 시험일은 바꾸지 않았어요/)
  assert.deepEqual(ops('밀린 공부를 무리하지 않게 다음 주까지 나눠 줘.', [{ op: 'overdue', when: 'D1' }]), [{ op: 'overdue', from: '2027-01-08', to: '2027-01-17', gentle: true }])
  assert.ok(isCancel('아까 바꾼 계획 취소해 줘.', chatSample(), today))
  for (const other of ['내일 일정 취소해 줘', '토익 일정 취소해 줘', '약속이 취소됐어', '계획 취소하지 마', '시험 일정이 취소됐어', '그거 취소하고 모레 쉴래']) assert.ok(!isCancel(other, chatSample(), today), other)
})

test('several conditions in one message are all used, in a safe order', () => {
  const said = read('내일은 1시간만 하고 주말은 쉬고, 밀린 공부는 다음 주까지 나눠 줘. 한능검 비중도 50% 늘려 줘.', { ops: [
    { op: 'weight', ref: 'S1', direction: 'more', percent: 50 }, { op: 'overdue', when: 'D3' }, { op: 'rest', when: 'D2' }, { op: 'limit', when: 'D1', minutes: 60 }] })
  assert.deepEqual(said.ops.map((o) => o.op), ['rest', 'limit', 'overdue', 'weight'])
  assert.deepEqual(said.ops[3], { op: 'weight', subjectId: ids.history, percent: 50, from: today, to: END }, 'the whole period, and a spoken percent is not a default')
  const { data, change } = run(said.ops)
  const next = after(data, change)
  assert.ok(minutes(next, '2027-01-08') <= 60)
  assert.equal(minutes(next, '2027-01-09'), 0)
  assert.deepEqual(read('이번 주는 2시간만 하고 토요일은 쉴래', { ops: [{ op: 'limit', when: 'D1', minutes: 120 }, { op: 'rest', when: 'D2' }] }).ops,
    [{ op: 'rest', from: '2027-01-09', to: '2027-01-09' }, limit(today, '2027-01-08', 120), limit('2027-01-10', '2027-01-10', 120)], 'the narrower day wins')
})

test('a follow-up keeps what was said before, and the later words win', () => {
  const rest = { op: 'rest', from: '2027-01-09', to: '2027-01-10' }
  const ops = (text, list, history) => read(text, { ops: list }, { history })
  const short = pending('내일은 1시간만', [limit('2027-01-08', '2027-01-08', 60)], '1월 8일 1시간까지만 공부')
  assert.deepEqual(ops('아니, 2시간은 할 수 있어.', [{ op: 'limit', when: 'D1', minutes: 120 }], short).ops, [limit('2027-01-08', '2027-01-08', 120)])
  assert.deepEqual(ops('아니, 2시간은 할 수 있어.', [{ op: 'limit', minutes: 120 }], short).ops, [limit('2027-01-08', '2027-01-08', 120)], 'the day is inherited')
  assert.deepEqual(ops('모레도', [{ op: 'limit', when: 'D1', minutes: 60 }], short).ops, [limit('2027-01-08', '2027-01-08', 60), limit('2027-01-09', '2027-01-09', 60)])
  const weekend = pending('이번 주말은 쉴래', [rest])
  const added = ops('토익 비중도 늘려 줘', [{ op: 'weight', ref: 'S2', direction: 'more' }], weekend)
  assert.deepEqual(added.ops, [rest, { op: 'weight', subjectId: ids.toeic, percent: 30, assumed: true, from: today, to: END }])
  assert.match(added.notes.join(), /아직 승인하지 않은 요청도 함께/)
  const conflict = ops('아니다, 일요일은 2시간 공부할래', [{ op: 'limit', when: 'D1', minutes: 120 }], weekend)
  assert.deepEqual(conflict.ops, [{ op: 'rest', from: '2027-01-09', to: '2027-01-09' }, limit('2027-01-10', '2027-01-10', 120)])
  assert.match(conflict.notes.join(), /이번에 말한 대로/)
  assert.deepEqual(ops('내일 말고 모레 쉴래', [{ op: 'rest', when: 'D2' }], pending('내일 쉴래', [{ op: 'rest', from: '2027-01-08', to: '2027-01-08' }])).ops, [{ op: 'rest', from: '2027-01-09', to: '2027-01-09' }])
  assert.ok(ops('주말에 쉬는 건 없던 걸로 해', [{ op: 'open', when: 'D1' }], weekend).cancel, 'taking back all of it cancels it')
  const weight = pending('다음 주에 토익 비중 늘려 줘', [{ op: 'weight', subjectId: ids.toeic, percent: 30, assumed: true, from: '2027-01-11', to: '2027-01-17' }])
  assert.deepEqual(ops('50%로 해 줘', [{ op: 'weight', ref: 'S2', direction: 'more', percent: 50 }], weight).ops, [{ op: 'weight', subjectId: ids.toeic, percent: 50, from: '2027-01-11', to: '2027-01-17' }])
  assert.equal(ops('조금 더 늘려 줘', [{ op: 'weight', ref: 'S2', direction: 'more' }], weight).ops[0].percent, 40)
  const old = [{ role: 'user', text: '내일은 얼마 못 할 것 같아', day: '2027-01-06' }, { role: 'assistant', text: '몇 시간 공부할 수 있나요?', day: '2027-01-06' }]
  assert.deepEqual(ops('30분', [{ op: 'limit', when: 'D1', minutes: 30 }], old).ops, [limit(today, today, 30)], '"tomorrow" said yesterday is today')
  const applied = [{ ...weekend[0] }, { ...weekend[1], status: 'applied' }]
  assert.equal(ops('토익 비중 늘려 줘', [{ op: 'weight', ref: 'S2', direction: 'more' }], applied).ops.length, 1, 'an approved change is not repeated')
})

test('a changed mind about an approved rest day opens it again', () => {
  const data = chatSample()
  data.settings.restDates.push('2027-01-09')
  data.tasks = data.tasks.filter((t) => t.date !== '2027-01-09')
  const { change } = run([limit('2027-01-09', '2027-01-09', 120)], data)
  assert.deepEqual([change.restDates.remove, change.dayLimits[0].after], [['2027-01-09'], 120])
  assert.match(change.notes.join(), /공부하는 날로 바꿔요/)
})

test('a weight request never touches the notes or other goals', () => {
  const extra = ['note', 'priority', 'goal', 'currentLevel', 'minimumFrequency'].map((field) => ({ op: 'goal', ref: 'S1', field, value: field === 'priority' ? '높음' : field === 'minimumFrequency' ? '매일' : '비중 늘리기' }))
  const { ops } = read('한능검 비중을 늘려 줘', { ops: [{ op: 'weight', ref: 'S1', direction: 'more' }, ...extra] })
  assert.deepEqual(ops.map((o) => o.op), ['weight'])
  const method = [{ op: 'weight', ref: 'S2', direction: 'more', topic: '문법' }, { op: 'goal', ref: 'S2', field: 'note', value: '문법 위주로 공부' }]
  assert.deepEqual(read('토익 RC가 부족해서 문법 위주로 공부하고 싶어', { ops: method }).ops.map((o) => o.op), ['goal', 'weight'])
  assert.deepEqual(read('이번 주는 토익을 문법 위주로 늘려 줘', { ops: method.map((o) => ({ ...o, when: 'D1' })) }).ops.map((o) => o.op), ['weight'], 'a few days are not a lasting note')
})

test('the default percent is shown and can be changed without the AI', () => {
  const ops = [{ op: 'rest', from: '2027-01-09', to: '2027-01-09' }, { op: 'weight', subjectId: ids.history, percent: 30, assumed: true, from: today, to: END }]
  const before = run(ops).change
  assert.match(before.notes.join(), /말하지 않아 기본값 30%로 계산했어요/)
  const more = withPercent(ops, 1, 100)
  assert.deepEqual(more[1], { op: 'weight', subjectId: ids.history, percent: 100, from: today, to: END })
  const changed = run(more).change
  const added = (c) => { const m = c.minutes.find((x) => x.subjectId === ids.history); return m.after - m.before }
  assert.ok(added(changed) > added(before))
  assert.doesNotMatch(changed.notes.join(), /기본값/)
  for (const [index, percent] of [[0, 50], [1, 0], [1, 201], [1, 30.5], [1, '50'], [9, 50]]) assert.equal(withPercent(ops, index, percent), null)
  assert.equal(withPercent([{ ...ops[1], percent: -30 }], 0, 50)[0].percent, -50)
})

test('focus moves other subjects out and never drops them', () => {
  const data = chatSample()
  const locked = data.tasks.find((t) => t.date >= '2027-01-11' && t.date <= '2027-01-14' && t.subjectId === ids.ncs)
  locked.locked = true
  const { change } = run([{ op: 'focus', subjectId: ids.toeic, from: '2027-01-11', to: '2027-01-14' }], data)
  const next = after(data, change)
  const inside = next.filter((t) => t.date >= '2027-01-11' && t.date <= '2027-01-14' && t.subjectId !== ids.toeic)
  assert.ok(inside.every((t) => t.id === locked.id) && inside.length === 1, 'only the locked one stays')
  assert.ok(change.changes.every((c) => c.kind !== 'remove'))
  assert.match(change.notes.join(), /일정 1개는 바꿀 수 없거나/)
  const toeic = change.minutes.find((m) => m.subjectId === ids.toeic)
  assert.ok(toeic.after > toeic.before)
  for (const id of [ids.history, ids.ncs]) assert.ok(!change.minutes.some((m) => m.subjectId === id), 'the other subjects keep their hours')
})

test('increasing the other subjects leaves the named one alone or moves it later', () => {
  const { data, change } = run([{ op: 'weight', subjectId: ids.history, percent: 30, others: true, from: today, to: END }])
  for (const id of [ids.toeic, ids.ncs, ids.computer]) { const m = change.minutes.find((x) => x.subjectId === id); assert.ok(m.after > m.before, id) }
  assert.ok(!change.minutes.some((m) => m.subjectId === ids.history))
  assert.deepEqual(change.subjects, [])
  assert.match(change.label, /한능검을 뺀 과목 비중 30% 늘리기/)
  assert.ok(after(data, change).filter((t) => t.subjectId === ids.history).every((t) => t.date < '2027-02-13'))
})

test('gentle overdue work is spread and leaves room', () => {
  const data = chatSample()
  const { change } = run([{ op: 'overdue', from: '2027-01-08', to: '2027-01-17', gentle: true }], data)
  const placed = change.changes.filter((c) => c.before?.date < today)
  assert.ok(placed.length >= 2)
  assert.ok(new Set(placed.map((c) => c.after.date)).size >= placed.length - 1, 'not all on one day')
  for (const c of placed) assert.ok(minutes(after(data, change), c.after.date) <= data.project.availableMinutes[new Date(c.after.date).getUTCDay()] * 0.8)
  assert.match(change.notes.join(), /80%까지만/)
})

test('a moved exam takes the last reviews with it, and says when there are none', () => {
  const data = chatSample()
  const review = { ...data.tasks.at(-1), id: uuid(), subjectId: ids.history, materialId: null, scope: '', date: '2027-02-10', startTime: '10:00', plannedMinutes: 60, studiedSeconds: 0, recorded: false }
  data.tasks.push(review)
  const op = { op: 'goal', subjectId: ids.history, field: 'examDate', value: '2027-02-27' }
  const { change } = run([op], data)
  assert.equal(change.changes.find((c) => c.taskId === review.id).after.date, '2027-02-24')
  assert.match(change.notes.join(), /새 시험일 직전 10일\(2월 17일~26일\)에 복습과 실전 연습 1개/)
  const none = run([op]).change
  assert.match(none.notes.join(), /"한능검 시험 직전 복습을 늘려 줘"라고 하면/)
  const more = read('한능검 시험 직전 복습을 늘려 줘', { ops: [{ op: 'weight', ref: 'S1', direction: 'more', when: 'D1' }] }, { history: pending('한능검 시험이 2주 미뤄졌어', [op]) })
  assert.deepEqual(more.ops[1], { op: 'weight', subjectId: ids.history, percent: 30, assumed: true, review: true, from: '2027-02-17', to: '2027-02-26' }, 'before the new date, not the old one')
  const added = run(more.ops).change.changes.filter((c) => c.kind === 'add')
  assert.ok(added.length && added.every((c) => !c.materialId && c.after.date >= '2027-02-17' && c.after.date <= '2027-02-26'))
})

test('unclear requests are asked back instead of guessed', () => {
  const question = (text, list, rest) => { const r = read(text, { ops: list }, rest); assert.deepEqual(r.ops, [], text); return r.question }
  assert.match(question('좀 쉴래', [{ op: 'rest', when: '2027-01-08' }]), /며칠/, 'a date the user never said')
  assert.match(question('설날 연휴에 쉴래', [{ op: 'rest', when: '2027-02-06~2027-02-08' }]), /며칠/)
  assert.match(question('내일은 조금만 공부할래', [{ op: 'limit', when: 'D1', minutes: 60 }]), /몇 시간/, 'a length the user never said')
  assert.match(question('내일 1시간 줄여 줘', [{ op: 'limit', when: 'D1', minutes: 60 }]), /모두 몇 시간/)
  assert.match(question('컴활 시험이 2주 미뤄졌어', [{ op: 'exam', ref: 'S3' }]), /컴활의 시험일이 아직/, 'no exam date to shift from')
  assert.match(question('한능검 시험이 미뤄졌어', [{ op: 'exam', ref: 'S1', when: '2027-02-27' }]), /새 시험일이 며칠/)
  assert.match(question('그거 늘려 줘', [{ op: 'weight', ref: 'S99' }]), /어느 과목/)
  assert.match(question('내일로 옮겨 줘', [{ op: 'move', tasks: ['T999'], when: 'D1' }]), /어느 일정/)
  assert.match(question('5월 1일은 쉴래', [{ op: 'rest', when: 'D1' }]), /기간이 아니에요/)
  assert.match(question('내일은 쉬고 내일 2시간 공부할래', [{ op: 'rest', when: 'D1' }, { op: 'limit', when: 'D2', minutes: 120 }]), /서로 달라요/)
  assert.match(question('내일 쉬고 이것도 바꿔 줘', [{ op: 'rest', when: 'D1' }, { op: 'goal', ref: 'S1', field: 'owner', value: 'x' }]), /무엇을/, 'one unclear part stops all of it')
  assert.equal(read('내일 쉴래', { question: '언제까지요?', ops: [{ op: 'rest', when: 'D1' }] }).ops.length, 0)
  for (const broken of [null, '', 'null', '{"reply":"다 지울게요","ops":[{"op":"delete_all"}]}', '{"reply":""}', '[', '{"ops":[null]}']) {
    const r = readReply(broken, brief(), chatSample(), today)
    assert.deepEqual([r.ops, r.reply], [[], ''])
    assert.match(r.question, /정확히 읽지 못했어요/, 'the chat goes on')
  }
})

test('a moved exam without a date is asked about, whatever the model says', () => {
  const text = '컴활 시험이 2주 미뤄졌어.'
  for (const answer of [{}, { reply: '시험이 미뤄졌군요. 힘내세요!' }, { question: '무엇을 도와드릴까요?' }, { ops: [{ op: 'exam', ref: 'S3' }] }]) {
    const r = read(text, answer)
    assert.deepEqual(r.ops, [])
    assert.match(r.question, /컴활의 시험일이 아직 정해져 있지 않아요. 새 시험일이 며칠인지/)
    const { detail } = answerOf(chatSample(), today, r)
    assert.equal(detail.kind, 'question')
  }
  assert.equal(readReply('', brief(chatSample(), text), chatSample(), today).question, read(text, {}).question, 'also when the answer is empty')
  // 날짜만 답해도 이어진다.
  const history = [{ role: 'user', text, day: today }, { role: 'assistant', text: read(text, {}).question, day: today }]
  for (const ops of [[], [{ op: 'exam', ref: 'S3', when: 'D1' }]]) assert.deepEqual(read('2월 20일이야', { ops }, { history }).ops, [{ op: 'goal', subjectId: ids.computer, field: 'examDate', value: '2027-02-20' }])
  assert.deepEqual(read('아직 몰라', { reply: '정해지면 알려 주세요.' }, { history }).ops, [])
  // 시험일이 있으면 빈 답이어도 서버가 계산한다.
  assert.deepEqual(read('한능검 시험이 2주 미뤄졌어', {}).ops, [{ op: 'goal', subjectId: ids.history, field: 'examDate', value: '2027-02-27' }])
  assert.match(read('시험이 2주 미뤄졌어', {}).question, /어느 과목의 시험/)
  assert.equal(read('한능검 시험이 미뤄졌는데 뭐부터 할까?', { reply: '근현대사부터 보세요.' }).reply, '근현대사부터 보세요.')
  const rest = read('한능검 시험이 2주 미뤄졌으니 내일은 쉴래', { ops: [{ op: 'rest', when: 'D1' }] })
  assert.deepEqual(rest.ops.map((o) => o.op), ['rest'])
  assert.match(rest.notes.join(), /한능검의 새 시험일은 바꾸지 않았어요/)
})

/** AI가 대상과 방향을 어떻게 잘못 골라도 나와야 하는 결과. 과목마다 +면 늘리기, -면 줄이기 */
const way = (ops, data = chatSample()) => Object.fromEntries(ops.filter((o) => o.op === 'weight').flatMap((o) => (o.others ? data.subjects.filter((s) => s.id !== o.subjectId).map((s) => s.id) : [o.subjectId]).map((id) => [data.subjects.find((s) => s.id === id).name, Math.sign(o.percent)])))
const rest_ = (sign, ...without) => Object.fromEntries(['한능검', '토익', '컴활', 'NCS', '코딩테스트'].filter((n) => !without.includes(n)).map((n) => [n, sign]))

test('the direction and the target come from the words, not from the model', () => {
  const cases = [
    ['한능검 시험이 미뤄졌으니 다른 과목 비중을 늘려 줘.', rest_(1, '한능검')],
    ['한능검 시험이 미뤄졌으니까 나머지 과목을 더 많이 공부할래', rest_(1, '한능검')],
    ['한능검 빼고 다 늘려 줘', rest_(1, '한능검')],
    ['한능검은 그대로 두고 다른 과목을 늘려 줘', rest_(1, '한능검')],
    ['한능검은 줄이지 말고 다른 과목을 늘려 줘', rest_(1, '한능검')],
    ['나머지 과목 비중을 한능검이 미뤄진 만큼 늘려 줘', rest_(1, '한능검')],
    ['한능검 시험이 얼마 안 남았으니 다른 과목은 줄여 줘', rest_(-1, '한능검')],
    ['다른 과목보다 한능검을 늘려 줘', { 한능검: 1 }],
    ['한능검 시험이 미뤄졌으니 한능검 비중을 줄여 줘', { 한능검: -1 }],
    ['한능검은 줄이고 나머지는 늘려 줘', { ...rest_(1, '한능검'), 한능검: -1 }],
    ['다른 과목을 줄여서 한능검을 늘려 줘', { ...rest_(-1, '한능검'), 한능검: 1 }],
    ['토익이랑 한능검 빼고 나머지 비중을 늘려 줘', rest_(1, '한능검', '토익')],
  ]
  // 대상, 방향, others를 섞은 모든 답
  const answers = ['more', 'less'].flatMap((direction) => [true, false].flatMap((others) => ['weight', 'focus'].map((op) => [{ op, ref: 'S1', direction, others }])))
  const list = ['more', 'less'].map((direction) => ['S2', 'S3', 'S4', 'S5'].map((ref) => ({ op: 'weight', ref, direction })))
  for (const [text, want] of cases) for (const ops of [...answers, ...list, [...answers[0], ...answers[2]], []]) {
    const r = read(text, { ops })
    assert.deepEqual(way(r.ops), want, `${text} ${JSON.stringify(ops)} ${r.question}`)
  }
  for (const [text, want] of [['토익은 늘리고 NCS는 줄여 줘', { 토익: 1, NCS: -1 }], ['토익이랑 NCS 비중을 줄여 줘', { 토익: -1, NCS: -1 }], ['토익 시험 끝나면 NCS를 늘려 줘', { NCS: 1 }]])
    for (const direction of ['more', 'less']) assert.deepEqual(way(read(text, { ops: ['S2', 'S4'].map((ref) => ({ op: 'weight', ref, direction })) }).ops), want, text)
})

test('the calculated hours move the way that was asked', () => {
  const { ops } = read('한능검 시험이 미뤄졌으니 다른 과목 비중을 늘려 줘.', { ops: [{ op: 'weight', ref: 'S1', direction: 'less', others: true }] })
  const data = chatSample()
  const { text, detail } = answerOf(data, today, { ...read('음', { reply: 'x' }), ops })
  assert.ok(detail.minutes.length && detail.minutes.every((m) => m.after > m.before && m.subjectId !== ids.history))
  assert.ok(detail.changes.every((c) => c.kind !== 'remove'))
  const toeic = detail.minutes.find((m) => m.subjectId === ids.toeic)
  assert.match(text, /한능검을 뺀 과목 비중 30% 늘리기/)
  assert.ok(text.includes(`${Math.floor(toeic.after / 60)}시간`), 'the answer names the calculated hours')
})

test('percents belong to their own part, and an unsaid direction is never guessed as less', () => {
  const { ops } = read('한능검은 20% 줄이고 나머지는 늘려 줘', { ops: [{ op: 'weight', ref: 'S1', direction: 'less', percent: 20 }, { op: 'weight', ref: 'S1', direction: 'more', others: true }] })
  assert.deepEqual(ops.map((o) => [o.percent, Boolean(o.assumed), Boolean(o.others)]), [[-20, false, false], [30, true, true]])
  const asks = (text, op, rest) => { const r = read(text, { ops: [{ op: 'weight', ref: 'S2', ...op }] }, rest); assert.deepEqual(r.ops, [], text); return r.question }
  assert.match(asks('토익은 이제 자신 있어', { direction: 'less' }), /늘릴까요, 줄일까요/)
  assert.match(asks('토익은 줄이지 마', { direction: 'less' }), /늘릴까요, 줄일까요/)
  assert.match(asks('이번 주는 토익 빼고 공부할래', { direction: 'more', when: 'D1' }), /늘릴까요, 줄일까요/)
  const less = pending('토익 비중 줄여 줘', [{ op: 'weight', subjectId: ids.toeic, percent: -30, assumed: true, from: today, to: END }])
  for (const direction of ['more', 'less']) assert.equal(read('50%로 해 줘', { ops: [{ op: 'weight', ref: 'S2', direction }] }, { history: less }).ops[0].percent, -50, 'the earlier direction is kept')
  assert.deepEqual(read('이번 주는 토익만 줄여 줘', { ops: [{ op: 'focus', ref: 'S2', when: 'D1' }] }).ops.map((o) => [o.op, o.percent]), [['weight', -30]], 'only less is not a focus')
  assert.equal(read('토익 비중을 줄여 줘', { ops: [] }).ops[0].percent, -30)
  assert.deepEqual(read('내일은 쉬고 토익 비중을 늘려 줘', { ops: [{ op: 'rest', when: 'D1' }] }).ops.map((o) => o.op), ['rest', 'weight'], 'a part the model missed is not lost')
})

test('notes are only added to and never lost', () => {
  const data = chatSample()
  const toeic = data.subjects.find((s) => s.id === ids.toeic)
  const note = (value, d = data) => run([{ op: 'goal', subjectId: ids.toeic, field: 'note', value }], d).change
  toeic.note = '문법 위주로 공부하고\n단어는 아침에'
  const same = note('문법 위주로 공부')
  assert.ok(isEmpty(same), 'a shorter version does not replace the whole note')
  assert.match(same.notes.join(), /이미 있는 내용/)
  const more = note('LC는 저녁에')
  assert.deepEqual([more.subjects[0].before, more.subjects[0].after], [toeic.note, `${toeic.note}\nLC는 저녁에`])
  assert.match(more.notes.join(), /그대로 두고 아래에 더해요/)
  const first = { op: 'goal', subjectId: ids.toeic, field: 'note', value: '문법 위주' }
  const next = read('토익 추가 요구사항에 단어 먼저라고 적어 줘', { ops: [{ op: 'goal', ref: 'S2', field: 'note', value: '단어 먼저' }] }, { history: pending('토익은 문법 위주로', [first]) })
  assert.deepEqual(next.ops.map((o) => o.value), ['문법 위주', '단어 먼저'], 'both unapproved notes are kept')
  toeic.note = '기존'
  const both = run(next.ops, data).change
  assert.equal(both.subjects.at(-1).after, '기존\n문법 위주\n단어 먼저')
  assert.equal(both.subjects.length, 1)
  assert.equal(both.subjects[0].before, '기존')
})

test('any new exam date keeps the work before it and the last reviews', () => {
  for (const value of ['2027-01-12', '2027-01-20', '2027-02-01', '2027-02-10', '2027-02-20', '2027-03-04', '2027-03-20']) {
    const data = chatSample()
    const base = { ...data.tasks.at(-1), subjectId: ids.history, materialId: null, scope: '', startTime: '13:00', plannedMinutes: 60, studiedSeconds: 0, recorded: false }
    const reviews = ['2027-02-06', '2027-02-09', '2027-02-11'].map((date) => ({ ...base, id: uuid(), date }))
    const locked = { ...base, id: uuid(), date: '2027-02-12', locked: true }
    data.tasks.push(...reviews, locked)
    const { change } = run([{ op: 'goal', subjectId: ids.history, field: 'examDate', value }], data)
    const next = after(data, change)
    assert.ok(next.filter((t) => t.subjectId === ids.history && !protectedTask(t)).every((t) => t.date < value), value)
    assert.ok(next.some((t) => t.id === locked.id && t.date === locked.date && t.startTime === locked.startTime))
    // 늦춰졌으면 직전 10일 안으로 따라가고, 사라지지 않는다.
    const end = value > END ? END : addDays(value, -1)
    if (value > '2027-02-13') for (const r of reviews) { const t = next.find((x) => x.id === r.id); assert.ok(t && t.date >= addDays(end, -9) && t.date <= end, `${value} ${t?.date}`) }
    assert.match(change.notes.join(), /(?:직전|마지막) (?:10|[1-9])일\(/)
    assert.ok(change.changes.every((c) => c.kind !== 'remove' || change.notes.some((n) => /계획에서 빠져요/.test(n))))
  }
})

test('a slow model is stopped in time', async () => {
  assert.equal(CHAT_PROMPT.timeout, 45_000)
  // 기다리는 동안 프로세스가 끝나지 않게 붙잡는다.
  const alive = setInterval(() => {}, 1000)
  const never = (_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  await assert.rejects(askWorkersAi({ account: 'a', token: 't', model: DEFAULT_MODEL, brief: '{}', prompt: { ...CHAT_PROMPT, timeout: 30 }, send: never }), (error) => error.reason === 'timeout' && error.billed)
  clearInterval(alive)
})

test('cheering is left out of plain answers', () => {
  const data = chatSample()
  const said = (reply) => answerOf(data, today, read('뭐부터 할까?', { reply }), '').text
  assert.equal(said('좋은 생각이에요! 단어부터 보세요. 응원할게요!'), '단어부터 보세요.')
  assert.equal(said('응원할게요!'), '응원할게요!', 'never an empty answer')
})

test('the explanation always comes from the calculated change', () => {
  const data = chatSample()
  const said = read('내일은 쉴래', { ops: [{ op: 'rest', when: 'D1' }], reply: '일정 99개를 모두 옮겼어요. 짧게 자주 복습해 보세요.' }, { data })
  const { text, detail } = answerOf(data, today, said)
  assert.doesNotMatch(text, /99/)
  assert.doesNotMatch(text, /복습해 보세요/, 'the words of the model are not mixed into a change')
  assert.match(text, new RegExp(`${detail.changes.filter((c) => c.kind === 'move').length}개를 옮겨요`))
  assert.match(answerOf(data, today, read('음', { reply: '내일 일정을 옮겼어요' })).text, /아직 바뀌지 않았어요/)
  assert.equal(answerOf(data, today, read('내일 한도를 풀어 줘', { ops: [{ op: 'open', when: 'D1' }] })).detail.kind, 'note')
  const { text: source } = brief(data)
  assert.equal(grounded('내일 계획은 777분이에요. 꾸준히 하면 돼요.', source), '꾸준히 하면 돼요.', 'numbers that were not sent are dropped')
  assert.match(answerOf(data, today, read('어때?', { reply: '정확도는 97%예요.' }), source).text, /정확히 답하기 어려워요/)
})

test('cancelling shows what it is and never undoes by itself', () => {
  const last = { id: 'r', label: '1월 8일 쉬기' }
  assert.match(answerCancel('한능검 비중 30% 늘리기', null).text, /바뀐 적이 없어요/)
  const undo = answerCancel(null, last)
  assert.deepEqual(undo.detail, { kind: 'undo', revisionId: 'r', label: '1월 8일 쉬기' })
  assert.match(undo.text, /누르기 전에는 일정이 그대로/)
  assert.equal(answerCancel(null, null).detail.kind, 'note')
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
