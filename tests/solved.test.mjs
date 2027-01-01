import assert from 'node:assert/strict'
import test from 'node:test'
import { cacheKey, findPools, readProblems, readQueries, searchUrl, SolvedError } from '../supabase/functions/solved-problems/solved.ts'

const query = { tag: 'dp', low: 6, high: 8, page: 1 }
const now = Date.parse('2027-01-10T00:00:00Z')
// 공식 OpenAPI 명세의 응답 모양
const item = (number, rest = {}) => ({
  id: number, problemId: number, level: 7, isStandard: true, judgeIds: [{ ojId: 'boj', problemId: String(number), subId: '', solverCount: 1 }],
  titles: [{ ojId: 'jungol', language: 'ko', title: '다른 제목', isOriginal: true }, { ojId: 'boj', language: 'ko', title: ` 문제 ${number} `, isOriginal: false }],
  tags: [{ id: 1, key: 'dp', isMeta: false }, { id: 2, key: 'easy_mode', isMeta: true }], ...rest,
})
const found = (number, level = 7, tags = ['dp']) => ({ number, title: `문제 ${number}`, level, tags })
function sources(rest = {}) {
  const calls = { search: [], take: [], save: [], all: 0 }
  return {
    calls, configured: true, now, saved: async () => [], allSaved: async () => { calls.all++; return [] },
    take: async (n) => { calls.take.push(n); return true },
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
  assert.equal(url.searchParams.get('q'), 'tag:dp tier:s5..s3 oj:boj')
  assert.ok(searchUrl({ tag: 'a'.repeat(40), low: 1, high: 30, page: 10 }).searchParams.get('q').length <= 100)
  assert.ok(cacheKey({ tag: 'a'.repeat(40), low: 10, high: 30, page: 10 }).length <= 130)
})

test('problems outside the request or from other judges are dropped', () => {
  const list = [item(1), item(2, { level: 12 }), item(3, { judgeIds: [{ ojId: 'jungol', problemId: '3' }] }), item(4, { titles: [{ ojId: 'boj', language: 'en', title: 'x' }] }), item(5, { tags: [{ key: 'bfs' }] }), item(6, { isStandard: false }), null]
  assert.deepEqual(readProblems({ problems: list }, query), [found(1)])
  for (const broken of [null, {}, { problems: 'x' }]) assert.deepEqual(readProblems(broken, query), [])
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
