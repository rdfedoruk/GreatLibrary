import { SubmissionCard } from './SubmissionCard'
import {
  fetchSubmissions,
  type SubmissionFilter,
  type SubmissionListItem,
} from './api'
import { PAGE_SIZE, useScrollPages } from './useScrollPages'
import './submissions.css'

export function SubmissionList({
  currentUserId = null,
  refreshKey = 0,
  filter,
  emptyMessage = 'The shelves are empty — the first submission will land here.',
  grid = false,
}: {
  currentUserId?: string | null
  refreshKey?: number
  filter?: SubmissionFilter
  emptyMessage?: string
  // Tiles side by side across the screen (the main feed) rather than one
  // entry per row.
  grid?: boolean
}) {
  // Starts the list over whenever what it shows changes. Filter fields are
  // listed one by one because the filter object itself is rebuilt on every
  // render. A new field added to SubmissionFilter must be added here too, or
  // it will look like it works and quietly not refetch.
  const resetKey = JSON.stringify([
    currentUserId,
    refreshKey,
    filter?.submittedBy,
    filter?.attributedTo,
    filter?.taggedWith,
    filter?.text,
    filter?.creditedTo,
    filter?.addedWithin,
  ])
  const { items, error, loadingMore, moreError, retryMore, sentinel } =
    useScrollPages<SubmissionListItem>(
      async (shown) => {
        const items = await fetchSubmissions(currentUserId, filter, {
          offset: shown.length,
          limit: PAGE_SIZE,
        })
        return { items, more: items.length === PAGE_SIZE }
      },
      resetKey,
    )

  if (error) {
    return <p className="submission-status">Couldn’t load the library: {error}</p>
  }
  if (items === null) {
    return <p className="submission-status">Loading the library…</p>
  }
  if (items.length === 0) {
    return <p className="submission-status">{emptyMessage}</p>
  }
  return (
    <>
      <section
        className={`submission-list${grid ? ' grid' : ''}`}
        aria-label="Submissions">
        {items.map((item) => (
          <SubmissionCard
            key={item.id}
            item={item}
            currentUserId={currentUserId}
          />
        ))}
      </section>
      <div ref={sentinel} aria-hidden="true" />
      {loadingMore && <p className="submission-status">Loading more…</p>}
      {moreError && (
        <p className="submission-status">
          Couldn’t load more: {moreError}{' '}
          <button type="button" onClick={retryMore}>
            Try again
          </button>
        </p>
      )}
    </>
  )
}
