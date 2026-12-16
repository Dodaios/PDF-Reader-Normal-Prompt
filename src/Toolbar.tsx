import { useState } from 'react'
import {
  ArrowDownToLine,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePenLine,
  FolderOpen,
  Keyboard,
  Minus,
  PanelLeft,
  PanelRightOpen,
  Plus,
  RotateCw,
  Scan,
  Search,
  Settings2,
} from 'lucide-react'
import type { Go, Mode } from './types'
import { useDismiss, IconButton } from './ui'

type Props = {
  name: string
  page: number
  count: number
  go: Go
  zoom: number
  zoomBy: (d: number) => void
  mode: Mode
  change: (m: Mode) => void
  rotate: () => void
  choose: () => void
  download: () => void
  original: () => void
  modified: boolean
  exportFile: () => void
  canExport: boolean
  sample: () => void
  example: boolean
  showNav: boolean
  toggleNav: () => void
  showChat: boolean
  toggleChat: () => void
  find: () => void
  shortcuts: () => void
  models: () => void
}

export function Toolbar(p: Props) {
  const [menu, toggle] = useState<'file' | 'zoom' | null>(null)
  const ref = useDismiss(!!menu, () => toggle(null))
  const [input, setInput] = useState<string>()
  function run(action: () => void) {
    toggle(null)
    action()
  }
  function submit() {
    if (input?.trim() && Number.isInteger(Number(input))) p.go(Number(input))
    setInput(undefined)
  }
  return (
    <header ref={ref} className="top">
      <div className="top-left row">
        <div className="brand row">
          <img src="./folio.svg" alt="" width="31" />
          Folio
        </div>
        <span className="divider brand-line" />
        <IconButton
          icon={PanelLeft}
          label="Toggle navigation"
          active={p.showNav}
          onClick={p.toggleNav}
          size={19}
        />
        <div className="menu-anchor file-holder">
          <button
            className="file-name row"
            aria-label="Document menu"
            aria-expanded={menu === 'file'}
            onClick={() => toggle(menu === 'file' ? null : 'file')}
          >
            <span title={p.name}>{p.name}</span>
            <ChevronDown size={15} />
          </button>
          {menu === 'file' && (
            <div className="menu file-menu">
              <button onClick={() => run(p.choose)}>
                <FolderOpen />
                Open PDF
              </button>
              {p.modified && (
                <button onClick={() => run(p.download)}>
                  <Download />
                  Download edited PDF
                </button>
              )}
              <button onClick={() => run(p.original)}>
                <Download />
                Download original
              </button>
              <button onClick={() => run(p.exportFile)} disabled={!p.canExport}>
                <FilePenLine />
                Export annotated PDF
              </button>
              {!p.example && (
                <button onClick={() => run(p.sample)}>
                  <BookOpen />
                  Open sample PDF
                </button>
              )}
              <hr />
              <button onClick={() => run(p.models)}>
                <Settings2 />
                Assistant settings
              </button>
              <button onClick={() => run(p.shortcuts)}>
                <Keyboard />
                Keyboard shortcuts
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="controls row">
        <div className="row page-picker">
          <IconButton
            icon={ChevronLeft}
            label="Previous page"
            disabled={p.page === 1}
            onClick={() => p.go(p.page - 1)}
          />
          <input
            aria-label="Page number"
            inputMode="numeric"
            value={input ?? p.page}
            style={{ width: Math.max(34, String(p.count).length * 9 + 16) }}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setInput(e.target.value)}
            onBlur={submit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setInput(undefined)
                e.currentTarget.value = String(p.page)
              }
            }}
          />
          <span className="slash">/</span>
          <span className="count">{p.count}</span>
          <IconButton
            icon={ChevronRight}
            label="Next page"
            disabled={p.page === p.count}
            onClick={() => p.go(p.page + 1)}
          />
        </div>
        <span className="divider" />
        <div className="row zoom">
          <IconButton
            label="Zoom out"
            icon={Minus}
            disabled={p.zoom <= 20}
            onClick={() => p.zoomBy(-1)}
          />
          <div className="menu-anchor">
            <button
              className="row zoom-value"
              aria-label="Zoom options"
              aria-expanded={menu === 'zoom'}
              onClick={() => toggle(menu === 'zoom' ? null : 'zoom')}
            >
              {p.zoom}%<ChevronDown size={13} />
            </button>
            {menu === 'zoom' && (
              <div className="menu zoom-menu">
                {(['auto', 'fit', 'width', 50, 75, 100, 125, 150, 200, 300] as Mode[]).map((m) => (
                  <button key={m} onClick={() => run(() => p.change(m))}>
                    {typeof m === 'number'
                      ? m + '%'
                      : { auto: 'Automatic', fit: 'Fit page', width: 'Fit width' }[m]}
                    {m === p.mode && <Check />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <IconButton
            label="Zoom in"
            icon={Plus}
            disabled={p.zoom >= 400}
            onClick={() => p.zoomBy(1)}
          />
        </div>
        <span className="divider optional" />
        <IconButton
          label={p.mode === 'fit' ? 'Fit width' : 'Fit page'}
          icon={Scan}
          active={p.mode === 'fit'}
          onClick={() => p.change(p.mode === 'fit' ? 'width' : 'fit')}
        />
        <IconButton label="Rotate clockwise" icon={RotateCw} onClick={p.rotate} />
      </div>
      <div className="top-right row">
        <IconButton icon={Search} label="Search document" size={19} onClick={p.find} />
        <IconButton
          className="download"
          icon={ArrowDownToLine}
          label={p.modified ? 'Download edited PDF' : 'Download PDF'}
          size={19}
          onClick={p.download}
        />
        <span className="divider" />
        <button className="primary open" aria-label="Open PDF" onClick={p.choose}>
          <FolderOpen size={17} />
          <span>Open PDF</span>
        </button>
        {!p.showChat && (
          <IconButton
            className="show-agent"
            label="Show assistant"
            icon={PanelRightOpen}
            size={19}
            onClick={p.toggleChat}
          />
        )}
      </div>
    </header>
  )
}
