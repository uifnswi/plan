import { useState } from 'react'
import { useSetSectionsDone } from '@/data/hooks'
import { videoItem, type Places } from '@/data/places'
import { doneIds, lessonsOf, nextLesson } from '@/data/progress'
import type { Material } from '@/data/types'

/** 재생목록에서 지금 볼 강의와 완료 표시를 함께 다룬다. 보다 만 강의가 있으면 그 강의부터, 없으면 첫 미완료 강의부터 연다. 영상이 연결된 강의가 없으면 null */
export function useLessons(m: Material, places: Places, startId?: string) {
  const mark = useSetSectionsDone()
  const lessons = lessonsOf(m)
  const finished = doneIds(m)
  const [picked, setPicked] = useState(() => ({
    id: (lessons.find((l) => l.id === startId) ?? lessons.find((l) => videoItem(l.videoId) === places.latest() && !finished.has(l.id)) ?? nextLesson(lessons, finished) ?? lessons[0])?.id,
    /** 재생을 요청한 횟수. 0이면 불러오기만 한다. */
    plays: startId ? 1 : 0,
  }))
  const current = lessons.find((l) => l.id === picked.id) ?? lessons[0]
  if (!current) return null

  const select = (id: string) => setPicked((now) => ({ id, plays: now.plays + 1 }))
  const toggle = (id: string) => {
    const done = !finished.has(id)
    mark.mutate({ id: m.id, sectionIds: [id], done })
    if (!done || id !== current.id) return
    const next = nextLesson(lessons, new Set([...finished, id]), id)
    if (next) select(next.id)
  }
  return {
    lessons, finished, current, plays: picked.plays, select, toggle,
    next: nextLesson(lessons, finished, current.id),
    allDone: m.sections.every((s) => finished.has(s.id)),
  }
}
export type Lessons = NonNullable<ReturnType<typeof useLessons>>
