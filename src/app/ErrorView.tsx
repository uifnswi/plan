import { useEffect, useState } from 'react'
import { isRouteErrorResponse, useRouteError } from 'react-router'
import { Button } from '@/components/Button'

const RELOADED = 'planner-reloaded-at'
/**
 * 새 버전을 배포하면 열려 있던 화면이 찾는 옛 파일이 서버에서 사라진다. 한 번 새로고침하면 새 파일을 찾는다.
 * 1분 안에 다시 실패하면 인터넷 문제이므로 새로고침을 되풀이하지 않는다.
 */
function needsReload(error: unknown) {
  if (!(error instanceof Error) || !/dynamically imported module|module script|MIME type|preload CSS/i.test(error.message)) return false
  try {
    const last = Number(sessionStorage.getItem(RELOADED))
    if (Date.now() - last < 60_000) return Date.now() - last < 1000
    sessionStorage.setItem(RELOADED, String(Date.now()))
    return navigator.onLine
  } catch { return false }
}

export function ErrorView() {
  const error = useRouteError()
  const [outdated] = useState(() => needsReload(error))
  useEffect(() => { if (outdated) location.reload() }, [outdated])
  if (outdated) return <p className="p-10 text-muted">새 버전을 불러오는 중이에요</p>
  const missing = isRouteErrorResponse(error) && error.status === 404
  return (
    <main className="grid min-h-dvh place-content-center justify-items-start gap-4 px-5">
      <h1 className="text-title font-semibold">{missing ? '없는 주소예요' : '화면을 불러오지 못했어요'}</h1>
      <p className="text-muted">{missing ? '주소를 확인하거나 오늘 화면에서 다시 시작해 주세요.' : '인터넷 연결을 확인하고 다시 시도해 주세요.'}</p>
      <Button onClick={() => (missing ? location.assign('/') : location.reload())}>{missing ? '오늘 화면으로' : '다시 시도'}</Button>
    </main>
  )
}
