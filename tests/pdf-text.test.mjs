import assert from 'node:assert/strict'
import test from 'node:test'
import { countIn, findIn, fold, isBlank, orderOf, pageText, pattern, step } from '../src/features/library/pdfText.ts'

const line = (str, hasEOL = false) => ({ str, hasEOL })
const count = (text, query) => countIn(pageText([text].flat().map((t) => (typeof t === 'string' ? line(t) : t))), pattern(query))
/** 강조할 글자를 그대로 꺼낸다. */
const marked = (strs, query) => {
  const items = strs.map((t) => (typeof t === 'string' ? line(t) : t))
  return findIn(pageText(items), pattern(query)).map((pieces) => pieces.map(({ item, from, to }) => items[item].str.slice(from, to)))
}

test('finds Korean, English, numbers and symbols literally', () => {
  assert.equal(count('조선의 건국과 조선 후기', '조선'), 2)
  assert.equal(count('The TOEIC test, toeic', 'Toeic'), 2)
  assert.equal(count('1592년 임진왜란, 3.14', '1592'), 1)
  assert.equal(count('3.14 3514', '3.14'), 1, 'a dot is not a wildcard')
  assert.equal(count('f(x) = a*b + [c] {d} ^ $ | \\ / ?', '(x) = a*b + [c] {d} ^ $ | \\ / ?'), 1)
  assert.equal(count('100% C++ C#', 'c++'), 1)
  assert.equal(pattern('  \n '), null)
  assert.equal(pattern(''), null)
})

test('treats different shapes of the same letter as equal', () => {
  assert.equal(count('한글 문서'.normalize('NFD'), '한글'), 1)
  assert.equal(count('한글 문서', '한글'.normalize('NFD')), 1)
  assert.equal(count('ＡＢＣ １２３', 'abc 123'), 1)
  assert.equal(count('“따옴표” ‘작은’ 1–2', '"따옴표" \'작은\' 1-2'), 1)
  assert.equal(count('이ㆍ호ㆍ예', '이·호·예'), 1)
  assert.equal(count('ㅋㅋㅋ', 'ㅋㅋ'), 1)
  assert.equal(count('so\u00adft', 'soft'), 1)
})

test('finds words broken across lines without joining separate words', () => {
  assert.equal(count([line('학습 계', true), '획을 세운다'], '계획'), 1)
  assert.equal(count([line('학습', true), '계획'], '학습 계획'), 1)
  assert.equal(count([line('exam-', true), 'ple'], 'example'), 1)
  assert.equal(count([line('bar', true), 'table'], 'art'), 0)
  assert.equal(count('bar table', 'art'), 0)
  assert.equal(count('study   plan', 'study plan'), 1)
})

test('maps matches back to the original pieces', () => {
  assert.deepEqual(marked(['가나', '다라', '마'], '나다라마'), [['나', '다라', '마']])
  assert.deepEqual(marked([line('학습 계', true), '획을'], '계획'), [['계', '획']])
  const split = '한글'.normalize('NFD')
  assert.deepEqual(marked([`앞 ${split} 뒤`], '한글'), [[split]])
  assert.deepEqual(marked(['㈜한빛 상사'], '주'), [['㈜']])
  assert.deepEqual(marked(['ﬁnal 끝'], '끝'), [['끝']], 'a ligature before the match does not shift it')
  assert.deepEqual(marked(['', '', '답', ''], '답'), [['답']])
  assert.deepEqual(fold('plain').at, null)
})

test('recognises pages without text', () => {
  assert.equal(isBlank(pageText([])), true)
  assert.equal(isBlank(pageText([line(' ', true), line('')])), true)
  assert.equal(isBlank(pageText([line('1')])), false)
})

test('moves through results, wraps around and waits for unread pages', () => {
  const counts = [2, 0, 1]
  assert.deepEqual(step(counts, { page: 2, index: -1 }, 1), { page: 3, index: 0 })
  assert.deepEqual(step(counts, { page: 1, index: 0 }, 1), { page: 1, index: 1 })
  assert.deepEqual(step(counts, { page: 3, index: 0 }, 1), { page: 1, index: 0 })
  assert.deepEqual(step(counts, { page: 1, index: 0 }, -1), { page: 3, index: 0 })
  assert.deepEqual(step(counts, { page: 3, index: -1 }, -1), { page: 1, index: 1 })
  assert.deepEqual(step([1], { page: 1, index: 0 }, 1), { page: 1, index: 0 })
  assert.equal(step([0, 0], { page: 1, index: -1 }, 1), null)
  assert.equal(step([undefined, 1], { page: 1, index: -1 }, 1), undefined)
  assert.equal(step([1, undefined, 1], { page: 1, index: 0 }, 1), undefined, 'does not skip a page that is still being read')
  assert.equal(orderOf(counts, { page: 3, index: 0 }), 3)
})
