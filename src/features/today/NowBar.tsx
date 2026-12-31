import { Maximize2, Pause, Play } from 'lucide-react'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import type { Subject } from '@/data/types'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { clock } from '@/lib/date'

export function NowBar({ subjectOf }: { subjectOf: (id: string) => Subject }) {
  const { task, startedAt, start, pause } = useTimer()
  const seconds = useStudiedSeconds(task)
  const running = startedAt !== null
  if (!task || (task.done && !running)) return null
  return (
    <section aria-label="공부 타이머" className="flex flex-wrap items-center justify-between gap-3 rounded-[1.75rem] bg-ink py-5 pr-4 pl-6 text-paper">
      <div className="min-w-0">
        <p className="text-caption text-paper/75">{running ? '공부하는 중' : '멈춰 있음'}, {subjectOf(task.subjectId).name}</p>
        <p className="text-[2.375rem] leading-none sm:text-[2.75rem] font-semibold tracking-tight" role="timer">{clock(seconds)}</p>
      </div>
      <div className="flex items-center gap-1">
        <ButtonLink to={routes.focus.path} variant="quiet" size="icon" aria-label="집중 모드 열기" className="hover:bg-paper/15 max-sm:hidden"><Maximize2 size={19} /></ButtonLink>
        <Button onClick={() => (running ? pause() : start())} className="bg-paper !text-ink hover:bg-white">
          {running ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          {running ? '일시정지' : seconds ? '이어서 하기' : '시작'}
        </Button>
      </div>
    </section>
  )
}
