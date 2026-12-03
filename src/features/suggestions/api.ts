import { supabase } from '../../lib/supabase'
import type { VoteValue } from '../votes'

// Who may do what is decided by the database
// (supabase/migrations/20261203000022_suggestions.sql).

export type SuggestionState = 'considering' | 'implemented'

export const STATE_LABELS: Record<SuggestionState, string> = {
  considering: 'Considering',
  implemented: 'Implemented',
}

export interface Suggestion {
  id: string
  body: string
  state: SuggestionState
  /** Net votes: ups minus downs. */
  score: number
  /** The signed-in account's own vote, if any. */
  userVote: VoteValue | null
}

/** Newest first. */
export async function fetchSuggestions(currentUserId: string | null): Promise<Suggestion[]> {
  const { data, error } = await supabase
    .from('suggestions')
    .select('id, body, state, suggestion_votes ( user_id, value )')
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data.map((row) => ({
    id: row.id,
    body: row.body,
    state: row.state as SuggestionState,
    score: row.suggestion_votes.reduce((sum, v) => sum + v.value, 0),
    userVote:
      (row.suggestion_votes.find((v) => v.user_id === currentUserId)?.value as VoteValue) ??
      null,
  }))
}

/** The database records the signed-in account as the suggester. */
export async function addSuggestion(body: string): Promise<void> {
  const trimmed = body.trim()
  if (trimmed === '') throw new Error('A suggestion needs something in it.')
  const { error } = await supabase.from('suggestions').insert({ body: trimmed })
  if (error) throw new Error(error.message)
}

export async function setSuggestionState(id: string, state: SuggestionState): Promise<void> {
  const { error } = await supabase.from('suggestions').update({ state }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function deleteSuggestion(id: string): Promise<void> {
  const { error } = await supabase.from('suggestions').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

/** Casts, changes or (with null) retracts the signed-in account's vote. */
export async function setSuggestionVote(
  suggestionId: string,
  userId: string,
  value: VoteValue | null,
): Promise<void> {
  const { error } =
    value === null
      ? await supabase
          .from('suggestion_votes')
          .delete()
          .eq('suggestion_id', suggestionId)
          .eq('user_id', userId)
      : await supabase
          .from('suggestion_votes')
          .upsert(
            { suggestion_id: suggestionId, user_id: userId, value },
            { onConflict: 'suggestion_id,user_id' },
          )
  if (error) throw new Error(error.message)
}
