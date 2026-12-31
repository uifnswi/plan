export function pushEndpoint(value: string) {
  if (value.length > 2048 || !URL.canParse(value)) return false
  const url = new URL(value)
  const host = url.hostname
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.hash
    && (host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com'
      || host === 'web.push.apple.com' || host.endsWith('.notify.windows.com'))
}
