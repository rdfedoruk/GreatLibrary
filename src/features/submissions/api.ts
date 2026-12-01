import { supabase } from '../../lib/supabase'
import type { Database } from '../../lib/database.types'
import type { VoteValue } from '../votes'
import type { Tag } from '../tags'
import type { ProfileStatus, ProfileType } from '../profiles'

export type SourceSite = Database['public']['Enums']['source_site']
export type SubmissionTag = Tag

export interface ProfileRef {
  id: string
  name: string
  slug: string
  /** Credited profiles can be suggested (a typed-in name not yet approved). */
  status: ProfileStatus
  /** An entity (a show, company, blog) chip is drawn squarer than a person's. */
  type: ProfileType
}

export interface SubmissionListItem {
  id: string
  url: string
  /** What the entry is called: its title, or its description if it has none. */
  title: string
  /** The submitter's own words, when there are any beyond the title. */
  description: string
  /** Address of the thumbnail image; null for entries from before thumbnails. */
  thumbnailUrl: string | null
  source_site: SourceSite
  created_at: string
  /** When the content itself was published ("2024-10-26"); null when the source doesn't say. */
  published_on: string | null
  /** When the source says it was last updated, if that differs from published (GitHub's last push). */
  updated_on: string | null
  submitter: ProfileRef
  creators: ProfileRef[]
  tags: SubmissionTag[]
  score: number
  userVote: VoteValue | null
  commentCount: number
}

export interface SubmissionFilter {
  submittedBy?: string
  attributedTo?: string
  /** Tag ids. Narrows the list to submissions carrying every one of them. */
  taggedWith?: string[]
  /** Words typed in the search box. Each must appear in the title or description. */
  text?: string
  /** Profile ids. Narrows the list to submissions credited to every one of them. */
  creditedTo?: string[]
  /** Only what was added to the library within this long before now. */
  addedWithin?: AddedWithin
}

export const ADDED_WITHIN = ['day', 'week', 'month', 'quarter', 'year'] as const
export type AddedWithin = (typeof ADDED_WITHIN)[number]

/** The moment a period starts, counting back from `now`. Months are calendar months. */
export function addedSince(within: AddedWithin, now = new Date()): Date {
  const since = new Date(now)
  if (within === 'day') since.setDate(since.getDate() - 1)
  else if (within === 'week') since.setDate(since.getDate() - 7)
  else since.setMonth(since.getMonth() - { month: 1, quarter: 3, year: 12 }[within])
  return since
}

/**
 * The words of a search, lower-cased. Characters that mean something to the
 * database's filter syntax (or are wildcards) count as spaces, so a stray
 * comma or bracket can't break the query.
 */
export function searchWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s%*,()"\\]+/)
    .filter(Boolean)
}

export interface NewSubmission {
  url: string
}

// Submitting goes through the site's one server-side piece (api/thumbnail.ts),
// which visits the link, works out its title and thumbnail, and creates the
// entry as the signed-in person. Returns the new entry's id, so the submit
// form can then credit profiles and add tags to it.
export async function createSubmission(input: NewSubmission): Promise<string> {
  const { id } = await callThumbnailApi<{ id: string }>(
    input,
    'Sign in to submit a link.',
  )
  return id
}

// Replaces an entry's thumbnail with a card drawn from its current title, and
// deletes the old image. For links whose real title the site can't see, such
// as LinkedIn posts behind a "Sign Up" wall. Returns the new image's address.
export async function regenerateThumbnail(submissionId: string): Promise<string> {
  const { thumbnailPath } = await callThumbnailApi<{ thumbnailPath: string }>(
    { regenerate: submissionId },
    'Sign in to regenerate the thumbnail.',
  )
  return supabase.storage.from('thumbnails').getPublicUrl(thumbnailPath).data
    .publicUrl
}

async function callThumbnailApi<T>(body: unknown, signInFirst: string): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new Error(signInFirst)

  let response: Response
  try {
    response = await fetch('/api/thumbnail', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('Could not reach the site. Check your connection and try again.')
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string
    } | null
    throw new Error(body?.error ?? 'Something went wrong. Try again.')
  }
  return (await response.json()) as T
}

// Credits a profile with making this submission's content — separate from
// who submitted the link. The permission rule is the database's: the
// submitter of this submission, or a profile attributing itself.
export async function attributeProfile(
  submissionId: string,
  profileId: string,
): Promise<void> {
  const { error } = await supabase
    .from('submission_attributions')
    .insert({ submission_id: submissionId, profile_id: profileId })

  if (error) {
    if (error.code === '23505') {
      throw new Error('That page is already credited on this entry.')
    }
    throw new Error(error.message)
  }
}

/** Renames an entry. Anyone signed in may (migration 15). */
export async function retitleSubmission(
  submissionId: string,
  rawTitle: string,
): Promise<string> {
  const title = rawTitle.replace(/\s+/g, ' ').trim()
  if (!title) throw new Error('A title can’t be blank.')
  const { data, error } = await supabase
    .from('submissions')
    .update({ title })
    .eq('id', submissionId)
    .select('id')
  if (error) throw new Error(error.message)
  // A refused update changes no rows rather than raising an error.
  if (data.length === 0) throw new Error('Sign in to edit the title.')
  return title
}

export async function removeAttribution(
  submissionId: string,
  profileId: string,
): Promise<void> {
  const { error } = await supabase
    .from('submission_attributions')
    .delete()
    .eq('submission_id', submissionId)
    .eq('profile_id', profileId)

  if (error) throw new Error(error.message)
}

// Deletes an entry for good, with its tags, credits, votes and comments (the
// database removes those along with it). Only accounts holding the
// delete_entries capability may; for anyone else the database deletes
// nothing, which is reported as an error. The thumbnail image goes after,
// once no entry uses it — if that part fails, the entry is still gone.
export async function deleteSubmission(submissionId: string): Promise<void> {
  const { data, error } = await supabase
    .from('submissions')
    .delete()
    .eq('id', submissionId)
    .select('thumbnail_path')

  if (error) throw new Error(error.message)
  if (!data || data.length === 0) {
    throw new Error('You don’t have permission to delete entries.')
  }
  const image = data[0].thumbnail_path
  if (image) await supabase.storage.from('thumbnails').remove([image])
}

const SELECT = `id, url, title, description, thumbnail_path, source_site, created_at,
   published_on, updated_on,
   submitter:profiles!submissions_submitted_by_fkey ( id, display_name, slug ),
   submission_attributions ( profiles ( id, display_name, slug, status, type ) ),
   submission_tags ( tags ( id, name, status, type ) ),
   votes ( user_id, value ),
   comments ( count )`

type SubmissionRow = {
  id: string
  url: string
  title: string | null
  description: string
  thumbnail_path: string | null
  source_site: SourceSite
  created_at: string
  published_on: string | null
  updated_on: string | null
  submitter: { id: string; display_name: string; slug: string }
  submission_attributions: {
    profiles: {
      id: string
      display_name: string
      slug: string
      status: string
      type: ProfileType
    } | null
  }[]
  submission_tags: {
    tags: { id: string; name: string; status: string; type: string } | null
  }[]
  votes: { user_id: string; value: number }[]
  comments: { count: number }[]
}

function toItem(
  row: SubmissionRow,
  currentUserId: string | null,
): SubmissionListItem {
  const own = currentUserId
    ? row.votes.find((v) => v.user_id === currentUserId)
    : undefined
  const title = row.title?.trim() || row.description
  return {
    id: row.id,
    url: row.url,
    title,
    // Not repeated when it only says what the title already says.
    description: row.description === title ? '' : row.description,
    thumbnailUrl: row.thumbnail_path
      ? supabase.storage.from('thumbnails').getPublicUrl(row.thumbnail_path).data
          .publicUrl
      : null,
    source_site: row.source_site,
    created_at: row.created_at,
    published_on: row.published_on,
    updated_on: row.updated_on,
    submitter: {
      id: row.submitter.id,
      name: row.submitter.display_name,
      slug: row.submitter.slug,
      status: 'approved',
      type: 'person',
    },
    creators: row.submission_attributions.flatMap((a) =>
      a.profiles
        ? [
            {
              id: a.profiles.id,
              name: a.profiles.display_name,
              slug: a.profiles.slug,
              status: a.profiles.status as ProfileStatus,
              type: a.profiles.type,
            },
          ]
        : [],
    ),
    tags: row.submission_tags.flatMap((st) =>
      st.tags ? [{ ...st.tags, status: st.tags.status as Tag['status'] }] : [],
    ),
    score: row.votes.reduce((sum, v) => sum + v.value, 0),
    userVote: (own?.value as VoteValue | undefined) ?? null,
    // Only the count comes back with the list; the comments themselves
    // load on the submission's own page.
    commentCount: row.comments[0]?.count ?? 0,
  }
}

// Null when there's no submission with that id, so the page can say so
// rather than showing an error.
export async function fetchSubmission(
  id: string,
  currentUserId: string | null,
): Promise<SubmissionListItem | null> {
  const { data, error } = await supabase
    .from('submissions')
    .select(SELECT)
    .eq('id', id)
    .maybeSingle()

  // Supabase hands back a plain object, not an Error. Thrown as-is it reaches
  // the screen as "[object Object]".
  if (error) throw new Error(error.message)
  if (data === null) return null
  return toItem(data, currentUserId)
}

/** A yes/no column of the submission_bounties view: what an entry still lacks. */
export type BountyKind =
  | 'no_approved_tag'
  | 'no_tag'
  | 'no_approved_version'
  | 'no_version'
  | 'no_credit'

// One slice of the entries still lacking something, newest first (the same
// order as the feed). The database picks which entries; the cards are then
// fetched by id and put back in that order. `more` goes by how many were
// picked, not how many cards came back: an entry deleted in between leaves a
// short slice that isn't the end of the list.
export async function fetchBounties(
  currentUserId: string | null,
  kind: BountyKind,
  page: { offset: number; limit: number },
): Promise<{ items: SubmissionListItem[]; more: boolean }> {
  const { data: rows, error: idError } = await supabase
    .from('submission_bounties')
    .select('id')
    .eq(kind, true)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page.offset, page.offset + page.limit - 1)
  if (idError) throw new Error(idError.message)
  const ids = rows.flatMap((r) => (r.id ? [r.id] : []))
  const more = rows.length === page.limit
  if (ids.length === 0) return { items: [], more }

  const { data, error } = await supabase
    .from('submissions')
    .select(SELECT)
    .in('id', ids)
  if (error) throw new Error(error.message)
  const byId = new Map(data.map((row) => [row.id, row]))
  const items = ids.flatMap((id) => {
    const row = byId.get(id)
    return row ? [toItem(row, currentUserId)] : []
  })
  return { items, more }
}

// How many entries lack this, counted in the database without fetching them.
export async function countBounties(kind: BountyKind): Promise<number> {
  const { count, error } = await supabase
    .from('submission_bounties')
    .select('id', { count: 'exact', head: true })
    .eq(kind, true)
  if (error) throw new Error(error.message)
  return count ?? 0
}

// Net score is summed client-side from the embedded vote rows, and the
// current user's own vote is picked out of the same rows. Fine at current
// scale; switch to a DB view/aggregate if lists get long or hot.
//
// `page` asks for one slice of the newest-first list (the feed loads more as
// you scroll); without it, everything comes back. The id breaks ties between
// entries made in the same instant, so no entry falls between two slices.
export async function fetchSubmissions(
  currentUserId: string | null,
  filter: SubmissionFilter = {},
  page?: { offset: number; limit: number },
): Promise<SubmissionListItem[]> {
  let query = supabase
    .from('submissions')
    .select(SELECT)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })

  if (page) {
    query = query.range(page.offset, page.offset + page.limit - 1)
  }

  if (filter.submittedBy) {
    query = query.eq('submitted_by', filter.submittedBy)
  }
  if (filter.addedWithin) {
    query = query.gte('created_at', addedSince(filter.addedWithin).toISOString())
  }
  // Creator and tag both live in a join table, and both are looked up
  // separately rather than as an !inner join filter — a join filter would
  // narrow the creators and tags embedded in each returned row to just the
  // one matched on, so a filtered card would show a single tag each.
  // Matching ids are intersected, so asking for both means both.
  let ids: string[] | null = null

  if (filter.attributedTo) {
    const { data: rows, error: attrError } = await supabase
      .from('submission_attributions')
      .select('submission_id')
      .eq('profile_id', filter.attributedTo)
    if (attrError) throw new Error(attrError.message)
    ids = rows.map((r) => r.submission_id)
  }

  // Profiles picked in the search box: entries credited to all of them.
  for (const profileId of filter.creditedTo ?? []) {
    const { data: rows, error: creditError } = await supabase
      .from('submission_attributions')
      .select('submission_id')
      .eq('profile_id', profileId)
    if (creditError) throw new Error(creditError.message)
    const credited = new Set(rows.map((r) => r.submission_id))
    ids = ids === null ? [...credited] : ids.filter((id) => credited.has(id))
  }

  // One lookup per tag. The matching ids go back to the database as a list,
  // which is fine at hundreds of entries per tag; at many thousands this
  // wants doing inside the database instead.
  for (const tagId of filter.taggedWith ?? []) {
    const { data: rows, error: tagError } = await supabase
      .from('submission_tags')
      .select('submission_id')
      .eq('tag_id', tagId)
    if (tagError) throw new Error(tagError.message)
    const tagged = new Set(rows.map((r) => r.submission_id))
    ids = ids === null ? [...tagged] : ids.filter((id) => tagged.has(id))
  }

  // Every word must appear somewhere in the title, the description, or the
  // name of someone credited on the entry. A plain "contains" check: no typo
  // tolerance and no ranking, so results stay newest first. Credits are a
  // separate lookup per word, for the same reason as tags above.
  for (const word of searchWords(filter.text ?? '')) {
    const pattern = `"%${word}%"`
    const { data: rows, error: creditError } = await supabase
      .from('submission_attributions')
      .select('submission_id, profiles!inner(display_name)')
      .ilike('profiles.display_name', `%${word}%`)
    if (creditError) throw new Error(creditError.message)
    const credited = [...new Set(rows.map((r) => r.submission_id))]
    const byCredit = credited.length ? `,id.in.(${credited.join(',')})` : ''
    query = query.or(`title.ilike.${pattern},description.ilike.${pattern}${byCredit}`)
  }

  if (ids !== null) {
    if (ids.length === 0) return []
    query = query.in('id', ids)
  }

  const { data, error } = await query

  if (error) throw new Error(error.message)

  return data.map((row) => toItem(row, currentUserId))
}
