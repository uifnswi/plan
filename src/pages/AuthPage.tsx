import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { Field, TextInput } from '@/components/Field'
import { ShapeGlyph } from '@/components/SubjectShape'
import { authRepository, isMock } from '@/data'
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

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [confirmation, setConfirmation] = useState(false)
  const [problem, setProblem] = useState<'server' | 'failed' | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (action: () => Promise<void>, move = true) => {
    setBusy(true)
    setProblem(null)
    setConfirmation(false)
    try {
      await action()
      if (move) {
        queryClient.clear()
        if (signup && !(await authRepository.getAccount())) setConfirmation(true)
        else navigate(routes.today.path)
      }
    } catch (e) {
      setProblem(e instanceof NotConnectedError ? 'server' : 'failed')
    }
    setBusy(false)
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const [name, email, password] = ['name', 'email', 'password'].map((k) => String(f.get(k) ?? '')) as [string, string, string]
    void run(() => (signup ? authRepository.signUp({ name, email, password }) : authRepository.signInWithEmail(email, password)))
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
        <h2 className="text-heading font-semibold">{signup ? '회원가입' : '로그인'}</h2>
        <Button variant="outline" size="lg" className="mt-6" disabled={busy} onClick={() => run(() => authRepository.signInWithGoogle(), false)}><GoogleMark />Google로 {signup ? '가입하기' : '로그인'}</Button>
        <p className="my-6 flex items-center gap-4 text-caption text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">또는 이메일로</p>
        <form onSubmit={submit} className="space-y-4">
          {signup && <Field label="이름"><TextInput name="name" required autoComplete="name" /></Field>}
          <Field label="이메일"><TextInput type="email" name="email" required autoComplete="email" /></Field>
          <Field label="비밀번호" hint={signup ? '8자 이상으로 정해 주세요.' : undefined}><TextInput type="password" name="password" required minLength={signup ? 8 : undefined} autoComplete={signup ? 'new-password' : 'current-password'} /></Field>
          <Button type="submit" size="lg" className="w-full" disabled={busy}>{signup ? '가입하기' : '로그인'}</Button>
        </form>
        <div role="alert">
          {confirmation && <p className="mt-4 text-muted">가입 확인 이메일을 보냈어요. 이메일의 링크를 열어 가입을 완료해 주세요.</p>}
          {problem === 'server' && <p className="mt-4 rounded-xl bg-butter px-4 py-3">로그인 서버가 아직 없어요. 입력한 내용은 어디에도 보내거나 저장하지 않았어요.</p>}
          {problem === 'failed' && <p className="mt-4 text-danger">{signup ? '가입하지 못했어요. 입력한 내용을 확인해 주세요.' : '로그인하지 못했어요. 이메일과 비밀번호를 확인해 주세요.'}</p>}
        </div>
        <p className="mt-6">{signup ? '이미 계정이 있나요?' : '계정이 없나요?'} <Link to={signup ? routes.login.path : routes.signup.path} className="font-semibold underline underline-offset-4">{signup ? '로그인' : '회원가입'}</Link></p>
        <p className="mt-2 text-caption text-muted">ChatGPT 연결은 로그인과 별개이고, 로그인한 뒤 설정에서 할 수 있어요.</p>
        {isMock && <ButtonLink to={routes.today.path} variant="quiet" className="mt-6 -ml-5 self-start underline underline-offset-4">로그인하지 않고 예시로 둘러보기</ButtonLink>}
      </div>
    </main>
  )
}
