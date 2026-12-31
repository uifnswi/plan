import { useSyncExternalStore } from 'react'
import { getNotice, subscribeNotice } from '@/lib/notify'

export function Toaster() {
  const notice = useSyncExternalStore(subscribeNotice, getNotice)
  return (
    <div role="status" className="pointer-events-none fixed inset-x-5 bottom-20 z-50 flex justify-center md:bottom-8">
      {notice && <p key={notice.id} className="rounded-2xl bg-ink px-5 py-3.5 text-paper">{notice.text}</p>}
    </div>
  )
}
