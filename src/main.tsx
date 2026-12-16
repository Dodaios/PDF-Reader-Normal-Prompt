import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { FileUp, LoaderCircle, FolderOpen, X } from 'lucide-react'
import { openBook, type PasswordRequest } from './pdf'
import type { Book } from './types'
import { Reader } from './Reader'
import { IconButton, Modal } from './ui'
import '@fontsource-variable/geist'
import './styles.css'

function App() {
  const [book, setBook] = useState<Book>()
  const [busy, setBusy] = useState(true)
  const [password, ask] = useState<PasswordRequest | null>(null)
  const [error, setError] = useState('')
  const [drag, dragging] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const dirty = useRef(false)
  const setDirty = useCallback((value: boolean) => {
    dirty.current = value
  }, [])

  async function load(pdf: File | null) {
    if (dirty.current && !window.confirm('Open another document and discard your unsaved PDF edits?'))
      return
    pending.current?.abort()
    const control = new AbortController()
    pending.current = control
    setBusy(true)
    setError('')
    ask(null)
    try {
      const doc = await openBook(pdf, control.signal, ask)
      if (control.signal.aborted) {
        void doc.pdf.loadingTask.destroy()
        return
      }
      dirty.current = false
      setBook(doc)
      document.title = doc.name + ' · Folio'
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      if (!control.signal.aborted)
        setError(
          pdf
            ? 'Could not open this file. Choose a valid, readable PDF.'
            : 'Could not load the sample. Open a PDF from your device.',
        )
    } finally {
      if (!control.signal.aborted) {
        setBusy(false)
        ask(null)
      }
    }
  }
  useEffect(() => {
    void load(null)
    return () => pending.current?.abort()
  }, [])
  useEffect(
    () => () => {
      if (book) void book.pdf.loadingTask.destroy().catch(() => {})
    },
    [book],
  )
  function choose() {
    file.current?.click()
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'o' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        choose()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div
      className="app"
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) dragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) dragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragging(false)
        if (e.dataTransfer.files[0]) void load(e.dataTransfer.files[0])
      }}
    >
      <input
        type="file"
        accept=".pdf,application/pdf"
        aria-label="Choose a PDF"
        hidden
        ref={file}
        onChange={(e) => {
          const pdf = e.target.files?.[0]
          e.target.value = ''
          if (pdf) void load(pdf)
        }}
      />
      {book ? (
        <Reader
          key={book.pdf.loadingTask.docId}
          book={book}
          choose={choose}
          sample={() => void load(null)}
          dirty={setDirty}
        />
      ) : (
        <div className="startup">
          <img src="./folio.svg" alt="" width="42" />
          <h1>Folio</h1>
          {!busy && (
            <button className="primary" onClick={choose}>
              <FolderOpen size={18} />
              Open PDF
            </button>
          )}
        </div>
      )}
      {busy && !password && (
        <div className="toast" role="status">
          <LoaderCircle className="spin" size={16} />
          Opening PDF…
        </div>
      )}
      {error && (
        <div className="toast" role="alert">
          {error}
          <IconButton label="Dismiss error" icon={X} onClick={() => setError('')} />
        </div>
      )}
      {drag && (
        <div className="drop">
          <FileUp size={40} />
          Drop PDF to open
        </div>
      )}
      {password && (
        <Modal title="Unlock PDF" close={password.cancel}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              password.respond(String(new FormData(e.currentTarget).get('password')))
            }}
          >
            <label>
              {password.retry ? 'Incorrect password. Try again.' : 'This PDF is password protected.'}
              <input name="password" autoFocus required type="password" placeholder="Password" />
            </label>
            <button className="primary">Unlock</button>
          </form>
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
