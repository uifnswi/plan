import { ChevronDown, ChevronUp, X } from 'lucide-react'
import type { RefObject } from 'react'
import { Button } from '@/components/Button'
import { TextInput } from '@/components/Field'
import type { PdfSearch } from './usePdfSearch'

function message({ scan, find, total, order, pages }: PdfSearch) {
  if (scan?.done && scan.blank === pages) return '글자 정보가 없는 스캔 PDF예요. 본문을 검색하거나 복사할 수 없어요.'
  if (scan?.done && scan.blank + scan.failed === pages) return '이 PDF의 글자를 읽지 못해 검색할 수 없어요.'
  if (!find) return '찾을 말을 적어 주세요.'
  if (!scan?.done) return `찾는 중이에요. 지금까지 ${total}개, ${pages}쪽 중 ${scan?.read ?? 0}쪽 확인`
  const unread = scan.blank + scan.failed
  return [
    !total ? '일치하는 내용이 없어요.' : order ? `${total}개 중 ${order}번째` : `${total}개 찾음`,
    unread ? `글자 정보가 없는 ${unread}쪽은 찾지 못해요.` : '',
  ].filter(Boolean).join(total ? ' · ' : ' ')
}

export function PdfSearchBar({ search, input, onClose }: { search: PdfSearch; input: RefObject<HTMLInputElement | null>; onClose: () => void }) {
  return (
    <form
      role="search" aria-label="PDF 본문 검색" className="flex w-full flex-wrap items-center gap-x-1 border-t border-line pt-2"
      onSubmit={(e) => { e.preventDefault(); search.go(1) }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); onClose() }
        if (e.key === 'Enter' && e.shiftKey && e.target === input.current) { e.preventDefault(); search.go(-1) }
      }}
    >
      <TextInput
        ref={input} autoFocus value={search.query} onChange={(e) => search.setQuery(e.target.value)} aria-label="본문에서 찾을 말" placeholder="본문에서 찾기"
        maxLength={100} autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="search" className="!h-11 !w-auto min-w-0 flex-1 sm:max-w-md"
      />
      <p role="status" aria-live={search.scan?.done ? 'polite' : 'off'} className="order-last w-full pt-1 text-caption text-muted tabular-nums sm:order-none sm:w-auto sm:min-w-0 sm:flex-1 sm:px-3 sm:pt-0">{message(search)}</p>
      <Button variant="quiet" size="icon" aria-label="이전 결과" disabled={!search.total} onClick={() => search.go(-1)}><ChevronUp size={22} /></Button>
      <Button variant="quiet" size="icon" aria-label="다음 결과" disabled={!search.total} onClick={() => search.go(1)}><ChevronDown size={22} /></Button>
      <Button variant="quiet" size="icon" aria-label="검색 닫기" onClick={onClose}><X size={20} /></Button>
    </form>
  )
}
