import { Clock } from 'lucide-react'
import { useRef, useState } from 'react'
import { clockTime, toMinutes, toTime } from '@/lib/date'
import { Button } from './Button'
import { Picker, usePickerValue, type PickerProps } from './Picker'
import { Wheel } from './Wheel'

interface TimePickerProps extends PickerProps { required?: boolean; min?: string; minMessage?: string }

const hours = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
const halves = [0, 720]
const fives = Array.from({ length: 12 }, (_, i) => i * 5)

/** 시각 고르기. 값은 `19:00` 형식이다. 휠을 돌려 5분 단위로 고른다. */
export function TimePicker({ name, label, required, min, minMessage, ...rest }: TimePickerProps) {
  const [value, setValue] = usePickerValue(rest)
  const problem = !value ? (required ? '시간을 골라 주세요.' : undefined)
    : min && value < min ? minMessage ?? `${clockTime(min)}부터 고를 수 있어요.` : undefined
  const now = useRef(value || '09:00')
  now.current = value || '09:00'
  const total = toMinutes(now.current)
  const minute = total % 60
  /** 한 칸만 바꾸고 나머지 두 칸은 지금 값을 그대로 쓴다. */
  const change = (part: { half?: number; hour?: number; minute?: number }) => {
    const t = toMinutes(now.current)
    const half = part.half ?? (t < 720 ? 0 : 720)
    now.current = toTime(half + (part.hour ?? Math.floor((t % 720) / 60)) * 60 + (part.minute ?? t % 60))
    setValue(now.current)
  }
  // 5분 단위가 아닌 값으로 저장돼 있었다면 그 분도 목록에 남긴다.
  const [saved] = useState(minute)
  const minuteOptions = [...new Set([...fives, saved])].sort((a, b) => a - b)

  return (
    <Picker
      name={name} label={label} value={value} problem={problem} popup="dialog" panelClass="w-[18rem] p-4"
      icon={<Clock size={20} />}
      display={value ? <span className="truncate">{clockTime(value)}</span> : <span className="text-muted">시간 고르기</span>}
    >
      {(close) => {
        const confirm = () => { if (!value) setValue(now.current); close() }
        return (
          <div onKeyDown={(e) => { if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); confirm() } }}>
            <div className="relative isolate grid grid-cols-[1fr_auto_1fr_1.2fr] items-center">
              <div aria-hidden="true" className="absolute inset-x-0 top-1/2 -z-10 h-12 -translate-y-1/2 rounded-xl bg-wash" />
              <Wheel label="시" loop focus options={hours} value={Math.floor((total % 720) / 60) || 12} text={String} onPick={(h) => change({ hour: h % 12 })} />
              <span aria-hidden="true" className="pb-1 text-heading font-semibold">:</span>
              <Wheel label="분" loop options={minuteOptions} value={minute} text={(m) => String(m).padStart(2, '0')} onPick={(m) => change({ minute: m })} />
              <Wheel label="오전 오후" options={halves} value={total < 720 ? 0 : 720} text={(h) => (h ? '오후' : '오전')} onPick={(half) => change({ half })} />
            </div>
            <Button className="mt-4 w-full" onClick={confirm}>이 시간으로 정하기</Button>
          </div>
        )
      }}
    </Picker>
  )
}
