import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, StrictMode, Suspense, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, Outlet, RouterProvider } from 'react-router'
import { AccountGate } from './app/AccountGate'
import { ErrorView } from './app/ErrorView'
import { Loading } from './app/Loading'
import { loadToday } from './app/loadToday'
import { routes, SOLVED_CALLBACK } from './app/routes'
import { Shell } from './app/Shell'
import { Toaster } from './components/Toaster'
import { TimerProvider } from './features/timer/TimerProvider'
import { trackInputMode } from './lib/inputMode'
import { AuthPage } from './pages/AuthPage'
import './styles/index.css'

/** 보호 화면은 인증 확인 후 필요한 경로만 받는다. */
const page = (load: () => Promise<ComponentType>) => lazy(async () => ({ default: await load() }))
const FocusPage = page(() => import('./pages/FocusPage').then((m) => m.FocusPage))
const GoalsPage = page(() => import('./pages/GoalsPage').then((m) => m.GoalsPage))
const LibraryPage = page(() => import('./pages/LibraryPage').then((m) => m.LibraryPage))
const ManagerPage = page(() => import('./pages/ManagerPage').then((m) => m.ManagerPage))
const ProjectsPage = page(() => import('./pages/ProjectsPage').then((m) => m.ProjectsPage))
const SettingsPage = page(() => import('./pages/SettingsPage').then((m) => m.SettingsPage))
const TodayPage = page(() => loadToday().then((m) => m.TodayPage))
const ReaderPage = page(() => import('./pages/ReaderPage').then((m) => m.ReaderPage))
const CalendarPage = page(() => import('./pages/CalendarPage').then((m) => m.CalendarPage))
const PrivacyPage = page(() => import('./pages/PrivacyPage').then((m) => m.PrivacyPage))
const SolvedCallbackPage = page(() => import('./pages/SolvedCallbackPage').then((m) => m.SolvedCallbackPage))
const ReportPage = page(() => import('./pages/ReportPage').then((m) => m.ReportPage))

const router = createBrowserRouter([
  {
    errorElement: <ErrorView />,
    hydrateFallbackElement: <Loading />,
    children: [
      { path: routes.login.path, element: <AuthPage /> },
      // 로그인하지 않아도 읽을 수 있다.
      { path: routes.privacy.path, element: <Suspense fallback={<Loading />}><PrivacyPage /></Suspense> },
      // 예전 회원가입 주소
      { path: '/signup', element: <Navigate to={routes.login.path} replace /> },
      {
        element: <Suspense fallback={<Loading />}><AccountGate><TimerProvider><Outlet /></TimerProvider></AccountGate></Suspense>,
        children: [
          { path: routes.focus.path, element: <FocusPage /> },
          { path: SOLVED_CALLBACK, element: <SolvedCallbackPage /> },
          { path: routes.reader.path, element: <ReaderPage /> },
          {
            element: <Shell />,
            children: [
              { path: routes.today.path, element: <TodayPage /> },
              { path: routes.calendar.path, element: <CalendarPage /> },
              { path: routes.goals.path, element: <GoalsPage /> },
              { path: routes.library.path, element: <LibraryPage /> },
              { path: routes.report.path, element: <ReportPage /> },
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

trackInputMode()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
)
