import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchTags, type TagWithUses } from './api'
import { useTagHref } from './useTagHref'
import './tags.css'

/**
 * The topic tags on the most entries. Medium and Version tags are left out:
 * Video and Article would sit on top and say nothing about what's popular.
 * Styled by the leaderboards page it sits on.
 */
export function TopTags({ limit = 25 }: { limit?: number }) {
  const [rows, setRows] = useState<TagWithUses[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const tagHref = useTagHref()

  useEffect(() => {
    let cancelled = false
    fetchTags()
      .then((tags) => {
        if (cancelled) return
        setRows(
          tags
            .filter((t) => t.type === 'general' && t.uses > 0)
            .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
            .slice(0, limit),
        )
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
    }
  }, [limit])

  const title = `Top ${limit} Tags`
  return (
    <section className="leaderboard" aria-label={title}>
      <h2>{title}</h2>
      {error && <p className="profile-status">Couldn’t load this list: {error}</p>}
      {!error && rows === null && <p className="profile-status">Loading…</p>}
      {rows?.length === 0 && <p className="profile-status">No entries are tagged yet.</p>}
      {rows && rows.length > 0 && (
        <ol>
          {rows.map((row) => (
            <li key={row.id}>
              <span className="leaderboard-rank">
                {rows.findIndex((r) => r.uses === row.uses) + 1}
              </span>
              <span className={`tag ${row.status}`}>
                <Link
                  className="tag-name"
                  to={tagHref(row.name)}
                  title={`Show everything tagged ${row.name}`}
                >
                  {row.name}
                </Link>
              </span>
              <span className="leaderboard-count">
                {row.uses} {row.uses === 1 ? 'entry' : 'entries'}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
