import assert from 'node:assert/strict'
import test from 'node:test'
import { lastPage, mustReenter, pagesDiffer, savedPages, scopeProblem } from '../src/data/pages.ts'

test('schedule ranges are read as pages only when they are pages', () => {
  for (const [scope, last] of [['142~158쪽', 158], ['12쪽~58쪽', 58], ['p.3-9', 9], ['pp. 10–12', 12], ['10 ~ 40', 40], ['7', 7], ['3장, 20페이지', 20],
    ['1~40번', 0], ['3강', 0], ['Part 5 관계사', 0], ['2027 기출', 0], ['', 0], ['step 200', 0]]) assert.equal(lastPage(scope), last, scope)
  assert.match(scopeProblem('30~32쪽', 31), /31쪽까지/)
  assert.equal(scopeProblem('30~31쪽', 31), undefined)
  assert.equal(scopeProblem('500쪽', undefined), undefined, 'books without a PDF are not limited')
})

test('progress beyond the real page count is never adjusted silently', () => {
  assert.equal(pagesDiffer({ total: 200, unit: '쪽', completed: 5 }, 31), true)
  assert.equal(mustReenter({ total: 200, unit: '쪽', completed: 5 }, 31), false)
  assert.equal(mustReenter({ total: 200, unit: '쪽', completed: 51 }, 31), true)
  assert.equal(mustReenter({ total: 40, unit: '일차', completed: 11 }, 31), true)
  assert.equal(mustReenter({ total: 40, unit: '일차', completed: 0 }, 31), false)
  assert.equal(savedPages({ type: 'file', name: 'a.png', mimeType: 'image/png', pages: 3 }), undefined)
})
