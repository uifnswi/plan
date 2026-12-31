import assert from 'node:assert/strict'
import test from 'node:test'
import { applyPlaylist, totalSeconds } from '../src/features/library/applyCatalog.ts'
import { catalogTarget, playbackSeconds, playlistCatalog } from '../supabase/functions/resource-metadata/catalog.ts'

test('recognizes ISBN and YouTube playlist inputs without accepting arbitrary URLs', () => {
  assert.deepEqual(catalogTarget('978-0-13-235088-4'), { kind: 'book', id: '9780132350884' })
  assert.deepEqual(catalogTarget('https://www.youtube.com/playlist?list=PL123456789'), { kind: 'playlist', id: 'PL123456789' })
  assert.equal(catalogTarget('https://youtube.example/playlist?list=PL123456789'), null)
})

test('reads only well-formed video durations', () => {
  assert.equal(playbackSeconds('PT1H2M3S'), 3723)
  assert.equal(playbackSeconds('PT'), undefined)
})

const video = (n) => `video${String(n).padStart(6, '0')}`
const youtube = (count, { missing = [], calls = [] } = {}) => async (url) => {
  assert.equal(url.host, 'www.googleapis.com')
  const method = url.pathname.split('/').at(-1)
  calls.push(method)
  if (method === 'playlists') return { items: [{ snippet: { title: 'Lessons' } }] }
  if (method === 'playlistItems') {
    const start = Number(url.searchParams.get('pageToken') ?? 0)
    const end = Math.min(count, start + 50)
    return { pageInfo: { totalResults: count }, nextPageToken: end < count ? String(end) : undefined,
      items: Array.from({ length: end - start }, (_, i) => ({ contentDetails: { videoId: video(start + i) } })) }
  }
  const ids = url.searchParams.get('id').split(',')
  assert.ok(ids.length <= 50)
  // 응답 순서가 재생목록 순서와 달라도 된다.
  return { items: ids.filter((id) => !missing.includes(id)).reverse().map((id) => ({ id, snippet: { title: `Lesson ${id}` }, contentDetails: { duration: 'PT2M' } })) }
}

test('reads every playlist page in order with links and durations', async () => {
  const calls = []
  const seen = []
  const item = await playlistCatalog('PL123456789', 'key', youtube(230, { missing: [video(3), video(120)], calls }), (loaded, total) => seen.push([loaded, total]))
  assert.equal(item.sections.length, 228)
  assert.equal(item.total, 228)
  assert.equal(item.unavailable, 2)
  assert.equal(item.partial, false)
  assert.deepEqual(item.sections[0], { title: `Lesson ${video(0)}`, range: '', url: `https://www.youtube.com/watch?v=${video(0)}`, durationSeconds: 120 })
  assert.equal(item.sections[3].url.endsWith(video(4)), true)
  assert.equal(item.sections.at(-1).url.endsWith(video(229)), true)
  assert.deepEqual(seen.at(-1), [230, 230])
  assert.equal(calls.length, 1 + 5 + 5)
})

test('does not turn a mid-playlist failure into a short playlist', async () => {
  const read = youtube(120)
  await assert.rejects(playlistCatalog('PL123456789', 'key', async (url) => {
    if (url.searchParams.get('pageToken') === '50') throw new Error('quota')
    return read(url)
  }), /quota/)
  assert.equal(await playlistCatalog('PL123456789', 'key', youtube(2, { missing: [video(0), video(1)] })), null)
})

test('merging a playlist keeps ids, completion and removed lessons', () => {
  const list = { title: 'Lessons', source: 's', sections: ['A', 'B', 'B', 'C'].map((title, i) => ({ title, range: '', url: `u${i}`, durationSeconds: 60 })) }
  const rows = [
    { id: 'b', title: 'B', range: '', done: true },
    { id: 'a', title: '내가 고친 제목', range: '1', done: true, url: 'u0' },
    { id: 'gone', title: '빠진 강의', range: '', done: true },
  ]
  const { draft, added, kept } = applyPlaylist({ title: '내 강의', total: '3', source: '', rows }, list, 6)
  assert.deepEqual(draft.rows.map((row) => row.id).filter((id) => ['a', 'b', 'gone'].includes(id)), ['a', 'b', 'gone'])
  assert.equal(draft.rows[0].title, '내가 고친 제목')
  assert.equal(draft.rows[1].done, true)
  assert.equal(draft.rows[1].url, 'u1')
  assert.deepEqual([added, kept, draft.rows.length, draft.total, draft.title], [2, 3, 5, '6', '내 강의'])
  const again = applyPlaylist(draft, list, 6)
  assert.equal(again.added, 0)
  assert.deepEqual(again.draft.rows, draft.rows)
  assert.equal(totalSeconds(list.sections), 240)
})
