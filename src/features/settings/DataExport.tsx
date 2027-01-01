import { Download } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { isMock, repository } from '@/data'
import { buildExport, scheduleCsv, studyCsv, type ExportSource } from '@/data/exportData'
import { fileSize } from '@/data/fileRules'
import { useFileMaterials } from '@/data/hooks'
import { OriginalFile } from '@/features/library/OriginalFile'
import { saveFile } from '@/lib/download'
import { notify } from '@/lib/notify'

const csv = (text: string) => new Blob([text], { type: 'text/csv;charset=utf-8' })
const exports: { name: string; title: string; detail: string; ext: string; build: (source: ExportSource) => Blob }[] = [
  {
    name: '학습데이터', title: '전체 데이터', ext: 'json', detail: '과목과 목표, 일정, 자료 정보와 진도, 백준 문제와 풀이 기록, 타이머 기록, 보관 이력, 설정',
    build: (source) => new Blob([JSON.stringify(buildExport(source, new Date().toISOString()), null, 2)], { type: 'application/json' }),
  },
  { name: '일정', title: '일정', ext: 'csv', detail: '학습 일정과 고정 일정. 엑셀에서 열 수 있어요', build: (source) => csv(scheduleCsv(source)) },
  { name: '공부기록', title: '공부 기록', ext: 'csv', detail: '타이머로 잰 시간과 직접 적은 시간. 엑셀에서 열 수 있어요', build: (source) => csv(studyCsv(source)) },
]
const day = () => new Intl.DateTimeFormat('sv-SE', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

/** 설정 화면의 백업 및 내보내기 */
export function DataExport() {
  const [busy, setBusy] = useState<string>()
  const { data: files, isPending, isError, refetch } = useFileMaterials()
  async function run({ name, ext, build }: (typeof exports)[number]) {
    setBusy(name)
    try {
      saveFile(build(await repository.getExportSource()), `학습플래너_${name}_${day()}.${ext}`)
      notify('파일을 만들었어요. 브라우저의 내려받기에서 확인해 주세요.')
    } catch { notify('데이터를 모두 읽지 못해 파일을 만들지 않았어요. 연결을 확인하고 다시 시도해 주세요.') }
    finally { setBusy(undefined) }
  }
  return (
    <>
      <ul>
        {exports.map((item) => (
          <li key={item.name} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-line py-3.5">
            <div className="min-w-0 flex-1 basis-52"><p className="font-medium">{item.title}</p><p className="text-caption text-muted">{item.detail}</p></div>
            <Button variant="outline" aria-label={`${item.title} ${item.ext.toUpperCase()} 내보내기`} disabled={busy !== undefined} onClick={() => void run(item)}>
              <Download size={18} />{busy === item.name ? '만드는 중' : item.ext.toUpperCase()}
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-caption text-muted">{isMock && '예시 데이터를 내보내요. '}로그인 정보와 API 키, 푸시 주소는 넣지 않아요. 보관한 과목과 프로젝트도 모두 들어 있어요. 목표와 메모처럼 직접 적은 글은 그대로 들어 있어요.</p>

      <h3 className="mt-9 border-b border-line pb-3 text-item font-semibold">원본 파일</h3>
      {isPending && <p className="py-4 text-muted">파일 목록을 불러오는 중이에요.</p>}
      {isError && <div className="py-4"><Button variant="outline" onClick={() => void refetch()}>파일 목록 다시 불러오기</Button></div>}
      {files?.length === 0 && <p className="py-4 text-muted">올린 파일이 없어요.</p>}
      <ul>
        {files?.map(({ material: m, project }) => m.content?.type === 'file' && (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b border-line py-3.5">
            <div className="min-w-0 flex-1 basis-52">
              <p className="font-medium">{m.title}</p>
              <p className="text-caption break-all text-muted">{m.content.name}{m.content.size ? `, ${fileSize(m.content.size)}` : ''}</p>
              <p className="text-caption text-muted">{project}{m.content.local && ', 넣은 기기에서만 받을 수 있어요'}</p>
            </div>
            <OriginalFile material={m} />
          </li>
        ))}
      </ul>
    </>
  )
}
