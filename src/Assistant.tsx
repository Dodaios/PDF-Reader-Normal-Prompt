import { useState, useRef, useEffect, type ReactNode } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  AlignLeft,
  CheckCheck,
  Cloud,
  Cpu,
  ChevronDown,
  Copy,
  FileText,
  Files,
  Layers,
  Lightbulb,
  LockKeyhole,
  MessageSquarePlus,
  PanelRightClose,
  Sparkles,
  Square,
  StickyNote,
  X,
} from 'lucide-react'
import type { Go, PageInfo, Clip, Notice } from './types'
import { plan, type Answer, type Turn, type Context } from './agent'
import { askModel } from './model'
import { ProviderError, type Model } from './providers'
import { IconButton, useDismiss } from './ui'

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
  model: Model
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
  const [turns, setTurns] = useState<(Turn & { source: Model })[]>([])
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
  useEffect(() => () => cancel.current?.abort(), [model])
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
    const last = turns.at(-1)
    const previous = last?.source === model ? last : undefined
    try {
      await new Promise((resolve) => requestAnimationFrame(resolve))
      const local = plan(query, ctx, previous)
      let result = local
      if (
        model.provider !== 'builtin' &&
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
            local,
            setProgress,
            AbortSignal.any([controller.signal, AbortSignal.timeout(155000)]),
          )
        } catch (error) {
          if (!controller.signal.aborted) {
            const reason =
              error instanceof ProviderError
                ? error.message
                : error instanceof DOMException && error.name === 'TimeoutError'
                  ? 'The model took too long to respond.'
                  : 'Could not reach the selected model.'
            result = { ...local, title: reason + ' Built-in agent · ' + local.title }
          }
        }
      }
      if (controller.signal.aborted) return
      if (result.action?.type === 'jump') go(result.action.page, result.parts[0]?.quote)
      else if (result.action?.type === 'bookmark') bookmark(result.action.page)
      if (pages.some((p) => p.failed)) result.steps.push('Some pages could not be read.')
      setTurns((items) => [...items, { question: query, result, source: model }])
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
            <button
              className={'model row ' + model.provider}
              onClick={settings}
              title="Choose assistant model"
              aria-label={'Assistant model, ' + model.label}
            >
              {model.provider === 'codex' ? (
                <Cloud size={14} />
              ) : model.provider === 'ollama' ? (
                <Cpu size={14} />
              ) : (
                <LockKeyhole size={13} />
              )}
              <span>
                {model.provider === 'codex'
                  ? 'ChatGPT · '
                  : model.provider === 'ollama'
                    ? 'Ollama · '
                    : ''}
                {model.label}
              </span>
              <ChevronDown size={14} />
            </button>
          </div>
        </>
      )}
    </aside>
  )
}
