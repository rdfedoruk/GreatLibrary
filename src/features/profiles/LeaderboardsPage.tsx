import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { TopTags } from '../tags'
import { fetchLeaderboard, type LeaderboardRow, type ProfileType } from './api'
import './profiles.css'

/** Who is credited on the most entries (people and entities apart), and the busiest tags. */
export function LeaderboardsPage() {
  return (
    <div className="leaderboards">
      <Leaderboard type="person" title="Top Contributing People" />
      <Leaderboard type="entity" title="Top Contributing Entities" />
      <TopTags />
    </div>
  )
}

function Leaderboard({ type, title }: { type: ProfileType; title: string }) {
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchLeaderboard(type)
      .then((r) => !cancelled && setRows(r))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
    }
  }, [type])

  return (
    <section className="leaderboard" aria-label={title}>
      <h2>{title}</h2>
      {error && <p className="profile-status">Couldn’t load this list: {error}</p>}
      {!error && rows === null && <p className="profile-status">Loading…</p>}
      {rows?.length === 0 && <p className="profile-status">Nobody is credited yet.</p>}
      {rows && rows.length > 0 && (
        <ol>
          {rows.map((row) => {
            // Equal counts share a rank: 1, 2, 2, 4.
            const rank = rows.findIndex((r) => r.entries === row.entries) + 1
            return (
              <li key={row.id}>
                <span className="leaderboard-rank">{rank}</span>
                <Link to={`/profile/${row.slug}`} className={`profile-link ${row.status}`}>
                  {row.display_name}
                </Link>
                <span className="leaderboard-count">
                  {row.entries} {row.entries === 1 ? 'entry' : 'entries'}
                </span>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
