import { useId } from 'react'
import type { ColorToken, ShapeKind } from '@/data/types'
import { colorVar } from '@/lib/colors'
import { shapePath } from '@/lib/shapes'

interface GlyphProps {
  shape: ShapeKind
  color: ColorToken
  /** 0~1. 공부한 만큼 아래에서부터 색이 찬다. */
  fill: number
  done?: boolean
  stroke?: number
}

/** SVG 안에서 쓰는 도형. 중심 (0,0), 반지름 100. 끝낸 조각만 웃는다. */
export function ShapeGlyph({ shape, color, fill, done = false, stroke = 2.5 }: GlyphProps) {
  const clip = useId()
  const level = done ? 1 : Math.min(Math.max(fill, 0), 1)
  return (
    <>
      <clipPath id={clip}><path d={shapePath[shape]} /></clipPath>
      <path d={shapePath[shape]} fill="var(--color-paper)" />
      <g clipPath={`url(#${clip})`}>
        <rect
          x={-100} y={-100} width={200} height={200} fill={colorVar(color)}
          style={{ transform: `translateY(${(1 - level) * 200}px)`, transition: 'transform .7s var(--ease-settle)' }}
        />
      </g>
      <path d={shapePath[shape]} fill="none" stroke="var(--color-ink)" strokeWidth={stroke} vectorEffect="non-scaling-stroke" />
      {done && (
        <g fill="none" stroke="var(--color-ink)" strokeWidth={6} strokeLinecap="round">
          <path d="M-25 -16q-1 6 0 12M24 -17q1 6 0 12M-20 17q19 19 41 -1" />
        </g>
      )}
    </>
  )
}

interface SubjectShapeProps extends GlyphProps { size?: number; className?: string }

export function SubjectShape({ size = 28, className, stroke = 1.5, ...glyph }: SubjectShapeProps) {
  return (
    <svg width={size} height={size} viewBox="-104 -104 208 208" className={`shrink-0 ${className ?? ''}`} aria-hidden="true">
      <ShapeGlyph stroke={stroke} {...glyph} />
    </svg>
  )
}
