import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  type PointerEvent,
} from 'react'
import { Highlighter, Sparkles, StickyNote, PencilLine, Undo2, Redo2, Download } from 'lucide-react'
import { useRevisions } from './revisions'
import { occurrences, type Change } from './changes'
import type { Book, Clip, Go, Jump, Mark, Mode, Tool } from './types'
import { useIndex, useMedia, useReading, useSize } from './hooks'
import { clamp, dimensions, relativeRect, rotate, rotateRect } from './geometry'
import { download } from './pdf'
import { Page } from './Page'
import { Navigation, SearchBox } from './Navigation'
import { Toolbar } from './Toolbar'
import { Assistant } from './Assistant'
import { ModelSettings } from './ModelSettings'
import { rememberLocal, restoreLocal } from './providers'
import { Editor, Notes, Tools } from './Marks'
import { Modal, IconButton } from './ui'

const gap = 22
const levels = [20, 25, 33, 50, 67, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300, 350, 400]
type Panel = 'chat' | 'notes'
type Selection = Clip & { left: number; top: number }

export function Reader({
  book: original,
  dirty,
  choose,
  sample,
}: {
  book: Book
  dirty: (value: boolean) => void
  choose: () => void
  sample: () => void
}) {
  const revisions = useRevisions(original, dirty)
  const { book } = revisions
  const [editing, setEditing] = useState(false)
  const count = book.pdf.numPages
  const { pages, sections } = useIndex(book)
  const { prefs, setPrefs, initial, saved } = useReading(original)
  const { page, bookmarks, marks } = prefs
  const [nav, showNav] = useState(true),
    [chat, showChat] = useState(true)
  const [drawer, openDrawer] = useState<'left' | 'right' | null>(null)
  const [focus, full] = useState(false)
  const compact = useMedia('(max-width: 1030px)')
  const mobile = useMedia('(max-width: 740px)')
  const left = !focus && (compact ? drawer === 'left' : nav),
    right = !focus && (compact ? drawer === 'right' : chat)
  const [tab, setTab] = useState<Panel>('chat')
  const [model, pickModel] = useState(restoreLocal)
  const [modal, openModal] = useState<'keys' | 'models' | null>(null)
  const [editor, edit] = useState<Mark>()
  const [tool, setTool] = useState<Tool>('select')
  const [selection, select] = useState<Selection>()
  const [clip, setClip] = useState<Clip>()
  const [message, setMessage] = useState('')
  const [find, search] = useState(false)
  const [query, setQuery] = useState('')
  const [jump, setJump] = useState<Jump | undefined>({ page: initial.current })
  const [mode, change] = useState<Mode>('auto')
  const [rotation, turn] = useState(0)
  const view = useRef<HTMLDivElement>(null)
  const size = useSize(view)
  const drag = useRef<{ x: number; y: number } | undefined>(undefined)
  const timer = useRef<number>(undefined)
  const margin = mobile ? 12 : 28
  const base = dimensions(book.firstSize, rotation)
  const fitWidth = Math.max(1, size.width - 2 * margin) / base.width
  const factor =
    mode === 'width'
      ? fitWidth
      : mode === 'fit'
        ? Math.min(fitWidth, Math.max(1, size.height - 2 * margin - 54) / base.height)
        : mode === 'auto'
          ? Math.min(4 / 3, fitWidth)
          : mode / 75
  const zoom = Math.round(factor * 75)
  const layout = useMemo(() => {
    let top = margin,
      maxWidth = 0
    const frames = Array.from({ length: count }, (_, i) => {
      const dim = dimensions(pages[i] ?? book.firstSize, rotation)
      const width = dim.width * factor,
        height = dim.height * factor
      const frame = { top, width, height }
      top += height + gap
      maxWidth = Math.max(maxWidth, width)
      return frame
    })
    return { frames, height: top + 70, width: maxWidth + 2 * margin }
  }, [count, pages, factor, rotation, book.firstSize, margin])
  const prior = useRef<{ layout: typeof layout; jump?: Jump }>(null)
  useLayoutEffect(() => {
    const box = view.current
    if (!box || !size.width) return
    const before = prior.current
    if (jump && before?.jump !== jump) {
      const target = layout.frames[jump.page - 1]
      box.scrollTop =
        target.top - margin + (jump.y ? Math.max(0, jump.y * target.height - box.clientHeight / 3) : 0)
      box.scrollLeft = Math.max(0, (layout.width - box.clientWidth) / 2)
    } else if (before && before.layout !== layout) {
      const old = before.layout.frames[page - 1],
        next = layout.frames[page - 1]
      const fraction = (box.scrollTop + margin - old.top) / old.height
      box.scrollTop = next.top - margin + fraction * next.height
      if (old.width !== next.width) box.scrollLeft = Math.max(0, (layout.width - box.clientWidth) / 2)
    }
    prior.current = { layout, jump }
  }, [jump, layout, size.width, margin, page])

  function scrolled() {
    select(undefined)
    const el = view.current!
    const point = el.scrollTop + Math.min(el.clientHeight * 0.35, layout.frames[page - 1].height * 0.65)
    const current = layout.frames.findLastIndex((f) => f.top <= point) + 1 || 1
    if (page !== current) setPrefs((p) => ({ ...p, page: current }))
  }
  const go = useCallback<Go>(
    (n, text, occurrence, y) => {
      const dest = clamp(n, 1, count)
      setJump({ page: dest, text, occurrence, y })
      setPrefs((p) => ({ ...p, page: dest }))
      openDrawer(null)
      select(undefined)
    },
    [count, setPrefs],
  )

  function zoomBy(d: number) {
    change(
      (d > 0 ? levels.find((x) => x > zoom) : levels.findLast((x) => x < zoom)) ?? (d > 0 ? 400 : 20),
    )
  }
  const notice = useCallback((text: string) => {
    setMessage(text)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 3000)
  }, [])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const bookmark = useCallback(
    (n: number, add = false) => {
      setPrefs((p) => {
        const set = new Set(p.bookmarks)
        if (!add && set.has(n)) set.delete(n)
        else set.add(n)
        return { ...p, bookmarks: [...set].sort((a, b) => a - b) }
      })
    },
    [setPrefs],
  )
  function toggleNav() {
    full(false)
    if (compact) openDrawer(left ? null : 'left')
    else showNav(!left)
  }
  function toggleChat() {
    full(false)
    if (compact) openDrawer(right ? null : 'right')
    else showChat(!right)
  }
  function toggleSearch() {
    if (find) {
      search(false)
      setQuery('')
      setJump(undefined)
    } else {
      openDrawer(null)
      search(true)
    }
  }
  function showRevision(n: number, after?: string) {
    setClip(undefined)
    setEditing(false)
    setQuery('')
    search(false)
    setTool('select')
    go(n, after)
  }
  async function apply(changes: Change[]) {
    await revisions.apply(changes, pages)
    showRevision(changes[0].page, changes[0].after)
    notice('PDF updated. Download a copy to keep your edits.')
  }
  async function history(direction: 1 | -1) {
    if (revisions.busy) return
    try {
      showRevision(await revisions.step(direction))
      notice(direction === 1 ? 'Edit restored' : 'Edit undone')
    } catch {
      notice('Could not restore this revision.')
    }
  }
  function sendSelection(asEdit: boolean) {
    setClip(selection)
    setEditing(asEdit)
    select(undefined)
    window.getSelection()?.removeAllRanges()
    setTab('chat')
    if (!right) toggleChat()
  }
  function save(mark: Mark) {
    setPrefs((p) => ({ ...p, marks: [...p.marks.filter((m) => m.id !== mark.id), mark] }))
    edit(undefined)
    if (!saved) notice('Storage unavailable. Export to keep changes.')
  }
  async function exportFile() {
    if (!marks.length) return
    try {
      const { exportMarks } = await import('./export')
      await exportMarks(book, marks)
      notice('Annotated copy exported')
    } catch {
      notice('Could not export. Check whether this PDF is encrypted.')
    }
  }

  useEffect(() => {
    const clear = () => {
      if (!window.getSelection()?.toString().trim()) select(undefined)
    }
    document.addEventListener('selectionchange', clear)
    return () => document.removeEventListener('selectionchange', clear)
  }, [])
  function release() {
    if (tool === 'pan') {
      drag.current = undefined
      return
    }
    if (tool === 'note') return
    const range = window.getSelection()
    if (!range?.rangeCount || range.isCollapsed) return
    const quote = range.toString().trim().replace(/\s+/gu, ' ')
    const dom = range.getRangeAt(0)
    const sheet = dom.startContainer.parentElement?.closest<HTMLElement>('.paper')
    if (!quote || !sheet || !sheet.contains(dom.endContainer)) return
    const bounds = sheet.getBoundingClientRect()
    const rects = Array.from(dom.getClientRects())
      .filter((r) => r.width > 1 && r.height > 0)
      .map((r) => rotateRect(relativeRect(r, bounds), -rotation))
    if (!rects.length) return
    const n = Number(sheet.dataset.page)
    const prefix = dom.cloneRange()
    prefix.selectNodeContents(sheet.querySelector('.textLayer')!)
    prefix.setEnd(dom.startContainer, dom.startOffset)
    const occurrence = occurrences(prefix.toString(), quote).length
    const region = { quote, rects, page: n, occurrence }
    if (tool === 'highlight') {
      save({ ...region, id: crypto.randomUUID(), note: '', color: '#ffdf64' })
      range.removeAllRanges()
      return
    }
    const box = dom.getBoundingClientRect()
    select({
      ...region,
      left: clamp(box.left + box.width / 2, 125, window.innerWidth - 125),
      top: Math.max(64, box.top - 48),
    })
  }
  function markSelection(note: boolean) {
    if (!selection) return
    const mark: Mark = {
      id: crypto.randomUUID(),
      page: selection.page,
      rects: selection.rects,
      quote: selection.quote,
      note: '',
      color: '#ffdf64',
    }
    window.getSelection()?.removeAllRanges()
    if (note) edit(mark)
    else save(mark)
    select(undefined)
  }
  function press(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    if (tool === 'pan') {
      const box = view.current!
      box.setPointerCapture(e.pointerId)
      drag.current = { x: e.clientX + box.scrollLeft, y: e.clientY + box.scrollTop }
    } else if (tool === 'note') {
      const paper = (e.target as Element).closest<HTMLElement>('.paper')
      if (!paper || (e.target as Element).closest('button')) return
      const r = paper.getBoundingClientRect()
      const xy = rotate(
        {
          x: clamp((e.clientX - r.left) / r.width, 0, 0.96),
          y: clamp((e.clientY - r.top) / r.height, 0, 0.96),
        },
        -rotation,
      )
      edit({
        page: Number(paper.dataset.page),
        rects: [{ ...xy, w: 0, h: 0 }],
        id: crypto.randomUUID(),
        quote: '',
        note: '',
        color: '#ffdf64',
      })
      setTool('select')
    }
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (modal || editor || document.querySelector('dialog[open]')) return
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        openDrawer(null)
        search(true)
        document.querySelector<HTMLInputElement>('.find-box input')?.select()
        return
      }
      if (e.key === 'Escape') {
        if (selection) {
          select(undefined)
          window.getSelection()?.removeAllRanges()
        } else if (drawer) openDrawer(null)
        else if (find) {
          search(false)
          setQuery('')
          setJump(undefined)
        } else if (focus) full(false)
        else {
          setTool('select')
          setJump(undefined)
        }
        return
      }
      if (
        (e.target as HTMLElement).closest('input,textarea,[contenteditable]') ||
        ctrl ||
        e.altKey ||
        drawer
      )
        return
      if (['ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault()
        go(
          e.key === 'Home'
            ? 1
            : e.key === 'End'
              ? count
              : page + (['ArrowRight', 'PageDown'].includes(e.key) ? 1 : -1),
        )
      }
      if (e.key === 'b') bookmark(page)
      if (e.key === '?') openModal('keys')
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [count, page, go, bookmark, editor, modal, selection, drawer, focus, find])

  return (
    <>
      <Toolbar
        name={book.name}
        page={page}
        count={count}
        go={go}
        zoom={zoom}
        zoomBy={zoomBy}
        mode={mode}
        change={change}
        rotate={() => turn((r) => (r + 90) % 360)}
        choose={choose}
        download={revisions.downloadCopy}
        original={() => download(original.original, original.name)}
        modified={revisions.modified}
        exportFile={() => void exportFile()}
        canExport={!!marks.length}
        sample={sample}
        example={original.sample}
        showNav={left}
        toggleNav={toggleNav}
        showChat={right}
        toggleChat={toggleChat}
        find={toggleSearch}
        shortcuts={() => openModal('keys')}
        models={() => openModal('models')}
      />
      <main>
        {compact && (left || right) && (
          <button aria-label="Close panel" className="shade" onClick={() => openDrawer(null)} />
        )}
        {left && (
          <Navigation
            book={book}
            page={page}
            pages={pages}
            go={go}
            sections={sections}
            bookmarks={bookmarks}
            close={toggleNav}
          />
        )}
        <section className="desk" aria-label="Reader">
          {(revisions.modified || revisions.canRedo) && (
            <div className="revision-bar row">
              <span>
                {revisions.unsaved ? 'Edited' : revisions.modified ? 'Downloaded' : 'Original'}
              </span>
              <IconButton
                icon={Undo2}
                label="Undo PDF edit"
                disabled={!revisions.canUndo || revisions.busy}
                onClick={() => void history(-1)}
              />
              <IconButton
                icon={Redo2}
                label="Redo PDF edit"
                disabled={!revisions.canRedo || revisions.busy}
                onClick={() => void history(1)}
              />
              {revisions.modified && (
                <button className="primary" onClick={revisions.downloadCopy}>
                  <Download size={15} />
                  Save PDF
                </button>
              )}
            </div>
          )}
          {find && (
            <SearchBox
              pages={pages}
              count={count}
              go={go}
              query={query}
              setQuery={(text) => {
                setQuery(text)
                setJump(undefined)
              }}
              close={toggleSearch}
            />
          )}
          <div
            className={'view ' + tool}
            tabIndex={0}
            aria-label="PDF pages"
            ref={view}
            onScroll={scrolled}
            onPointerDown={press}
            onPointerMove={(e) => {
              if (drag.current && view.current?.hasPointerCapture(e.pointerId))
                view.current.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY)
            }}
            onPointerCancel={() => {
              drag.current = undefined
            }}
            onPointerUp={release}
          >
            {size.width > 0 && (
              <div
                className="sheets"
                style={{
                  width: layout.width,
                  height: Math.max(layout.height, layout.frames[count - 1].top - margin + size.height),
                }}
              >
                {layout.frames.map((frame, i) => (
                  <div className="sheet" key={i} style={frame}>
                    <Page
                      {...frame}
                      pdf={book.pdf}
                      page={i + 1}
                      rotation={rotation}
                      marks={marks.filter((m) => m.page === i + 1)}
                      focus={jump?.page === i + 1 ? jump : undefined}
                      query={query}
                      edit={edit}
                      go={go}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
          <Tools
            tool={tool}
            set={setTool}
            bookmarked={bookmarks.includes(page)}
            bookmark={() => bookmark(page)}
            focus={focus}
            toggle={() => full(!focus)}
          />
        </section>
        <div className={'chat-shell ' + (right ? '' : 'closed')}>
          <Assistant
            key={book.key}
            editing={editing}
            setEditing={setEditing}
            apply={apply}
            applying={revisions.busy}
            pages={pages}
            count={count}
            current={page}
            go={go}
            bookmark={(n) => bookmark(n, true)}
            hide={toggleChat}
            model={model}
            settings={() => openModal('models')}
            tab={tab}
            setTab={setTab}
            clip={clip}
            clearClip={() => setClip(undefined)}
            notice={notice}
            notes={
              <Notes
                marks={marks}
                edit={edit}
                go={go}
                exportFile={() => void exportFile()}
                saved={saved}
              />
            }
          />
        </div>
      </main>
      {selection && (
        <div
          className="selection row"
          style={{ left: clamp(selection.left, 154, window.innerWidth - 154), top: selection.top }}
          onPointerDown={(e) => e.preventDefault()}
        >
          <button onClick={() => sendSelection(false)}>
            <Sparkles size={14} />
            Ask
          </button>
          <button onClick={() => sendSelection(true)}>
            <PencilLine size={14} />
            Edit
          </button>
          <button onClick={() => markSelection(false)}>
            <Highlighter size={14} />
            Highlight
          </button>
          <button onClick={() => markSelection(true)}>
            <StickyNote size={14} />
            Note
          </button>
        </div>
      )}
      {editor && (
        <Editor
          mark={editor}
          close={() => edit(undefined)}
          save={save}
          existing={marks.some((m) => m.id === editor.id)}
          remove={(mark) => {
            setPrefs((p) => ({ ...p, marks: p.marks.filter((m) => m.id !== mark.id) }))
            edit(undefined)
          }}
        />
      )}
      {modal === 'models' && (
        <ModelSettings
          model={model}
          pick={(choice) => {
            rememberLocal(choice)
            pickModel(choice)
            openModal(null)
            notice('Using ' + choice.label)
          }}
          close={() => openModal(null)}
        />
      )}
      {modal === 'keys' && (
        <Modal title="Keyboard shortcuts" close={() => openModal(null)}>
          {[
            ['Open PDF', 'Ctrl / ⌘ O'],
            ['Search document', 'Ctrl / ⌘ F'],
            ['Previous / next page', '← / →'],
            ['First / last page', 'Home / End'],
            ['Bookmark page', 'B'],
            ['Exit tool or panel', 'Esc'],
            ['Shortcuts', '?'],
          ].map(([label, key]) => (
            <div key={label} className="row spread shortcut">
              {label}
              <kbd>{key}</kbd>
            </div>
          ))}
        </Modal>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </>
  )
}
