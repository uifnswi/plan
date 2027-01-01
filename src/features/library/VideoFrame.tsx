import { useEffect, useRef, type RefObject } from 'react'
import { PAUSE_WAIT, PLAY_WAIT, startSecond, videoItem, type Places } from '@/data/places'
import { youtubeVideoId } from '@/data/progress'
import { embedUrl, loadYouTubeApi, PlayerState, type YouTubePlayer } from './youtubePlayer'

/** 자동 재생이 시작되지 않으면 이만큼 기다린 뒤 재생 버튼을 보여 준다. */
const WAIT = 4000
/** 재생 중에 위치를 확인하는 간격. 서버에는 PLAY_WAIT마다 저장한다. */
const TICK = 5000
export type VideoStatus = 'idle' | 'blocked' | 'ended' | 'refused'

interface Props {
  videoId: string
  title: string
  places: Places
  /** 영상 길이(초). 거의 끝까지 본 영상은 처음부터 튼다. */
  duration?: number
  /** 재생을 요청한 횟수. 0이면 불러오기만 한다. */
  plays?: number
  onStatus?: (status: VideoStatus) => void
  controls?: RefObject<{ play: () => void } | null>
}

/** 영상 하나를 보던 곳부터 연다. iframe은 API가 직접 지우므로 React 밖에서 만든다. API를 받지 못해도 영상은 볼 수 있다. */
export function VideoFrame({ videoId, title, places, duration, plays = 0, onStatus, controls }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const player = useRef<YouTubePlayer>(null)
  const mode = useRef<'loading' | 'api' | 'plain'>('loading')
  const latest = useRef({ videoId, plays, onStatus, places, duration })
  /** watching: 이 영상을 재생한 적이 있고 끝나지 않음. reached: 시작한 위치(start)에서 실제로 시간이 흐름. 그 전에는 광고 중일 수 있어 저장하지 않는다. */
  const shown = useRef({ videoId, plays, start: 0, playing: false, watching: false, reached: false })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { latest.current = { videoId, plays, onStatus, places, duration } })

  const startOf = useRef(() => startSecond(latest.current.places.get(videoItem(latest.current.videoId)), latest.current.duration))
  const capture = useRef((wait: number) => {
    const now = shown.current
    if (mode.current !== 'api' || !player.current || !now.watching) return
    // 플레이어 안에서 다른 추천 영상으로 넘어갔으면 이 강의의 위치가 아니다.
    const actual = youtubeVideoId(player.current.getVideoUrl())
    if (actual && actual !== now.videoId) return
    const seconds = player.current.getCurrentTime()
    now.reached ||= seconds >= 1 && Math.floor(seconds) !== now.start
    if (now.reached) latest.current.places.note(videoItem(now.videoId), seconds, wait)
  })

  // 고른 강의를 플레이어에 맞춘다. API를 받는 동안 고른 강의는 준비된 다음에 연다.
  const sync = useRef(() => {
    const { videoId: id, plays: count, onStatus: report } = latest.current
    if (mode.current === 'loading' || (shown.current.videoId === id && shown.current.plays === count)) return
    capture.current(0)
    const start = startOf.current()
    shown.current = { videoId: id, plays: count, start, playing: false, watching: false, reached: false }
    clearTimeout(timer.current)
    report?.('idle')
    if (mode.current === 'plain') { frame.current!.src = embedUrl(id, { autoplay: '1', start: String(start) }); return }
    player.current!.loadVideoById({ videoId: id, startSeconds: start })
    timer.current = setTimeout(() => report?.('blocked'), WAIT)
  })

  useEffect(() => {
    const element = document.createElement('iframe')
    element.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    element.allowFullscreen = true
    element.referrerPolicy = 'strict-origin-when-cross-origin'
    element.className = 'aspect-video w-full bg-ink'
    const start = startOf.current()
    element.src = embedUrl(latest.current.videoId, { enablejsapi: '1', origin: window.location.origin, start: String(start) })
    shown.current = { videoId: latest.current.videoId, plays: 0, start, playing: false, watching: false, reached: false }
    mode.current = 'loading'
    frame.current = element
    const holder = box.current!
    holder.replaceChildren(element)
    let stopped = false
    const report = (status: VideoStatus) => { clearTimeout(timer.current); if (!stopped) latest.current.onStatus?.(status) }
    loadYouTubeApi().then((api) => {
      if (stopped) return
      player.current = new api.Player(element, {
        events: {
          onReady: () => { if (!stopped) { mode.current = 'api'; sync.current() } },
          onStateChange: ({ data }) => {
            if (stopped) return
            const now = shown.current
            now.playing = data === PlayerState.playing
            if (data === PlayerState.playing) now.watching = true
            if (data === PlayerState.paused) capture.current(PAUSE_WAIT)
            if (data === PlayerState.ended) {
              // 끝까지 본 영상은 다음에 처음부터 연다.
              if (now.watching && (now.reached || player.current!.getCurrentTime() >= 1)) latest.current.places.note(videoItem(now.videoId), 0, 0)
              now.watching = false
              report('ended')
            } else if (data === PlayerState.playing || data === PlayerState.buffering || data === PlayerState.paused) report('idle')
          },
          onError: () => report('refused'),
          onAutoplayBlocked: () => report('blocked'),
        },
      })
    }, () => { if (!stopped) { mode.current = 'plain'; sync.current() } })
    const tick = setInterval(() => { if (shown.current.playing) capture.current(PLAY_WAIT) }, TICK)
    const leave = () => { if (document.visibilityState === 'hidden') capture.current(0) }
    const close = () => capture.current(0)
    document.addEventListener('visibilitychange', leave)
    window.addEventListener('pagehide', close)
    return () => {
      capture.current(0)
      stopped = true
      clearTimeout(timer.current)
      clearInterval(tick)
      document.removeEventListener('visibilitychange', leave)
      window.removeEventListener('pagehide', close)
      player.current?.destroy()
      player.current = null
      holder.replaceChildren()
    }
  }, [])
  useEffect(() => { if (frame.current) frame.current.title = title }, [title])
  useEffect(() => { sync.current() }, [videoId, plays])
  useEffect(() => { if (controls) controls.current = { play: () => player.current?.playVideo() } }, [controls])
  return <div ref={box} className="aspect-video w-full bg-ink" />
}
