import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, Navigate } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { ShapeGlyph } from '@/components/SubjectShape'
import { authRepository, isMock } from '@/data'
import { landedProblem, type SignInProblem } from '@/data/authRedirect'
import { NotConnectedError } from '@/data/repository'
import type { ColorToken, ShapeKind } from '@/data/types'
import { pile } from '@/lib/shapes'

const pieces: [ShapeKind, ColorToken, fill: number][] = [
  ['blossom', 'apricot', 1], ['scallop', 'sky', 1], ['hexagon', 'lilac', 1], ['clover', 'lime', 0.6], ['pebble', 'pink', 0.35], ['scallop', 'butter', 0], ['clover', 'apricot', 0],
]
const places = pile([90, 70, 50, 70, 55, 40, 45], 400, 400)

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6C44.4 38 47 31.8 47 24.6z" />
    <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.2z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z" />
  </svg>
)

const problems: Record<SignInProblem, string> = {
  'not-allowed': '이 Google 계정으로는 들어올 수 없어요. 개인용 서비스라 등록된 계정만 쓸 수 있어요. 다른 계정을 골라 주세요.',
  cancelled: 'Google 로그인을 마치지 않았어요. 다시 시도해 주세요.',
  failed: '로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  server: '로그인 서버가 아직 없어요.',
}

export function AuthPage() {
  const [problem, setProblem] = useState(landedProblem)
  const [busy, setBusy] = useState(false)
  const account = useQuery({ queryKey: ['account'], queryFn: () => authRepository.getAccount(), enabled: !isMock, retry: false }).data
  if (account) return <Navigate to={routes.today.path} replace />

  async function signIn() {
    setBusy(true)
    try {
      // 막힌 계정으로 다시 들어가지 않게 계정을 고르는 화면부터 연다.
      await authRepository.signInWithGoogle({ chooseAccount: problem === 'not-allowed' })
      setProblem(null)
    } catch (error) {
      setProblem(error instanceof NotConnectedError ? 'server' : 'failed')
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh max-w-[1440px] gap-10 px-5 py-8 max-lg:content-start md:px-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-20">
      <div className="flex flex-col justify-between gap-6 lg:py-6">
        <h1 className="text-[clamp(2.5rem,6vw,5.75rem)] leading-[1.08] font-semibold tracking-tight">공부한 만큼<br />하루가 채워져요</h1>
        <div className="border-b-2 border-ink max-lg:hidden">
          <svg viewBox="0 0 400 400" className="mx-auto block w-full max-w-[34rem] overflow-visible" aria-hidden="true">
            {pieces.map(([shape, color, fill], i) => {
              const c = places[i]!
              return <g key={i} className="piece-drop" style={{ animationDelay: `${i * 80}ms` }}><g transform={`translate(${c.x} ${c.y}) rotate(${[-8, 6, 10, -12, 5, -6, 12][i]}) scale(${c.r / 100})`}><ShapeGlyph shape={shape} color={color} fill={fill} done={fill === 1} stroke={2} /></g></g>
            })}
          </svg>
        </div>
      </div>
      <div className="flex w-full max-w-md flex-col justify-center lg:justify-self-end">
        <h2 className="text-heading font-semibold">로그인</h2>
        <p className="mt-2 text-muted">Google 계정으로 이어서 공부해요.</p>
        <Button variant="outline" size="lg" className="mt-6 w-full" disabled={busy} onClick={() => void signIn()}><GoogleMark />Google로 로그인</Button>
        <div role="alert">
          {problem && <p className={`mt-4 ${problem === 'server' ? 'rounded-xl bg-butter px-4 py-3' : 'text-danger'}`}>{problems[problem]}</p>}
        </div>
        {isMock && <ButtonLink to={routes.today.path} variant="quiet" className="mt-6 -ml-5 self-start underline underline-offset-4">로그인하지 않고 예시로 둘러보기</ButtonLink>}
        <Link to={routes.privacy.path} className="mt-8 self-start py-2 text-caption text-muted underline underline-offset-4">개인정보 처리방침</Link>
      </div>
    </main>
  )
}
