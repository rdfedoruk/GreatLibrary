import { supabase } from '../../lib/supabase'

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
}

/** Newest first. */
export async function fetchSuggestions(): Promise<Suggestion[]> {
  const { data, error } = await supabase
    .from('suggestions')
    .select('id, body, state')
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data as Suggestion[]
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
