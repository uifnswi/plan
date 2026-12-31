import { routes } from '@/app/routes'
import { ButtonLink } from '@/components/Button'
import { useAiConnection } from '@/data/hooks'

/** 연결 상태에 따라 다음에 할 수 있는 일로만 안내한다. */
export function ManagerEntry() {
  const { status } = useAiConnection()
  return (
    <section aria-labelledby="manager" className="grid gap-6 border-t border-ink pt-8 md:grid-cols-2 md:gap-10">
      <div>
        <h2 id="manager" className="text-heading font-semibold">계획이 틀어졌다면 말로 고쳐요</h2>
        <p className="mt-2 text-pretty text-muted">“내일은 3시간만 할 수 있어”처럼 적으면 AI 매니저가 수정안을 보여 줘요. 승인하기 전에는 일정이 바뀌지 않아요.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-4 self-center">
        <p>{status === 'connected' ? 'ChatGPT가 연결돼 있어요.' : status === 'unavailable' ? 'ChatGPT 연결은 아직 준비 중이에요.' : 'ChatGPT를 연결하면 쓸 수 있어요.'}</p>
        <ButtonLink to={status === 'disconnected' ? routes.settings.path : routes.manager.path} variant="outline">{status === 'connected' ? '계획 고치기' : status === 'unavailable' ? '예시로 살펴보기' : '연결하기'}</ButtonLink>
      </div>
    </section>
  )
}
