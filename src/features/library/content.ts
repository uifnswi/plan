import type { Material, MaterialContent } from '@/data/types'

/** 화면에서 여는 방법에 따라 나눈 내용. 열 수 없는 주소는 null */
export type Viewable =
  | { kind: 'pdf' | 'image'; name: string }
  | { kind: 'youtube'; url: string; embedUrl: string }
  | { kind: 'site'; url: string; host: string }

function youtubeEmbed(url: URL) {
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  if (host !== 'youtube.com' && host !== 'youtu.be') return null
  const list = url.searchParams.get('list')
  const video = host === 'youtu.be' ? url.pathname.slice(1) : (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:live|shorts|embed)\/([\w-]+)/)?.[1])
  if (!list && !video) return null
  const embed = new URL(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video || 'videoseries')}`)
  if (list) embed.searchParams.set('list', list)
  return embed.href
}

export function viewableOf(content: MaterialContent | null): Viewable | null {
  if (!content) return null
  if (content.type === 'file') return { kind: content.mimeType === 'application/pdf' ? 'pdf' : 'image', name: content.name }
  if (!URL.canParse(content.url)) return null
  const url = new URL(content.url)
  // javascript: 같은 주소가 링크로 열리지 않게 한다.
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const embedUrl = youtubeEmbed(url)
  return embedUrl ? { kind: 'youtube', url: url.href, embedUrl } : { kind: 'site', url: url.href, host: url.hostname.replace(/^www\./, '') }
}

export const canRead = (m: Material | undefined) => !!m && viewableOf(m.content) !== null
