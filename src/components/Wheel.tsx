import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'

const ROW = 44
const COPIES = 5

interface WheelProps {
  label: string
  options: number[]
  value: number
  text: (n: number) => string
  onPick: (n: number) => void
  /** 끝에서 처음으로 이어서 돈다. */
  loop?: boolean
  focus?: boolean
}

/** 돌려서 고르는 세로 목록. 가운데 줄에 온 값이 고른 값이다. 밀기, 마우스 휠, 끌기, 누르기, 방향키, 숫자 입력으로 쓴다. */
export function Wheel({ label, options, value, text, onPick, loop = false, focus }: WheelProps) {
  const box = useRef<HTMLDivElement>(null)
  const size = options.length
  const copies = loop ? COPIES : 1
  const home = loop ? Math.floor(COPIES / 2) * size : 0
  const rows = Array.from({ length: size * copies }, (_, i) => options[i % size]!)
  const [at, setAt] = useState(() => home + Math.max(0, options.indexOf(value)))
  /** 스스로 움직이는 중이면 도착할 줄. 지나가는 값은 고르지 않는다. */
  const target = useRef<number | null>(null)
  const settle = useRef(0)
  const drag = useRef<{ y: number; top: number; moved: boolean } | null>(null)
  const typed = useRef({ text: '', time: 0 })

  // 창이 열린 뒤에야 스크롤할 수 있으므로 다음 프레임에 자리를 맞춘다.
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => { if (box.current) box.current.scrollTop = at * ROW })
    return () => { cancelAnimationFrame(frame); clearTimeout(settle.current) }
  }, [])

  const go = (row: number) => {
    const next = Math.max(0, Math.min(row, rows.length - 1))
    target.current = next
    setAt(next)
    onPick(rows[next]!)
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    box.current?.scrollTo({ top: next * ROW, behavior: calm ? 'auto' : 'smooth' })
  }
  const step = (n: number) => go((target.current ?? at) + n)

  const onScroll = () => {
    const el = box.current
    if (!el) return
    if (target.current === null) {
      const row = Math.max(0, Math.min(Math.round(el.scrollTop / ROW), rows.length - 1))
      if (row !== at) { setAt(row); onPick(rows[row]!) }
    }
    clearTimeout(settle.current)
    settle.current = window.setTimeout(() => {
      if (drag.current) return
      target.current = null
      if (!loop) return
      // 멈추면 가운데 묶음의 같은 값으로 옮겨 계속 돌릴 수 있게 한다.
      const row = Math.round(el.scrollTop / ROW)
      const middle = home + (row % size)
      if (row !== middle) { el.scrollTop = middle * ROW; setAt(middle) }
    }, 140)
  }

  const latest = useRef(step)
  latest.current = step
  useEffect(() => {
    const el = box.current
    if (!el) return
    let sum = 0
    // 마우스 휠 한 칸에 한 줄씩 움직인다.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      sum += Math.max(-ROW, Math.min(e.deltaMode ? e.deltaY * ROW : e.deltaY, ROW))
      if (Math.abs(sum) < ROW) return
      latest.current(Math.sign(sum))
      sum = 0
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    target.current = null
    if (e.pointerType === 'mouse' && e.button === 0) drag.current = { y: e.clientY, top: e.currentTarget.scrollTop, moved: false }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || (!d.moved && Math.abs(e.clientY - d.y) < 5)) return
    if (!d.moved) { d.moved = true; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.style.scrollSnapType = 'none' }
    e.currentTarget.scrollTop = d.top + d.y - e.clientY
  }
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    e.currentTarget.style.scrollSnapType = ''
    if (d.moved) return go(Math.round(e.currentTarget.scrollTop / ROW))
  }

  const onKeyDown = (e: KeyboardEvent) => {
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 3, PageUp: -3 }[e.key]
    if (move) { e.preventDefault(); return step(move) }
    if (!/^\d$/.test(e.key)) return
    const now = Date.now()
    typed.current = { text: (now - typed.current.time < 900 ? typed.current.text : '') + e.key, time: now }
    const found = options.indexOf(Number(typed.current.text))
    if (found >= 0) go(home + found)
  }

  return (
    <div className="relative">
    <div
      ref={box} role="spinbutton" tabIndex={0} aria-label={label} aria-valuenow={value} aria-valuetext={text(value)}
      aria-valuemin={Math.min(...options)} aria-valuemax={Math.max(...options)} data-autofocus={focus || undefined}
      onScroll={onScroll} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      className="wheel peer relative h-[220px] cursor-grab snap-y snap-mandatory overflow-y-auto overscroll-contain py-[88px] text-center outline-none select-none active:cursor-grabbing"
    >
      {rows.map((n, i) => {
        const far = Math.abs(i - at)
        return (
          <div
            key={i} aria-hidden="true" onClick={() => { if (i !== at) go(i) }}
            className={`grid h-11 snap-center place-items-center transition-[font-size,color] duration-150 ${
              far === 0 ? 'text-heading font-semibold' : far === 1 ? 'text-item font-medium text-muted' : 'text-body text-ink/45'}`}
          >{text(n)}</div>
        )
      })}
    </div>
    {/* 휠은 위아래가 흐려지므로 초점 테두리는 가운데 줄에 따로 그린다. */}
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 h-12 -translate-y-1/2 rounded-xl outline-ink peer-focus-visible:outline-[2.5px]" />
    </div>
  )
}
