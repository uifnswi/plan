let message: { id: number; text: string } | null = null
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout>

function set(next: typeof message) {
  message = next
  listeners.forEach((l) => l())
}

/** 화면 아래에 짧은 알림을 띄운다. */
export function notify(text: string) {
  clearTimeout(timer)
  set({ id: Date.now(), text })
  timer = setTimeout(() => set(null), 5000)
}
export const getNotice = () => message
export const subscribeNotice = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
