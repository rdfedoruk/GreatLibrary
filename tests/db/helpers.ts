import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
import { inject } from 'vitest'
import { removeProfiles, type CastName } from '../cast'

config({ path: '.env.test', quiet: true })

const url = process.env.TEST_SUPABASE_URL
const publishableKey = process.env.TEST_SUPABASE_PUBLISHABLE_KEY
const secretKey = process.env.TEST_SUPABASE_SECRET_KEY

if (!url || !publishableKey || !secretKey) {
  throw new Error(
    'Missing test credentials. These tests run against the GreatLibraryTesting ' +
      'Supabase project and need TEST_SUPABASE_URL, TEST_SUPABASE_PUBLISHABLE_KEY ' +
      'and TEST_SUPABASE_SECRET_KEY in .env.test.',
  )
}

// Guard rail: these tests write and delete rows, so refuse to run against
// anything but the test project, whatever .env.test happens to say.
const PRODUCTION_REF = 'vjwvswsuzhcqrkwpqodg'
if (url.includes(PRODUCTION_REF)) {
  throw new Error('Refusing to run: .env.test points at the production project.')
}

export const testUrl = url
export const testPublishableKey = publishableKey

/** Bypasses row-level security. Only ever used to arrange fixtures. */
export const admin = createClient(url, secretKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

/** A signed-out visitor — the anonymous public. */
export function anonClient(): SupabaseClient {
  return createClient(url!, publishableKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export type TestUser = {
  userId: string
  profileId: string
  email: string
  client: SupabaseClient
}

const createdUserIds: string[] = []
const createdProfileIds: string[] = []
const castClients = new Map<CastName, TestUser>()

/**
 * One of the shared test accounts (see tests/cast.ts), already signed in for
 * the whole run. Use this unless the test needs an account nobody else has
 * touched: one that gets a capability, a verified identity, or is checked for
 * what signing up gave it.
 */
export function castMember(name: CastName): TestUser {
  const cached = castClients.get(name)
  if (cached) return cached
  const m = inject('cast')[name]
  // Carries the session token on every request, so no sign-in happens here.
  const client = createClient(url!, publishableKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${m.session.access_token}` } },
  })
  const member = { userId: m.userId, profileId: m.profileId, email: '', client }
  castClients.set(name, member)
  return member
}

/**
 * Makes a brand-new signed-in member. Each one costs a sign-in, and the test
 * project allows only about 30 every 5 minutes, so prefer castMember().
 *
 * A real signed-in member: an auth user (which the signup trigger gives
 * a profile) plus a client carrying that person's session, so every query it
 * makes is subject to the same rules a real member's browser would face.
 */
export async function createTestUser(displayName = 'Test Member'): Promise<TestUser> {
  const email = `test-${crypto.randomUUID()}@example.com`
  const password = crypto.randomUUID()

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: displayName },
  })
  if (error) throw error
  const userId = data.user.id
  createdUserIds.push(userId)

  const client = anonClient()
  const { error: signInError } = await client.auth.signInWithPassword({ email, password })
  if (signInError) throw signInError

  // The signup trigger creates the profile with id = auth uid.
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id')
    .eq('linked_user_id', userId)
    .single()
  if (profileError) throw profileError
  trackProfile(profile.id)

  return { userId, profileId: profile.id, email, client }
}

/** Registers a page a test made through the app's own rules, so it goes too. */
export function trackProfile(id: string): void {
  createdProfileIds.push(id)
}

/**
 * Deletes every account and page this file created, and their entries. A page
 * outlives its login, so deleting the account alone would leave it behind.
 * Entries made by the shared cast go when the cast does, at the end of the run.
 */
export async function deleteTestUsers(): Promise<void> {
  await removeProfiles(admin, createdProfileIds.splice(0))
  for (const id of createdUserIds.splice(0)) {
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) throw error
  }
}

/** An entity page (a company, a podcast) — never able to log in. */
export async function seedEntity(displayName = 'A Company'): Promise<string> {
  const { data, error } = await admin
    .from('profiles')
    .insert({
      display_name: displayName,
      type: 'entity',
      status: 'approved',
      slug: `entity-${crypto.randomUUID()}`,
    })
    .select('id')
    .single()
  if (error) throw error
  trackProfile(data.id)
  return data.id
}

/** A submission owned by the given profile, created with fixture privileges. */
export async function seedSubmission(submittedBy: string, url?: string): Promise<string> {
  const { data, error } = await admin
    .from('submissions')
    .insert({
      url: url ?? `https://example.com/${crypto.randomUUID()}`,
      description: 'Fixture submission',
      source_site: 'manual',
      submitted_by: submittedBy,
    })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}
