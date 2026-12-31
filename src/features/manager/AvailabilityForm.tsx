import { useState } from 'react'
import { Button } from '@/components/Button'
import { Field, TextInput } from '@/components/Field'
import { useUpdateProject } from '@/data/hooks'
import type { Project } from '@/data/types'
import { weekdayName } from '@/lib/date'
import { notify } from '@/lib/notify'

const weekdays = [1, 2, 3, 4, 5, 6, 0]

export function AvailabilityForm({ project }: { project: Project }) {
  const [minutes, setMinutes] = useState(project.availableMinutes ?? Array<number>(7).fill(120))
  const [enabled, setEnabled] = useState(project.autoReplan ?? false)
  const save = useUpdateProject()
  return (
    <form className="max-w-md space-y-4" onSubmit={(event) => {
      event.preventDefault()
      save.mutate({ id: project.id, patch: { availableMinutes: minutes, autoReplan: enabled } }, {
        onSuccess: () => notify('공부 가능 시간을 저장했어요.'),
      })
    }}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {weekdays.map((day) => <Field key={day} label={`${weekdayName(day)}요일 (분)`}>
          <TextInput type="number" min={0} max={1440} required value={minutes[day] ?? 0}
            onChange={(event) => setMinutes((previous) => previous.map((value, index) => index === day ? Number(event.target.value) : value))} />
        </Field>)}
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        접속하면 지난 미완료 일정을 자동으로 옮기기
      </label>
      <Button type="submit" variant="outline" disabled={save.isPending}>저장하기</Button>
    </form>
  )
}
