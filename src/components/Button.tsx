import type { ComponentProps } from 'react'
import { Link } from 'react-router'

type Variant = 'solid' | 'outline' | 'quiet'
type Size = 'md' | 'lg' | 'icon'

const base = 'inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold transition-[background-color,color,transform] duration-200 active:scale-[0.97] disabled:opacity-45'
const variants: Record<Variant, string> = {
  solid: 'bg-ink text-paper hover:bg-[#3a3a3a]',
  outline: 'border border-ink hover:bg-ink hover:text-paper',
  quiet: 'hover:bg-ink/8',
}
const sizes: Record<Size, string> = {
  md: 'h-11 px-5 text-[0.9375rem]',
  lg: 'h-14 px-7 text-item',
  icon: 'size-11',
}

interface Look { variant?: Variant; size?: Size }
const look = ({ variant = 'solid', size = 'md' }: Look, extra = '') => `${base} ${variants[variant]} ${sizes[size]} ${extra}`

export const Button = ({ variant, size, className, ...rest }: ComponentProps<'button'> & Look) =>
  <button type="button" className={look({ variant, size }, className)} {...rest} />

export const ButtonLink = ({ variant, size, className, ...rest }: ComponentProps<typeof Link> & Look) =>
  <Link className={look({ variant, size }, className)} {...rest} />
