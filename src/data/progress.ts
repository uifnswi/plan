/** 목차의 완료 상태와 진도 규칙. 화면과 저장소가 함께 쓴다. */
import type { Material, MaterialSection } from './types'

type Sections = Pick<Material, 'sections' | 'completedByTask'>

/** 직접 완료로 표시했거나, 연결된 일정을 끝낸 항목의 ID */
export const doneIds = (m: Sections) => new Set([...m.sections.filter((s) => s.done).map((s) => s.id), ...(m.completedByTask ?? [])])

/** 새 일정에 연결할 항목. 목차 순서 그대로 남은 것만 주고, keep에 있는 항목은 완료했어도 남긴다. */
export function sectionChoices(m: Sections, showDone: boolean, keep: (string | undefined)[] = []): (MaterialSection & { finished: boolean })[] {
  const finished = doneIds(m)
  return m.sections.map((s) => ({ ...s, finished: finished.has(s.id) })).filter((s) => showDone || !s.finished || keep.includes(s.id))
}

/** 유튜브 주소의 영상 ID. 영상 주소가 아니면 undefined */
export function youtubeVideoId(href: string | undefined) {
  if (!href || !URL.canParse(href)) return undefined
  const url = new URL(href)
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  const id = host === 'youtu.be' ? url.pathname.slice(1)
    : host === 'youtube.com' ? url.searchParams.get('v') ?? url.pathname.match(/^\/(?:live|shorts|embed)\/([\w-]+)/)?.[1] : null
  return id && /^[\w-]{11}$/.test(id) ? id : undefined
}
/** 영상 ID를 저장하기 전에 등록한 강의는 주소에서 읽는다. */
export const videoIdOf = (s: Pick<MaterialSection, 'videoId' | 'url'>) => s.videoId ?? youtubeVideoId(s.url)
export const videoUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`

export type Lesson = MaterialSection & { videoId: string }
/** 앱 안에서 하나씩 재생할 수 있는 강의. 목차 순서 그대로다. */
export function lessonsOf(m: Pick<Material, 'sections' | 'content'>): Lesson[] {
  if (m.content?.type !== 'link' || !/^https?:\/\/(?:[\w-]+\.)?(?:youtube\.com|youtu\.be)\//i.test(m.content.url)) return []
  return m.sections.flatMap((s) => { const videoId = videoIdOf(s); return videoId ? { ...s, videoId } : [] })
}

type Counted = Pick<Material, 'sections' | 'content' | 'unit' | 'completed' | 'total' | 'completedByTask'>
/** 강의 하나가 분량 하나인 재생목록. 진도를 따로 적지 않고 완료 표시로 센다. */
export const countsLessons = (m: Pick<Material, 'sections' | 'content' | 'unit'>) => m.unit === '강' && lessonsOf(m).length > 0

/** 화면에 보여 줄 진도. 완료 표시보다 많이 적어 둔 예전 진도는 줄이지 않는다. */
export function progressOf(m: Counted) {
  if (!countsLessons(m)) return { completed: m.completed, total: m.total }
  const completed = Math.max(m.completed, doneIds(m).size)
  return { completed, total: Math.max(m.sections.length, completed) }
}
/** 완료 표시로 옮기지 않은 예전 진도. 없으면 0 */
export const unmarkedProgress = (m: Counted) => (countsLessons(m) && m.completed > doneIds(m).size ? Math.min(m.completed, m.sections.length) : 0)

/** 목차의 완료 표시를 바꾼 다음 저장할 값 */
export function markSections(m: Counted, ids: string[], done: boolean) {
  const before = m.sections.filter((s) => s.done).length
  const sections = m.sections.map((s) => {
    const videoId = videoIdOf(s)
    return { ...s, ...(videoId ? { videoId } : {}), done: ids.includes(s.id) ? done : s.done }
  })
  if (!countsLessons(m)) return { sections }
  const after = sections.filter((s) => s.done).length
  return { sections, total: Math.max(m.total, sections.length), completed: m.completed > before ? Math.max(m.completed, after) : after }
}

/** 다음에 볼 강의. 뒤에 남은 것이 없으면 건너뛴 앞 강의로 간다. 모두 봤으면 undefined */
export function nextLesson(lessons: Lesson[], finished: Set<string>, afterId?: string) {
  const at = lessons.findIndex((l) => l.id === afterId)
  return [...lessons.slice(at + 1), ...lessons.slice(0, Math.max(at, 0))].find((l) => !finished.has(l.id))
}
