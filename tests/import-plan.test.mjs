import assert from 'node:assert/strict'
import test from 'node:test'
import { readStudyPlan } from '../src/features/manager/importPlan.ts'

const entry = {
  subjectId: '456e4567-e89b-12d3-a456-426614174000',
  date: '2028-02-29',
  startTime: '09:30',
  title: '문제 풀이',
  scope: '1단원',
  plannedMinutes: 45,
}
const parse = (patch) => readStudyPlan(JSON.stringify([{ ...entry, ...patch }]))

test('reads a valid leap-day task and drops unexpected fields', () => {
  assert.deepEqual(parse({ id: 'external', done: true }), [{ ...entry, materialId: undefined }])
})

test('validates IDs, calendar date, time and minutes', () => {
  for (const patch of [
    { subjectId: 'unknown' }, { materialId: 'unknown' }, { date: '2027-02-29' },
    { date: '2028-02-30' }, { startTime: '24:00' }, { plannedMinutes: 1.5 },
    { plannedMinutes: 0 }, { plannedMinutes: 1441 }, { title: ' ' }, { scope: null },
  ]) assert.throws(() => parse(patch), /1번째/)
})

test('requires a bounded JSON array', () => {
  for (const input of ['[]', '{}', '[null]', JSON.stringify(Array(1001).fill(entry))]) {
    assert.throws(() => readStudyPlan(input))
  }
})
