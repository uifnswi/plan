import { BookOpen, Paperclip, Play } from 'lucide-react'
import { readerPath } from '@/app/routes'
import { Button, ButtonLink } from '@/components/Button'
import { SubjectShape } from '@/components/SubjectShape'
import { countsLessons, progressOf } from '@/data/progress'
import type { Material, Subject } from '@/data/types'
import { viewableOf } from './content'
import { Contents, ProgressForm } from './MaterialProgress'
import { OldProgress } from './OldProgress'
import { OriginalFile } from './OriginalFile'
import { PageFix } from './PageFix'
import { usePdfPages } from './usePdfPages'

const openLabel = { pdf: 'PDF 열기', image: '이미지 열기', youtube: '강의 보기', site: '열기' }

export function MaterialDetail({ material: m, subject, onEdit }: { material: Material; subject: Subject; onEdit: () => void }) {
  const { completed, total } = progressOf(m)
  const ratio = completed / total
  const view = viewableOf(m.content)
  const { pages } = usePdfPages(m)
  return (
    <section aria-label={`${m.title} 상세`} className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-16">
      <div>
        <p className="text-muted">{subject.name}, {m.source}</p>
        <h2 className="mt-1 text-title font-semibold">{m.title}</h2>
        <div className="mt-6 flex flex-wrap gap-2">
          {view
            ? <ButtonLink to={readerPath(m.id)}>{view.kind === 'youtube' ? <Play size={17} fill="currentColor" /> : <BookOpen size={18} />}{openLabel[view.kind]}</ButtonLink>
            : <Button onClick={onEdit}><Paperclip size={18} />PDF나 링크 연결하기</Button>}
          <Button variant="outline" aria-label={`${m.title} 수정`} onClick={onEdit}>수정</Button>
          <OriginalFile material={m} label="원본 내려받기" />
        </div>
        {m.content?.type === 'file' && m.content.local && <p className="mt-3 text-caption text-muted">파일은 넣은 기기에만 있어요. 진도는 모든 기기에서 이어져요.</p>}
        {!view && <p className="mt-3 text-caption text-muted">PDF, 이미지, 유튜브나 강의 주소를 연결하면 여기서 열어 볼 수 있어요.</p>}
        <div className="mt-8 mb-8 flex items-center gap-6">
          <SubjectShape shape={subject.shape} color={subject.color} fill={ratio} done={ratio >= 1} size={132} stroke={1.75} className="max-sm:size-26" />
          <div>
            <p className="text-heading font-semibold">{total}{m.unit} 중 {completed}{m.unit}</p>
            <p className="text-muted">{countsLessons(m) && ratio >= 1 ? '모든 강의를 들었어요' : `${Math.round(ratio * 100)}% 마쳤어요`}</p>
          </div>
        </div>
        <PageFix material={m} pages={pages} />
        {countsLessons(m) ? <OldProgress material={m} /> : <ProgressForm material={m} pages={pages} />}
      </div>
      <Contents key={m.id} material={m} subject={subject} />
    </section>
  )
}
