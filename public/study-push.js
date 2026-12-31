self.addEventListener('push', (event) => {
  let message
  try { message = event.data?.json() } catch { return }
  if (typeof message?.title !== 'string' || typeof message.body !== 'string') return
  const url = message.url === '/report' ? '/report' : '/'
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body, icon: '/icon-192.png', data: { url },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = event.notification.data?.url === '/report' ? '/report' : '/'
  event.waitUntil(self.clients.openWindow(url))
})
