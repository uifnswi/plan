/**
 * 개인정보 처리방침에 공개할 Google Forms 응답 주소. 이메일이나 다른 주소, 편집 화면 주소면 쓰지 않는다.
 * 잘못 넣은 값이 공개 화면에 그대로 나오지 않게 한다.
 */
export function contactForm(value: string | undefined): string | undefined {
  let url: URL
  try { url = new URL(value?.trim() ?? '') } catch { return undefined }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined
  const short = url.hostname === 'forms.gle' && /^\/[\w-]+$/.test(url.pathname)
  const full = url.hostname === 'docs.google.com' && /^\/forms\/(u\/\d+\/)?d\/(e\/)?[\w-]+\/viewform$/.test(url.pathname)
  // 미리 채운 값이나 계정 정보가 주소에 섞여 공개되지 않게 물음표 뒤는 버린다.
  return short || full ? url.origin + url.pathname : undefined
}
