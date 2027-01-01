import { ArrowLeft, ExternalLink, Pause, Play } from 'lucide-react'
import { lazy, Suspense, useEffect } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { readerPath, routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { useMaterials, usePlaces, useSubjects, useTodayTasks, useUpdateMaterial } from '@/data/hooks'
import type { Places } from '@/data/places'
import { countsLessons, youtubeVideoId } from '@/data/progress'
import type { Material, StudyTask } from '@/data/types'
import { applyPlaylist } from '@/features/library/applyCatalog'
import { viewableOf } from '@/features/library/content'
import { Loading } from '@/app/Loading'
import { Contents, ProgressForm } from '@/features/library/MaterialProgress'
import { OldProgress } from '@/features/library/OldProgress'
import { PageFix } from '@/features/library/PageFix'
import { PlaylistLookup } from '@/features/library/PlaylistLookup'
import { useLessons } from '@/features/library/useLessons'
import { usePdfPages } from '@/features/library/usePdfPages'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { clock } from '@/lib/date'
import { notify } from '@/lib/notify'

const isReal = import.meta.env.VITE_DATA_SOURCE === 'supabase'
const FileViewer = lazy(() => import('@/features/library/FileViewer').then((m) => ({ default: m.FileViewer })))
const LessonView = lazy(() => import('@/features/library/LessonView').then((m) => ({ default: m.LessonView })))
const VideoFrame = lazy(() => import('@/features/library/VideoFrame').then((m) => ({ default: m.VideoFrame })))

/** 자료를 보면서 타이머와 진도를 함께 다룬다. */
export function ReaderPage() {
  const { materialId } = useParams()
  const material = useMaterials().find((m) => m.id === materialId)
  if (material) return <Reader key={material.id} material={material} />
  return (
    <main className="grid min-h-dvh place-content-center justify-items-start gap-4 px-5">
      <h1 className="text-title font-semibold">자료를 찾을 수 없어요</h1>
      <p className="text-muted">삭제했거나 다른 프로젝트에 있는 자료예요.</p>
      <ButtonLink to={routes.library.path}>책장으로 가기</ButtonLink>
    </main>
  )
}

/** 어디부터 열지 정해야 하므로 보던 곳을 먼저 읽는다. */
function Reader({ material }: { material: Material }) {
  const kind = viewableOf(material.content)?.kind
  const places = usePlaces(material.id, kind === 'pdf' || kind === 'youtube')
  return places ? <ReaderBody material={material} places={places} /> : <p className="p-10 text-muted">불러오는 중이에요</p>
}

function ReaderBody({ material, places }: { material: Material; places: Places }) {
  const subject = useSubjects().byId(material.subjectId)
  const tasks = useTodayTasks().filter((t) => t.materialId === material.id && !t.done)
  const { task: active, hasRunningSession } = useTimer()
  // 보기 화면이 파일을 열면서 세므로 따로 받지 않는다.
  const { pages } = usePdfPages(material, false)
  const navigate = useNavigate()
  const chosen = (useLocation().state as { sectionId?: string } | null)?.sectionId
  const lessons = useLessons(material, places, chosen)
  // 고른 강의는 한 번만 쓴다. 새로고침하면 보다 만 강의나 첫 미완료 강의부터 이어진다.
  useEffect(() => { if (chosen) void navigate(readerPath(material.id), { replace: true, state: null }) }, [chosen, material.id, navigate])
  const running = hasRunningSession ? tasks.find((t) => t.id === active?.id) : undefined
  const task = running ?? tasks.find((t) => t.sectionId && t.sectionId === lessons?.current.id) ?? tasks.find((t) => t.id === active?.id) ?? tasks[0]
  return (
    <div className="mx-auto max-w-[1440px] px-5 pb-16 md:px-10">
      <header className="flex min-h-16 items-center justify-between gap-3 py-2 md:min-h-20">
        <div className="flex min-w-0 items-center gap-2">
          <ButtonLink to={routes.library.path} state={{ selectedId: material.id }} variant="quiet" size="icon" aria-label="책장으로 돌아가기" className="-ml-2.5"><ArrowLeft size={22} /></ButtonLink>
          <h1 title={material.title} className="line-clamp-2 text-item leading-snug font-semibold">{material.title}</h1>
        </div>
        {task && <ReaderTimer task={task} />}
      </header>
      <main className={`grid gap-12 ${lessons ? 'lg:grid-cols-[minmax(0,1fr)_24rem]' : 'lg:grid-cols-[minmax(0,1fr)_20rem]'}`}>
        <div className="min-w-0">
          <PageFix material={material} pages={pages} />
          <Suspense fallback={<Loading />}>
            {lessons ? <LessonView material={material} subject={subject} lessons={lessons} places={places} /> : <Viewer material={material} places={places} />}
          </Suspense>
        </div>
        <aside aria-label="진도와 목차" className="space-y-10 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto lg:px-1">
          {countsLessons(material) ? <OldProgress material={material} /> : <ProgressForm material={material} pages={pages} />}
          <Contents material={material} subject={subject} lessons={lessons} />
        </aside>
      </main>
    </div>
  )
}

function ReaderTimer({ task }: { task: StudyTask }) {
  const timer = useTimer()
  const seconds = useStudiedSeconds(task)
  const running = timer.startedAt !== null && timer.task?.id === task.id
  return (
    <Button onClick={() => (running ? timer.pause() : timer.start(task.id))} aria-label={`${task.title} 타이머 ${running ? '일시정지' : '시작'}`}>
      {running ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
      <span className="tabular-nums">{seconds || running ? clock(seconds) : '공부 시작'}</span>
    </Button>
  )
}

/** 강의별 영상을 저장하기 전에 등록한 재생목록. 완료 표시와 진도는 그대로 두고 영상만 연결한다. */
function ConnectLessons({ material: m, url }: { material: Material; url: string }) {
  const update = useUpdateMaterial()
  return (
    <section className="mt-8 max-w-xl border-t border-ink pt-6">
      <h2 className="text-item font-semibold">강의마다 골라 보기</h2>
      <p className="mt-1 mb-4 text-muted">강의 목록을 불러오면 목차에서 골라 재생하고, 완료하면 다음 강의로 넘어가요.</p>
      <PlaylistLookup url={url} onApply={(list) => {
        const { draft } = applyPlaylist({ title: m.title, source: m.source, total: String(m.total), rows: m.sections }, list, m.completed)
        update.mutate({ id: m.id, patch: { sections: draft.rows, ...(m.unit === '강' ? { total: Number(draft.total) } : {}) } }, { onSuccess: () => notify('강의마다 영상을 연결했어요') })
      }} />
    </section>
  )
}

function Viewer({ material: m, places }: { material: Material; places: Places }) {
  const view = viewableOf(m.content)
  if (view?.kind === 'pdf' || view?.kind === 'image') return <FileViewer material={m} pdf={view.kind === 'pdf'} places={places} />
  if (view?.kind === 'youtube') {
    // 재생목록 플레이어는 어느 영상을 보는지 강의와 이을 수 없어 영상 하나짜리 자료만 이어 본다.
    const single = new URL(view.url).searchParams.has('list') ? undefined : youtubeVideoId(view.url)
    return (
      <>
        {single ? <VideoFrame key={single} videoId={single} title={m.title} places={places} /> : <iframe src={view.embedUrl} title={m.title} allow="picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full bg-ink" />}
        <p className="mt-4 text-muted">영상이 나오지 않으면 올린 사람이 다른 곳에서의 재생을 막은 영상이에요. <a href={view.url} target="_blank" rel="noreferrer" className="font-medium whitespace-nowrap text-ink underline underline-offset-4">유튜브에서 보기</a></p>
        {isReal && new URL(view.url).searchParams.has('list') && <ConnectLessons material={m} url={view.url} />}
      </>
    )
  }
  return (
    <div className="border-t border-ink pt-8">
      {view?.kind === 'site' ? (
        <>
          <p className="text-heading font-semibold break-all">{view.host}</p>
          <p className="mt-2 mb-6 text-muted">강의 사이트는 새 창에서 열려요. 타이머와 진도는 여기에서 이어서 쓸 수 있어요.</p>
          <a href={view.url} target="_blank" rel="noreferrer" className="inline-flex h-14 items-center gap-2 rounded-full bg-ink px-7 text-item font-semibold text-paper hover:bg-[#3a3a3a]"><ExternalLink size={19} />새 창에서 열기</a>
        </>
      ) : (
        <>
          <p className="text-heading font-semibold">아직 연결한 내용이 없어요</p>
          <p className="mt-2 mb-6 text-muted">책장에서 PDF나 링크를 연결해 주세요.</p>
          <ButtonLink to={routes.library.path} state={{ selectedId: m.id }}>연결하러 가기</ButtonLink>
        </>
      )}
    </div>
  )
}
