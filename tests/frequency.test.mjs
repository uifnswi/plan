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
const { studiedDays, weeklyGoal, weekOf } = await import('../src/data/frequency.ts')

const task = (id, date, values = {}) => ({
  id, subjectId: 'math', date, startTime: '09:00', title: id, scope: '', plannedMinutes: 60, studiedSeconds: 0, done: false, doneOn: null, loggedSeconds: 0, ...values,
})
const session = (taskId, from, to, creditedSeconds = null) => ({ taskId, startedAt: new Date(...from).toISOString(), endedAt: new Date(...to).toISOString(), creditedSeconds })
const days = (tasks, sessions = [], kept = []) => [...(studiedDays(tasks, sessions, kept).get('math') ?? [])].sort()
const noRest = () => false
const sunday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0

test('a day counts once however many times the subject was studied', () => {
  const tasks = [
    task('a', '2027-01-11', { studiedSeconds: 1200 }), task('b', '2027-01-11', { done: true, doneOn: '2027-01-11', loggedSeconds: 600 }),
    task('c', '2027-01-11', { done: true, doneOn: '2027-01-11' }), task('other', '2027-01-12', { subjectId: 'english', studiedSeconds: 60 }),
  ]
  const sessions = [session('a', [2027, 0, 11, 9], [2027, 0, 11, 9, 10]), session('a', [2027, 0, 11, 20], [2027, 0, 11, 20, 10])]
  assert.deepEqual(days(tasks, sessions), ['2027-01-11'])
})

test('a study day is the day it happened, not the day it was planned', () => {
  const tasks = [
    task('late', '2027-01-11', { done: true, doneOn: '2027-01-13' }),
    task('timed', '2027-01-11', { studiedSeconds: 600 }),
    task('planned only', '2027-01-15'),
    task('reopened', '2027-01-16'),
  ]
  assert.deepEqual(days(tasks, [session('timed', [2027, 0, 14, 23, 55], [2027, 0, 15, 0, 5])]), ['2027-01-13', '2027-01-14', '2027-01-15'])
})

test('breaks, corrected-to-zero sessions and rounding do not make a study day', () => {
  const zero = session('a', [2027, 0, 12, 9], [2027, 0, 12, 10], 0)
  assert.deepEqual(days([task('a', '2027-01-11')], [zero]), [])
  // 서버와 화면의 반올림이 1초 달라도 일정 날짜에 공부한 것이 되지 않는다.
  assert.deepEqual(days([task('a', '2027-01-11', { studiedSeconds: 601 })], [session('a', [2027, 0, 12, 9], [2027, 0, 12, 9, 10])]), ['2027-01-12'])
  const gone = { ...task('gone', '2027-01-11', { studiedSeconds: 60 }), deletedAt: '', sessions: [
    { id: 's', kind: 'study', ...session('gone', [2027, 0, 13, 9], [2027, 0, 13, 9, 1]) }, { id: 'b', kind: 'break', ...session('gone', [2027, 0, 14, 9], [2027, 0, 14, 9, 1]) },
  ] }
  assert.deepEqual(days([], [], [gone]), ['2027-01-13'], 'a deleted schedule keeps its study day')
})

test('reads every goal the editor offers and leaves the rest alone', () => {
  assert.deepEqual(['매일', '주 6회', '주 1회', '주3회', '', 'weekly', '주 0회', '주 9회'].map(weeklyGoal), [7, 6, 1, 3, null, null, null, null])
})

test('compares Monday to Sunday with the goal', () => {
  const studied = new Set(['2027-01-10', '2027-01-11', '2027-01-13', '2027-01-17', '2027-01-18'])
  const week = weekOf({ id: 'math', minimumFrequency: '주 5회' }, studied, '2027-01-17', sunday)
  assert.deepEqual([week.target, week.count, week.days[0].date, week.days[6].date], [5, 3, '2027-01-11', '2027-01-17'])
  assert.deepEqual(weekOf({ id: 'math', minimumFrequency: '' }, undefined, '2027-01-17', noRest).target, null)
})

test('a daily goal leaves out rest days, so studying on one cannot replace a missed day', () => {
  const studied = new Set(['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15', '2027-01-17'])
  const subject = { id: 'math', minimumFrequency: '매일' }
  const week = weekOf(subject, studied, '2027-01-14', sunday)
  assert.deepEqual([week.target, week.count, week.daily], [6, 5, true])
  assert.deepEqual([weekOf(subject, studied, '2027-01-14', noRest).target, weekOf(subject, studied, '2027-01-14', noRest).count], [7, 6])
  assert.equal(weekOf(subject, studied, '2027-01-14', () => true).target, 0)
})
