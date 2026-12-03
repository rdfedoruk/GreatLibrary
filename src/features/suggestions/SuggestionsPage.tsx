import { useCallback, useEffect, useState } from 'react'
import { useCapability } from '../capabilities'
import { VoteControl } from '../votes'
import {
  addSuggestion,
  deleteSuggestion,
  fetchSuggestions,
  setSuggestionState,
  setSuggestionVote,
  STATE_LABELS,
  type Suggestion,
  type SuggestionState,
} from './api'
import './suggestions.css'

export function SuggestionsPage({ currentUserId }: { currentUserId: string | null }) {
  const canManage = useCapability('manage_suggestions', currentUserId)
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)

  // Reloaded after every change, so the list always shows what the
  // database actually holds.
  const load = useCallback(() => {
    fetchSuggestions(currentUserId)
      .then((rows) => {
        setSuggestions(rows)
        setError(null)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [currentUserId])
  useEffect(load, [load])

  async function act(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="suggestions">
      <h2>Suggestions</h2>

      {currentUserId ? (
        <form
          className="suggestion-form"
          onSubmit={(e) => {
            e.preventDefault()
            void act(async () => {
              await addSuggestion(body)
              setBody('')
            })
          }}
        >
          <input
            type="text"
            aria-label="Your suggestion"
            placeholder="Suggest something for the site…"
            maxLength={1000}
            value={body}
            disabled={busy}
            onChange={(e) => setBody(e.target.value)}
          />
          <button type="submit" disabled={busy || body.trim() === ''}>
            Suggest
          </button>
        </form>
      ) : (
        <p className="suggestion-status">Sign in to make a suggestion.</p>
      )}

      {error && <p className="suggestion-status">Something went wrong: {error}</p>}
      {suggestions === null && !error && <p className="suggestion-status">Loading…</p>}
      {suggestions?.length === 0 && <p className="suggestion-status">No suggestions yet.</p>}

      {suggestions && suggestions.length > 0 && (
        <table className="suggestion-table">
          <thead>
            <tr>
              <th>Votes</th>
              <th>Suggestion</th>
              <th>State</th>
              {canManage && <th aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {suggestions.map((s) => (
              <tr key={s.id}>
                <td>
                  <VoteControl
                    save={(userId, value) => setSuggestionVote(s.id, userId, value)}
                    initialScore={s.score}
                    initialUserVote={s.userVote}
                    currentUserId={currentUserId}
                  />
                </td>
                <td className="suggestion-body">{s.body}</td>
                <td>
                  {canManage ? (
                    <select
                      aria-label={`State of “${s.body}”`}
                      value={s.state}
                      disabled={busy}
                      onChange={(e) =>
                        void act(() =>
                          setSuggestionState(s.id, e.target.value as SuggestionState),
                        )
                      }
                    >
                      {Object.entries(STATE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={`suggestion-state ${s.state}`}>
                      {STATE_LABELS[s.state]}
                    </span>
                  )}
                </td>
                {canManage && (
                  <td>
                    <button
                      type="button"
                      className="quiet"
                      aria-label={`Delete “${s.body}”`}
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm('Delete this suggestion?')) {
                          void act(() => deleteSuggestion(s.id))
                        }
                      }}
                    >
                      Delete
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
