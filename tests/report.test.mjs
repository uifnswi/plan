import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const src = new URL('../src/', import.meta.url)
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith('@/')) return next(`${new URL(name.slice(2), src)}.ts`, context)
    return next(/^\.\.?\//.test(name) && !/\.\w+$/.test(name) ? `${name}.ts` : name, context)
  },
})
const { buildReport, deletionScope, periodOf, shiftPeriod } = await import('../src/data/report.ts')

const task = (id, subjectId, date, values = {}) => ({
  id, subjectId, date, startTime: '09:00', title: id, scope: '', plannedMinutes: 60, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0, ...values,
})
const tasks = [
  task('kept open', 'math', '2027-01-11'),
  task('studied', 'math', '2027-01-12', { studiedSeconds: 1800, done: true, doneOn: '2027-01-12', loggedSeconds: 600 }),
  task('left', 'math', '2027-01-13', { studiedSeconds: 300 }),
  task('later', 'math', '2027-01-14'),
  task('english', 'english', '2027-01-14', { studiedSeconds: 1200 }),
]
const kept = [{ ...task('gone', 'math', '2027-01-12', { studiedSeconds: 900 }), sessions: [], deletedAt: '' }]
/** 그날 낮 12시의 시각 */
const noon = (date) => new Date(`${date}T12:00`).toISOString()
const archive = (from, to, target = { subjectId: 'math', projectId: null }) => ({ id: from, ...target, startedAt: from && noon(from), endedAt: to && noon(to), recordedAt: noon(from ?? '2027-01-13') })
const report = ({ today = '2027-01-15', period = periodOf('week', today), archivedAt = null, status = 'active', ...rest } = {}) => buildReport({
  period, today, tasks, kept, project: { id: 'plan', status }, isRest: () => false,
  subjects: [{ id: 'math', archivedAt, minimumFrequency: '주 2회' }, { id: 'english', archivedAt: null, minimumFrequency: '주 3회' }], ...rest,
})
const rate = (r) => [r.soFar.doneCount, r.soFar.taskCount, r.soFar.plannedMinutes]
const studied = (r) => [r.soFar.studiedMinutes, r.previousStudiedMinutes, r.streakDays, r.buckets.map((b) => b.studiedMinutes), r.bySubject.map((b) => b.studiedMinutes)]

test('an archived subject keeps its study time and stops counting plans from the day it was archived', () => {
  const before = report()
  const after = report({ archivedAt: noon('2027-01-13'), archivePeriods: [archive('2027-01-13', null)] })
  assert.deepEqual(studied(after), studied(before))
  assert.equal(after.soFar.studiedMinutes, 80)
  assert.deepEqual(after.bySubject[0], { subjectId: 'math', plannedMinutes: 120, studiedMinutes: 60 })
  assert.deepEqual(after.bySubject[1], before.bySubject[1])
  assert.deepEqual([rate(before), rate(after)], [[1, 5, 300], [1, 3, 180]])
})

test('reactivating does not change the past: archived days stay out, the day it came back counts', () => {
  const during = report({ today: '2027-01-17', period: periodOf('week', '2027-01-17'), archivedAt: noon('2027-01-13'), archivePeriods: [archive('2027-01-13', null)] })
  const after = report({ today: '2027-01-17', period: periodOf('week', '2027-01-17'), archivePeriods: [archive('2027-01-13', '2027-01-15')] })
  assert.deepEqual(rate(after), rate(during))
  assert.deepEqual(after.buckets, during.buckets)
  assert.deepEqual(rate(report({ archivePeriods: [archive('2027-01-13', '2027-01-14')] })), [1, 4, 240], 'plans on the day it was reactivated count again')
  assert.deepEqual(rate(report({ archivePeriods: [archive('2027-01-13', '2027-01-13')] })), rate(report()), 'archived and reactivated on the same day')
  assert.deepEqual(after.archives, [{ subjectId: 'math', from: '2027-01-13', to: '2027-01-14', startKnown: true }])
})

test('finished plans inside an archive period still count', () => {
  assert.deepEqual(rate(report({ archivePeriods: [archive('2027-01-11', '2027-01-15')] })), [1, 2, 120])
})

test('archiving a project covers every subject, and an unknown start is not guessed', () => {
  const project = { projectId: 'plan', subjectId: null }
  assert.deepEqual(rate(report({ archivePeriods: [archive('2027-01-14', null, project)], status: 'completed' })), [1, 3, 180])
  assert.deepEqual(rate(report({ archivePeriods: [archive('2027-01-14', null, { ...project, projectId: 'other' })] })), rate(report()))
  const unknown = report({ archivePeriods: [archive(null, '2027-01-15', project)] })
  assert.deepEqual(rate(unknown), [1, 2, 120], 'only the days it is known to have been archived')
  assert.equal(unknown.archives[0].startKnown, false)
})

test('automatic replanning leaves the original plan in the past', () => {
  const day = (date, rest) => report({ today: '2027-01-20', period: periodOf('day', date), ...rest })
  const week = (date, rest) => report({ today: '2027-01-20', period: periodOf('week', date), ...rest })
  const before = week('2027-01-11')
  const moved = (values = {}) => tasks.map((t) => (t.id === 'kept open' ? { ...t, date: '2027-01-19', startTime: '20:00', ...values } : t))
  const moves = [{ id: 'kept open', date: '2027-01-11', time: '09:00' }, { id: 'deleted later', date: '2027-01-11', time: '09:00' }]
  assert.deepEqual(rate(week('2027-01-11', { tasks: moved() })), [1, 4, 240], 'without the move history the week would look better')
  for (const values of [{}, { done: true, doneOn: '2027-01-19' }]) {
    const after = week('2027-01-11', { tasks: moved(values), moves })
    assert.deepEqual([rate(after), after.buckets, after.bySubject], [rate(before), before.buckets, before.bySubject])
  }
  const finished = { tasks: moved({ done: true, doneOn: '2027-01-19' }), moves }
  assert.deepEqual(rate(day('2027-01-19', finished)), [1, 1, 60])
  // 같은 기간 안에서 옮겼으면 한 번만 센다.
  assert.deepEqual(rate(report({ today: '2027-01-20', period: periodOf('month', '2027-01-20'), ...finished })), [2, 5, 300])
  const twice = [...moves, { id: 'kept open', date: '2027-01-12', time: '09:00' }]
  assert.deepEqual(rate(week('2027-01-11', { tasks: moved(), moves: twice })), rate(before))
})

test('replanning after reactivation keeps overdue plans in and archived plans out', () => {
  const archivePeriods = [archive('2027-01-13', '2027-01-18')]
  const options = { today: '2027-01-20', period: periodOf('week', '2027-01-11'), archivePeriods }
  const moves = ['kept open', 'later'].map((id) => ({ id, date: tasks.find((t) => t.id === id).date, time: '09:00' }))
  const moved = tasks.map((t) => (moves.some((m) => m.id === t.id) ? { ...t, date: '2027-01-18' } : t))
  assert.deepEqual(rate(report(options)), [1, 3, 180])
  assert.deepEqual(rate(report({ ...options, tasks: moved, moves })), [1, 3, 180])
})

test('moves between days, weeks and months, and by the same length for a chosen period', () => {
  assert.deepEqual(periodOf('week', '2027-01-17'), { range: 'week', from: '2027-01-11', to: '2027-01-17' })
  assert.deepEqual(periodOf('month', '2028-02-10'), { range: 'month', from: '2028-02-01', to: '2028-02-29' })
  assert.deepEqual(shiftPeriod(periodOf('day', '2027-01-01'), -1), { range: 'day', from: '2026-12-31', to: '2026-12-31' })
  assert.deepEqual(shiftPeriod(periodOf('week', '2027-01-01'), 1), { range: 'week', from: '2027-01-04', to: '2027-01-10' })
  assert.deepEqual(shiftPeriod(periodOf('month', '2027-01-31'), 1), { range: 'month', from: '2027-02-01', to: '2027-02-28' })
  assert.deepEqual(shiftPeriod({ range: 'custom', from: '2027-01-11', to: '2027-01-13' }, -1), { range: 'custom', from: '2027-01-08', to: '2027-01-10' })
})

test('a past period is counted to its end and compared with the whole period before it', () => {
  const past = [task('feb', 'math', '2027-02-28', { studiedSeconds: 3600 }), task('jan 29', 'math', '2027-01-29', { studiedSeconds: 600 }), task('jan 31', 'math', '2027-01-31', { studiedSeconds: 600 })]
  const month = (today) => report({ tasks: past, kept: [], today, period: periodOf('month', '2027-02-10') })
  const ended = month('2027-03-05')
  assert.deepEqual([ended.isNow, ended.until, ended.soFar.studiedMinutes, ended.previousStudiedMinutes, ended.streakDays], [false, '2027-02-28', 60, 20, 1])
  const running = month('2027-02-20')
  assert.deepEqual([running.isNow, running.until, running.soFar.studiedMinutes, running.previousStudiedMinutes], [true, '2027-02-20', 0, 0])
  // 3월 31일의 지난달 이맘때는 2월 28일에서 멈춘다.
  assert.equal(report({ tasks: [task('mar', 'math', '2027-03-01', { studiedSeconds: 600 })], kept: [], today: '2027-03-31', period: periodOf('month', '2027-03-31') }).previousStudiedMinutes, 0)
})

test('a chosen period uses days, weeks or months so the chart stays readable', () => {
  const custom = (from, to) => report({ today: '2027-12-31', period: { range: 'custom', from, to } })
  assert.deepEqual([custom('2027-01-12', '2027-01-12').step, custom('2027-01-01', '2027-01-31').step, custom('2027-01-01', '2027-03-01').step, custom('2026-12-15', '2027-07-31').step], ['part', 'day', 'week', 'month'])
  const weeks = custom('2027-01-13', '2027-03-01')
  assert.deepEqual(weeks.buckets.slice(0, 2).map((b) => b.name), ['1월 13일~1월 17일', '1월 18일~1월 24일'])
  for (const r of [weeks, custom('2026-12-15', '2027-07-31')]) {
    assert.equal(r.buckets.reduce((sum, b) => sum + b.plannedMinutes, 0), r.soFar.plannedMinutes)
    assert.equal(new Set(r.buckets.map((b) => b.label)).size, r.buckets.length)
  }
})

test('a session across midnight belongs to both days of the past', () => {
  const sessions = [{ taskId: 'later', startedAt: new Date(2027, 0, 14, 23, 50).toISOString(), endedAt: new Date(2027, 0, 15, 0, 20).toISOString() }]
  const timed = tasks.map((t) => (t.id === 'later' ? { ...t, studiedSeconds: 1800 } : t))
  const day = (date) => report({ tasks: timed, sessions, today: '2027-02-01', period: periodOf('day', date) })
  assert.deepEqual([day('2027-01-14').bySubject[0].studiedMinutes, day('2027-01-15').bySubject[0].studiedMinutes], [10, 20])
  assert.deepEqual([day('2027-01-14').frequency[0].studiedDays, day('2027-01-15').frequency[0].studiedDays], [1, 1])
})

test('frequency checks past weeks with no archived day and skips what is archived now', () => {
  const past = { today: '2027-02-01', period: periodOf('week', '2027-01-11') }
  const week = (options) => { const { target, count } = report({ ...past, ...options }).frequency[0].week; return [target, count] }
  assert.deepEqual(week(), [2, 2])
  assert.deepEqual(week({ archivePeriods: [archive('2027-01-16', '2027-01-20')] }), [null, 2], 'the count stays but is not judged')
  assert.deepEqual(week({ archivedAt: noon('2027-01-20'), archivePeriods: [archive('2027-01-20', null)] }), [2, 2])
  const now = (options) => report(options).frequency.map((f) => f.week.target)
  assert.deepEqual(now(), [2, 3])
  assert.deepEqual(now({ archivedAt: noon('2027-01-13'), archivePeriods: [archive('2027-01-13', null)] }), [null, 3])
  assert.deepEqual(now({ status: 'completed' }), [null, null])
  const month = report({ ...past, period: periodOf('month', '2027-01-11') }).frequency
  assert.deepEqual(month[0], { subjectId: 'math', studiedDays: 2, week: null, weeks: { total: 4, met: 1 } })
})

test('permanent deletion counts only what will disappear', () => {
  const file = { type: 'file', name: 'a.pdf', mimeType: 'application/pdf' }
  const all = { subjects: [{ id: 'math' }, { id: 'english' }], tasks, kept, problems: 7, materials: [{ id: 'a', subjectId: 'math', content: file }, { id: 'b', subjectId: 'english', content: null }] }
  assert.deepEqual(deletionScope(all, 'math'), { subjects: 1, tasks: 4, studiedSeconds: 3600, materials: 1, files: 1, problems: 0 })
  assert.deepEqual(deletionScope(all), { subjects: 2, tasks: 5, studiedSeconds: 4800, materials: 2, files: 1, problems: 7 })
})
