import { useEffect, useState } from 'react'
import { fetchTags, type Tag } from './api'
import './tags.css'

/**
 * One button per Medium tag, for when the link alone doesn't say what kind
 * of thing it is. Picking one hands that tag back; nothing is saved here.
 */
export function MediumChooser({ onPick }: { onPick: (tag: Tag) => void }) {
  const [media, setMedia] = useState<Tag[]>([])

  useEffect(() => {
    let cancelled = false
    fetchTags()
      .then((tags) => {
        if (!cancelled) {
          setMedia(tags.filter((t) => t.type === 'medium' && t.status === 'approved'))
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  if (media.length === 0) return null
  return (
    <div className="medium-chooser" role="group" aria-label="Medium">
      {media.map((tag) => (
        <button key={tag.id} type="button" className="quiet" onClick={() => onPick(tag)}>
          {tag.name}
        </button>
      ))}
    </div>
  )
}
