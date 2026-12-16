import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { TextLayer, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist'
import { MessageSquareText } from 'lucide-react'
import { resolvePage } from './pdf'
import { useNear } from './hooks'
import { position, relativeRect, rotateRect } from './geometry'
import type { Go, Jump, Mark, Rect, Size } from './types'

type Link = { bounds: Rect; page: number }
type Props = Size & {
  pdf: PDFDocumentProxy
  page: number
  rotation: number
  thumbnail?: boolean
  focus?: Jump
  query?: string
  marks?: Mark[]
  edit?: (m: Mark) => void
  go?: Go
}

function findRects(layer: TextLayer, target: string, box: DOMRect) {
  // The text layer can split one word across spans, or put a line break between words.
  const ranges: { node: Text; start: number; end: number }[] = []
  let full = ''
  for (const span of layer.textDivs) {
    const node = span.firstChild
    if (!node || !(node instanceof Text)) continue
    const start = full.length
    full += node.data
    ranges.push({ node, start, end: full.length })
    if (span.nextElementSibling?.tagName === 'BR') full += ' '
  }
  const normalized = full.replace(/\s+/gu, ' ').toLowerCase()
  const term = target.trim().toLowerCase().replace(/\s+/gu, ' ')
  const offsets: number[] = []
  let space = false
  for (let i = 0; i < full.length; i++) {
    const blank = /\s/u.test(full[i])
    if (!blank || !space) offsets.push(i)
    space = blank
  }
  const hits: Rect[][] = []
  if (!term) return hits
  let cursor = 0
  for (let i = normalized.indexOf(term); i >= 0; i = normalized.indexOf(term, i + term.length)) {
    const start = offsets[i],
      end = offsets[i + term.length - 1]
    while (cursor < ranges.length && ranges[cursor].end <= start) cursor++
    const first = ranges[cursor]
    let last = cursor
    while (last < ranges.length && ranges[last].end <= end) last++
    const final = ranges[last]
    if (!first || !final || start == null || end == null || start < first.start || end < final.start)
      continue
    const range = new Range()
    range.setStart(first.node, start - first.start)
    range.setEnd(final.node, end - final.start + 1)
    hits.push(
      Array.from(range.getClientRects())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => relativeRect(r, box)),
    )
  }
  return hits
}

export function Page({
  pdf,
  page,
  rotation,
  width,
  height,
  thumbnail = false,
  focus,
  query,
  marks,
  edit,
  go,
}: Props) {
  const node = useRef<HTMLDivElement>(null)
  const near = useNear(node, thumbnail ? 250 : 550)
  const canvas = useRef<HTMLCanvasElement>(null),
    text = useRef<HTMLDivElement>(null)
  const [layer, setLayer] = useState<TextLayer>()
  const [links, setLinks] = useState<Link[]>([])
  const [failed, fail] = useState(false)
  const [matches, setMatches] = useState<Rect[][]>([])
  const target = focus?.text || query || ''
  const firstHit = useRef<HTMLDivElement>(null)
  const located = useRef<Jump | undefined>(undefined)
  useEffect(() => {
    if (!near) return
    let cancelled = false,
      render: RenderTask | undefined,
      content: TextLayer | undefined
    const surface = canvas.current!,
      container = text.current
    fail(false)
    async function paint() {
      const current = await pdf.getPage(page)
      if (cancelled) return
      const angle = (current.rotate + rotation) % 360
      const scale = width / current.getViewport({ scale: 1, rotation: angle }).width
      const viewport = current.getViewport({ scale, rotation: angle })
      const ratio = Math.min(
        Math.max(window.devicePixelRatio, thumbnail ? 1.5 : 1.35),
        2.5,
        Math.sqrt(12_000_000 / (width * height)),
        8192 / Math.max(width, height),
      )
      surface.width = Math.max(1, Math.floor(viewport.width * ratio))
      surface.height = Math.max(1, Math.floor(viewport.height * ratio))
      render = current.render({ canvas: surface, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
      await render.promise
      if (cancelled) return
      surface.dataset.painted = 'true'
      if (thumbnail || !container) return
      container.style.setProperty('--total-scale-factor', String(scale * current.userUnit))
      content = new TextLayer({ viewport, container, textContentSource: current.streamTextContent() })
      try {
        await content.render()
      } catch {
        return
      }
      if (cancelled) return
      setLayer(content)
      const annotations = await current.getAnnotations().catch(() => [])
      const resolved: Link[] = []
      for (const a of annotations) {
        if (!a.dest || !a.rect || cancelled) continue
        const destination = await resolvePage(pdf, a.dest).catch(() => null)
        if (!destination) continue
        const [x, y] = viewport.convertToViewportPoint(a.rect[0], a.rect[1])
        const [x2, y2] = viewport.convertToViewportPoint(a.rect[2], a.rect[3])
        resolved.push({
          page: destination,
          bounds: {
            x: Math.min(x, x2) / width,
            y: Math.min(y, y2) / height,
            w: Math.abs(x - x2) / width,
            h: Math.abs(y - y2) / height,
          },
        })
      }
      if (!cancelled) setLinks(resolved)
    }
    void paint().catch(() => {
      if (!cancelled) fail(true)
    })
    return () => {
      cancelled = true
      render?.cancel()
      content?.cancel()
      if (container) container.replaceChildren()
      surface.width = surface.height = 0
      delete surface.dataset.painted
      setLayer(undefined)
      setLinks([])
    }
  }, [pdf, page, rotation, width, height, near, thumbnail])
  useLayoutEffect(() => {
    setMatches(layer && target ? findRects(layer, target, node.current!.getBoundingClientRect()) : [])
  }, [layer, target])
  useEffect(() => {
    if (!focus?.text || !firstHit.current || located.current === focus) return
    located.current = focus
    firstHit.current.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [matches, focus])
  return (
    <div
      ref={node}
      className={thumbnail ? 'mini-page' : 'paper'}
      data-page={page}
      style={{ width, height }}
    >
      <canvas ref={canvas} aria-hidden="true" />
      {!thumbnail && (
        <>
          <div className="textLayer" ref={text} />
          {links.map(({ bounds, page: n }, i) => (
            <button
              key={i}
              style={position(bounds)}
              className="internal"
              aria-label={'Jump to page ' + n}
              onClick={() => go?.(n)}
            />
          ))}
          {matches.map((group, i) =>
            group.map((r, j) => {
              const current = focus?.text && i === (focus.occurrence ?? 0)
              return (
                <div
                  key={i + '-' + j}
                  ref={current && j === 0 ? firstHit : null}
                  className={'hit ' + (current ? 'found' : '')}
                  style={position(r)}
                />
              )
            }),
          )}
          {marks?.map((m) =>
            m.rects.map((rect, i) => {
              const r = rotateRect(rect, rotation)
              return (
                <button
                  aria-label={m.note ? 'Edit note: ' + m.note : 'Edit highlight'}
                  title={m.note || 'Edit highlight'}
                  key={m.id + i}
                  onClick={() => edit?.(m)}
                  className={m.quote ? 'mark' : 'pin'}
                  style={{ ...position(r), background: m.color }}
                >
                  {m.quote ? null : <MessageSquareText size={16} />}
                </button>
              )
            }),
          )}
        </>
      )}
      {failed && <span className="failure">Page unavailable</span>}
    </div>
  )
}
