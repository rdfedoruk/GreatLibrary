import { useCallback, useEffect, useState } from 'react'
import { fetchOwnProfile, type Profile } from './api'

/** The signed-in account's own profile; null while loading or signed out. */
export function useOwnProfile(userId: string | null) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!userId) {
      setProfile(null)
      return
    }
    let cancelled = false
    fetchOwnProfile(userId)
      .then((p) => {
        if (!cancelled) setProfile(p)
      })
      .catch(() => {
        // The header just leaves the name out.
        if (!cancelled) setProfile(null)
      })
    return () => {
      cancelled = true
    }
  }, [userId, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { profile, reload }
}
