import { useEffect, useState, type KeyboardEvent } from 'react'
import type { Tag, TagWithUses } from '../tags'
import { searchProfiles, type ProfileSearchResult } from '../profiles'
import type { AddedWithin } from '../submissions'
import './search.css'

/** How long typing has to pause before the feed is searched. */
const TYPING_PAUSE_MS = 300

/** How many popular tags sit under the empty search box. */
const POPULAR_COUNT = 8

/** How many of each kind the suggestions offer. */
const TAG_SUGGESTIONS = 6
const PROFILE_SUGGESTIONS = 4

/** The one-click "added in the past…" buttons, in order. */
const PERIODS: { value: AddedWithin; label: string }[] = [
  { value: 'day', label: '24 hours' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
]

/** Lower-case letters and digits only, so "flow-designer" finds "Flow Designer". */
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** Everything the feed is being narrowed by. */
export interface FeedQuery {
  tags: Tag[]
  profiles: ProfileSearchResult[]
  text: string
  addedWithin: AddedWithin | null
}

type Suggestion =
  | { kind: 'tag'; tag: Tag }
  | { kind: 'profile'; profile: ProfileSearchResult }

/**
 * The feed's search box: tags and profiles picked from the suggestions sit in
 * the box as chips, and whatever is typed is searched for in titles,
 * descriptions and the names of who is credited. Under it, one click limits
 * the feed to what was added recently.
 * It holds nothing itself — the feed keeps all of it in the page address.
 */
export function FeedSearch({
  allTags,
  query,
  onChange,
}: {
  /** Tags worth offering — ones at least one entry carries — with how many. */
  allTags: TagWithUses[]
  query: FeedQuery
  /** Called with the whole query at once, so a change to one part can't undo another. */
  onChange: (next: FeedQuery) => void
}) {
  const { tags: picked, profiles: pickedProfiles, text, addedWithin } = query
  const [draft, setDraft] = useState(text)
  const [active, setActive] = useState(-1)
  const [open, setOpen] = useState(false)
  const [profileMatches, setProfileMatches] = useState<{
    for: string
    found: ProfileSearchResult[]
  } | null>(null)

  // The address changed from outside the box — Clear, or the back button.
  useEffect(() => setDraft(text), [text])

  // Searching on every keystroke would fetch for "p", "pr", "pro"…
  useEffect(() => {
    if (draft === text) return
    const timer = setTimeout(() => onChange({ ...query, text: draft }), TYPING_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [draft, text, query, onChange])

  // Profiles come from the database as you type; tags are already loaded.
  const typed = draft.trim()
  useEffect(() => {
    if (typed.length < 2) return
    let cancelled = false
    const timer = setTimeout(() => {
      searchProfiles(typed)
        .then((found) => {
          if (!cancelled) setProfileMatches({ for: typed, found })
        })
        // A failed lookup just means no profile suggestions; tags still work.
        .catch(() => {})
    }, TYPING_PAUSE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [typed])

  const q = squash(draft)
  const pickedIds = new Set(picked.map((t) => t.id))
  const pickedProfileIds = new Set(pickedProfiles.map((p) => p.id))
  const starts = (t: Tag) => (squash(t.name).startsWith(q) ? 0 : 1)
  const suggestions: Suggestion[] = q
    ? [
        ...allTags
          .filter((t) => !pickedIds.has(t.id) && squash(t.name).includes(q))
          .sort((a, b) => starts(a) - starts(b) || a.name.localeCompare(b.name))
          .slice(0, TAG_SUGGESTIONS)
          .map((tag): Suggestion => ({ kind: 'tag', tag })),
        ...(profileMatches?.for === typed ? profileMatches.found : [])
          .filter((p) => !pickedProfileIds.has(p.id))
          .slice(0, PROFILE_SUGGESTIONS)
          .map((profile): Suggestion => ({ kind: 'profile', profile })),
      ]
    : []
  const current = active < suggestions.length ? active : -1

  // Picking a suggestion swaps the typed words for it, since they were typed
  // to find it.
  const pick = (s: Suggestion) => {
    onChange(
      s.kind === 'tag'
        ? { ...query, tags: [...picked, s.tag], text: '' }
        : { ...query, profiles: [...pickedProfiles, s.profile], text: '' },
    )
    setDraft('')
    setActive(-1)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      // Steps through the suggestions and back round to none highlighted,
      // where Enter searches for the words as typed.
      const next = current + (event.key === 'ArrowDown' ? 1 : -1)
      setActive(next >= suggestions.length ? -1 : next < -1 ? suggestions.length - 1 : next)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (current >= 0) pick(suggestions[current])
      else onChange({ ...query, text: draft })
    } else if (event.key === 'Escape') {
      setOpen(false)
      setActive(-1)
    } else if (event.key === 'Backspace' && draft === '') {
      // Takes off the last chip in the box: profiles sit after tags.
      if (pickedProfiles.length) onChange({ ...query, profiles: pickedProfiles.slice(0, -1) })
      else if (picked.length) onChange({ ...query, tags: picked.slice(0, -1) })
    }
  }

  const anything = picked.length > 0 || pickedProfiles.length > 0 || draft.trim() !== ''

  // With nothing searched yet, a way in that needs no guessing: the topic
  // tags on the most entries. Approved ones only, so the list isn't led by
  // a suggestion nobody has checked.
  const popular = allTags
    .filter((t) => t.type === 'general' && t.status === 'approved')
    .sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name))
    .slice(0, POPULAR_COUNT)

  return (
    <>
      <div className="feed-search">
        <div className="feed-search-box">
          <svg
            className="feed-search-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          {picked.map((tag) => (
            <span key={tag.id} className={`tag ${tag.status}`}>
              {tag.name}
              <button
                type="button"
                className="tag-x"
                aria-label={`Remove tag ${tag.name} from the search`}
                title={`Remove “${tag.name}”`}
                onClick={() =>
                  onChange({ ...query, tags: picked.filter((t) => t.id !== tag.id), text: draft })
                }
              >
                ×
              </button>
            </span>
          ))}
          {pickedProfiles.map((profile) => (
            <span
              key={profile.id}
              className={`feed-search-profile ${profile.type} ${profile.status}`}
            >
              {profile.display_name}
              <button
                type="button"
                className="tag-x"
                aria-label={`Remove ${profile.display_name} from the search`}
                title={`Remove “${profile.display_name}”`}
                onClick={() =>
                  onChange({
                    ...query,
                    profiles: pickedProfiles.filter((p) => p.id !== profile.id),
                    text: draft,
                  })
                }
              >
                ×
              </button>
            </span>
          ))}
          <input
            type="text"
            value={draft}
            autoComplete="off"
            placeholder={
              picked.length || pickedProfiles.length
                ? 'Search within these…'
                : 'Search titles, people or tags…'
            }
            aria-label="Search the library"
            aria-expanded={open && suggestions.length > 0}
            aria-controls="feed-search-tags"
            role="combobox"
            onChange={(e) => {
              setDraft(e.target.value)
              setActive(-1)
              setOpen(true)
            }}
            onKeyDown={onKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
          />
          {open && suggestions.length > 0 && (
            <ul
              className="feed-search-tags"
              id="feed-search-tags"
              role="listbox"
              aria-label="Add to the search"
            >
              {suggestions.map((s, i) => (
                <li
                  key={s.kind === 'tag' ? `t${s.tag.id}` : `p${s.profile.id}`}
                  role="option"
                  aria-selected={i === current}
                  // mousedown, not click: click fires after the box loses focus
                  // and the list is already gone.
                  onMouseDown={(e) => {
                    e.preventDefault()
                    pick(s)
                  }}
                  onMouseMove={() => setActive(i)}
                >
                  {s.kind === 'tag' ? (
                    <>
                      <span className={`tag ${s.tag.status}`}>{s.tag.name}</span>
                      tag
                    </>
                  ) : (
                    <>
                      <span
                        className={`feed-search-profile ${s.profile.type} ${s.profile.status}`}
                      >
                        {s.profile.display_name}
                      </span>
                      {/* Says what it is, not "add": "add profile" read as making one. */}
                      {s.profile.type === 'entity' ? 'company or show' : 'person'}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        {anything && (
          <button
            type="button"
            className="quiet"
            onClick={() => {
              onChange({ tags: [], profiles: [], text: '', addedWithin: null })
              setDraft('')
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="feed-added" role="group" aria-label="Added to the library in the past">
        <span className="feed-added-label">Added in the past:</span>
        {PERIODS.map((p) => (
          <button
            key={p.value}
            type="button"
            className="feed-added-period"
            aria-label={p.value === 'day' ? 'Past 24 hours' : `Past ${p.label.toLowerCase()}`}
            aria-pressed={addedWithin === p.value}
            // The lit one again turns it off.
            onClick={() =>
              onChange({ ...query, addedWithin: addedWithin === p.value ? null : p.value })
            }
          >
            {p.label}
          </button>
        ))}
      </div>
      {!anything && popular.length > 0 && (
        <div className="feed-popular" role="group" aria-label="Popular tags">
          <span className="feed-popular-label">Popular:</span>
          {popular.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className="tag feed-popular-tag"
              title={`On ${tag.uses} ${tag.uses === 1 ? 'entry' : 'entries'}`}
              onClick={() => pick({ kind: 'tag', tag })}
            >
              {tag.name}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
