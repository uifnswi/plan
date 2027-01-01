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
const { buildReport, deletionScope } = await import('../src/data/report.ts')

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
const report = (archivedAt) => buildReport('week', '2027-01-15', tasks, [{ id: 'math', archivedAt }, { id: 'english', archivedAt: null }], () => false, [], kept)

test('an archived subject keeps its study time and stops counting plans from the day it was archived', () => {
  const before = report(null)
  const after = report(new Date(2027, 0, 13, 12).toISOString())
  assert.equal(after.soFar.studiedMinutes, before.soFar.studiedMinutes)
  assert.equal(after.soFar.studiedMinutes, 80)
  assert.deepEqual(after.bySubject[0], { subjectId: 'math', plannedMinutes: 120, studiedMinutes: 60 })
  assert.deepEqual(after.bySubject[1], before.bySubject[1])
  assert.deepEqual([before.soFar.taskCount, after.soFar.taskCount], [5, 3])
  assert.equal(after.soFar.doneCount, 1)
  assert.equal(after.streakDays, before.streakDays)
})

// 다시 활성화하면 보관한 적 없는 것과 같다. 보관한 동안의 미완료 일정도 다시 달성률에 들어간다.
test('reactivating restores the plans that were left out and never changes the study time', () => {
  const before = report(null)
  const archived = report(new Date(2027, 0, 13, 12).toISOString())
  const again = report(null)
  assert.deepEqual(again, before)
  const studied = (r) => [r.soFar.studiedMinutes, r.previousStudiedMinutes, r.streakDays, r.buckets.map((b) => b.studiedMinutes), r.bySubject.map((b) => b.studiedMinutes)]
  assert.deepEqual(studied(archived), studied(before))
  assert.deepEqual([archived.soFar.doneCount, archived.soFar.taskCount, again.soFar.doneCount, again.soFar.taskCount], [1, 3, 1, 5])
})

test('permanent deletion counts only what will disappear', () => {
  const file = { type: 'file', name: 'a.pdf', mimeType: 'application/pdf' }
  const all = { subjects: [{ id: 'math' }, { id: 'english' }], tasks, kept, problems: 7, materials: [{ id: 'a', subjectId: 'math', content: file }, { id: 'b', subjectId: 'english', content: null }] }
  assert.deepEqual(deletionScope(all, 'math'), { subjects: 1, tasks: 4, studiedSeconds: 3600, materials: 1, files: 1, problems: 0 })
  assert.deepEqual(deletionScope(all), { subjects: 2, tasks: 5, studiedSeconds: 4800, materials: 2, files: 1, problems: 7 })
})
