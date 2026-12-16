import { useEffect, useRef, useState, useMemo } from 'react'
import { Bookmark, List, LayoutGrid, X, Search, ChevronUp, ChevronDown, BookOpen } from 'lucide-react'
import type { Book, PageInfo, Section, Go } from './types'
import { Page } from './Page'
import { IconButton } from './ui'

type NavProps = {
  book: Book
  pages: PageInfo[]
  sections: Section[]
  page: number
  bookmarks: number[]
  go: Go
  close: () => void
}
export function Navigation({ book, pages, sections, page, bookmarks, go, close }: NavProps) {
  const [tab, setTab] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const current = list.current?.querySelector('[aria-current="page"]')
    if (current) current.scrollIntoView({ block: 'nearest' })
  }, [page, tab])
  return (
    <aside className="nav" aria-label="Document navigation">
      <div className="nav-tabs">
        {[LayoutGrid, List, Bookmark].map((Icon, i) => (
          <IconButton
            icon={Icon}
            key={i}
            size={19}
            label={['Thumbnails', 'Outline', 'Bookmarks'][i]}
            active={tab === i}
            onClick={() => setTab(i)}
          />
        ))}
        <IconButton className="small-only" icon={X} label="Close navigation" onClick={close} />
      </div>
      <div className={'nav-list ' + (tab === 0 ? 'thumb-list' : '')} ref={list}>
        {tab === 0 &&
          Array.from({ length: book.pdf.numPages }, (_, i) => {
            const size = pages[i] ?? book.firstSize
            const scale = Math.min(108 / size.width, 158 / size.height)
            return (
              <button
                className="thumb"
                key={i}
                aria-label={'Page ' + (i + 1)}
                aria-current={page === i + 1 ? 'page' : undefined}
                onClick={() => go(i + 1)}
              >
                <div className="frame">
                  <Page
                    pdf={book.pdf}
                    page={i + 1}
                    width={size.width * scale}
                    height={size.height * scale}
                    rotation={0}
                    thumbnail
                  />
                </div>
                <span>{i + 1}</span>
                {bookmarks.includes(i + 1) && (
                  <Bookmark className="flag" size={16} fill="currentColor" />
                )}
              </button>
            )
          })}
        {tab === 1 &&
          (sections.length ? (
            sections.map((s, i) => (
              <button
                key={i}
                className="nav-line"
                aria-current={s.page === page ? 'page' : undefined}
                style={{ paddingLeft: 12 + Math.min(s.depth, 4) * 10 }}
                onClick={() => go(s.page)}
              >
                {s.title}
                <small>{s.page}</small>
              </button>
            ))
          ) : (
            <div className="empty">
              <BookOpen />
              This PDF has no outline.
            </div>
          ))}
        {tab === 2 &&
          (bookmarks.length ? (
            bookmarks.map((n) => (
              <button
                className="nav-line"
                key={n}
                aria-current={n === page ? 'page' : undefined}
                onClick={() => go(n)}
              >
                Page {n}
                <Bookmark size={15} />
              </button>
            ))
          ) : (
            <div className="empty">
              <Bookmark />
              Use the bookmark tool to save a page here.
            </div>
          ))}
      </div>
    </aside>
  )
}

export function SearchBox({
  pages,
  count,
  go,
  query,
  setQuery,
  close,
}: {
  pages: PageInfo[]
  count: number
  go: Go
  query: string
  setQuery: (s: string) => void
  close: () => void
}) {
  const [index, setIndex] = useState(0)
  const hits = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return []
    return pages.flatMap((p, i) => {
      const text = p.text.toLowerCase(),
        items: { page: number; occurrence: number }[] = []
      for (let j = text.indexOf(term); j !== -1; j = text.indexOf(term, j + term.length))
        items.push({ page: i + 1, occurrence: items.length })
      return items
    })
  }, [pages, query])
  const match = hits[index]
  const number = match?.page,
    occurrence = match?.occurrence
  useEffect(() => {
    if (number) go(number, query.trim(), occurrence)
  }, [number, occurrence, query, go])
  function move(delta: number) {
    if (hits.length) setIndex((index + delta + hits.length) % hits.length)
  }
  return (
    <div className="find-box row" role="search">
      <Search size={16} />
      <input
        autoFocus
        aria-label="Find in PDF"
        placeholder="Find in PDF"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setIndex(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') move(e.shiftKey ? -1 : 1)
        }}
      />
      <span role="status">
        {query.trim() &&
          (hits.length
            ? index + 1 + ' / ' + hits.length
            : pages.length < count
              ? 'Indexing…'
              : 'No results')}
      </span>
      <IconButton
        icon={ChevronUp}
        disabled={!hits.length}
        label="Previous result"
        onClick={() => move(-1)}
      />
      <IconButton
        icon={ChevronDown}
        disabled={!hits.length}
        label="Next result"
        onClick={() => move(1)}
      />
      <IconButton icon={X} label="Close search" onClick={close} />
    </div>
  )
}
