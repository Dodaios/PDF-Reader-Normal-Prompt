import { useState } from 'react'
import {
  Bookmark,
  Check,
  Hand,
  Highlighter,
  Maximize,
  Minimize,
  MousePointer2,
  StickyNote,
  Trash2,
} from 'lucide-react'
import { IconButton, Modal } from './ui'
import type { Go, Mark, Tool } from './types'

const colors = ['#ffdf64', '#ffac8b', '#a1e5c1', '#9dcdff', '#d9b8ff']
export function Tools({
  tool,
  set,
  bookmarked,
  bookmark,
  focus,
  toggle,
}: {
  tool: Tool
  set: (tool: Tool) => void
  bookmarked: boolean
  bookmark: () => void
  focus: boolean
  toggle: () => void
}) {
  return (
    <div className="tools row" aria-label="Reading tools" role="toolbar">
      <IconButton
        label="Select text"
        icon={MousePointer2}
        active={tool === 'select'}
        onClick={() => set('select')}
      />
      <IconButton label="Pan" icon={Hand} active={tool === 'pan'} onClick={() => set('pan')} />
      <span className="divider" />
      <IconButton
        label="Highlight text"
        icon={Highlighter}
        active={tool === 'highlight'}
        onClick={() => set('highlight')}
      />
      <IconButton
        label="Add note"
        icon={StickyNote}
        active={tool === 'note'}
        onClick={() => set('note')}
      />
      <IconButton
        label={bookmarked ? 'Remove bookmark' : 'Bookmark page'}
        icon={Bookmark}
        active={bookmarked}
        onClick={bookmark}
      />
      <span className="divider" />
      <IconButton
        label={focus ? 'Exit focus mode' : 'Focus mode'}
        icon={focus ? Minimize : Maximize}
        active={focus}
        onClick={toggle}
      />
    </div>
  )
}

export function Editor({
  mark,
  close,
  save,
  remove,
  existing,
}: {
  mark: Mark
  close: () => void
  save: (mark: Mark) => void
  remove: (mark: Mark) => void
  existing: boolean
}) {
  const [color, setColor] = useState(mark.color)
  const [note, setNote] = useState(mark.note)
  return (
    <Modal title={(existing ? 'Edit ' : 'Add ') + (mark.quote ? 'highlight' : 'note')} close={close}>
      {mark.quote && <blockquote>{mark.quote}</blockquote>}
      <div className="colors row">
        {colors.map((c, i) => (
          <button
            key={c}
            aria-label={['Yellow', 'Orange', 'Green', 'Blue', 'Purple'][i]}
            aria-pressed={c === color}
            onClick={() => setColor(c)}
            style={{ background: c }}
          >
            {color === c && <Check size={16} />}
          </button>
        ))}
      </div>
      <textarea
        autoFocus
        aria-label="Note"
        placeholder={mark.quote ? 'Add a note (optional)' : 'Write a note…'}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={4}
        maxLength={5000}
      />
      <div className="row spread">
        {existing ? (
          <button className="delete" onClick={() => remove(mark)}>
            <Trash2 size={16} />
            Delete
          </button>
        ) : (
          <button className="secondary" onClick={close}>
            Cancel
          </button>
        )}
        <button
          className="primary"
          disabled={!mark.quote && !note.trim()}
          onClick={() => save({ ...mark, color, note: note.trim() })}
        >
          Save
        </button>
      </div>
    </Modal>
  )
}

export function Notes({
  marks,
  edit,
  go,
  exportFile,
  saved,
}: {
  marks: Mark[]
  edit: (mark: Mark) => void
  go: Go
  exportFile: () => void
  saved: boolean
}) {
  return (
    <section className="notes">
      {!marks.length ? (
        <div className="empty">
          <StickyNote />
          Select text to highlight a passage or use the note tool to add a comment.
        </div>
      ) : (
        <>
          <div className="note-list">
            {marks
              .slice()
              .sort((a, b) => a.page - b.page)
              .map((mark) => (
                <article key={mark.id} style={{ borderLeftColor: mark.color }}>
                  <button
                    className="note-content"
                    onClick={() => go(mark.page, undefined, undefined, mark.rects[0].y)}
                  >
                    {mark.quote && <q>{mark.quote}</q>}
                    {mark.note && <p>{mark.note}</p>}
                  </button>
                  <div className="row spread">
                    <span>Page {mark.page}</span>
                    <button onClick={() => edit(mark)}>Edit</button>
                  </div>
                </article>
              ))}
          </div>
          <small>
            {saved
              ? 'Saved in this browser. Reopen this PDF to see your notes.'
              : 'Browser storage unavailable. Export to keep your notes.'}
          </small>
          <button className="primary" onClick={exportFile}>
            Export annotated PDF
          </button>
        </>
      )}
    </section>
  )
}
