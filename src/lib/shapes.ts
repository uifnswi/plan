import type { ShapeKind } from '@/data/types'

/** r = 1 + depth * cos(lobes * θ). 꽃잎 수와 깊이만으로 다섯 도형을 같은 계열로 만든다. */
const recipe: Record<ShapeKind, { lobes: number; depth: number }> = {
  scallop: { lobes: 11, depth: 0.055 },
  blossom: { lobes: 5, depth: 0.16 },
  clover: { lobes: 4, depth: 0.2 },
  pebble: { lobes: 3, depth: 0.12 },
  hexagon: { lobes: 6, depth: 0.03 },
}

function build(kind: ShapeKind) {
  const { lobes, depth } = recipe[kind]
  const steps = 180
  const points = Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2 - Math.PI / 2
    const r = (100 * (1 + depth * Math.cos(lobes * (a + Math.PI / 2)))) / (1 + depth)
    return `${(r * Math.cos(a)).toFixed(1)} ${(r * Math.sin(a)).toFixed(1)}`
  })
  return `M${points.join('L')}Z`
}

/** 중심 (0,0), 반지름 100 기준의 path */
export const shapePath = Object.fromEntries(
  (Object.keys(recipe) as ShapeKind[]).map((k) => [k, build(k)]),
) as Record<ShapeKind, string>

export interface Placed { x: number; y: number; r: number }

/** 원을 순서대로 떨어뜨려 가장 낮은 자리에 놓는다. 넓이는 공부 시간에 비례한다. */
export function pile(minutes: number[], width: number, height: number): Placed[] {
  const total = minutes.reduce((a, b) => a + b, 0) || 1
  const k = Math.sqrt((width * height * 0.64) / (Math.PI * total))
  const placed: Placed[] = []
  for (const m of minutes) {
    const r = Math.min(k * Math.sqrt(m), width / 3.6)
    let best: Placed = { x: r, y: -Infinity, r }
    for (let x = r; x <= width - r; x += 2) {
      let y = height - r
      for (const c of placed) {
        const reach = (r + c.r) * 0.94
        const dx = x - c.x
        if (Math.abs(dx) < reach) y = Math.min(y, c.y - Math.sqrt(reach * reach - dx * dx))
      }
      if (y > best.y) best = { x, y, r }
    }
    placed.push(best)
  }
  return placed
}
