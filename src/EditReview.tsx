import { useState } from 'react'
import { Check, FileText, PencilLine, Trash2 } from 'lucide-react'
import type { Change, Proposal } from './changes'
import type { Go } from './types'
import { IconButton } from './ui'
import { normalize } from './agent'

type Props = {
  proposal: Proposal
  apply: (items: Change[]) => Promise<void>
  busy: boolean
  discard: () => void
  go: Go
}

export function EditReview({ proposal, apply, busy, discard, go }: Props) {
  const [changes, set] = useState(proposal.changes)
  const [error, warn] = useState('')
  async function accept() {
    warn('')
    try {
      await apply(changes.map((item) => ({ ...item, after: normalize(item.after) })))
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not apply this edit.')
    }
  }
  return (
    <section className="review" aria-label="Review PDF edits">
      <div className="review-scroll">
        <h2 className="row">
          <PencilLine size={18} />
          Review changes
        </h2>
        <p className="byline">{proposal.author}</p>
        {changes.map((change, i) => (
          <div className="review-item" key={i}>
            <div className="row spread">
              <button
                className="citation"
                onClick={() => go(change.page, change.before, change.occurrence)}
              >
                <FileText size={13} />
                Page {change.page}
              </button>
              {changes.length > 1 && (
                <IconButton
                  label={'Skip change ' + (i + 1)}
                  icon={Trash2}
                  size={15}
                  disabled={busy}
                  onClick={() => set(changes.filter((_, index) => i !== index))}
                />
              )}
            </div>
            <span className="review-label">Original</span>
            <blockquote>{change.before}</blockquote>
            <label>
              <span className="review-label">Replacement</span>
              <textarea
                maxLength={4000}
                disabled={busy}
                rows={Math.min(10, Math.max(3, Math.ceil(change.after.length / 35) + 1))}
                value={change.after}
                placeholder="Remove this text"
                onChange={(e) => {
                  const after = e.target.value
                  warn('')
                  set(changes.map((item, index) => (index === i ? { ...item, after } : item)))
                }}
              />
            </label>
            {!change.after.trim() && <small>This passage will be deleted.</small>}
          </div>
        ))}
      </div>
      <div className="review-actions">
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <p>
            {busy
              ? 'Writing and checking the new PDF…'
              : 'You can undo changes. The original file stays intact.'}
          </p>
        )}
        <div className="row">
          <button className="secondary" disabled={busy} onClick={discard}>
            Discard
          </button>
          <button
            className="primary"
            disabled={busy || changes.some((e) => normalize(e.after) === e.before)}
            onClick={() => void accept()}
          >
            <Check size={16} />
            Apply to PDF
          </button>
        </div>
      </div>
    </section>
  )
}
