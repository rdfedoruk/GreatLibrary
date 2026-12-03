import { useState } from 'react'
import type { VoteValue } from './api'
import './votes.css'

interface VoteControlProps {
  /** Saves the signed-in account's vote; null retracts it. */
  save: (userId: string, value: VoteValue | null) => Promise<void>
  initialScore: number
  initialUserVote: VoteValue | null
  currentUserId: string | null
}

export function VoteControl({
  save,
  initialScore,
  initialUserVote,
  currentUserId,
}: VoteControlProps) {
  const [score, setScore] = useState(initialScore)
  const [userVote, setUserVote] = useState<VoteValue | null>(initialUserVote)
  const [busy, setBusy] = useState(false)

  const signedOut = currentUserId === null

  // Clicking the vote you already hold retracts it; otherwise it becomes your
  // vote. Update optimistically, roll back if the write fails.
  const apply = (choice: VoteValue) => {
    if (signedOut || busy) return
    const nextVote: VoteValue | null = userVote === choice ? null : choice
    const prevVote = userVote
    const prevScore = score

    setUserVote(nextVote)
    setScore(prevScore + ((nextVote ?? 0) - (prevVote ?? 0)))
    setBusy(true)

    save(currentUserId, nextVote)
      .catch(() => {
        setUserVote(prevVote)
        setScore(prevScore)
      })
      .finally(() => setBusy(false))
  }

  // Signed out there is nothing to press, so the score is shown as plain
  // text rather than as buttons greyed out.
  if (signedOut) {
    return (
      <span className="vote-tally" title="Net votes. Sign in to vote.">
        {score} {Math.abs(score) === 1 ? 'vote' : 'votes'}
      </span>
    )
  }

  return (
    <div className="vote-control">
      <button
        type="button"
        className={`vote-btn${userVote === 1 ? ' active up' : ''}`}
        aria-label="Upvote"
        aria-pressed={userVote === 1}
        disabled={busy}
        title="Upvote"
        onClick={() => apply(1)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="action-icon">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </button>
      <span className="vote-score" title="Net votes">
        {score}
      </span>
      <button
        type="button"
        className={`vote-btn${userVote === -1 ? ' active down' : ''}`}
        aria-label="Downvote"
        aria-pressed={userVote === -1}
        disabled={busy}
        title="Downvote"
        onClick={() => apply(-1)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="action-icon">
          <path d="M12 5v14M19 12l-7 7-7-7" />
        </svg>
      </button>
    </div>
  )
}
