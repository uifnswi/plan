import { useSyncExternalStore } from 'react'

export const useMediaQuery = (query: string) =>
  useSyncExternalStore(
    (l) => { const m = matchMedia(query); m.addEventListener('change', l); return () => m.removeEventListener('change', l) },
    () => matchMedia(query).matches,
  )
export const useIsMobile = () => useMediaQuery('(max-width: 767px)')
