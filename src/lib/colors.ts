import type { ColorToken } from '@/data/types'

export const colorVar = (color: ColorToken) => `var(--color-${color})`
