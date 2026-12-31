import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchYoutubeTitle, youtubeVideo } from '../supabase/functions/resource-metadata/youtube.ts'

const id = 'rfscVS0vtbw'
const source = `https://www.youtube.com/watch?v=${id}`

test('normalizes supported YouTube video URLs to a canonical source', () => {
  for (const input of [source, `https://youtu.be/${id}?t=100`, `https://m.youtube.com/shorts/${id}`]) {
    assert.deepEqual(youtubeVideo(input), { id, source })
  }
})

test('rejects nonvideo, lookalike and non-http URLs', () => {
  for (const input of [
    'https://youtube.com.attacker.example/watch?v=rfscVS0vtbw',
    'https://www.youtube.com/playlist?list=playlist',
    'ftp://www.youtube.com/watch?v=rfscVS0vtbw',
    'https://youtu.be/wrong',
  ]) assert.equal(youtubeVideo(input), null)
})

test('requests only fixed oEmbed and uses only the verified title', async () => {
  const response = await fetchYoutubeTitle(source, async (url, init) => {
    assert.equal(url.origin, 'https://www.youtube.com')
    assert.equal(url.pathname, '/oembed')
    assert.equal(url.searchParams.get('url'), source)
    assert.equal(init.redirect, 'error')
    return Response.json({ title: ' Programming lesson ', html: '<iframe />' })
  })
  assert.deepEqual(response, { status: 200, title: 'Programming lesson' })
  assert.deepEqual(await fetchYoutubeTitle(source, async () => Response.json({})), { status: 404, title: null })
  assert.deepEqual(await fetchYoutubeTitle(source, async () => new Response(null, { status: 429 })), { status: 429, title: null })
})
