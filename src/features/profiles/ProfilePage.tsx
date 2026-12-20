import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { SubmissionList } from '../submissions'
import { fetchProfileBySlug, type Profile } from './api'
import { NameForm } from './NameForm'
import './profiles.css'

export function ProfilePage({
  currentUserId,
  ownProfileId,
  onRenamed,
}: {
  currentUserId: string | null
  /** The signed-in account's own profile, whose name it can change here. */
  ownProfileId: string | null
  onRenamed: () => void
}) {
  const { slug } = useParams<{ slug: string }>()
  const [profile, setProfile] = useState<Profile | null | 'loading'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    if (!slug) return
    let cancelled = false
    setProfile('loading')
    setRenaming(false)
    fetchProfileBySlug(slug)
      .then((p) => {
        if (!cancelled) setProfile(p)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [slug])

  if (error) {
    return <p className="profile-status">Couldn’t load this profile: {error}</p>
  }
  if (profile === 'loading') {
    return <p className="profile-status">Loading…</p>
  }
  if (profile === null) {
    return (
      <p className="profile-status">
        No profile here. <Link to="/">Back to the library</Link>
      </p>
    )
  }

  return (
    <div className="profile-page">
      <header className="profile-header">
        <h2 className="profile-name">
          {profile.display_name}
          {profile.claimed && (
            <span className="profile-claimed" title="Claimed profile">
              ✓
            </span>
          )}
        </h2>
        {profile.type === 'entity' && (
          <span className="profile-type-chip">Entity</span>
        )}
        {profile.id === ownProfileId && !renaming && (
          <button type="button" className="quiet" onClick={() => setRenaming(true)}>
            Change name
          </button>
        )}
      </header>
      {renaming && (
        <div className="profile-rename">
          <NameForm
            initial={profile.display_name}
            onCancel={() => setRenaming(false)}
            onSaved={(newSlug) => {
              onRenamed()
              if (newSlug !== slug) {
                navigate(`/profile/${newSlug}`, { replace: true })
                return
              }
              setRenaming(false)
              fetchProfileBySlug(newSlug)
                .then(setProfile)
                .catch((err: unknown) =>
                  setError(err instanceof Error ? err.message : String(err)),
                )
            }}
          />
          <p>Your page’s web address changes to match. Links to the old one stop working.</p>
        </div>
      )}
      {profile.status === 'suggested' && (
        <p className="profile-pending">
          Awaiting approval. Someone typed this name in while crediting an
          entry; it becomes a real profile once it is approved in{' '}
          <Link to="/bounties#profiles">Curation Bounties</Link>.
        </p>
      )}

      <section className="profile-section">
        <h3>Content by {profile.display_name}</h3>
        <SubmissionList
          currentUserId={currentUserId}
          filter={{ attributedTo: profile.id }}
          emptyMessage="Nothing attributed yet."
        />
      </section>

      {profile.type === 'person' && (
        <section className="profile-section">
          <h3>Submitted by {profile.display_name}</h3>
          <SubmissionList
            currentUserId={currentUserId}
            filter={{ submittedBy: profile.id }}
            emptyMessage="No submissions yet."
          />
        </section>
      )}
    </div>
  )
}
