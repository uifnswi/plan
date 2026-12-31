import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import webPush from 'npm:web-push@3.6.7'
import { pushEndpoint } from './endpoint.ts'

const bodies: Record<string, string> = {
  daily: '오늘 남은 학습 일정을 확인해 주세요.',
  start: '학습을 시작할 시간이에요.',
  exam: '다가오는 시험 일정을 확인해 주세요.',
  missed: '오늘 끝내지 못한 일정이 있어요.',
  weekly: '이번 주 학습 리포트를 확인해 보세요.',
  replan: '밀린 일정이 재조정됐어요.',
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  const secret = Deno.env.get('PUSH_CRON_SECRET')
  const publicKey = Deno.env.get('PUSH_VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('PUSH_VAPID_PRIVATE_KEY')
  const contact = Deno.env.get('PUSH_VAPID_CONTACT')
  if (!secret || !publicKey || !privateKey || !contact) return new Response(null, { status: 503 })
  if (request.headers.get('Authorization') !== `Bearer ${secret}`) return new Response(null, { status: 401 })

  webPush.setVapidDetails(contact, publicKey, privateKey)
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data, error } = await db.rpc('claim_push_notifications')
  if (error) return Response.json({ code: 'claim_failed' }, { status: 503 })
  let sent = 0
  for (let index = 0; index < data.length; index += 10) {
    await Promise.all(data.slice(index, index + 10).map(async (entry: { endpoint: string; p256dh: string; auth_key: string; kind: string }) => {
      if (!pushEndpoint(entry.endpoint) || !Object.hasOwn(bodies, entry.kind)) return
      try {
        await webPush.sendNotification({ endpoint: entry.endpoint, keys: { p256dh: entry.p256dh, auth: entry.auth_key } },
          JSON.stringify({ title: '학습 플래너', body: bodies[entry.kind], url: entry.kind === 'weekly' ? '/report' : '/' }),
          { TTL: 600, timeout: 4000 })
        sent++
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) await db.from('push_subscriptions').delete().eq('endpoint', entry.endpoint)
      }
    }))
  }
  return Response.json({ claimed: data.length, sent })
})
