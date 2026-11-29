import { useEffect, useRef, useState } from 'react'

/** How many entries each scroll-triggered load brings in. */
export const PAGE_SIZE = 20

/**
 * A list that loads PAGE_SIZE at a time, fetching the next slice when the
 * bottom (the returned `sentinel`) comes within a screen or so of view.
 *
 * `load` is handed what is already shown and returns the next slice, and
 * whether there may be more after it; it reads whatever it needs (filters,
 * who's signed in) at the time it runs. The list starts over whenever
 * `resetKey` changes.
 */
export function useScrollPages<T extends { id: string }>(
  load: (shown: T[]) => Promise<{ items: T[]; more: boolean }>,
  resetKey: string,
) {
  const [items, setItems] = useState<T[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  // Bumped whenever the list starts over, so a slice that arrives after the
  // list changed is dropped instead of tacked onto the wrong list.
  const generation = useRef(0)
  const loadRef = useRef(load)
  loadRef.current = load

  // The first slice.
  useEffect(() => {
    const gen = ++generation.current
    setItems(null)
    setError(null)
    setMoreError(null)
    setHasMore(false)
    setLoadingMore(false)
    loadRef.current([])
      .then(({ items: data, more }) => {
        if (gen !== generation.current) return
        setItems(data)
        setHasMore(more)
      })
      .catch((err: unknown) => {
        if (gen === generation.current) {
          setError(err instanceof Error ? err.message : String(err))
        }
      })
  }, [resetKey])

  // Each later slice.
  useEffect(() => {
    const target = sentinel.current
    if (!target || !items || !hasMore || loadingMore || moreError) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return
        observer.disconnect()
        const gen = generation.current
        setLoadingMore(true)
        loadRef
          .current(items)
          .then(({ items: data, more }) => {
            if (gen !== generation.current) return
            // An entry added since the first slice shifts everything down
            // one, so the next slice can repeat the last entry shown.
            // Added to the list as it is now, not as it was when the load
            // started, so a change made meanwhile (a tag added) isn't undone.
            setItems((now) => {
              if (!now) return now
              const seen = new Set(now.map((i) => i.id))
              return [...now, ...data.filter((d) => !seen.has(d.id))]
            })
            setHasMore(more)
          })
          .catch((err: unknown) => {
            if (gen === generation.current) {
              setMoreError(err instanceof Error ? err.message : String(err))
            }
          })
          .finally(() => {
            if (gen === generation.current) setLoadingMore(false)
          })
      },
      { rootMargin: '800px 0px' },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [items, hasMore, loadingMore, moreError])

  return {
    items,
    setItems,
    error,
    loadingMore,
    moreError,
    retryMore: () => setMoreError(null),
    sentinel,
  }
}
