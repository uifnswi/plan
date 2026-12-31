import assert from 'node:assert/strict'
import test from 'node:test'
import { paceOf } from '../src/lib/date.ts'

const project = { startDate: '2027-01-01', endDate: '2027-03-01', today: '2027-01-30' } // 60일 중 30일째
const at = (examDate, progress = 0.5, extra = {}) => paceOf({ ...project, examDate, progress, ...extra })

test('an exam inside the project sits on its own date', () => {
  const p = at('2027-02-14')
  assert.deepEqual([p.span, p.elapsed, p.exam, p.now, p.end], [60, 30, 'inside', 0.5, 0.75])
  assert.equal(at('2027-03-01').exam, 'inside')
  assert.equal(at('2027-03-01').end, 1)
  assert.equal(at('2027-01-01').exam, 'inside')
})
test('an exam outside the project never leaves the 0~1 axis', () => {
  for (const date of ['2027-03-02', '2028-02-04', '2099-12-31']) {
    const p = at(date, 1)
    assert.equal(p.exam, 'after')
    assert.ok(p.end <= 1 && p.done <= 1)
  }
  const past = at('2026-11-01')
  assert.deepEqual([past.exam, past.end], ['before', 1])
  assert.ok(past.done >= 0)
})
test('the pace is counted up to the exam', () => {
  assert.equal(at(null).gap, 0)
  assert.equal(at('2027-01-10', 1).gap, 0, 'a finished subject is not late after its exam')
  assert.equal(at('2027-01-10', 0).gap, -10)
  assert.equal(at('2027-02-14', 1).gap, 15)
})
test('today outside the project stays on the axis', () => {
  assert.equal(at(null, 0, { today: '2026-01-01' }).now, 0)
  assert.equal(at(null, 0, { today: '2030-01-01' }).now, 1)
})
