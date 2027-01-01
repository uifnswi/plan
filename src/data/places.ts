/** 마지막으로 보던 곳(이어보기)의 저장 규칙. PDF와 유튜브가 함께 쓴다. 공부를 끝낸 분량과는 별개다. */
export interface ViewingPlace {
  /** 'pdf' 또는 'video:영상 ID' */
  item: string
  /** PDF는 쪽 번호, 유튜브는 재생 시간(초) */
  place: number
  seenAt: string
}
/** ageMs는 본 지 지난 시간. 기기 시계가 틀려도 서버가 순서를 가릴 수 있게 시각 대신 보낸다. */
export type SendPlace = (materialId: string, item: string, place: number, ageMs: number) => Promise<void>

export const PDF_ITEM = 'pdf'
export const videoItem = (videoId: string) => `video:${videoId}`

/** 쪽을 빠르게 넘기면 마지막 쪽만 저장한다. */
export const PAGE_WAIT = 3_000
/** 재생 중에는 이보다 자주 저장하지 않는다. */
export const PLAY_WAIT = 15_000
/** 재생 막대를 옮기면 일시정지가 연달아 일어나므로 잠깐 모은다. */
export const PAUSE_WAIT = 1_000

/** 거의 끝까지 본 영상은 처음부터 튼다. */
export const startSecond = (place: number | undefined, duration?: number) =>
  !place || (duration && place >= duration - 10) ? 0 : place

interface Entry { place: number; at: number; saved: boolean }
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>
/** 서버에 닿지 못하거나 갑자기 닫혀도 잃지 않도록 계정마다 이 기기에도 적는다. */
export interface LocalPlaces { store: Store; account: string }

const prefix = 'planner-places-v1'
const keyOf = (account: string, materialId: string, item: string) => `${prefix}:${account}:${materialId}:${item}`
const keysOf = ({ store, account }: LocalPlaces) => Array.from({ length: store.length }, (_, i) => store.key(i) ?? '').filter((key) => key.startsWith(`${prefix}:${account}:`))

function readLocal(local: LocalPlaces) {
  try {
    return keysOf(local).flatMap((key) => {
      const [materialId = '', ...rest] = key.slice(`${prefix}:${local.account}:`.length).split(':')
      try {
        const entry = JSON.parse(local.store.getItem(key) ?? '') as Entry
        return Number.isInteger(entry.place) && Number.isFinite(entry.at) ? [{ materialId, item: rest.join(':'), entry }] : []
      } catch { return [] }
    })
  } catch { return [] }
}
function writeLocal(local: LocalPlaces | null, materialId: string, item: string, entry: Entry) {
  try { local?.store.setItem(keyOf(local.account, materialId, item), JSON.stringify(entry)) } catch { /* 저장 공간이 막혀 있어도 서버에는 저장한다. */ }
}
function markSaved(local: LocalPlaces | null, materialId: string, item: string, sent: Entry) {
  try {
    // 보내는 동안 다른 창에서 더 본 기록은 아직 보내지 않은 채로 둔다.
    const now = JSON.parse(local?.store.getItem(keyOf(local.account, materialId, item)) ?? 'null') as Entry | null
    if (now?.at === sent.at && now.place === sent.place) writeLocal(local, materialId, item, { ...sent, saved: true })
  } catch { /* 다음에 다시 보내도 서버가 순서를 가린다. */ }
}
export function clearPlaces(local: LocalPlaces) {
  try { for (const key of keysOf(local)) local.store.removeItem(key) } catch { /* 저장 공간이 막혀 있으면 지울 것도 없다. */ }
}

/** 전에 보내지 못한 위치를 보낸다. 하나라도 실패하면 멈추고 남겨 둔다. */
export async function syncPlaces(local: LocalPlaces, send: SendPlace, now = Date.now) {
  for (const { materialId, item, entry } of readLocal(local)) {
    if (entry.saved) continue
    await send(materialId, item, entry.place, Math.max(0, now() - entry.at))
    markSaved(local, materialId, item, entry)
  }
}

/** server가 null이면 읽지 못한 것이다. 그때는 이 기기의 기록을 쓴다. */
export function mergePlaces(server: ViewingPlace[] | null, local: LocalPlaces | null, materialId: string) {
  const entries = new Map<string, Entry>((server ?? []).map((p) => [p.item, { place: p.place, at: Date.parse(p.seenAt), saved: true }]))
  for (const { materialId: id, item, entry } of local ? readLocal(local) : []) {
    const known = entries.get(item)
    if (id === materialId && (!known || (!entry.saved && entry.at > known.at))) entries.set(item, entry)
  }
  return entries
}

interface SaverOptions { materialId: string; entries: Map<string, Entry>; local: LocalPlaces | null; send: SendPlace; now?: () => number }

/** 보던 곳을 기억했다가 간격을 두고 저장한다. 위치가 그대로면 아무것도 보내지 않아, 켜 두기만 한 화면이 다른 기기의 기록을 덮지 않는다. */
export function createPlaces({ materialId, entries, local, send, now = Date.now }: SaverOptions) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let due = Infinity
  let sending: Promise<void> | null = null
  let again = false

  async function sendAll() {
    do {
      again = false
      for (const [item, entry] of entries) {
        if (entry.saved) continue
        // 실패하면 남겨 두고 다음 저장이나 다시 열 때 보낸다.
        try { await send(materialId, item, entry.place, Math.max(0, now() - entry.at)) } catch { return }
        entry.saved = true
        markSaved(local, materialId, item, entry)
      }
    } while (again)
  }
  function flush(): Promise<void> {
    clearTimeout(timer)
    due = Infinity
    if (sending) { again = true; return sending }
    if (![...entries.values()].some((entry) => !entry.saved)) return Promise.resolve()
    sending = sendAll().finally(() => { sending = null })
    return sending
  }
  return {
    get: (item: string) => entries.get(item)?.place,
    /** 가장 최근에 본 항목 */
    latest: () => [...entries].sort((a, b) => b[1].at - a[1].at)[0]?.[0],
    /** wait 안에 저장한다. 더 일찍 저장하기로 했으면 그대로 둔다. */
    note(item: string, value: number, wait: number) {
      const place = Math.max(0, Math.floor(value))
      if (!Number.isFinite(place)) return
      if (entries.get(item)?.place !== place) {
        const entry = { place, at: now(), saved: false }
        entries.set(item, entry)
        writeLocal(local, materialId, item, entry)
      } else if (entries.get(item)?.saved) return
      if (wait <= 0) return void flush()
      if (now() + wait >= due) return
      clearTimeout(timer)
      due = now() + wait
      timer = setTimeout(() => void flush(), wait)
    },
    flush,
  }
}
export type Places = ReturnType<typeof createPlaces>
