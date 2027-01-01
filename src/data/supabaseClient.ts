import { createClient } from '@supabase/supabase-js'

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
const client = supabaseUrl && key ? createClient(supabaseUrl, key, {
  auth: { flowType: 'pkce' },
  // 창을 닫는 순간에 보낸 이어보기 위치가 취소되지 않게 한다.
  global: { fetch: (input, init) => fetch(input, String(input).endsWith('/rpc/save_viewing_place') ? { ...init, keepalive: true } : init) },
}) : null
export const db = () => {
  if (!client) throw new Error('Supabase URL과 공개 키를 설정해 주세요.')
  return client
}

export function result<T extends { data: unknown; error: { message: string } | null }>({ data, error }: T): T['data'] {
  if (error) throw new Error(error.message)
  return data
}

export async function owner() {
  const { user } = result(await db().auth.getUser())
  if (!user) throw new Error('로그인이 필요해요.')
  return user.id
}
