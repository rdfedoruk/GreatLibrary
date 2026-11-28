import { useState, type FormEvent } from 'react'
import {
  ProfilePicker,
  createUnclaimedProfile,
  type PickedProfile,
} from '../profiles'
import {
  MediumChooser,
  TagPicker,
  guessMedium,
  tagSubmission,
  type Tag,
} from '../tags'
import { attributeProfile, createSubmission } from './api'
import './submissions.css'

interface SubmitFormProps {
  onSubmitted: () => void
  onClose: () => void
}

function validUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Credits and tags go on after the entry exists, one at a time. Returns the
 * names that couldn't be added, so the form can say so; the entry itself is
 * already in the library by then.
 */
async function addCreditsAndTags(
  submissionId: string,
  profiles: PickedProfile[],
  tags: Tag[],
): Promise<string[]> {
  const failed: string[] = []
  for (const p of profiles) {
    try {
      const id = p.id ?? (await createUnclaimedProfile(p.name)).id
      await attributeProfile(submissionId, id)
    } catch {
      failed.push(p.name)
    }
  }
  for (const t of tags) {
    try {
      await tagSubmission(submissionId, t.name, t.type)
    } catch {
      failed.push(t.name)
    }
  }
  return failed
}

/** The form only; the button that opens it sits in the main nav. */
export function SubmitForm({ onSubmitted, onClose }: SubmitFormProps) {
  const [url, setUrl] = useState('')
  const [profiles, setProfiles] = useState<PickedProfile[]>([])
  const [tags, setTags] = useState<Tag[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // A medium guessed from the link goes in as a tag the person can remove.
  // Editing the link swaps the guess, but never touches a medium they chose.
  const changeUrl = (next: string) => {
    setUrl(next)
    const guess = guessMedium(next)
    setTags((prev) => {
      const kept = prev.filter((t) => !t.id.startsWith('guess:'))
      if (!guess || kept.some((t) => t.type === 'medium')) return kept
      return [
        ...kept,
        { id: `guess:${guess.toLowerCase()}`, name: guess, type: 'medium', status: 'approved' },
      ]
    })
  }
  const hasMedium = tags.some((t) => t.type === 'medium')

  const reset = () => {
    setUrl('')
    setProfiles([])
    setTags([])
    setError(null)
    onClose()
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const trimmedUrl = url.trim()
    if (!validUrl(trimmedUrl)) {
      setError('Enter a full link, starting with http:// or https://')
      return
    }
    setError(null)
    setBusy(true)
    createSubmission({ url: trimmedUrl })
      .then(async (id) => {
        const failed = await addCreditsAndTags(id, profiles, tags)
        reset()
        onSubmitted()
        if (failed.length > 0) {
          window.alert(
            `Added to the library, but these couldn’t be added: ${failed.join(', ')}. ` +
              'You can add them on the entry’s own page.',
          )
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => setBusy(false))
  }

  return (
    <form className="submit-form" onSubmit={handleSubmit}>
      <h2>Add to the library</h2>
      <label>
        Link
        <input
          type="url"
          value={url}
          onChange={(e) => changeUrl(e.target.value)}
          placeholder="https://…"
          required
        />
      </label>
      <div className="submit-field">
        <span className="submit-field-label">Attributions</span>
        <ProfilePicker picked={profiles} onChange={setProfiles} />
      </div>
      <div className="submit-field">
        <span className="submit-field-label">Tags</span>
        <TagPicker picked={tags} onChange={setTags} />
      </div>
      {validUrl(url.trim()) && !hasMedium && (
        <div className="submit-field">
          <span className="submit-field-label">Medium</span>
          <MediumChooser onPick={(tag) => setTags([...tags, tag])} />
        </div>
      )}
      {error && <p className="submit-error">{error}</p>}
      <div className="submit-actions">
        <button type="submit" disabled={busy}>
          {busy ? 'Working…' : 'Submit'}
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={reset}>
          Cancel
        </button>
      </div>
    </form>
  )
}
