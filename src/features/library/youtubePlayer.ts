/** YouTube IFrame Player API에서 쓰는 부분. https://developers.google.com/youtube/iframe_api_reference */
export interface YouTubePlayer {
  loadVideoById(video: { videoId: string; startSeconds: number }): void
  getCurrentTime(): number
  getVideoUrl(): string
  playVideo(): void
  destroy(): void
}
interface YouTubeApi {
  Player: new (frame: HTMLIFrameElement, options: {
    events: {
      onReady: () => void
      onStateChange: (event: { data: number }) => void
      onError: (event: { data: number }) => void
      onAutoplayBlocked: () => void
    }
  }) => YouTubePlayer
}
declare global {
  interface Window { YT?: Partial<YouTubeApi>; onYouTubeIframeAPIReady?: () => void }
}

export const PlayerState = { ended: 0, playing: 1, paused: 2, buffering: 3 }

let api: Promise<YouTubeApi> | undefined
/** 강의를 처음 열 때 한 번 받는다. 실패하면 다음에 다시 받는다. */
export function loadYouTubeApi() {
  api ??= new Promise<YouTubeApi>((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT as YouTubeApi)
    const script = document.createElement('script')
    const fail = () => { api = undefined; script.remove(); reject(new Error('YouTube IFrame API unavailable')) }
    const timer = setTimeout(fail, 10_000)
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(window.YT as YouTubeApi) }
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => { clearTimeout(timer); fail() }
    document.head.append(script)
  })
  return api
}

export function embedUrl(videoId: string, options: Record<string, string> = {}) {
  const url = new URL(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`)
  url.search = new URLSearchParams({ playsinline: '1', rel: '0', ...options }).toString()
  return url.href
}
