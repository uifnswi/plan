import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import { cacheKey, findPools, identify, OTHER_JUDGE, readLink, readProblems, readQueries, readTags, searchUrl, SolvedError, tagBook } from '../supabase/functions/solved-ac/solved.ts'

const query = { tag: 'dp', low: 6, high: 8, page: 1 }
const now = Date.parse('2027-01-10T00:00:00Z')
// 공식 OpenAPI 명세의 응답 모양
const item = (number, rest = {}) => ({
  id: number, problemId: number, level: 7, isStandard: true, judgeIds: [{ ojId: 'boj', problemId: String(number), subId: '', solverCount: 1 }],
  titles: [{ ojId: 'jungol', language: 'ko', title: '다른 제목', isOriginal: true }, { ojId: 'boj', language: 'ko', title: ` 문제 ${number} `, isOriginal: false }],
  tags: [{ id: 1, key: 'dp', isMeta: false }, { id: 2, key: 'easy_mode', isMeta: true }], ...rest,
})
const found = (number, level = 7, tags = ['dp']) => ({ number, solvedId: number, label: null, link: null, title: `문제 ${number}`, level, tags })
function sources(rest = {}) {
  const calls = { search: [], take: [], save: [], all: 0 }
  return {
    calls, configured: true, now, saved: async () => [], allSaved: async () => { calls.all++; return [] },
    take: async (n) => { calls.take.push(n); return true },
    book: async () => tagBook(null),
    search: async (url) => { calls.search.push(url); return { problems: [item(1)] } },
    save: async (key, value) => { calls.save.push([key, value]) }, ...rest,
  }
}
const row = (minutes, problems, q = query) => ({ key: cacheKey(q), value: { problems }, refreshed_at: new Date(now - minutes * 60_000).toISOString() })

test('only small, well-formed searches are accepted', () => {
  assert.deepEqual(readQueries({ queries: [query] }), [query])
  for (const bad of [null, {}, { queries: [] }, { queries: Array(13).fill(query) }, { queries: [{ ...query, tag: 'dp oj:x' }] }, { queries: [{ ...query, low: 9 }] }, { queries: [{ ...query, page: 11 }] }, { queries: [{ ...query, high: 31 }] }]) assert.equal(readQueries(bad), null)
  const url = searchUrl(query)
  assert.equal(url.origin + url.pathname, 'https://solved.ac/api/v4/problems')
  assert.equal(url.searchParams.get('q'), 'tag:dp tier:s5..s3')
  assert.ok(searchUrl({ tag: 'a'.repeat(40), low: 1, high: 30, page: 10 }).searchParams.get('q').length <= 100)
  assert.ok(cacheKey({ tag: 'a'.repeat(40), low: 10, high: 30, page: 10 }).length <= 130)
})

test('problems outside the request, without a Korean title or already solved are dropped', () => {
  const list = [item(1), item(2, { level: 12 }), item(3, { userStatus: 'solved' }), item(7, { subId: 'a' }), item(8, { judgeIds: [] }), item(4, { titles: [{ ojId: 'boj', language: 'en', title: 'x' }] }), item(5, { tags: [{ key: 'bfs' }] }), null]
  assert.deepEqual(readProblems({ problems: list }, query), [found(1)])
  // 백준에 없는 문제는 번호가 겹치지 않고, 원본 주소는 공식 상세 조회에서만 읽는다.
  const other = item(3, { judgeIds: [{ ojId: 'jungol', problemId: '1234', subId: '' }] })
  assert.deepEqual(readProblems({ problems: [other] }, query), [{ ...found(3), number: OTHER_JUDGE + 3, label: 'jungol 1234', title: '다른 제목' }])
  assert.equal(identify(item(3, { judgeIds: [{ ojId: 'jungol', problemId: '1' }, { ojId: 'boj', problemId: '77', subId: '' }] })).number, 77)
  const links = (url) => ({ ...other, ojLinks: [{ ojId: 'x', ojName: 'X', nativeProblemId: '1', url: 'https://x.example/1' }, { ojId: 'jungol', ojName: '정올', nativeProblemId: '1234', url }] })
  assert.deepEqual(readLink(links('https://jungol.example/p/1234'), 3), { solvedId: 3, label: '정올 1234', link: 'https://jungol.example/p/1234' })
  assert.equal(readLink(links('javascript:alert(1)'), 3).link, 'https://x.example/1')
  assert.equal(readLink(links('https://jungol.example/p/1234'), 4), null)
  for (const broken of [null, {}, { problems: 'x' }]) assert.deepEqual(readProblems(broken, query), [])
})

// 이름표는 실제 계정의 tag-progress 응답에서 본 것이다.
const tag = (key, ko, parents = [], aliases = []) => ({ id: 1, key, isMeta: false, parents, names: { ko, en: key }, aliases, rated: true, problemCount: 1 })
const tags = readTags({ tags: [tag('impl', '구현'), tag('sim', '시뮬레이션', ['impl']), tag('brute', '브루트포스 알고리즘', [], ['bf']), tag('sort', '정렬'), tag('dp', '다이나믹 프로그래밍'), tag('mst_x', '최소 스패닝 트리'), { ...tag('easy', '쉬움'), isMeta: true }, { key: 'BAD KEY' }] })

test('types are asked and read by the names solved.ac uses now', async () => {
  const book = tagBook(tags)
  assert.deepEqual(['implementation', 'bruteforcing', 'sorting', 'dp', 'mst', 'any'].map(book.solved), ['impl', 'brute', 'sort', 'dp', 'mst_x', 'any'])
  assert.equal(book.solved('segtree'), null, 'a type solved.ac does not have is not asked')
  assert.deepEqual(book.types(['sim', 'dp']), ['sim', 'dp', 'implementation'], 'a child type also counts as its parent')
  assert.deepEqual(['implementation', 'bruteforcing', 'dfs'].map(tagBook(null).solved), ['impl', 'brute', 'dfs'], 'known names work without the list')
  const asked = { ...query, tag: 'bruteforcing' }
  const source = sources({ book: async () => book, search: async (url) => { source.calls.search.push(url.searchParams.get('q')); return { problems: [item(1, { tags: [{ key: 'brute' }] }), item(2, { tags: [{ key: 'brute' }], userStatus: 'solved' })] } } })
  const { pools, reason } = await findPools([asked], source)
  assert.deepEqual([source.calls.search, reason], [['tag:brute tier:s5..s3'], null])
  assert.deepEqual([pools[0].tag, pools[0].problems, pools[0].received, pools[0].solved], ['bruteforcing', [found(1, 7, ['bruteforcing'])], 2, 1])
  const any = sources({ book: async () => book })
  assert.equal((await findPools([{ ...query, tag: 'any' }], any)).pools[0].problems.length, 1)
  assert.equal(any.calls.search[0].searchParams.get('q'), 'tier:s5..s3')
  const missing = sources({ book: async () => book })
  assert.deepEqual((await findPools([{ ...query, tag: 'segtree' }], missing)).pools[0].problems, [])
  assert.equal(missing.calls.search.length, 0)
})

test('a search solved.ac could not understand is an error, not an empty result', async () => {
  const diagnostics = [{ severity: 'error', code: 'unknown-tag' }]
  const wrong = sources({ search: async () => ({ problems: [], diagnostics }) })
  assert.equal((await findPools([query], wrong)).reason, 'rejected')
  assert.equal(wrong.calls.save.length, 0)
  const usable = sources({ search: async () => ({ problems: [item(1)], diagnostics }) })
  assert.equal((await findPools([query], usable)).reason, null, 'checked problems are still used')
})

test('results are cached for five minutes and asked once', async () => {
  const first = sources()
  const { pools, reason } = await findPools([query, query], first)
  assert.deepEqual([first.calls.take, first.calls.search.length, first.calls.save.length, reason], [[1], 1, 1, null])
  assert.deepEqual(pools.map((p) => [p.stale, p.problems.length]), [[false, 1], [false, 1]])
  const fresh = sources({ saved: async () => [row(4, [found(9)])] })
  assert.equal((await findPools([query], fresh)).pools[0].problems[0].number, 9)
  assert.equal(fresh.calls.search.length + fresh.calls.take.length, 0)
  const old = sources({ saved: async () => [row(6, [found(9)])] })
  assert.equal((await findPools([query], old)).pools[0].problems[0].number, 1)
  const unsaved = sources({ save: async () => { throw new Error('full') } })
  assert.equal((await findPools([query], unsaved)).reason, null, 'a failed save still returns the result')
})

test('saved problems are used when solved.ac cannot be asked', async () => {
  const saved = { saved: async () => [row(600, [found(9)])] }
  const cases = [
    ['key_required', { configured: false }], ['busy', { take: async () => false }],
    ['unavailable', { search: async () => { throw new TypeError('network') } }], ['key_invalid', { search: async () => { throw new SolvedError('key_invalid') } }],
  ]
  for (const [reason, rest] of cases) {
    const source = sources({ ...saved, ...rest })
    const result = await findPools([query], source)
    assert.equal(result.reason, reason)
    assert.deepEqual([result.pools[0].stale, result.pools[0].problems.map((p) => p.number)], [true, [9]])
    assert.equal(result.pools[0].savedAt, new Date(now - 600 * 60_000).toISOString())
    assert.equal(source.calls.save.length, 0, 'a failure never overwrites saved problems')
  }
  const near = { ...query, high: 12 }
  const other = sources({ configured: false, allSaved: async () => [row(60, [found(1), found(2, 11), found(3, 7, ['bfs'])], near), row(90, [found(1)], near)] })
  assert.deepEqual((await findPools([query], other)).pools[0].problems.map((p) => p.number), [1], 'other saved searches are filtered by level and type')
  const empty = await findPools([query], sources({ configured: false }))
  assert.deepEqual([empty.pools[0].problems, empty.pools[0].savedAt], [[], null])
})

test('the type list is cached with the signed-in user, because the service role cannot use that table', async () => {
  const code = await readFile(new URL('../supabase/functions/solved-ac/index.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(code, /(admin\s*\.from|mine)\('catalog_cache'/)
})

test('a problem is not left out for isStandard, which real pages set to false on most problems', () => {
  assert.equal(readProblems({ problems: [item(1, { isStandard: false })] }, { tag: 'dp', low: 6, high: 8 }).length, 1)
})

test('a page says how many problems were left out and why', () => {
  const dropped = {}
  const left = readProblems({ problems: [item(1), item(2, { level: 12 }), item(3, { userStatus: 'solved' }), item(4, { tags: [{ key: 'bfs' }] }), item(5, { titles: [] }), item(7, { judgeIds: [] })] }, { tag: 'dp', low: 6, high: 8 }, undefined, dropped)
  assert.deepEqual([left.length, dropped], [1, { level: 1, solved: 1, tag: 1, title: 1, judge: 1 }])
})
