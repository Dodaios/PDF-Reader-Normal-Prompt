import { useState, useRef, useEffect } from 'react'
import { Check, ChevronRight, Cloud, Cpu, HardDrive, RefreshCw, ShieldCheck } from 'lucide-react'
import { Modal, IconButton } from './ui'
import { builtin, ProviderError, type Model } from './providers'
import { listModels } from './model'

type Source = 'ollama' | 'codex'
type Props = { model: Model; pick: (model: Model) => void; close: () => void }

export function ModelSettings({ model, pick, close }: Props) {
  const [source, select] = useState<Source>()
  const [models, setModels] = useState<Model[]>([])
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  async function connect(provider: Source) {
    active.current?.abort()
    const control = new AbortController()
    active.current = control
    select(provider)
    setModels([])
    setLoading(true)
    const local = provider === 'ollama'
    setStatus(local ? 'Looking for installed models…' : 'Checking your Codex sign-in…')
    try {
      const names = await listModels(
        provider,
        AbortSignal.any([control.signal, AbortSignal.timeout(local ? 8000 : 25000)]),
      )
      if (control.signal.aborted) return
      setModels(names)
      setStatus(
        names.length
          ? ''
          : local
            ? 'No local models found. Install a text model with ollama pull qwen3:1.7b.'
            : 'No text models are available to this ChatGPT account.',
      )
    } catch (error) {
      if (!control.signal.aborted)
        setStatus(
          error instanceof ProviderError
            ? error.message
            : local
              ? 'Could not reach Ollama. Start Ollama and try again.'
              : 'Could not reach Codex. Check the CLI and try again.',
        )
    } finally {
      if (!control.signal.aborted) setLoading(false)
    }
  }
  useEffect(() => {
    if (model.provider !== 'builtin') void connect(model.provider)
  }, [model.provider])
  const local = source === 'ollama'
  return (
    <Modal title="Assistant model" close={close}>
      <div className="providers">
        <button
          className="provider"
          onClick={() => pick(builtin)}
          aria-pressed={model.provider === 'builtin'}
        >
          <span className="provider-icon">
            <HardDrive size={19} />
          </span>
          <span>
            <strong>Built-in agent</strong>
            <small>Search and extract text in this browser</small>
          </span>
          {model.provider === 'builtin' && <Check size={17} className="chosen" />}
        </button>
        {(['ollama', 'codex'] as const).map((provider) => {
          const isLocal = provider === 'ollama',
            Icon = isLocal ? Cpu : Cloud
          return (
            <button
              key={provider}
              aria-label={isLocal ? 'Ollama' : 'ChatGPT via Codex'}
              aria-expanded={source === provider}
              onClick={() => void connect(provider)}
              className="provider"
              aria-pressed={model.provider === provider}
            >
              <span className="provider-icon">
                <Icon size={19} />
              </span>
              <span>
                <strong>{isLocal ? 'Ollama' : 'ChatGPT via Codex'}</strong>
                <small>
                  {model.provider === provider
                    ? model.label
                    : isLocal
                      ? 'Use a model on this computer'
                      : 'Use your ChatGPT subscription'}
                </small>
              </span>
              {source === provider ? (
                <ChevronRight className="expanded" size={16} />
              ) : (
                <ChevronRight size={16} />
              )}
            </button>
          )
        })}
      </div>
      {source ? (
        <div className="model-browser">
          <div className="row spread">
            <h3>{local ? 'Local models' : 'ChatGPT models'}</h3>
            <IconButton
              icon={RefreshCw}
              label="Refresh models"
              size={15}
              disabled={loading}
              onClick={() => void connect(source)}
            />
          </div>
          {status ? (
            <p role="status" className="model-info">
              {status}
            </p>
          ) : (
            <>
              <p className="model-info">
                {local
                  ? 'Questions and excerpts stay on this computer. Your local model choice is remembered.'
                  : 'Signed in with ChatGPT. Choosing a model sends questions and relevant excerpts to OpenAI using your plan. Only for this PDF.'}
              </p>
              <div className="model-list">
                {models.map((m) => (
                  <button
                    key={m.id}
                    className="model-option"
                    aria-pressed={model.provider === m.provider && model.id === m.id}
                    onClick={() => pick(m)}
                  >
                    <span>{m.label}</span>
                    {model.provider === m.provider && model.id === m.id && <Check size={16} />}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <p className="provider-hint row">
          <ShieldCheck size={16} />
          Your PDF file stays on this device.
        </p>
      )}
    </Modal>
  )
}
