import assert from 'node:assert/strict'
import test from 'node:test'
import { splitReportSession } from '../src/data/reportSessions.ts'

test('attributes a session across local midnight without losing rounded seconds', () => {
  const startedAt = new Date(2027, 0, 21, 23, 59, 45, 500).toISOString()
  const endedAt = new Date(2027, 0, 22, 0, 0, 15, 600).toISOString()
  assert.deepEqual(splitReportSession({ taskId: 'task', startedAt, endedAt }), [
    { taskId: 'task', date: '2027-01-21', startMinute: 1439, seconds: 14 },
    { taskId: 'task', date: '2027-01-22', startMinute: 0, seconds: 16 },
  ])
})

test('splits morning, afternoon and evening within one day', () => {
  const startedAt = new Date(2027, 0, 21, 11, 59).toISOString()
  const endedAt = new Date(2027, 0, 21, 18, 1).toISOString()
  assert.deepEqual(splitReportSession({ taskId: 'task', startedAt, endedAt }).map(({ startMinute, seconds }) => [startMinute, seconds]), [
    [719, 60], [720, 21600], [1080, 60],
  ])
})

test('allocates corrected study seconds across the original dates', () => {
  const startedAt = new Date(2027, 0, 21, 23, 59).toISOString()
  const endedAt = new Date(2027, 0, 22, 0, 1).toISOString()
  const result = splitReportSession({ taskId: 'task', startedAt, endedAt, creditedSeconds: 181 })
  assert.deepEqual(result.map(({ date, seconds }) => [date, seconds]), [['2027-01-21', 90], ['2027-01-22', 91]])
})
