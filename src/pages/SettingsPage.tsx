import { X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { routes } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { DatePicker } from '@/components/DatePicker'
import { Switch } from '@/components/Switch'
import { isMock } from '@/data'
import { useAccount, useActiveProject, useAiConnection, useSettings, useToday, useUpdateSettings } from '@/data/hooks'
import { useTimer } from '@/features/timer/TimerProvider'
import { offlineEnabled, readCompletions, setOfflineEnabled, writeOfflineQueries } from '@/data/offline'
import { DataExport } from '@/features/settings/DataExport'
import { DeviceFiles } from '@/features/library/DeviceFiles'
import { SignOutButton } from '@/features/library/SignOutButton'
import { StorageStatus } from '@/features/library/StorageStatus'
import { AvailabilityForm } from '@/features/manager/AvailabilityForm'
import { PushControls } from '@/features/notifications/PushControls'
import type { Settings } from '@/data/types'
import { dateParts, shortDate, weekdayName } from '@/lib/date'
import { notify } from '@/lib/notify'

const alerts: { key: keyof Settings['notifications']; label: string; detail: string }[] = [
  { key: 'exam', label: '시험', detail: '시험 7일 전, 3일 전, 하루 전에 알려요' },
  { key: 'schedule', label: '학습 일정', detail: '공부를 시작할 시간에 알려요' },
  { key: 'missed', label: '끝내지 못한 일정', detail: '하루가 끝날 때 남은 공부를 알려요' },
  { key: 'replan', label: '자동 재조정', detail: '밀린 공부 때문에 일정을 바꿔야 할 때 알려요' },
]
const weekOrder = [1, 2, 3, 4, 5, 6, 0]

const Section = ({ id, title, detail, children }: { id: string; title: string; detail: string; children: ReactNode }) => (
  <section aria-labelledby={id} className="grid gap-x-14 gap-y-5 border-t border-ink py-9 lg:grid-cols-[17rem_minmax(0,1fr)]">
    <div><h2 id={id} className="text-heading font-semibold">{title}</h2><p className="mt-2 text-muted">{detail}</p></div>
    <div className="min-w-0">{children}</div>
  </section>
)

export function SettingsPage() {
  const settings = useSettings()
  const account = useAccount()
  const ai = useAiConnection()
  const today = useToday()
  const project = useActiveProject()
  const timer = useTimer()
  const queryClient = useQueryClient()
  const [offline, setOffline] = useState(() => Boolean(account?.id && offlineEnabled(account.id)))
  const { mutate: save } = useUpdateSettings()
  const [restDate, setRestDate] = useState('')
  const rest = settings.restWeekdays
  const aiText = {
    unavailable: ['연결 안 됨', '연결 기능을 준비하고 있어요. 준비되면 여기에서 연결할 수 있어요.'],
    disconnected: ['연결 안 됨', '연결하면 AI 매니저로 계획을 만들고 고칠 수 있어요.'],
    connected: ['연결됨', 'AI 매니저를 쓸 수 있어요.'],
  }[ai.status]

  return (
    <div className="pt-2 md:pt-6">
      <h1 className="mb-10 text-title font-semibold">설정</h1>

      {import.meta.env.VITE_DATA_SOURCE === 'supabase' && (
        <Section id="availability" title="요일별 공부 가능 시간" detail={`${project.name}의 계획 가져오기와 자동 재조정에 적용돼요.`}>
          <AvailabilityForm key={project.id} project={project} />
        </Section>
      )}
      <Section id="weekly" title="매주 쉬는 요일" detail="고른 요일은 캘린더에 쉬는 날로 표시돼요.">
        <div role="group" aria-label="매주 쉬는 요일" className="grid max-w-md grid-cols-7 gap-1.5">
          {weekOrder.map((day) => {
            const on = rest.includes(day)
            return (
              <button
                key={day} type="button" aria-pressed={on} aria-label={`${weekdayName(day)}요일 쉬기`} disabled={!on && rest.length === 6}
                onClick={() => save({ restWeekdays: on ? rest.filter((d) => d !== day) : [...rest, day] })}
                className="grid aspect-square place-items-center rounded-full border border-ink/35 text-item font-medium transition-colors hover:border-ink disabled:opacity-40 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
              >{weekdayName(day)}</button>
            )
          })}
        </div>
        <p className="mt-4 text-caption text-muted">{rest.length === 6 ? '공부하는 요일이 하루는 있어야 해요.' : '이미 잡힌 일정은 옮겨지지 않아요. 캘린더에서 직접 옮겨 주세요.'}</p>
      </Section>

      <Section id="rest" title="따로 쉬는 날짜" detail="여행이나 약속처럼 요일과 상관없이 쉬는 날이에요.">
        <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); save({ restDates: [...new Set([...settings.restDates, restDate])].sort() }); setRestDate('') }}>
          <DatePicker key={settings.restDates.length} label="쉬는 날짜" required period={project} min={today} value={restDate} onChange={setRestDate} />
          <Button type="submit" className="!h-12">추가</Button>
        </form>
        <ul className="mt-4 flex flex-wrap gap-2">
          {settings.restDates.map((d) => (
            <li key={d} className="flex items-center rounded-full border border-ink pl-4">{shortDate(d)} {dateParts(d).weekday}
              <Button variant="quiet" size="icon" aria-label={`${shortDate(d)} 쉬는 날 삭제`} onClick={() => save({ restDates: settings.restDates.filter((x) => x !== d) })}><X size={16} /></Button>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="alerts" title="알림" detail={account?.id ? '받을 알림을 골라 주세요. 이 기기의 푸시 설정에서 발송을 켤 수 있어요.' : '예시 모드에서는 선택만 표시돼요.'}>
        <ul>
          {alerts.map((a) => (
            <li key={a.key} className="flex items-center justify-between gap-5 border-b border-line py-3.5">
              <div><p className="font-medium">{a.label}</p><p className="text-caption text-muted">{a.detail}</p></div>
              <Switch label={`${a.label} 알림`} checked={settings.notifications[a.key]} onChange={(on) => save({ notifications: { ...settings.notifications, [a.key]: on } })} />
            </li>
          ))}
        </ul>
      </Section>
      {account?.id && <Section id="push" title="이 기기의 푸시" detail="브라우저 권한을 허용하면 앱을 닫은 동안에도 알림을 받아요.">
        <PushControls />
      </Section>}

      {import.meta.env.VITE_DATA_SOURCE === 'supabase' && account?.id && (
        <Section id="storage" title="자료 파일" detail="서버 용량은 이 서비스를 쓰는 모든 계정이 함께 써요.">
          <StorageStatus />
          <DeviceFiles accountId={account.id} />
        </Section>
      )}

      <Section id="backup" title="백업 및 내보내기" detail="모든 프로젝트의 학습 데이터를 파일로 보관해요. 내보낸 파일로 되돌리는 기능은 아직 없어요.">
        <DataExport />
      </Section>

      <Section id="ai" title="ChatGPT 연결" detail="공식 연동 권한이 필요해요. AI 매니저에서 프롬프트를 복사해 계획을 가져올 수 있어요.">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div><p className="text-item font-semibold">{aiText[0]}</p><p className="text-muted">{aiText[1]}</p></div>
          {ai.status !== 'connected' && <Button variant="outline" disabled>{ai.status === 'unavailable' ? '준비 중' : '연결하기'}</Button>}
        </div>
      </Section>

      <Section id="account" title="계정" detail="이 서비스에 로그인하는 계정이에요.">
        {account ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div><p className="text-item font-semibold">{account.name}</p><p className="text-muted">{account.email}</p></div>
            <div className="flex flex-wrap gap-2">
              {timer.hasRunningSession && <Button variant="outline" onClick={timer.pause}>공부 타이머 정지</Button>}
              <SignOutButton accountId={account.id} />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p>{isMock ? '로그인하지 않고 예시 데이터로 둘러보고 있어요.' : '로그인하지 않았어요.'}</p>
            <ButtonLink to={routes.login.path} variant="outline">로그인 화면으로</ButtonLink>
          </div>
        )}
      </Section>
      <Section id="privacy" title="개인정보" detail="모으는 정보와 쓰는 곳, 지우는 방법을 적어 두었어요.">
        <ButtonLink to={routes.privacy.path} variant="outline">개인정보 처리방침 보기</ButtonLink>
      </Section>
      {account?.id && (
        <Section id="offline" title="오프라인으로 보기" detail="이 기기에 열어 본 화면의 학습 정보를 저장해요. 오프라인에서 완료한 일정은 접속이 돌아오면 동기화돼요.">
          <Switch label="이 기기에 오프라인 학습 정보 저장" checked={offline} onChange={(on) => {
            if (!account.id) return
            if (!on && readCompletions(account.id).length) {
              notify('완료 기록을 동기화한 뒤 오프라인 저장을 끌 수 있어요.')
              return
            }
            try {
              setOfflineEnabled(account.id, on)
              setOffline(on)
              if (on) writeOfflineQueries(account.id, queryClient)
            } catch { notify('이 브라우저에서 기기 저장소를 사용할 수 없어요.') }
          }} />
        </Section>
      )}
    </div>
  )
}
