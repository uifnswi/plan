import { ArrowLeft, ExternalLink, Pause, Play } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { useMaterialFile, useMaterials, useSubjects, useTodayTasks, useUpdateMaterial } from '@/data/hooks'
import type { Material, StudyTask } from '@/data/types'
import { viewableOf } from '@/features/library/content'
import { Contents, ProgressForm } from '@/features/library/MaterialProgress'
import { PdfView } from '@/features/library/PdfView'
import { useStudiedSeconds, useTimer } from '@/features/timer/TimerProvider'
import { clock } from '@/lib/date'
import { notify } from '@/lib/notify'

/** 자료를 보면서 타이머와 진도를 함께 다룬다. */
export function ReaderPage() {
  const { materialId } = useParams()
  const material = useMaterials().find((m) => m.id === materialId)
  const { byId } = useSubjects()
  const tasks = useTodayTasks().filter((t) => t.materialId === materialId && !t.done)
  const { task: active } = useTimer()
  if (!material) {
    return (
      <main className="grid min-h-dvh place-content-center justify-items-start gap-4 px-5">
        <h1 className="text-title font-semibold">자료를 찾을 수 없어요</h1>
        <p className="text-muted">삭제했거나 다른 프로젝트에 있는 자료예요.</p>
        <ButtonLink to={routes.library.path}>책장으로 가기</ButtonLink>
      </main>
    )
  }
  const task = tasks.find((t) => t.id === active?.id) ?? tasks[0]
  return (
    <div className="mx-auto max-w-[1440px] px-5 pb-16 md:px-10">
      <header className="flex min-h-16 items-center justify-between gap-3 py-2 md:min-h-20">
        <div className="flex min-w-0 items-center gap-2">
          <ButtonLink to={routes.library.path} state={{ selectedId: material.id }} variant="quiet" size="icon" aria-label="책장으로 돌아가기" className="-ml-2.5"><ArrowLeft size={22} /></ButtonLink>
          <h1 className="truncate text-item font-semibold">{material.title}</h1>
        </div>
        {task && <ReaderTimer task={task} />}
      </header>
      <main className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0"><Viewer key={material.id} material={material} /></div>
        <aside aria-label="진도와 목차" className="space-y-10 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto lg:px-1">
          <ProgressForm material={material} />
          <Contents material={material} subject={byId(material.subjectId)} />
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

function Viewer({ material: m }: { material: Material }) {
  const view = viewableOf(m.content)
  if (view?.kind === 'pdf' || view?.kind === 'image') return <FileViewer material={m} pdf={view.kind === 'pdf'} />
  if (view?.kind === 'youtube') {
    return (
      <>
        <iframe src={view.embedUrl} title={m.title} allow="picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full bg-ink" />
        <p className="mt-4 text-muted">영상이 나오지 않으면 올린 사람이 다른 곳에서의 재생을 막은 영상이에요. <a href={view.url} target="_blank" rel="noreferrer" className="font-medium whitespace-nowrap text-ink underline underline-offset-4">유튜브에서 보기</a></p>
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

function FileViewer({ material: m, pdf }: { material: Material; pdf: boolean }) {
  const file = useMaterialFile(m.id)
  const update = useUpdateMaterial()
  const pages = m.unit === '쪽'
  if (!pdf) return <ImageView file={file} title={m.title} />
  return (
    <PdfView
      file={file} title={m.title} startPage={pages ? m.completed + 1 : 1} savedPage={m.completed}
      onSavePage={pages ? (page) => {
        if (page > m.total) notify(`전체 분량이 ${m.total}쪽으로 적혀 있어요. 자료 수정에서 바꿔 주세요.`)
        else update.mutate({ id: m.id, patch: { completed: page } }, { onSuccess: () => notify('진도를 저장했어요') })
      } : undefined}
    />
  )
}

function ImageView({ file, title }: { file: Blob; title: string }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return url ? <img src={url} alt={title} className="max-w-full" /> : null
}
