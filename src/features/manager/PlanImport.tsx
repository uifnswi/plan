import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { Field, TextArea, TextInput } from '@/components/Field'
import { importStudyPlan } from '@/data/supabaseRepository'
import type { FixedEvent, Material, NewTask, Project, Settings, StudyTask, Subject } from '@/data/types'
import { notify } from '@/lib/notify'
import { readStudyPlan } from './importPlan'

export function PlanImport({ project, subjects, materials, settings, existing, events }: {
  project: Project
  subjects: Subject[]
  materials: Material[]
  settings: Settings
  existing: StudyTask[]
  events: FixedEvent[]
}) {
  const client = useQueryClient()
  const [minutes, setMinutes] = useState(120)
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<NewTask[]>([])
  const [problem, setProblem] = useState('')
  const save = useMutation({
    mutationFn: () => importStudyPlan(project.id, preview, minutes),
    onSuccess: async () => {
      setPreview([])
      setText('')
      await Promise.all(['tasks', 'report', 'subjects', 'plan-history'].map((key) => client.invalidateQueries({ queryKey: [key] })))
      notify('일정을 캘린더에 추가했어요.')
    },
    onError: () => setProblem('일정을 추가하지 못했어요. 프로젝트 기간, 기존 일정, 휴식일, 하루 학습 시간을 확인해 주세요.'),
  })

  async function copy() {
    const context = {
      project: { startDate: project.startDate, endDate: project.endDate, availableMinutes: project.availableMinutes },
      subjects: subjects.map(({ id, name, goal, currentLevel, examDate, priority, minimumFrequency, note }) =>
        ({ id, name, goal, currentLevel, examDate, priority, minimumFrequency, note })),
      materials: materials.map(({ id, subjectId, title, unit, total, completed, sections }) =>
        ({ id, subjectId, title, unit, total, completed, sections })),
      existing: existing.map(({ date, startTime, plannedMinutes }) => ({ date, startTime, plannedMinutes })),
      // 개인 일정 제목은 외부 서비스에 전달할 필요가 없다.
      unavailable: events.map(({ date, startTime, endTime }) => ({ date, startTime, endTime })),
      restWeekdays: settings.restWeekdays,
      restDates: settings.restDates,
      dailyMinutes: minutes,
    }
    const instructions = [
      '아래 데이터를 바탕으로 프로젝트 종료일까지 비어 있는 시간에 넣을 학습 계획을 작성해 주세요.',
      '입력에 있는 과목과 자료 ID만 사용하고, 확인되지 않은 목차나 분량은 만들지 마세요.',
      '기존 일정과 개인 일정, 휴식일, 시험일, 하루 학습 시간 한도를 지켜 주세요. availableMinutes가 있으면 일요일부터 토요일까지의 요일별 한도입니다. 목차 순서와 완료된 분량을 고려하세요.',
      'JSON 배열만 반환하세요. 항목 필드는 subjectId, materialId(선택), date(YYYY-MM-DD), startTime(HH:mm), title, scope, plannedMinutes(정수)입니다.',
      JSON.stringify(context, null, 2),
    ].join('\n')
    try {
      await navigator.clipboard.writeText(instructions)
      notify('프롬프트를 복사했어요.')
    } catch {
      setProblem('클립보드에 복사하지 못했어요. 브라우저 권한을 확인해 주세요.')
    }
  }

  const validMinutes = Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
  return (
    <section className="mt-6 space-y-4">
      <Field label="하루 공부 시간 한도 (분)"><TextInput type="number" min={1} max={1440} value={minutes || ''} disabled={save.isPending}
        onChange={(event) => { setMinutes(Number(event.target.value)); setPreview([]) }} /></Field>
      <p className="text-caption text-muted">복사한 프롬프트를 ChatGPT에 붙여넣고, 받은 JSON을 아래에 입력해 주세요. 프롬프트에는 목표와 자료 정보가 들어 있어요.</p>
      <Button variant="outline" onClick={copy} disabled={!subjects.length || !validMinutes}>프롬프트 복사</Button>
      <TextArea aria-label="학습 계획 JSON" value={text} disabled={save.isPending} onChange={(event) => { setText(event.target.value); setPreview([]); setProblem('') }} />
      <Button variant="outline" disabled={!text.trim() || !validMinutes || save.isPending} onClick={() => {
        try { setPreview(readStudyPlan(text)); setProblem('') }
        catch (error) { setPreview([]); setProblem(error instanceof SyntaxError ? '올바른 JSON 배열을 입력해 주세요.' : (error as Error).message) }
      }}>미리 보기</Button>
      {problem && <p role="alert" className="text-danger">{problem}</p>}
      {preview.length > 0 && (
        <div className="space-y-3 border-t border-line pt-4">
          <p className="font-semibold">추가할 일정 {preview.length}개</p>
          <ul className="max-h-72 overflow-y-auto">
            {preview.map((entry, index) => <li key={index} className="border-b border-line py-2">
              <p>{entry.title} · {entry.scope}</p>
              <p className="text-caption text-muted">{entry.date} {entry.startTime} · {entry.plannedMinutes}분</p>
            </li>)}
          </ul>
          <Button disabled={save.isPending} onClick={() => save.mutate()}>승인하고 일정 추가</Button>
        </div>
      )}
    </section>
  )
}
