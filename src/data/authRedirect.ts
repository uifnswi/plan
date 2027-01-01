import { SOLVED_CALLBACK } from '../app/routes.ts'

export type SignInProblem = 'not-allowed' | 'cancelled' | 'failed' | 'server'

/** Google 로그인에서 돌아온 주소를 읽는다. 문제가 없으면 null */
export function signInProblem(href: string): SignInProblem | null {
  const url = new URL(href)
  // Supabase는 오류를 쿼리와 해시 중 한 곳이나 두 곳에 담는다.
  const read = (key: string) => url.searchParams.get(key) ?? new URLSearchParams(url.hash.slice(1)).get(key)
  const code = read('error_code')
  if (code === 'signup_disabled' || code === 'user_banned' || code === 'email_provider_disabled') return 'not-allowed'
  if (/signups? not allowed|user is banned/i.test(read('error_description') ?? '')) return 'not-allowed'
  if (read('error') === 'access_denied') return 'cancelled'
  return read('error') || code ? 'failed' : null
}

// solved.ac 연결에서 돌아온 주소의 code는 로그인과 상관없다.
const landed = typeof window === 'undefined' || window.location.pathname === SOLVED_CALLBACK ? null : window.location.href
/**
 * 앱을 연 주소에 남은 로그인 결과. 로그인 화면으로 옮기면 주소에서 사라지므로 처음 값을 기억한다.
 * 인증 코드를 받고도 로그인 화면이 보이면 마무리에 실패한 것이다.
 */
export const landedProblem = (): SignInProblem | null =>
  landed ? signInProblem(landed) ?? (new URL(landed).searchParams.has('code') ? 'failed' : null) : null
