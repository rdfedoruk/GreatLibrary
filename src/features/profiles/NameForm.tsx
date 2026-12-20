import { useState } from 'react'
import { renameOwnProfile } from './api'

/** One box for an account to set its own public name. */
export function NameForm({
  initial,
  onSaved,
  onCancel,
}: {
  initial: string
  /** Called with the profile's new web address. */
  onSaved: (slug: string) => void
  onCancel?: () => void
}) {
  const [name, setName] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = name.trim() !== '' && name.trim() !== initial && !saving

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!ready) return
    setSaving(true)
    setError(null)
    try {
      onSaved(await renameOwnProfile(name))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSaving(false)
    }
  }

  return (
    <form className="name-form" onSubmit={(e) => void save(e)}>
      <input
        type="text"
        value={name}
        autoComplete="name"
        aria-label="Your public name"
        placeholder="Your name"
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={!ready}>
        {saving ? 'Saving…' : 'Save'}
      </button>
      {onCancel && (
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      )}
      {error && (
        <p className="name-form-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}
