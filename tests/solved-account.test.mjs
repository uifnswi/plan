import assert from 'node:assert/strict'
import test from 'node:test'
import { AccountError, accessToken, authorizeUrl, LIST_PAGES, PAGES, readFeed, readIdentity, readRedirect, readSolvedPage, readTokens, reader, seal, sha256, syncAccount, unseal } from '../supabase/functions/solved-ac/account.ts'
import { tagBook } from '../supabase/functions/solved-ac/solved.ts'

const now = Date.parse('2027-01-10T00:00:00Z')
const granted = (rest = {}) => ({ status: 200, body: { access_token: 'a2', token_type: 'Bearer', expires_in: 3600, refresh_token: 'r2', scope: 'profile solves offline.access', ...rest } })
const held = (minutes, rest = {}) => ({ access: 'a1', refresh: 'r1', accessExpiresAt: new Date(now + minutes * 60_000).toISOString(), ...rest })
const fails = (reason) => (error) => error instanceof AccountError && error.reason === reason
/** 한 계정의 토큰 저장소. 여러 요청이 함께 쓴다. */
function store(tokens) {
  const box = { tokens, locked: false, saves: 0 }
  return Object.assign(box, {
    read: async () => box.tokens && { ...box.tokens },
    claim: async () => { if (box.locked) return false; box.locked = true; return true },
    save: async (next) => { box.tokens = next; box.locked = false; box.saves++ },
    release: async () => { box.locked = false },
  })
}
const api = (rest = {}) => ({ now: () => now, sleep: () => new Promise((resolve) => setTimeout(resolve, 2)), take: async () => true, token: async () => granted(), get: async () => ({ status: 200, body: {} }), ...rest })

test('the consent address uses PKCE and only read permissions', async () => {
  const url = new URL(await authorizeUrl({ clientId: 'id', redirectUri: 'https://plan.example/solved/callback', state: 's', verifier: 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' }))
  assert.equal(url.origin + url.pathname, 'https://solved.ac/oauth/authorize')
  // RFC 7636 부록 B의 예
  assert.equal(url.searchParams.get('code_challenge'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
  assert.deepEqual(['response_type', 'code_challenge_method', 'scope', 'state'].map((k) => url.searchParams.get(k)), ['code', 'S256', 'profile solves offline.access', 's'])
  for (const good of ['https://plan.example/solved/callback', 'http://localhost:5173/solved/callback']) assert.equal(readRedirect(good), good)
  for (const bad of ['http://plan.example/solved/callback', 'https://plan.example/', 'https://plan.example/solved/callback?x=1', 'https://u:p@plan.example/solved/callback', 'javascript:x', null]) assert.equal(readRedirect(bad), null)
})

test('tokens are stored encrypted and unreadable with another secret', async () => {
  const [one, two] = [await seal('token', 'secret'), await seal('token', 'secret')]
  assert.ok(!one.includes('token') && one !== two)
  assert.equal(await unseal(one, 'secret'), 'token')
  await assert.rejects(unseal(one, 'other'))
  assert.equal((await sha256('x')).length, 43)
})

test('a grant without the solve history permission is refused', () => {
  assert.deepEqual(readTokens(granted(), now), { access: 'a2', refresh: 'r2', accessExpiresAt: '2027-01-10T01:00:00.000Z' })
  for (const [answer, reason] of [
    [granted({ scope: 'profile offline.access' }), 'scope'], [granted({ refresh_token: undefined }), 'scope'], [granted({ expires_in: 'x' }), 'unavailable'],
    [{ status: 400, body: { error: 'invalid_grant' } }, 'ended'], [{ status: 401, body: { error: 'invalid_client' } }, 'key_invalid'], [{ status: 429, body: null }, 'busy'], [{ status: 502, body: null }, 'unavailable'],
  ]) assert.throws(() => readTokens(answer, now), fails(reason))
  assert.deepEqual(readIdentity({ id: 7, handle: 'me' }), { solvedId: 7, handle: 'me' })
  for (const bad of [null, { id: 0, handle: 'me' }, { id: 7 }]) assert.throws(() => readIdentity(bad), fails('unavailable'))
})

test('an expiring token is refreshed once even when many requests need it', async () => {
  const fresh = store(held(30))
  assert.equal(await accessToken(api({ token: async () => assert.fail('not needed') }), fresh), 'a1')
  const spent = []
  const slow = api({ token: async (form) => { spent.push(form); await new Promise((resolve) => setTimeout(resolve, 8)); return granted() } })
  const old = store(held(0.5))
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(() => accessToken(slow, old))), ['a2', 'a2', 'a2', 'a2'])
  assert.deepEqual(spent, [{ grant_type: 'refresh_token', refresh_token: 'r1' }], 'a refresh token is never sent twice')
  assert.deepEqual([old.tokens.refresh, old.saves, old.locked], ['r2', 1, false])

  const stuck = store(held(0))
  stuck.locked = true
  await assert.rejects(accessToken(slow, stuck), fails('busy'))
  const broken = store(held(0))
  await assert.rejects(accessToken(api({ token: async () => { throw new TypeError('network') } }), broken), TypeError)
  assert.deepEqual([broken.locked, broken.tokens.refresh], [false, 'r1'], 'a network failure keeps the connection')
  await assert.rejects(accessToken(api({ token: async () => ({ status: 400, body: { error: 'invalid_grant' } }) }), store(held(0))), fails('ended'))
  await assert.rejects(accessToken(api(), store(null)), fails('not_connected'))
})

test('a rejected token is refreshed once and permissions are checked', async () => {
  const used = []
  const get = reader(api({ get: async (_path, access) => { used.push(access); return access === 'a1' ? { status: 401, body: null } : { status: 200, body: 'ok' } } }), store(held(30)))
  assert.equal(await get('/x'), 'ok')
  assert.deepEqual(used, ['a1', 'a2'])
  for (const [answer, reason] of [[{ status: 403, body: { error: { code: 'INSUFFICIENT_SCOPE' } } }, 'scope'], [{ status: 429, body: null }, 'busy'], [{ status: 401, body: null }, 'unavailable'], [{ status: 500, body: null }, 'unavailable']]) {
    await assert.rejects(reader(api({ get: async () => answer }), store(held(30)))('/x'), fails(reason))
  }
})

const event = (id, at, rest = {}, problem = {}) => ({
  id, type: 'solved', occurredAt: at, ...rest,
  problem: { problemId: id, subId: '', level: 8, judgeIds: [{ ojId: 'boj', problemId: String(id), subId: '' }], titles: [{ ojId: 'boj', language: 'ko', title: `문제 ${id}` }], ...problem },
})
test('the feed keeps only solves and names every judge', () => {
  const { events, next, oldest } = readFeed({ nextCursor: 'c', events: [
    event(1, '2027-01-09T15:30:00Z'), event(2, '2027-01-09T00:00:00Z', { type: 'rating' }), event(3, '2027-01-08T00:00:00Z', { type: 'unsolved' }), { type: 'tier', occurredAt: '2027-01-07T00:00:00Z' },
    event(4, '2027-01-06T00:00:00Z', {}, { judgeIds: [{ ojId: 'jungol', problemId: '12', subId: '' }], titles: [{ language: 'en', title: 'Sum' }] }),
    event(5, '2027-01-05T00:00:00Z', {}, { subId: 'b', judgeIds: [{ ojId: 'x', problemId: '9', subId: 'b' }] }), event(6, 'bad'),
  ] })
  assert.deepEqual(events.map((e) => [e.problemId, e.subId, e.number, e.label, e.title, e.solved]), [
    [1, '', 1, null, '문제 1', true], [3, '', 3, null, '문제 3', false], [4, '', 1_000_000_004, 'jungol 12', 'Sum', true], [5, 'b', null, 'x 9 b', '문제 5', true]])
  assert.deepEqual([next, oldest], ['c', Date.parse('2027-01-05T00:00:00Z')])
  assert.throws(() => readFeed({}), fails('unavailable'))
})

function syncing(account, pages, { list = () => ({ problems: [], total: 0, pageSize: 50 }), ...rest } = {}) {
  const calls = { feed: [], applied: [], updates: [], links: [], searches: [], listed: [] }
  const state = { ...account }
  const sync = () => syncAccount(api({
    get: async (path) => {
      const url = new URL(path, 'https://solved.ac')
      if (url.pathname.endsWith('/me')) return { status: 200, body: { id: 7, handle: 'new_name' } }
      if (url.pathname.endsWith('/tag-progress')) return { status: 200, body: { items: [{ key: 'dp', solved: 3, tried: 1 }, { key: 'impl', solved: 2, tried: 0 }, { key: 'bfs', solved: 0, tried: 2 }] } }
      if (url.pathname.startsWith('/api/v4/problems/')) return { status: 200, body: { problemId: 4, ojLinks: [{ ojId: 'j', ojName: '정올', nativeProblemId: '12', url: 'https://j.example/12' }], judgeIds: [] } }
      if (url.pathname === '/api/v4/problems') { calls.searches.push(url.searchParams.get('q')); return { status: 200, body: list(Number(url.searchParams.get('page'))) } }
      if (!url.pathname.endsWith('/feed')) return { status: 200, body: { id: 7, handle: 'new_name', tier: 12, rating: 900, solvedCount: 200, bio: 'x' } }
      calls.feed.push([decodeURIComponent(url.pathname), url.searchParams.get('before')])
      return { status: 200, body: pages(url.searchParams.get('before')) }
    }, ...rest,
  }), store(held(30)), {
    account: async () => ({ ...state }), apply: async (events) => { calls.applied.push(...events.map((e) => e.problemId)); return 1 },
    update: async (patch) => { calls.updates.push(patch); Object.assign(state, patch) }, unlinked: async () => [4], book: async () => tagBook(null),
    list: async (solves, complete) => { calls.listed.push([solves.map((s) => s.problemId), complete]) }, link: async (link) => { calls.links.push(link) },
  })
  return { calls, state, sync }
}
const connected = { solvedId: 7, syncedAt: null, cursor: null, tier: null, tierAt: '2027-01-01T00:00:00Z' }

test('a long history is read in parts and later syncs read only recent records', async () => {
  const total = PAGES + 2
  const long = (before) => { const n = Number(before ?? 0); return { nextCursor: n + 1 < total ? String(n + 1) : null, events: [event(n + 1, new Date(now - n * 40 * 86_400_000).toISOString())] } }
  const first = syncing(connected, long)
  assert.deepEqual(await first.sync(), { more: true, completed: PAGES, events: PAGES, listed: null })
  assert.deepEqual([first.state.cursor, first.state.syncedAt], [String(PAGES), null], 'an unfinished sync is not reported as finished')
  assert.deepEqual([first.state.handle, first.state.tier, first.state.rating, first.state.solvedCount, first.state.tagSolved, first.state.tierAt], ['new_name', 12, 900, 200, { dp: 3, implementation: 2 }, new Date(now).toISOString()])
  assert.ok(!JSON.stringify(first.calls.updates).includes('bio'), 'nothing else from the profile is kept')
  assert.deepEqual(await first.sync(), { more: false, completed: 2, events: 2, listed: 0 })
  assert.deepEqual(first.calls.feed.map((f) => f[1]), [null, '1', '2', '3', '4', '5'])
  assert.deepEqual([first.state.cursor, first.state.syncedAt], [null, new Date(now).toISOString()])
  assert.deepEqual(first.calls.links, [{ solvedId: 4, label: '정올 12', link: 'https://j.example/12' }])
  const again = syncing({ ...first.state, tierAt: 'kept' }, long)
  assert.deepEqual(await again.sync(), { more: false, completed: 2, events: 2, listed: 0 })
  assert.equal(again.calls.feed.length, 2, 'stops after the last 30 days')
  assert.equal(again.state.tierAt, 'kept', 'an unchanged tier does not restart the level')
  const loop = syncing(connected, () => ({ nextCursor: 'same', events: [] }))
  assert.equal((await loop.sync()).more, false)
  assert.equal(loop.calls.feed.length, 2)
})

const listed = (id, rest = {}) => ({ ...event(id).problem, userStatus: 'solved', ...rest })
test('solves missing from the feed are read from the list of solved problems', async () => {
  // 실제로 본 상황: 푼 문제는 136개인데 활동 기록은 비어 있다.
  const ids = Array.from({ length: 136 }, (_, i) => i + 1)
  const list = (page) => ({ total: 136, pageSize: 50, problems: ids.slice((page - 1) * 50, page * 50).map((id) => listed(id)) })
  const empty = () => ({ nextCursor: null, events: [] })
  const old = syncing(connected, empty, { list })
  assert.deepEqual(await old.sync(), { more: false, completed: 1, events: 0, listed: 136 })
  assert.deepEqual(old.calls.searches, Array(3).fill('solved_by:new_name'))
  assert.deepEqual(old.calls.listed, [[ids, true]])
  assert.equal(old.state.cursor, null)

  // 조건이 무시돼 남의 문제까지 오면 저장하지 않는다.
  for (const body of [{ total: 30_000, pageSize: 50, problems: [listed(1, { userStatus: null })] }, { total: 1, pageSize: 50, problems: [listed(1)], diagnostics: [{ code: 'unknown-filter' }] }, {}]) {
    const wrong = syncing(connected, empty, { list: () => body })
    assert.equal((await wrong.sync()).listed, null)
    assert.equal(wrong.calls.listed.length, 0)
  }
  assert.equal(readSolvedPage({ total: 1, pageSize: 50, problems: [listed(1, { userStatus: null })] }, 1).solves.length, 1, 'the same total as the profile is trusted')

  const many = syncing(connected, empty, { list: (page) => ({ total: 9999, pageSize: 1, problems: page > LIST_PAGES + 1 ? [] : [listed(page)] }) })
  assert.equal((await many.sync()).more, true)
  assert.equal(many.state.cursor, `list:${LIST_PAGES + 1}`)
  const feeds = many.calls.feed.length
  assert.equal((await many.sync()).more, false)
  assert.equal(many.calls.feed.length, feeds, 'the list continues without reading the feed again')
  assert.deepEqual(many.calls.listed.map((l) => l[1]), [false, false], 'a list read in parts never deletes')
  let budget = 1
  const short = syncing(connected, empty, { list, take: async () => budget-- > 0 })
  assert.deepEqual(await short.sync(), { more: false, completed: 1, events: 0, listed: null }, 'the rest of the sync still finishes')
})

test('a sync never uses another account or ignores the limit', async () => {
  const other = syncing({ ...connected, solvedId: 8 }, () => assert.fail('must not read'))
  await assert.rejects(other.sync(), fails('ended'))
  assert.equal(other.calls.updates.length + other.calls.applied.length, 0)
  await assert.rejects(syncing(connected, () => ({ events: [] }), { take: async () => false }).sync(), fails('busy'))
})
