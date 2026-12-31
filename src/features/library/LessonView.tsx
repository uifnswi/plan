import { Check, Play, SkipForward } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Button } from '@/components/Button'
import { SubjectShape } from '@/components/SubjectShape'
import { videoUrl } from '@/data/progress'
import type { Material, Subject } from '@/data/types'
import { duration } from '@/lib/date'
import { totalSeconds } from './applyCatalog'
import type { Lessons } from './useLessons'
import { embedUrl, loadYouTubeApi, PlayerState, type YouTubePlayer } from './youtubePlayer'

/** 자동 재생이 시작되지 않으면 이만큼 기다린 뒤 재생 버튼을 보여 준다. */
const WAIT = 4000
type Status = 'idle' | 'blocked' | 'ended' | 'refused'

/** 강의 하나를 재생하고, 완료하면 다음 강의로 넘어간다. 영상이 끝나도 완료로 바꾸지 않는다. */
export function LessonView({ material: m, subject, lessons: list }: { material: Material; subject: Subject; lessons: Lessons }) {
  const { lessons, finished, current, next, allDone } = list
  const [status, setStatus] = useState<Status>('idle')
  const player = useRef<{ play: () => void }>(null)
  const done = finished.has(current.id)
  const linked = Boolean(m.completedByTask?.includes(current.id))
  const seconds = totalSeconds(m.sections)
  // 버튼이 같은 자리에 남으므로, 두 번 눌러 다음 강의까지 완료하지 않게 한다.
  const toggle = (event: MouseEvent) => { if (event.detail < 2) list.toggle(current.id) }
  return (
    <div>
      <LessonFrame key={m.id} videoId={current.videoId} title={current.title} plays={list.plays} onStatus={setStatus} controls={player} />
      <div role="status">
        {status === 'blocked' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3">
            <p>브라우저가 자동 재생을 막았어요.</p>
            <Button onClick={() => player.current?.play()}><Play size={17} fill="currentColor" />재생</Button>
          </div>
        )}
        {status === 'ended' && !done && <p className="border-b border-line py-3">영상이 끝났어요. 다 이해했으면 완료를 눌러 주세요.</p>}
        {status === 'refused' && <p className="border-b border-line py-3">앱에서 재생할 수 없는 영상이에요. 삭제됐거나 올린 사람이 다른 곳에서의 재생을 막았어요. 유튜브에서 보고 완료를 표시할 수 있어요.</p>}
      </div>
      <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 flex-1 basis-72">
          <p className="text-muted">{lessons.length}강 중 {lessons.indexOf(current) + 1}번째{done && ', 완료한 강의'}</p>
          <h2 className="mt-1 text-heading font-semibold">{current.title}</h2>
          <a href={videoUrl(current.videoId)} target="_blank" rel="noreferrer" className="mt-2 inline-block text-caption text-muted underline underline-offset-4 hover:text-ink">유튜브에서 보기</a>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          {!done && <Button size="lg" className="max-sm:w-full" onClick={toggle}><Check size={20} strokeWidth={2.25} />{next ? '완료하고 다음 강의' : '완료하기'}</Button>}
          {done && next && <Button size="lg" className="max-sm:w-full" onClick={() => list.select(next.id)}><SkipForward size={19} />다음 미완료 강의</Button>}
          {done && !linked && <Button variant="outline" size="lg" className="max-sm:w-full" onClick={toggle}>완료 취소</Button>}
        </div>
      </div>
      {linked && <p className="mt-3 text-caption text-muted">일정에서 완료한 강의예요. 취소하려면 캘린더에서 일정의 완료를 취소해 주세요.</p>}
      {allDone && (
        <div role="status" className="mt-8 flex items-center gap-5 border-y border-ink py-6">
          <SubjectShape shape={subject.shape} color={subject.color} fill={1} done size={84} stroke={1.75} />
          <div>
            <p className="text-heading font-semibold">모든 강의를 들었어요</p>
            <p className="text-muted">{m.sections.length}강{seconds > 0 && `, ${duration(Math.round(seconds / 60))}`}. 목차에서 골라 복습할 수 있어요.</p>
          </div>
        </div>
      )}
      {!allDone && !next && done && <p className="mt-6 text-muted">영상이 있는 강의는 모두 들었어요. 목차에 남은 항목은 직접 표시해 주세요.</p>}
    </div>
  )
}

interface FrameProps { videoId: string; title: string; plays: number; onStatus: (status: Status) => void; controls: React.RefObject<{ play: () => void } | null> }

/** iframe은 API가 직접 지우므로 React 밖에서 만든다. API를 받지 못해도 영상은 볼 수 있다. */
function LessonFrame({ videoId, title, plays, onStatus, controls }: FrameProps) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const player = useRef<YouTubePlayer>(null)
  const mode = useRef<'loading' | 'api' | 'plain'>('loading')
  const latest = useRef({ videoId, plays, onStatus })
  const shown = useRef({ videoId, plays })
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => { latest.current = { videoId, plays, onStatus } })

  // 고른 강의를 플레이어에 맞춘다. API를 받는 동안 고른 강의는 준비된 다음에 연다.
  const sync = useRef(() => {
    const { videoId: id, plays: count, onStatus: report } = latest.current
    if (mode.current === 'loading' || (shown.current.videoId === id && shown.current.plays === count)) return
    shown.current = { videoId: id, plays: count }
    clearTimeout(timer.current)
    report('idle')
    if (mode.current === 'plain') { frame.current!.src = embedUrl(id, { autoplay: '1' }); return }
    player.current!.loadVideoById(id)
    timer.current = setTimeout(() => report('blocked'), WAIT)
  })

  useEffect(() => {
    const element = document.createElement('iframe')
    element.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    element.allowFullscreen = true
    element.referrerPolicy = 'strict-origin-when-cross-origin'
    element.className = 'aspect-video w-full bg-ink'
    element.src = embedUrl(latest.current.videoId, { enablejsapi: '1', origin: window.location.origin })
    shown.current = { videoId: latest.current.videoId, plays: 0 }
    mode.current = 'loading'
    frame.current = element
    const holder = box.current!
    holder.replaceChildren(element)
    let stopped = false
    const report = (status: Status) => { clearTimeout(timer.current); if (!stopped) latest.current.onStatus(status) }
    loadYouTubeApi().then((api) => {
      if (stopped) return
      player.current = new api.Player(element, {
        events: {
          onReady: () => { if (!stopped) { mode.current = 'api'; sync.current() } },
          onStateChange: ({ data }) => {
            if (data === PlayerState.ended) report('ended')
            else if (data === PlayerState.playing || data === PlayerState.buffering || data === PlayerState.paused) report('idle')
          },
          onError: () => report('refused'),
          onAutoplayBlocked: () => report('blocked'),
        },
      })
    }, () => { if (!stopped) { mode.current = 'plain'; sync.current() } })
    return () => {
      stopped = true
      clearTimeout(timer.current)
      player.current?.destroy()
      player.current = null
      holder.replaceChildren()
    }
  }, [])
  useEffect(() => { if (frame.current) frame.current.title = title }, [title])
  useEffect(() => { sync.current() }, [videoId, plays])
  useEffect(() => { controls.current = { play: () => player.current?.playVideo() } }, [controls])
  return <div ref={box} className="aspect-video w-full bg-ink" />
}
