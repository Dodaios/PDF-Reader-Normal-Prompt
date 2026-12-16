import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, mkdtempSync, rmdirSync } from 'node:fs'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import {
  answerInstructions,
  editInstructions,
  ProviderError,
  type DocumentQuestion,
  type Model,
} from '../src/providers.ts'

const missing =
  'Codex CLI was not found. Install @openai/codex, sign in with ChatGPT and restart Folio.'
const noLogin =
  'Sign in to the Codex CLI with ChatGPT using “codex login”, then refresh. API key sessions are not supported.'
const failed =
  'Codex could not complete the request. Check the CLI version, ChatGPT sign-in and usage limits.'

// Resolve an executable, never a command shell. npm on Windows installs a .cmd
// shim next to the package, which contains a native executable.
function executable() {
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const binary = join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex')
    if (existsSync(binary)) return binary
    if (process.platform !== 'win32') continue
    const pkg = join(dir, 'node_modules', '@openai', 'codex')
    for (const root of [join(pkg, 'node_modules', '@openai', 'codex-win32-' + process.arch), pkg]) {
      for (const folder of ['bin', 'codex']) {
        const path = join(root, 'vendor', arch + '-pc-windows-msvc', folder, 'codex.exe')
        if (existsSync(path)) return path
      }
    }
  }
  throw new ProviderError(missing)
}

export function cliEnvironment(env: NodeJS.ProcessEnv) {
  const keep = new Set([
    'path',
    'home',
    'user',
    'userprofile',
    'username',
    'codex_home',
    'appdata',
    'localappdata',
    'systemroot',
    'windir',
    'temp',
    'tmp',
    'tmpdir',
    'lang',
    'lc_all',
    'xdg_runtime_dir',
    'dbus_session_bus_address',
    'ssl_cert_file',
    'ssl_cert_dir',
    'https_proxy',
    'http_proxy',
    'no_proxy',
  ])
  return Object.fromEntries(Object.entries(env).filter(([k]) => keep.has(k.toLowerCase())))
}

const overrides = [
  'model_provider="openai"',
  'sandbox_mode="read-only"',
  'web_search="disabled"',
  'notify=[]',
  'project_doc_max_bytes=0',
  ...[
    'shell_tool',
    'unified_exec',
    'apps',
    'plugins',
    'memories',
    'hooks',
    'image_generation',
    'code_mode_host',
    'multi_agent',
  ].map((f) => 'features.' + f + '=false'),
].flatMap((value) => ['-c', value])

// Each operation owns its child. Cancelling a tab or timing out never stops a
// user's interactive CLI. CLI diagnostics may contain private data and stay local.
async function run<T>(
  args: string[],
  signal: AbortSignal,
  begin: (child: ChildProcessWithoutNullStreams) => void,
  receive: (line: string, child: ChildProcessWithoutNullStreams) => T | undefined,
): Promise<T> {
  signal.throwIfAborted()
  const exe = executable()
  const cwd = mkdtempSync(join(tmpdir(), 'folio-'))
  try {
    return await new Promise<T>((accept, reject) => {
      const child = spawn(exe, args, {
        cwd,
        windowsHide: true,
        shell: false,
        env: cliEnvironment(process.env),
      })
      let result: T | undefined, failure: Error | undefined
      const stop = (err: Error) => {
        failure = err
        child.kill()
      }
      const abort = () => stop(new ProviderError('Codex request cancelled or timed out.'))
      signal.addEventListener('abort', abort, { once: true })
      child.once('error', () => {
        failure = new ProviderError(missing)
      })
      child.stdin.on('error', () => {
        if (!result) stop(new ProviderError(failed))
      })
      child.stderr.resume()
      const lines = createInterface({ input: child.stdout })
      let size = 0
      lines.on('line', (line) => {
        if (failure || result !== undefined) return
        size += line.length
        if (size > 4_000_000) {
          stop(new ProviderError(failed))
          return
        }
        try {
          result = receive(line, child)
          if (result !== undefined) child.stdin.end()
        } catch (e) {
          stop(e instanceof ProviderError ? e : new ProviderError(failed))
        }
      })
      child.once('close', (code) => {
        signal.removeEventListener('abort', abort)
        if (failure) reject(failure)
        else if (code !== 0 || result === undefined) reject(new ProviderError(failed))
        else accept(result)
      })
      begin(child)
    })
  } finally {
    try {
      rmdirSync(cwd)
    } catch {
      /* Only remove our own empty directory. */
    }
  }
}

function rpc(child: ChildProcessWithoutNullStreams, method: string, params: object, id?: number) {
  child.stdin.write(JSON.stringify({ method, params, id }) + '\n')
}

export function catalogModels(entries: unknown): Model[] {
  if (!Array.isArray(entries)) return []
  return entries
    .filter(
      (m) =>
        m &&
        !m.hidden &&
        typeof m.model === 'string' &&
        /^[a-z0-9][a-z0-9._-]{0,127}$/i.test(m.model) &&
        (!Array.isArray(m.inputModalities) || m.inputModalities.includes('text')),
    )
    .sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault))
    .map((m) => ({
      provider: 'codex',
      id: m.model,
      label: typeof m.displayName === 'string' && m.displayName ? m.displayName : m.model,
    }))
}

export function checkAccount(type: unknown) {
  if (type !== 'chatgpt') throw new ProviderError(noLogin)
}

export function catalog(signal: AbortSignal): Promise<Model[]> {
  const models: Model[] = []
  return run(
    ['app-server', '--stdio', ...overrides],
    AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    (child) =>
      rpc(
        child,
        'initialize',
        { clientInfo: { name: 'folio_reader', title: 'Folio', version: '1.0.0' }, capabilities: {} },
        1,
      ),
    (line, child) => {
      const { id, result, error } = JSON.parse(line)
      if (error) throw new ProviderError(failed)
      if (id === 1) {
        rpc(child, 'initialized', {})
        rpc(child, 'account/read', { refreshToken: false }, 2)
      } else if (id === 2) {
        checkAccount(result?.account?.type)
        rpc(child, 'model/list', { modelProvider: 'openai', includeHidden: false, limit: 100 }, 3)
      } else if (id === 3) {
        models.push(...catalogModels(result.data))
        if (result.nextCursor && models.length < 300)
          rpc(
            child,
            'model/list',
            { modelProvider: 'openai', cursor: result.nextCursor, limit: 100 },
            3,
          )
        else return models
      }
    },
  )
}

export async function generate(
  input: DocumentQuestion,
  signal: AbortSignal,
  operation: 'answer' | 'edit',
) {
  // Always recheck the active account and catalog, even after a successful listing.
  const available = await catalog(signal)
  if (!available.some((m) => m.id === input.model))
    throw new ProviderError('This Codex model is no longer available. Refresh the model list.')
  const prompt = [
    'You are a PDF assistant. Do not use any tools, files, shell commands or external sources.',
    operation === 'edit' ? editInstructions : answerInstructions,
    JSON.stringify({ question: input.question, history: input.history, evidence: input.evidence }),
  ].join('\n')
  let answer = ''
  return run(
    [
      'exec',
      '--ephemeral',
      '--ignore-user-config',
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      ...overrides,
      '-c',
      'approval_policy="never"',
      '--model',
      input.model,
      '--output-schema',
      resolve(operation === 'edit' ? 'server/edit.schema.json' : 'server/answer.schema.json'),
      '--json',
      '-',
    ],
    signal,
    (child) => child.stdin.end(prompt),
    (line) => {
      const event = JSON.parse(line)
      if (event.type === 'item.completed' && event.item?.type === 'agent_message')
        answer = event.item.text
      if (event.type === 'turn.completed' && answer) {
        const key = operation === 'edit' ? 'edits' : 'parts'
        const values = JSON.parse(answer)[key]
        if (!Array.isArray(values)) throw new ProviderError(failed)
        return { [key]: values }
      }
    },
  )
}
