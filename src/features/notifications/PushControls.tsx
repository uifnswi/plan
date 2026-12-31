import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { Field } from '@/components/Field'
import { TimePicker } from '@/components/TimePicker'
import { getPushPreference, removePushPreference, savePushPreference } from '@/data/supabaseRepository'
import { notify } from '@/lib/notify'

const pushKey = import.meta.env.VITE_PUSH_VAPID_PUBLIC_KEY
const queryKey = ['push-preference']

async function manager() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return null
  return (await navigator.serviceWorker.getRegistration())?.pushManager ?? null
}

export function PushControls() {
  const client = useQueryClient()
  const [error, setError] = useState('')
  const subscription = useQuery({
    queryKey,
    queryFn: async () => {
      const browser = await manager()
      const current = await browser?.getSubscription()
      const preference = current ? await getPushPreference(current.endpoint) : null
      return { supported: Boolean(browser), preference }
    },
  })
  const change = useMutation({
    mutationFn: async ({ enabled, daily, weekly }: { enabled: boolean; daily?: string; weekly?: boolean }) => {
      const browser = await manager()
      if (!browser || !pushKey) throw new Error('이 환경에서는 브라우저 푸시를 사용할 수 없어요.')
      let current = await browser.getSubscription()
      if (!enabled) {
        if (current) {
          await removePushPreference(current.endpoint)
          await current.unsubscribe()
        }
        return
      }
      if (Notification.permission !== 'granted') throw new Error('브라우저에서 알림 권한을 허용해 주세요.')
      const fresh = !current
      current ??= await browser.subscribe({ userVisibleOnly: true, applicationServerKey: pushKey })
      try { await savePushPreference(current, daily ?? '19:00', weekly ?? true) }
      catch (reason) {
        if (fresh) await current.unsubscribe()
        throw reason
      }
    },
    onSuccess: async () => {
      setError('')
      await client.invalidateQueries({ queryKey })
      notify('이 기기의 푸시 설정을 저장했어요.')
    },
    onError: (problem) => setError(problem.message),
  })

  if (!pushKey) return <p className="text-muted">이 배포에는 브라우저 푸시가 설정되지 않았어요.</p>
  if (subscription.isPending) return <p className="text-muted">푸시 설정을 불러오는 중이에요.</p>
  if (subscription.isError) return <p role="alert" className="text-danger">푸시 설정을 불러오지 못했어요.</p>
  if (!subscription.data?.supported) return <p className="text-muted">지원되는 브라우저의 HTTPS 배포에서 사용할 수 있어요. iPhone과 iPad에서는 홈 화면에 설치한 앱에서 열어 주세요.</p>
  const preference = subscription.data.preference
  return (
    <form key={`${preference?.daily_time}-${preference?.weekly}`} className="max-w-sm space-y-3" onSubmit={async (event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      // On iOS the permission request must begin in the user's click handler.
      if (Notification.permission === 'default' && await Notification.requestPermission() !== 'granted') {
        setError('브라우저에서 알림을 허용하지 않았어요.')
        return
      }
      change.mutate({ enabled: true, daily: String(form.get('daily')), weekly: form.has('weekly') })
    }}>
      <Field label="당일 일정과 시험 알림 시간"><TimePicker name="daily" required defaultValue={(preference?.daily_time ?? '19:00').slice(0, 5)} /></Field>
      <label className="flex min-h-11 w-fit items-center gap-3"><input type="checkbox" name="weekly" className="size-5 accent-ink" defaultChecked={preference?.weekly ?? true} />일요일 주간 요약</label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={change.isPending}>{preference ? '푸시 설정 저장' : '이 기기에서 푸시 켜기'}</Button>
        {preference && <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate({ enabled: false })}>푸시 끄기</Button>}
      </div>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </form>
  )
}
