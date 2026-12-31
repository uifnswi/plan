import type { CatalogEntry, CatalogUnit } from './catalog.ts'

export interface BookResult { isbn: string; title: string; author?: string; publisher?: string; total?: number; cover?: string; provider: string }
/** ready: 조회함, unconfigured: 키 없음, unavailable: 제공자 오류 */
export type KoreanSource = 'ready' | 'unconfigured' | 'unavailable'
export type ReadJson = (url: URL) => Promise<Record<string, unknown>>
export type ReadText = (url: URL) => Promise<string>
interface Sources { nlkKey?: string; json: ReadJson; text: ReadText }

const NLK = '국립중앙도서관'
const OPEN_LIBRARY = 'Open Library'
const object = (input: unknown): Record<string, unknown> => input && typeof input === 'object' ? input as Record<string, unknown> : {}
const objects = (input: unknown) => Array.isArray(input) ? input.map(object) : []
const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" }
const plain = (value: unknown) => typeof value !== 'string' ? '' : value
  .replace(/<[^>]*>/g, '').replace(/&(#?\w+);/g, (all, name: string) => entities[name] ?? all).trim()
const text = (value: unknown, limit = 300) => plain(value).replace(/\s+/g, ' ').slice(0, limit)

/** 검증 숫자까지 맞는 ISBN만 13자리로 바꾼다. */
export function isbn13(input: string) {
  const isbn = input.replace(/[-\s]/g, '').toUpperCase()
  const check = (digits: string) => (10 - [...digits].reduce((sum, digit, i) => sum + Number(digit) * (i % 2 ? 3 : 1), 0) % 10) % 10
  if (/^97[89]\d{10}$/.test(isbn)) return check(isbn.slice(0, 12)) === Number(isbn[12]) ? isbn : null
  if (!/^\d{9}[\dX]$/.test(isbn)) return null
  const sum = [...isbn].reduce((total, digit, i) => total + (digit === 'X' ? 10 : Number(digit)) * (10 - i), 0)
  return sum % 11 ? null : `978${isbn.slice(0, 9)}${check(`978${isbn.slice(0, 9)}`)}`
}

/** "512", "512 p.", "xii, 512쪽"처럼 쪽수가 분명할 때만 읽는다. */
export function pageCount(value: unknown) {
  const match = /^(?:[ivxlc]+\s*,\s*)?(\d{1,5})\s*(?:p|pages|쪽|페이지|면)?\.?$/i.exec(typeof value === 'number' ? String(value) : text(value))
  const pages = Number(match?.[1])
  return pages > 0 ? pages : undefined
}

function httpsUrl(value: unknown) {
  const input = text(value, 2048)
  if (!URL.canParse(input)) return undefined
  const url = new URL(input)
  if (url.protocol === 'http:') url.protocol = 'https:'
  return url.protocol === 'https:' ? url.href : undefined
}

/** 제공된 목차를 줄마다 나눈다. 점선 뒤에 적힌 숫자만 쪽 번호로 읽는다. */
export function contentsFrom(value: string): CatalogUnit[] {
  return plain(value.replace(/<br\s*\/?>|<\/(?:p|div|li|tr)>/gi, '\n')).split(/\r?\n/).flatMap((line) => {
    const row = line.replace(/[ \t]+/g, ' ').trim()
    const paged = /^(.+?)\s*[.·…]{2,}\s*(\d{1,4})$/.exec(row)
    const title = (paged?.[1] ?? row).slice(0, 300)
    return /[\p{L}\p{N}]/u.test(title) ? [{ title, range: paged ? paged[2]! : '' }] : []
  }).slice(0, 500)
}

type NlkBook = BookResult & { row: Record<string, unknown> }
async function nlkBooks(query: Record<string, string>, size: number, { nlkKey, json }: Sources): Promise<NlkBook[]> {
  const url = new URL('https://www.nl.go.kr/seoji/SearchApi.do')
  url.search = new URLSearchParams({ cert_key: nlkKey!, result_style: 'json', page_no: '1', page_size: String(size), ...query }).toString()
  const payload = await json(url)
  // 오류도 HTTP 200으로 온다.
  if (payload.RESULT === 'ERROR') throw new Error(`NLK ${text(payload.ERR_CODE, 10)}`)
  const rows = objects(payload.docs ?? Object.values(payload).find(Array.isArray))
  return rows.flatMap((row) => {
    const isbn = isbn13(text(row.EA_ISBN))
    const name = text(row.TITLE)
    return isbn && name ? [{
      row, isbn, title: [name, text(row.VOL, 40)].filter(Boolean).join(' '), provider: NLK,
      author: text(row.AUTHOR) || undefined, publisher: text(row.PUBLISHER) || undefined,
      total: pageCount(row.PAGE), cover: httpsUrl(row.TITLE_URL),
    }] : []
  })
}

async function nlkContents(row: Record<string, unknown>, read: ReadText) {
  if (typeof row.BOOK_TB_CNT === 'string' && row.BOOK_TB_CNT.trim()) return contentsFrom(row.BOOK_TB_CNT)
  const link = httpsUrl(row.BOOK_TB_CNT_URL)
  // 응답에 적힌 주소라도 도서관 서버만 읽는다.
  if (!link || !/(^|\.)nl\.go\.kr$/.test(new URL(link).hostname)) return []
  return read(new URL(link)).then(contentsFrom, () => [])
}

async function openLibraryBook(isbn: string, read: ReadJson): Promise<CatalogEntry | null> {
  const url = new URL('https://openlibrary.org/api/books')
  url.search = new URLSearchParams({ bibkeys: `ISBN:${isbn}`, format: 'json', jscmd: 'data' }).toString()
  const book = object((await read(url))[`ISBN:${isbn}`])
  const title = text(book.title)
  if (!title) return null
  const names = (value: unknown) => objects(value).map((item) => text(item.name)).filter(Boolean).join(', ') || undefined
  return {
    title, isbn, source: `https://openlibrary.org/isbn/${isbn}`, providers: [OPEN_LIBRARY],
    author: names(book.authors), publisher: names(book.publishers), cover: httpsUrl(object(book.cover).medium), total: pageCount(book.number_of_pages),
    sections: objects(book.table_of_contents).slice(0, 500).flatMap((item) => {
      const title = text(item.title)
      return title ? [{ title, range: text(item.pagenum, 60) }] : []
    }),
  }
}

const settle = async <T>(work: Promise<T>) => work.then((value) => ({ value, failed: false }), () => ({ value: null, failed: true }))

/** 두 제공자를 함께 조회한다. 국내 정보를 먼저 쓰고, 빈 항목만 Open Library로 채운다. */
export async function bookCatalog(isbn: string, sources: Sources): Promise<{ entry: CatalogEntry | null; korean: KoreanSource }> {
  const [nlk, open] = await Promise.all([
    settle(sources.nlkKey ? nlkBooks({ isbn }, 10, sources) : Promise.resolve([])),
    settle(openLibraryBook(isbn, sources.json)),
  ])
  const korean: KoreanSource = !sources.nlkKey ? 'unconfigured' : nlk.failed ? 'unavailable' : 'ready'
  const book = nlk.value?.find((item) => item.isbn === isbn)
  if (!book) {
    if (!open.value && open.failed && korean !== 'ready') throw new Error('No book provider responded')
    return { entry: open.value && { ...open.value, korean }, korean }
  }
  const other = open.value
  const sections = await nlkContents(book.row, sources.text)
  const total = book.total ?? other?.total
  const cover = book.cover ?? other?.cover
  const filled = Boolean(other && ((!sections.length && other.sections.length) || total !== book.total || cover !== book.cover))
  return {
    korean,
    entry: {
      title: book.title, isbn, source: 'https://www.nl.go.kr/seoji/', korean, author: book.author ?? other?.author, publisher: book.publisher ?? other?.publisher,
      total, cover, sections: sections.length ? sections : other?.sections ?? [], providers: filled ? [NLK, OPEN_LIBRARY] : [NLK],
    },
  }
}

export async function searchBooks(title: string, sources: Sources): Promise<{ results: BookResult[]; korean: KoreanSource }> {
  const url = new URL('https://openlibrary.org/search.json')
  url.search = new URLSearchParams({ title, limit: '10', fields: 'title,author_name,publisher,isbn,cover_i' }).toString()
  const [nlk, open] = await Promise.all([
    settle(sources.nlkKey ? nlkBooks({ title }, 20, sources) : Promise.resolve([])),
    settle(sources.json(url)),
  ])
  const korean: KoreanSource = !sources.nlkKey ? 'unconfigured' : nlk.failed ? 'unavailable' : 'ready'
  if (open.failed && korean !== 'ready') throw new Error('No book provider responded')
  const strings = (value: unknown) => Array.isArray(value) ? value.map((item) => text(item)).filter(Boolean) : []
  const foreign = objects(open.value?.docs).flatMap((row): BookResult[] => {
    const isbn = strings(row.isbn).map(isbn13).find(Boolean)
    const name = text(row.title)
    return isbn && name ? [{
      isbn, title: name, provider: OPEN_LIBRARY, author: strings(row.author_name).slice(0, 3).join(', ') || undefined,
      // 여러 판의 출판사가 섞여 있어 고른 책과 다를 수 있으므로 적지 않는다.
      cover: Number.isInteger(row.cover_i) ? `https://covers.openlibrary.org/b/id/${row.cover_i}-M.jpg` : undefined,
    }] : []
  })
  const seen = new Set<string>()
  const results = [...(nlk.value ?? []).map(({ row: _row, ...book }) => book), ...foreign]
    .filter((book) => !seen.has(book.isbn) && seen.add(book.isbn)).slice(0, 25)
  return { results, korean }
}
