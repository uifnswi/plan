import { BookOpen, CalendarDays, Menu, Settings, Sun, Timer, X } from 'lucide-react'
import { Suspense, useEffect, useRef } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { Button } from '@/components/Button'
import { useActiveProject, useArchiveProject } from '@/data/hooks'
import { routes } from './routes'
import { Loading } from './Loading'

const mainNav = [routes.today, routes.calendar, routes.goals, routes.library, routes.report, routes.manager]
const tabs = [
  { ...routes.today, icon: Sun },
  { ...routes.calendar, icon: CalendarDays },
  { ...routes.focus, icon: Timer },
  { ...routes.library, icon: BookOpen },
]
const more = [routes.goals, routes.report, routes.manager, routes.projects, routes.settings]

export function Shell() {
  const project = useActiveProject()
  const archive = useArchiveProject()
  const menu = useRef<HTMLDialogElement>(null)
  const { pathname } = useLocation()

  useEffect(() => {
    menu.current?.close()
    window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="mx-auto max-w-[1440px] px-5 pb-28 md:px-10 md:pb-16">
      <a href="#main" className="fixed top-2 left-2 z-50 -translate-y-20 rounded-full bg-ink px-5 py-3 text-paper focus:translate-y-0">본문으로 건너뛰기</a>
      <header className="flex h-16 items-center justify-between gap-6 md:h-20">
        <Link to={routes.projects.path} title={project.name} className="min-w-0 truncate font-semibold underline-offset-4 hover:underline">{project.name}</Link>
        <nav aria-label="주요 화면" className="hidden shrink-0 items-center gap-5 whitespace-nowrap md:flex lg:gap-7">
          {mainNav.map((r) => (
            <NavLink
              key={r.path}
              to={r.path}
              end
              className="border-b-2 border-transparent py-2 text-muted transition-colors hover:text-ink aria-[current=page]:border-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink"
            >
              {r.label}
            </NavLink>
          ))}
          <Link to={routes.settings.path} aria-label="설정" className="grid size-11 place-items-center rounded-full hover:bg-ink/8"><Settings size={20} strokeWidth={1.75} /></Link>
        </nav>
      </header>

      {project.status === 'completed' && pathname !== routes.projects.path && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-y border-ink py-3">
          <p className="min-w-0 flex-1 basis-60">보관한 프로젝트를 보고 있어요. 새 일정을 넣을 수 없고 알림도 오지 않아요.</p>
          <Button variant="outline" disabled={archive.isPending} onClick={() => archive.mutate({ id: project.id, archived: false })}>다시 활성화</Button>
        </div>
      )}

      <main id="main"><Suspense fallback={<Loading />}><Outlet /></Suspense></main>

      <nav aria-label="주요 화면" className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-ink bg-paper pb-[env(safe-area-inset-bottom)] md:hidden">
        {tabs.map(({ path, label, icon: Icon }) => (
          <NavLink key={path} to={path} end className="flex h-16 flex-col items-center justify-center gap-1 text-caption text-muted aria-[current=page]:font-bold aria-[current=page]:text-ink">
            <Icon size={21} strokeWidth={1.75} />{label}
          </NavLink>
        ))}
        <button type="button" onClick={() => menu.current?.showModal()} className="flex h-16 flex-col items-center justify-center gap-1 text-caption text-muted">
          <Menu size={21} strokeWidth={1.75} />전체
        </button>
      </nav>

      <dialog ref={menu} aria-label="전체 화면" className="m-0 mt-auto w-full max-w-none rounded-t-3xl bg-paper p-6 pb-10 text-ink backdrop:bg-ink/40">
        <div className="flex justify-end"><Button variant="quiet" size="icon" aria-label="닫기" onClick={() => menu.current?.close()}><X size={22} /></Button></div>
        {more.map((r) => (
          <Link key={r.path} to={r.path} className="block border-b border-line py-4 text-heading font-semibold tracking-tight">{r.label}</Link>
        ))}
      </dialog>
    </div>
  )
}
