import { useState, useRef, useEffect, type ReactNode } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  AlignLeft,
  CheckCheck,
  ChevronDown,
  Copy,
  FileText,
  Files,
  Layers,
  Lightbulb,
  LockKeyhole,
  MessageSquarePlus,
  PanelRightClose,
  Settings2,
  Sparkles,
  Square,
  StickyNote,
  X,
} from 'lucide-react'
import type { Go, PageInfo, Clip, Notice } from './types'
import { plan, type Answer, type Turn, type Context } from './agent'
import { askModel, listModels } from './model'
import { IconButton, Modal, useDismiss } from './ui'

function Emblem() {
  return (
    <svg
      viewBox="-60 -60 120 120"
      className="emblem"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
    >
      {Array.from({ length: 42 }, (_, i) => {
        const theta = (2 * Math.PI * i) / 42
        return (
          <ellipse
            key={i}
            cx={14 + 3 * Math.sin(theta * 3)}
            cy="0"
            rx={31 + 6 * Math.cos(theta * 3)}
            ry="18"
            transform={
              'rotate(' + (i * 360) / 42 + ') rotate(' + (31 + 11 * Math.sin(theta * 3)) + ',14,0)'
            }
          />
        )
      })}
    </svg>
  )
}

export function ModelSettings({
  model,
  pick,
  close,
}: {
  model: string
  pick: (value: string) => void
  close: () => void
}) {
  const [models, setModels] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  async function connect() {
    abort.current?.abort()
    abort.current = new AbortController()
    setStatus('Checking local models…')
    try {
      const names = await listModels(AbortSignal.any([abort.current.signal, AbortSignal.timeout(6000)]))
      setModels(names)
      setStatus(names.length ? '' : 'No local models found. Install a local model in Ollama.')
    } catch {
      setStatus('Could not reach Ollama. Check the service and its allowed origins.')
    }
  }
  return (
    <Modal title="Assistant settings" close={close}>
      <p>Choose how to answer questions in this document.</p>
      <button className="model-option" onClick={() => pick('')}>
        <span>
          <strong>Built-in agent</strong>
          <small>Search, extract, compare and quiz in this browser.</small>
        </span>
        {!model && <CheckCheck />}
      </button>
      <h3>Local Ollama</h3>
      <p>
        For generated answers, connect to Ollama at 127.0.0.1:11434. After you select a model,
        questions, recent context and relevant PDF text will be sent to that service. Check the quoted
        sources before relying on answers.
      </p>
      {models.map((m) => (
        <button className="model-option" key={m} onClick={() => pick(m)}>
          {m}
          {model === m && <CheckCheck />}
        </button>
      ))}
      {status && <p role="status">{status}</p>}
      <button className="secondary" onClick={connect}>
        Find local models
      </button>
    </Modal>
  )
}

function Reply({ result, go, notice }: { result: Answer; go: Go; notice: Notice }) {
  const { title, parts, steps } = result
  return (
    <article className="reply">
      <div className="row spread">
        <strong className="row">
          <Sparkles size={16} />
          Assistant
        </strong>
        <IconButton
          label="Copy answer"
          size={15}
          icon={Copy}
          onClick={() => {
            void navigator.clipboard
              .writeText(
                [title, ...parts.map((p) => (p.answer ?? p.quote) + ' (p. ' + p.page + ')')].join('\n'),
              )
              .then(
                () => notice('Answer copied'),
                () => notice('Clipboard unavailable'),
              )
          }}
        />
      </div>
      {!!steps.length && (
        <details className="steps">
          <summary>
            {steps.length} {steps.length === 1 ? 'step' : 'steps'}
          </summary>
          {steps.map((s, i) => (
            <div key={i}>{s}</div>
          ))}
        </details>
      )}
      <h3>{title}</h3>
      {parts.map(({ page, quote, prompt, answer }, i) => (
        <div className="passage" key={i}>
          {prompt ? (
            <>
              {prompt}
              <details>
                <summary>Show answer</summary>
                {answer}
              </details>
            </>
          ) : answer ? (
            <>
              {answer}
              <details>
                <summary>Supporting quote</summary>
                {quote}
              </details>
            </>
          ) : (
            '“' + quote + '”'
          )}
          <button className="citation" onClick={() => go(page, quote)} title={quote}>
            <FileText size={13} />
            Page {page}
          </button>
        </div>
      ))}
    </article>
  )
}

type Props = {
  pages: PageInfo[]
  count: number
  current: number
  go: Go
  bookmark: (page: number) => void
  hide: () => void
  model: string
  settings: () => void
  notes: ReactNode
  tab: 'chat' | 'notes'
  setTab: (t: 'chat' | 'notes') => void
  clip?: Clip
  clearClip: () => void
  notice: Notice
}
const suggestions = [
  ['Summarize document', AlignLeft],
  ['Find key takeaways', Lightbulb],
  ['Quiz me', Layers],
] as const

export function Assistant({
  pages,
  count,
  current,
  go,
  bookmark,
  hide,
  model,
  settings,
  notes,
  tab,
  setTab,
  clip,
  clearClip,
  notice,
}: Props) {
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, update] = useState('')
  const [scope, setScope] = useState<Context['scope']>('all')
  const [options, showOptions] = useState(false)
  const [progress, setProgress] = useState('')
  const [asking, setAsking] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const cancel = useRef<AbortController | null>(null)
  const menu = useDismiss(options, () => showOptions(false))
  const ready = pages.length === count
  const working = !!progress
  useEffect(() => {
    if (clip) area.current?.focus()
  }, [clip])
  useEffect(() => () => cancel.current?.abort(), [])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [turns, asking, tab])

  async function send(input: string) {
    const query = input.trim()
    if (!query || !ready || cancel.current) return
    update('')
    setAsking(query)
    setProgress('Reading document')
    const controller = new AbortController()
    cancel.current = controller
    const ctx: Context = {
      pages,
      current,
      scope: /\b(this|current) page\b/i.test(query) ? 'page' : scope,
      selection: clip,
    }
    clearClip()
    const previous = turns.at(-1)
    try {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const local = plan(query, ctx, previous)
      let result = local
      if (
        model &&
        !local.action &&
        !local.parts.some((p) => p.prompt) &&
        !local.title.includes('OCR')
      ) {
        try {
          result = await askModel(
            model,
            query,
            ctx,
            previous,
            setProgress,
            AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
          )
        } catch {
          if (!controller.signal.aborted)
            result = { ...local, title: 'No verified model response. Built-in agent · ' + local.title }
        }
      }
      if (controller.signal.aborted) return
      if (result.action?.type === 'jump') go(result.action.page, result.parts[0]?.quote)
      else if (result.action?.type === 'bookmark') bookmark(result.action.page)
      if (pages.some((p) => p.failed)) result.steps.push('Some pages could not be read.')
      setTurns((items) => [...items, { question: query, result }])
    } finally {
      if (cancel.current === controller) {
        cancel.current = null
        setProgress('')
        setAsking('')
      }
    }
  }

  return (
    <aside className="assistant" aria-label="PDF assistant">
      <div className="side-head row">
        <button className={'row ' + (tab === 'chat' ? 'selected' : '')} onClick={() => setTab('chat')}>
          <Sparkles size={17} />
          Assistant
        </button>
        <button
          className={'row ' + (tab === 'notes' ? 'selected' : '')}
          onClick={() => setTab('notes')}
        >
          <StickyNote size={16} />
          Notes
        </button>
        <div className="spacer" />
        {tab === 'chat' && !!turns.length && (
          <IconButton
            icon={MessageSquarePlus}
            label="New chat"
            onClick={() => {
              cancel.current?.abort()
              setTurns([])
              clearClip()
              update('')
            }}
          />
        )}
        <IconButton icon={PanelRightClose} label="Hide assistant" onClick={hide} />
      </div>
      {tab === 'notes' ? (
        notes
      ) : (
        <>
          {!turns.length && !asking ? (
            <div className="greeting">
              <Emblem />
              <h2>Ask this PDF</h2>
              <p>
                Get answers with page references,
                <br />
                or start with a suggestion.
              </p>
              <div className="suggestions">
                {suggestions.map(([title, Icon]) => (
                  <button
                    key={title}
                    className="row"
                    disabled={!ready}
                    onClick={() => void send(title)}
                  >
                    <Icon size={17} />
                    {title}
                    <ArrowUpRight size={16} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="conversation" role="log" ref={scroll}>
              {turns.map(({ question, result }, i) => (
                <div key={i}>
                  <div className="question">{question}</div>
                  <Reply result={result} go={go} notice={notice} />
                </div>
              ))}
              {asking && (
                <>
                  <div className="question">{asking}</div>
                  <div className="working row">
                    <Sparkles size={16} />
                    {progress}
                  </div>
                </>
              )}
            </div>
          )}
          <div className="composer-wrap">
            <div className="composer">
              {clip && (
                <div className="clip row">
                  <span>{clip.quote}</span>
                  <IconButton icon={X} size={15} label="Remove selection" onClick={clearClip} />
                </div>
              )}
              <textarea
                ref={area}
                rows={2}
                placeholder={
                  ready ? 'Ask a question…' : 'Reading ' + pages.length + ' of ' + count + ' pages…'
                }
                aria-label="Ask a question"
                maxLength={3000}
                value={question}
                onChange={(e) => update(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void send(question)
                  }
                }}
              />
              <div className="row spread">
                <div className="menu-anchor" ref={menu}>
                  {clip ? (
                    <span className="scope">Selection · p. {clip.page}</span>
                  ) : (
                    <button
                      className="scope row"
                      aria-label="Question scope"
                      onClick={() => showOptions(!options)}
                    >
                      {scope === 'all' ? <Files size={15} /> : <FileText size={15} />}
                      {scope === 'all' ? 'Whole document' : 'Current page'}
                      <ChevronDown size={13} />
                    </button>
                  )}
                  {options && (
                    <div className="menu scope-options">
                      {(['all', 'page'] as const).map((s) => (
                        <button
                          key={s}
                          onClick={() => {
                            setScope(s)
                            showOptions(false)
                          }}
                        >
                          {s === 'page' ? 'Current page' : 'Whole document'}
                          {s === scope && <CheckCheck size={15} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <IconButton
                  className="send"
                  icon={working ? Square : ArrowUp}
                  size={working ? 15 : 19}
                  disabled={!working && (!ready || !question.trim())}
                  label={working ? 'Stop' : 'Send question'}
                  onClick={() => (working ? cancel.current?.abort() : void send(question))}
                />
              </div>
            </div>
            <button className="model row" onClick={settings} title="Assistant settings">
              <LockKeyhole size={12} />
              <span>{model || 'On-device agent'}</span>
              <Settings2 size={13} />
            </button>
          </div>
        </>
      )}
    </aside>
  )
}
