import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { ProviderError, type DocumentQuestion } from '../src/providers.ts'
import { catalog, generate } from './codex.ts'

const prefix = '/__folio/codex/'
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const maxBody = 96 * 1024

type RequestOrigin = Pick<IncomingMessage, 'method' | 'headers'> & {
  socket: Pick<IncomingMessage['socket'], 'remoteAddress' | 'localAddress'>
}

export function allowed(req: RequestOrigin) {
  const host = req.headers.host
  if (
    !host ||
    !loopback.has(req.socket.remoteAddress ?? '') ||
    !loopback.has(req.socket.localAddress ?? '')
  )
    return false
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\]):\d{1,5}$/i.test(host)) return false
  const site = req.headers['sec-fetch-site']
  return (
    req.method === 'POST' &&
    req.headers.origin === 'http://' + host &&
    (!site || site === 'same-origin') &&
    req.headers['x-folio-client'] === 'reader' &&
    req.headers['content-type'] === 'application/json' &&
    !req.headers.forwarded &&
    !req.headers['x-forwarded-for']
  )
}

export function parseQuestion(value: unknown): DocumentQuestion {
  const invalid = new ProviderError('Invalid question or document evidence.')
  if (!value || typeof value !== 'object') throw invalid
  const { model, question, evidence, history } = value as DocumentQuestion
  if (
    typeof model !== 'string' ||
    !/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(model) ||
    typeof question !== 'string' ||
    !question.trim() ||
    question.length > 3000 ||
    (history !== undefined && (typeof history !== 'string' || history.length > 1800)) ||
    !Array.isArray(evidence) ||
    evidence.length < 1 ||
    evidence.length > 16
  )
    throw invalid
  let size = 0
  const excerpts = evidence.map((entry) => {
    if (
      !entry ||
      !Number.isSafeInteger(entry.page) ||
      entry.page <= 0 ||
      typeof entry.text !== 'string' ||
      !entry.text.trim()
    )
      throw invalid
    size += entry.text.length
    if (size > 16000) throw invalid
    return { page: entry.page, text: entry.text }
  })
  return { model, question, evidence: excerpts, history }
}

function reply(res: ServerResponse, status: number, value: object) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

async function body(req: IncomingMessage): Promise<unknown> {
  const bytes: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBody) throw new ProviderError('Request too large.')
    bytes.push(chunk)
  }
  return JSON.parse(Buffer.concat(bytes).toString('utf8'))
}

export function codexBridge(): Plugin {
  let active = 0
  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    if (!req.url?.startsWith(prefix)) return next()
    if (!allowed(req)) return reply(res, 403, { error: 'Use Folio on localhost to access Codex.' })
    const action = req.url.slice(prefix.length)
    if (action !== 'models' && action !== 'answer' && action !== 'edit')
      return reply(res, 404, { error: 'Unknown request.' })
    if (active >= 2) return reply(res, 429, { error: 'Codex is busy. Try again shortly.' })
    const controller = new AbortController()
    res.once('close', () => controller.abort())
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(150000)])
    active++
    try {
      const data = await body(req)
      if (action === 'models') reply(res, 200, { models: await catalog(signal) })
      else reply(res, 200, await generate(parseQuestion(data), signal, action))
    } catch (error) {
      reply(res, error instanceof SyntaxError ? 400 : 502, {
        error:
          error instanceof ProviderError ? error.message : 'Could not contact the local Codex CLI.',
      })
    } finally {
      active--
    }
  }
  return {
    name: 'folio-codex',
    configureServer(server) {
      server.middlewares.use(handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle)
    },
  }
}
