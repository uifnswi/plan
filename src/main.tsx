import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, Suspense, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router'
import { AccountGate } from './app/AccountGate'
import { ErrorView } from './app/ErrorView'
import { routes } from './app/routes'
import { Shell } from './app/Shell'
import { Toaster } from './components/Toaster'
import { TimerProvider } from './features/timer/TimerProvider'
import { AuthPage } from './pages/AuthPage'
import { FocusPage } from './pages/FocusPage'
import { GoalsPage } from './pages/GoalsPage'
import { LibraryPage } from './pages/LibraryPage'
import { ManagerPage } from './pages/ManagerPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { SettingsPage } from './pages/SettingsPage'
import { TodayPage } from './pages/TodayPage'
import './styles/index.css'

/** 캘린더, 차트, PDF 라이브러리는 커서 그 화면을 열 때 받는다. */
const lazy = (load: () => Promise<ComponentType>) => async () => ({ Component: await load() })

const router = createBrowserRouter([
  {
    errorElement: <ErrorView />,
    hydrateFallbackElement: <p className="p-10 text-muted">불러오는 중이에요</p>,
    children: [
      { path: routes.login.path, element: <AuthPage /> },
      // 예전 회원가입 주소
      { path: '/signup', element: <Navigate to={routes.login.path} replace /> },
      {
        element: <Suspense fallback={<p className="p-10 text-muted">불러오는 중이에요</p>}><AccountGate><TimerProvider><Outlet /></TimerProvider></AccountGate></Suspense>,
        children: [
          { path: routes.focus.path, element: <FocusPage /> },
          { path: routes.reader.path, lazy: lazy(() => import('./pages/ReaderPage').then((m) => m.ReaderPage)) },
          {
            element: <Shell />,
            children: [
              { path: routes.today.path, element: <TodayPage /> },
              { path: routes.calendar.path, lazy: lazy(() => import('./pages/CalendarPage').then((m) => m.CalendarPage)) },
              { path: routes.goals.path, element: <GoalsPage /> },
              { path: routes.library.path, element: <LibraryPage /> },
              { path: routes.report.path, lazy: lazy(() => import('./pages/ReportPage').then((m) => m.ReportPage)) },
              { path: routes.projects.path, element: <ProjectsPage /> },
              { path: routes.manager.path, element: <ManagerPage /> },
              { path: routes.settings.path, element: <SettingsPage /> },
            ],
          },
        ],
      },
    ],
  },
])

const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000, retry: 1 }, mutations: { networkMode: 'always' } } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
)
