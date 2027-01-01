import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { routes } from '@/app/routes'
import { Button } from '@/components/Button'
import { repository } from '@/data'
import type { SolvedReason } from '@/data/types'
import { solvedReasons } from '@/features/coding/solvedReasons'

/** 인증 코드는 한 번만 쓸 수 있어, 화면이 다시 그려져도 한 번만 보낸다. */
let pending: { state: string; result: Promise<{ reason: SolvedReason | null }> } | undefined
const params = new URLSearchParams(window.location.search)
const [code, state, error] = ['code', 'state', 'error'].map((key) => params.get(key))

/** solved.ac의 동의 화면에서 돌아오는 곳. 연결을 마치면 코딩테스트 화면으로 간다. */
export function SolvedCallbackPage() {
  const navigate = useNavigate()
  const [problem, setProblem] = useState(() => (error === 'access_denied' ? 'solved.ac 연결을 취소했어요.' : error || !code || !state ? '연결을 마치지 못했어요. 다시 시도해 주세요.' : undefined))
  const leave = (connected: boolean) => navigate(routes.library.path, { replace: true, state: { filter: 'coding', connected } })
  useEffect(() => {
    // 인증 코드를 주소와 방문 기록에 남기지 않는다.
    window.history.replaceState(window.history.state, '', window.location.pathname)
    if (problem || !code || !state) return
    if (pending?.state !== state) pending = { state, result: repository.finishSolvedConnect(code, state) }
    let gone = false
    pending.result.then(({ reason }) => {
      if (gone) return
      if (reason) setProblem(solvedReasons[reason]); else void leave(true)
    }, () => { if (!gone) setProblem('연결을 마치지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.') })
    return () => { gone = true }
  }, [])
  return (
    <main className="mx-auto max-w-md px-5 py-16">
      <h1 className="text-heading font-semibold">solved.ac 연결</h1>
      <p role="status" className="mt-4">{problem ?? '연결을 마치고 있어요. 잠시만 기다려 주세요.'}</p>
      {problem && <Button className="mt-6" onClick={() => void leave(false)}>코딩테스트로 돌아가기</Button>}
    </main>
  )
}
