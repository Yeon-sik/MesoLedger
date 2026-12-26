import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'

const PAGE_SIZE = 30

/** Keep long histories responsive without truncating searches or the CSV export. */
export function Paged<T>({
  rows,
  children,
  selection,
}: {
  rows: readonly T[]
  children: (rows: readonly T[]) => ReactNode
  selection?: { current: T | undefined; select: (row: T) => void }
}) {
  const [index, setIndex] = useState(0)
  const pages = Math.ceil(rows.length / PAGE_SIZE)
  const page = selection
    ? Math.floor(
        Math.max(0, selection.current === undefined ? 0 : rows.indexOf(selection.current)) / PAGE_SIZE,
      )
    : Math.min(index, Math.max(0, pages - 1))
  function navigate(target: number) {
    if (selection) selection.select(rows[target * PAGE_SIZE])
    else setIndex(target)
  }
  return (
    <>
      {children(rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE))}
      {pages > 1 && (
        <nav className="entry-pager" aria-label="목록 페이지">
          <button
            type="button"
            disabled={!page}
            onClick={() => navigate(page - 1)}
            aria-label="이전 페이지"
          >
            <ChevronLeft size={16} />
          </button>
          <span aria-live="polite">
            {page + 1} / {pages}
          </span>
          <button
            type="button"
            disabled={page + 1 >= pages}
            onClick={() => navigate(page + 1)}
            aria-label="다음 페이지"
          >
            <ChevronRight size={16} />
          </button>
        </nav>
      )}
    </>
  )
}
