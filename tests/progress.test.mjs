import assert from 'node:assert/strict'
import test from 'node:test'
import { countsLessons, lessonsOf, markSections, nextLesson, progressOf, sectionChoices, unmarkedProgress, youtubeVideoId } from '../src/data/progress.ts'

const sections = ['a', 'b', 'c'].map((id) => ({ id, title: id, range: '', done: id === 'a' }))
test('new schedules offer unfinished units in contents order', () => {
  const m = { sections, completedByTask: ['b'] }
  const ids = (...args) => sectionChoices(m, ...args).map((s) => s.id)
  assert.deepEqual(ids(false), ['c'])
  assert.deepEqual(ids(true), ['a', 'b', 'c'])
  assert.deepEqual(ids(false, ['b', undefined]), ['b', 'c'], 'a linked unit stays selectable')
  assert.deepEqual(sectionChoices({ sections }, false).map((s) => s.id), ['b', 'c'], 'undoing a schedule brings the unit back')
})

const content = { type: 'link', url: 'https://www.youtube.com/playlist?list=PL1234567890' }
const lecture = (id, done) => ({ id, title: id, range: '', done, url: `https://youtu.be/video00000${id}` })
const course = (completed, done, extra = {}) => ({ unit: '강', total: done.length, completed, content, sections: done.map((d, i) => lecture(String(i + 1), d)), ...extra })

test('video IDs come from every YouTube address form', () => {
  for (const url of ['https://www.youtube.com/watch?v=abcdefghi-_&list=x', 'https://youtu.be/abcdefghi-_?t=3', 'https://m.youtube.com/shorts/abcdefghi-_']) assert.equal(youtubeVideoId(url), 'abcdefghi-_')
  for (const url of ['https://www.youtube.com/playlist?list=PL1234567890', 'https://evil.example/watch?v=abcdefghi-_', 'not a url', undefined]) assert.equal(youtubeVideoId(url), undefined)
})

test('finishing lessons moves progress without losing earlier records', () => {
  const m = course(1, [true, false, false])
  const after = markSections(m, ['2'], true)
  assert.deepEqual([after.completed, after.total, after.sections[1].done, after.sections[1].videoId], [2, 3, true, 'video000002'])
  assert.equal(markSections({ ...m, ...after }, ['2'], false).completed, 1)
  const old = course(3, [true, false, false, false])
  assert.equal(unmarkedProgress(old), 3)
  assert.equal(markSections(old, ['4'], true).completed, 3, 'a larger number written before is kept')
  assert.equal(markSections(old, ['1', '2', '3'], true).completed, 3)
  assert.equal(unmarkedProgress({ ...old, ...markSections(old, ['1', '2', '3'], true) }), 0)
  assert.deepEqual(progressOf(course(1, [true, false, false], { completedByTask: ['3'] })), { completed: 2, total: 3 }, 'schedules count too')
  const book = { ...course(5, [true, false]), unit: '쪽', total: 100 }
  assert.deepEqual(Object.keys(markSections(book, ['2'], true)), ['sections'], 'page progress is separate')
  assert.equal(countsLessons({ ...book, unit: '강', content: null }), false)
})

test('the next lesson skips finished ones and returns to skipped ones', () => {
  const lessons = lessonsOf(course(0, [false, true, true, false]))
  const next = (done, id) => nextLesson(lessons, new Set(done), id)?.id
  assert.equal(next(['2', '3']), '1')
  assert.equal(next(['1', '2', '3'], '1'), '4')
  assert.equal(next(['2', '3', '4'], '4'), '1')
  assert.equal(next(['1', '2', '3', '4'], '4'), undefined)
})
