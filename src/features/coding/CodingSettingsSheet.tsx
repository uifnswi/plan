import { useState } from 'react'
import { Button } from '@/components/Button'
import { Field, TextInput } from '@/components/Field'
import { Select } from '@/components/Select'
import { Sheet } from '@/components/Sheet'
import { SubjectShape } from '@/components/SubjectShape'
import { TimePicker } from '@/components/TimePicker'
import { DEFAULT_LEVEL, LANGUAGES, TYPES, levelName, parseLevel, tierName } from '@/data/coding'
import { useActiveProject, useSaveCodingSettings, useSubjects } from '@/data/hooks'
import type { CodingSettings, SolvedAccount } from '@/data/types'
import { notify } from '@/lib/notify'

const levels = Array.from({ length: 25 }, (_, i) => ({ value: String(i + 1), label: levelName(i + 1) }))
const modes: { value: CodingSettings['mode']; label: string; about: string }[] = [
  { value: 'auto', label: '자동 추천', about: '유형을 몰라도 돼요. 난이도와 지금까지의 기록을 보고 골고루 골라요.' },
  { value: 'weak', label: '취약 유형 집중', about: '자주 막힌 유형을 쉬운 문제부터 풀어요. 기록이 적으면 자동으로 골라요.' },
  { value: 'pick', label: '유형 직접 선택', about: '공부할 유형을 직접 골라요.' },
]
const row = 'flex cursor-pointer items-start gap-3 border-b border-line py-3'

/** 코딩테스트 학습 설정. 처음에는 과목에 적어 둔 실력을 읽어 채운다. */
export function CodingSettingsSheet({ settings, solved, onClose, onSaved }: { settings: CodingSettings | null; solved: SolvedAccount | null; onClose: () => void; onSaved?: () => void }) {
  const project = useActiveProject()
  const { subjects } = useSubjects()
  const save = useSaveCodingSettings()
  const guess = subjects.find((s) => s.name.includes('코딩')) ?? subjects.find((s) => s.name.includes('알고리즘')) ?? subjects[0]
  const written = settings ? settings.currentLevel : guess ? parseLevel(guess.currentLevel) : null
  const [level, setLevel] = useState(written ? String(written) : '')
  const tier = solved?.tier ? Math.min(solved.tier, 30) : null
  // 직접 정한 실력이 있으면 그것을 쓴다. 티어는 사용자가 고르거나 실력을 모를 때만 기준이 된다.
  const [useTier, setUseTier] = useState(settings?.useTier ?? !written)
  const tiered = Boolean(tier) && useTier
  const [target, setTarget] = useState(String(settings?.targetLevel ?? Math.min((written ?? tier ?? DEFAULT_LEVEL) + 4, 25)))
  const [mode, setMode] = useState(settings?.mode ?? 'auto')
  const [tags, setTags] = useState(settings?.tags ?? [])
  const tooLow = Boolean(level) && Number(target) < Number(level)
  const noType = mode === 'pick' && !tags.length

  return (
    <Sheet title="학습 설정" onClose={onClose}>
      <form className="space-y-6" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const text = (key: string) => String(form.get(key) ?? '')
        save.mutate({
          settings: {
            subjectId: text('subjectId') || null, language: text('language'), currentLevel: level ? Number(level) : null, useTier, targetLevel: Number(target),
            mode, tags, minutes: Number(form.get('minutes')), startTime: text('startTime'),
          },
          dailyGoal: Number(form.get('goal')),
        }, { onSuccess: () => { notify('학습 설정을 저장했어요'); onClose(); onSaved?.() } })
      }}>
        <Field label="과목" hint="추천한 문제를 이 과목의 일정으로 넣어요.">
          <Select name="subjectId" defaultValue={subjects.some((s) => s.id === settings?.subjectId) ? settings!.subjectId! : guess?.id}
            options={subjects.map((s) => ({ value: s.id, label: s.name, icon: <SubjectShape shape={s.shape} color={s.color} fill={1} size={22} /> }))} />
        </Field>
        <Field label="사용 언어"><Select name="language" defaultValue={settings?.language} options={LANGUAGES.map((value) => ({ value, label: value }))} /></Field>
        <div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="현재 실력"><Select value={level} onChange={setLevel} options={[{ value: '', label: '잘 모르겠어요' }, ...levels]} /></Field>
            <Field label="목표 난이도"><Select value={target} onChange={setTarget} options={levels} /></Field>
          </div>
          {tooLow
            ? <p role="alert" className="mt-1.5 text-caption text-danger">목표 난이도를 현재 실력과 같거나 높게 골라 주세요.</p>
            : <p className="mt-1.5 text-caption text-muted">{tiered && tier! > Number(target) ? '지금 티어가 목표보다 높아요. 목표를 올리면 더 어려운 문제를 추천해요.' : tiered || level ? '푼 결과에 따라 난이도를 조금씩 올리거나 내려요.' : `${levelName(DEFAULT_LEVEL)}의 쉬운 문제부터 시작해서, 푼 결과에 따라 난이도를 맞춰요.`}</p>}
        </div>
        {tier && (
          <fieldset>
            <legend className="border-b border-ink pb-2 font-medium">추천 난이도의 기준</legend>
            {[
              { value: false, label: '직접 정한 실력', about: '위에서 고른 현재 실력에서 시작해요. 티어가 바뀌어도 그대로예요.' },
              { value: true, label: `solved.ac 티어, ${tierName(solved!.tier)}`, about: '동기화해서 티어가 바뀌면 추천 난이도도 바뀌어요. 직접 정한 실력은 지우지 않아요.' },
            ].map((b) => (
              <label key={b.label} className={row}>
                <input type="radio" name="base" checked={useTier === b.value} onChange={() => setUseTier(b.value)} className="mt-0.5 size-5 shrink-0 accent-ink" />
                <span className="min-w-0"><span className="block font-semibold">{b.label}</span><span className="text-caption text-muted">{b.about}</span></span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="하루 목표 문제 수"><TextInput name="goal" type="number" inputMode="numeric" min={1} max={10} required defaultValue={Math.min(project.dailyProblemMinimum || 1, 10)} /></Field>
          <Field label="한 문제에 쓸 시간(분)"><TextInput name="minutes" type="number" inputMode="numeric" min={5} max={600} step={5} required defaultValue={settings?.minutes ?? 40} /></Field>
        </div>
        <Field label="시작 시각" hint="다른 일정이 있으면 그다음 빈 시간에 넣어요."><TimePicker name="startTime" required defaultValue={settings?.startTime ?? '19:00'} /></Field>
        <fieldset>
          <legend className="border-b border-ink pb-2 font-medium">학습 방식</legend>
          {modes.map((m) => (
            <label key={m.value} className={row}>
              <input type="radio" name="mode" checked={mode === m.value} onChange={() => setMode(m.value)} className="mt-0.5 size-5 shrink-0 accent-ink" />
              <span className="min-w-0"><span className="block font-semibold">{m.label}</span><span className="text-caption text-muted">{m.about}</span></span>
            </label>
          ))}
        </fieldset>
        {mode === 'pick' ? (
          <fieldset>
            <legend className="border-b border-ink pb-2 font-medium">공부할 유형</legend>
            {TYPES.map((t) => (
              <label key={t.key} className={row}>
                <input type="checkbox" checked={tags.includes(t.key)} onChange={(event) => setTags(event.target.checked ? [...tags, t.key] : tags.filter((x) => x !== t.key))} className="mt-0.5 size-5 shrink-0 accent-ink" />
                <span className="min-w-0"><span className="block font-semibold">{t.name}</span><span className="text-caption text-muted">{t.about}</span></span>
              </label>
            ))}
          </fieldset>
        ) : (
          <details>
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium">어떤 유형이 있나요?</summary>
            <dl className="border-t border-line">
              {TYPES.map((t) => <div key={t.key} className="border-b border-line py-2.5"><dt className="font-semibold">{t.name}</dt><dd className="text-caption text-muted">{t.about}</dd></div>)}
            </dl>
          </details>
        )}
        {noType && <p role="alert" className="text-caption text-danger">공부할 유형을 하나 이상 골라 주세요.</p>}
        <Button type="submit" size="lg" className="w-full" disabled={tooLow || noType || save.isPending}>저장하기</Button>
      </form>
    </Sheet>
  )
}
