import { isRouteErrorResponse, useRouteError } from 'react-router'
import { Button } from '@/components/Button'

export function ErrorView() {
  const error = useRouteError()
  const missing = isRouteErrorResponse(error) && error.status === 404
  return (
    <main className="grid min-h-dvh place-content-center justify-items-start gap-4 px-5">
      <h1 className="text-title font-semibold">{missing ? '없는 주소예요' : '화면을 불러오지 못했어요'}</h1>
      <p className="text-muted">{missing ? '주소를 확인하거나 오늘 화면에서 다시 시작해 주세요.' : '인터넷 연결을 확인하고 다시 시도해 주세요.'}</p>
      <Button onClick={() => (missing ? location.assign('/') : location.reload())}>{missing ? '오늘 화면으로' : '다시 시도'}</Button>
    </main>
  )
}
