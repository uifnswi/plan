import { routes } from '@/app/routes'
import { ButtonLink } from '@/components/Button'

/** 연결 여부는 AI 매니저 화면에서 알린다. 오늘 화면을 열 때마다 서버에 묻지 않는다. */
export const ManagerEntry = () => (
  <section aria-labelledby="manager" className="flex flex-wrap items-center justify-between gap-6 border-t border-ink pt-8">
    <div className="min-w-0 flex-1 basis-72">
      <h2 id="manager" className="text-heading font-semibold">계획이 틀어졌다면 말로 고쳐요</h2>
      <p className="mt-2 text-pretty text-muted">“내일은 1시간만 할 수 있어”처럼 적으면 AI 매니저가 바꿀 일정을 먼저 보여 줘요. 승인하기 전에는 일정이 바뀌지 않아요.</p>
    </div>
    <ButtonLink to={routes.manager.path} variant="outline">AI 매니저 열기</ButtonLink>
  </section>
)
