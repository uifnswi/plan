import assert from 'node:assert/strict'
import test from 'node:test'
import { bookCatalog, contentsFrom, isbn13, pageCount, searchBooks } from '../supabase/functions/resource-metadata/books.ts'
import { applyBook } from '../src/features/library/applyCatalog.ts'

const isbn = '9780132350884'
const korean = { EA_ISBN: isbn, TITLE: '한국사능력검정시험 <b>심화</b>', VOL: '상', AUTHOR: '홍길동 지음', PUBLISHER: '출판사', PAGE: '512 p.', TITLE_URL: 'http://www.nl.go.kr/cover.jpg', BOOK_TB_CNT: '1장 선사 ... 12<br>2장 고대\n---' }
const openBook = { [`ISBN:${isbn}`]: { title: 'Clean Code', number_of_pages: 431, authors: [{ name: 'Robert' }], cover: { medium: 'https://covers.openlibrary.org/1.jpg' }, table_of_contents: [{ title: 'Names', pagenum: '17' }, {}] } }
const text = async () => { throw new Error('unexpected') }
const json = (nlk, open = {}) => async (url) => {
  if (url.host === 'www.nl.go.kr') { assert.equal(url.searchParams.get('cert_key'), 'key'); return typeof nlk === 'function' ? nlk() : nlk }
  assert.equal(url.host, 'openlibrary.org')
  return open
}

test('accepts only ISBNs with a valid check digit', () => {
  assert.equal(isbn13('978-0-13-235088-4'), isbn)
  assert.equal(isbn13('0132350882'), isbn)
  assert.equal(isbn13('9780132350885'), null)
  assert.equal(isbn13('0132350883'), null)
})

test('reads page counts and contents only when they are explicit', () => {
  assert.equal(pageCount('xii, 512쪽'), 512)
  assert.equal(pageCount('2책'), undefined)
  assert.equal(pageCount(''), undefined)
  assert.deepEqual(contentsFrom(korean.BOOK_TB_CNT), [{ title: '1장 선사', range: '12' }, { title: '2장 고대', range: '' }])
})

test('prefers Korean data and fills only its gaps from Open Library', async () => {
  const full = await bookCatalog(isbn, { nlkKey: 'key', json: json({ docs: [korean] }, openBook), text })
  assert.equal(full.entry.title, '한국사능력검정시험 심화 상')
  assert.equal(full.entry.total, 512)
  assert.equal(full.entry.cover, 'https://www.nl.go.kr/cover.jpg')
  assert.deepEqual(full.entry.providers, ['국립중앙도서관'])
  const sparse = await bookCatalog(isbn, { nlkKey: 'key', json: json({ docs: [{ EA_ISBN: isbn, TITLE: '책' }] }, openBook), text })
  assert.equal(sparse.entry.total, 431)
  assert.deepEqual(sparse.entry.sections, [{ title: 'Names', range: '17' }])
  assert.equal(sparse.entry.providers.length, 2)
})

test('does not invent missing pages or contents, or fetch contents from other hosts', async () => {
  const { entry } = await bookCatalog(isbn, { nlkKey: 'key', text, json: json({ docs: [{ EA_ISBN: isbn, TITLE: '책', BOOK_TB_CNT_URL: 'https://nl.go.kr.example.com/toc' }] }) })
  assert.equal(entry.total, undefined)
  assert.deepEqual(entry.sections, [])
})

test('keeps Open Library working without a key or when the library rejects it', async () => {
  const open = json(() => { throw new Error('must not be called') }, openBook)
  assert.deepEqual((await bookCatalog(isbn, { json: open, text })).korean, 'unconfigured')
  const rejected = await bookCatalog(isbn, { nlkKey: 'key', json: json({ RESULT: 'ERROR', ERR_CODE: '011' }, openBook), text })
  assert.equal(rejected.korean, 'unavailable')
  assert.equal(rejected.entry.title, 'Clean Code')
  await assert.rejects(bookCatalog(isbn, { json: async () => { throw new Error('down') }, text }))
})

test('searches by title without duplicate editions', async () => {
  const { results } = await searchBooks('clean', { nlkKey: 'key', text, json: json({ docs: [korean] }, { docs: [
    { title: 'Clean Code', isbn: ['bad', isbn] }, { title: 'No ISBN' }, { title: 'Other', isbn: ['9780136083252'], cover_i: 3, author_name: ['A'] },
  ] }) })
  assert.deepEqual(results.map((book) => book.title), ['한국사능력검정시험 심화 상', 'Other'])
  assert.equal(results[1].cover, 'https://covers.openlibrary.org/b/id/3-M.jpg')
})

test('applying a book keeps what the learner already entered', () => {
  const row = { id: 'a', title: '내 목차', range: '', done: true }
  const book = { title: '새 제목', source: 's', author: '저자', total: 500, sections: [{ title: '1장', range: '' }] }
  const kept = applyBook({ title: '내 책', total: '300', source: '', rows: [row] }, book)
  assert.deepEqual([kept.title, kept.total, kept.rows], ['내 책', '300', [row]])
  const blank = applyBook({ title: '', total: '', source: '', rows: [] }, { ...book, total: undefined, sections: [] })
  assert.deepEqual([blank.title, blank.total, blank.rows], ['새 제목', '', []])
  const first = applyBook({ title: '', total: '', source: '', rows: [] }, book)
  const second = applyBook(first, { title: '다른 책', source: 's', total: 200 }, first)
  assert.deepEqual([second.title, second.total, second.rows], ['다른 책', '200', []], 'choosing another book must not keep the first book’s contents')
})
