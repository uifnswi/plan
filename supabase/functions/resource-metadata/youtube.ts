export function youtubeVideo(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || !URL.canParse(value)) return null
  const url = new URL(value)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  if (host !== 'youtube.com' && host !== 'youtu.be') return null
  const id = host === 'youtu.be'
    ? url.pathname.slice(1)
    : url.pathname === '/watch'
      ? url.searchParams.get('v')
      : url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)$/)?.[1]
  if (!id || !/^[\w-]{11}$/.test(id)) return null
  return { id, source: `https://www.youtube.com/watch?v=${id}` }
}

export async function fetchYoutubeTitle(source: string, request = fetch) {
  const endpoint = new URL('https://www.youtube.com/oembed')
  endpoint.search = new URLSearchParams({ url: source, format: 'json' }).toString()
  const response = await request(endpoint, { signal: AbortSignal.timeout(5000), redirect: 'error' })
  if (!response.ok) return { status: response.status === 429 ? 429 : 404, title: null }
  const data: unknown = await response.json()
  const title = data && typeof data === 'object' && 'title' in data && typeof data.title === 'string'
    ? data.title.trim().slice(0, 300)
    : ''
  return title ? { status: 200, title } : { status: 404, title: null }
}
