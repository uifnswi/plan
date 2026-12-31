import assert from 'node:assert/strict'
import test from 'node:test'
import { sectionChoices } from '../src/data/progress.ts'

const sections = ['a', 'b', 'c'].map((id) => ({ id, title: id, range: '', done: id === 'a' }))
test('new schedules offer unfinished units in contents order', () => {
  const m = { sections, completedByTask: ['b'] }
  const ids = (...args) => sectionChoices(m, ...args).map((s) => s.id)
  assert.deepEqual(ids(false), ['c'])
  assert.deepEqual(ids(true), ['a', 'b', 'c'])
  assert.deepEqual(ids(false, ['b', undefined]), ['b', 'c'], 'a linked unit stays selectable')
  assert.deepEqual(sectionChoices({ sections }, false).map((s) => s.id), ['b', 'c'], 'undoing a schedule brings the unit back')
})
