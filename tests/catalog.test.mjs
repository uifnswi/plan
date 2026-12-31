import assert from 'node:assert/strict'
import test from 'node:test'
import { bookCatalog, catalogTarget, playbackSeconds, playlistCatalog } from '../supabase/functions/resource-metadata/catalog.ts'

test('recognizes ISBN and YouTube playlist inputs without accepting arbitrary URLs', () => {
  assert.deepEqual(catalogTarget('978-0-13-235088-4'), { kind: 'book', id: '9780132350884' })
  assert.deepEqual(catalogTarget('https://www.youtube.com/playlist?list=PL123456789'), { kind: 'playlist', id: 'PL123456789' })
  assert.equal(catalogTarget('https://youtube.example/playlist?list=PL123456789'), null)
})

test('preserves edition metadata and does not invent chapter titles, pages or durations', async () => {
  const item = await bookCatalog('9780132350884', async (url) => {
    assert.equal(url.host, 'openlibrary.org')
    return { title: 'Clean Code', table_of_contents: [{ title: 'Meaningful Names', pagenum: '17' }, {}] }
  })
  assert.deepEqual(item?.sections, [{ title: 'Meaningful Names', range: '17' }])
  assert.equal(item?.total, undefined)
  assert.equal(playbackSeconds('PT1H2M3S'), 3723)
  assert.equal(playbackSeconds('PT'), undefined)
})

test('retains playlist order, excludes missing videos and flags truncated results', async () => {
  const known = 'rfscVS0vtbw'
  const missing = 'aaaaaaaaaaa'
  const item = await playlistCatalog('PL123456789', 'test-key', async (url) => {
    assert.equal(url.host, 'www.googleapis.com')
    if (url.pathname.endsWith('/playlists')) return { items: [{ snippet: { title: 'Lessons' } }] }
    if (url.pathname.endsWith('/playlistItems')) return { nextPageToken: 'page2', items: [
      { contentDetails: { videoId: known } }, { contentDetails: { videoId: missing } },
    ] }
    return { items: [{ id: known, snippet: { title: 'Lesson one' }, contentDetails: { duration: 'PT2M' } }] }
  })
  assert.deepEqual(item, {
    title: 'Lessons', source: 'https://www.youtube.com/playlist?list=PL123456789',
    sections: [{ title: 'Lesson one', range: '', durationSeconds: 120 }], total: undefined, partial: true,
  })
})
