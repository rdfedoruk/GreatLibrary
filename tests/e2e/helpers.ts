import type { Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { config } from 'dotenv'
import { removeProfiles, type Cast, type CastName } from '../cast'

config({ path: '.env.test', quiet: true })

const url = process.env.TEST_SUPABASE_URL
const publishableKey = process.env.TEST_SUPABASE_PUBLISHABLE_KEY
const secretKey = process.env.TEST_SUPABASE_SECRET_KEY

if (!url || !publishableKey || !secretKey) {
  throw new Error(
    'Missing test credentials. The journeys run against the GreatLibraryTesting ' +
      'Supabase project and need TEST_SUPABASE_URL, TEST_SUPABASE_PUBLISHABLE_KEY ' +
      'and TEST_SUPABASE_SECRET_KEY in .env.test.',
  )
}

// Same tripwire as the database tests: these journeys sign people in and
// create rows, so refuse to run against the live project whatever .env.test
// happens to say.
const PRODUCTION_REF = 'vjwvswsuzhcqrkwpqodg'
if (url.includes(PRODUCTION_REF)) {
  throw new Error('Refusing to run: .env.test points at the production project.')
}

const projectRef = new URL(url).hostname.split('.')[0]
export const testUrl = url
export const testPublishableKey = publishableKey

/** Bypasses row-level security. Only ever used to arrange and tear down. */
export const admin = createClient(url, secretKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

export type SignedInMember = {
  userId: string
  profileId: string
  displayName: string
}

// Everything a spec made, so it can be taken back out again. Deleting the
// auth user is not enough on its own: since migration 3 a profile outlives
// its login (linked_user_id is "on delete set null", not cascade), and a
// submission's submitted_by has no cascade at all. Order matters —
// submissions, then profiles, then logins.
const madeSubmissions: string[] = []
const madeProfiles: string[] = []
const madeUsers: string[] = []

/** Writes a session into the slot supabase-js reads on startup. */
async function storeSession(page: Page, session: unknown): Promise<void> {
  // Runs before any page script, so the app boots already signed in rather
  // than flashing the signed-out header first.
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [`sb-${projectRef}-auth-token`, JSON.stringify(session)] as const,
  )
}

/**
 * Puts one of the shared test accounts (see tests/cast.ts) behind the
 * browser. They are signed in once for the whole run, so this costs no
 * sign-in. Use it unless the journey needs an account nobody else has
 * touched, such as one granted a capability — then use signInFresh().
 */
export async function signIn(page: Page, who: CastName = 'alice'): Promise<SignedInMember> {
  const raw = process.env.TEST_CAST
  if (!raw) throw new Error('The shared test accounts are missing: run through playwright.config.ts')
  const m = (JSON.parse(raw) as Cast)[who]
  await storeSession(page, m.session)
  return { userId: m.userId, profileId: m.profileId, displayName: m.displayName }
}

/**
 * A brand-new member, signed in. Each one costs a sign-in, and the test
 * project allows only about 30 every 5 minutes — prefer signIn().
 *
 * Puts a real signed-in member behind the browser.
 *
 * The app only offers Google and email magic-link, neither of which a test can
 * complete, so the session is minted through the API and written into the same
 * storage slot supabase-js reads on startup. The token is issued by the test
 * project, so a dev server accidentally pointed at production would reject it
 * rather than write anything there — the session itself is the failsafe.
 */
export async function signInFresh(
  page: Page,
  displayName = 'Journey Member',
): Promise<SignedInMember> {
  const email = `journey-${crypto.randomUUID()}@example.com`
  const password = crypto.randomUUID()

  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: displayName },
  })
  if (error) throw error
  madeUsers.push(created.user.id)

  const { data: signedIn, error: signInError } = await createClient(
    url!,
    publishableKey!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  ).auth.signInWithPassword({ email, password })
  if (signInError) throw signInError

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id')
    .eq('linked_user_id', created.user.id)
    .single()
  if (profileError) throw profileError
  madeProfiles.push(profile.id)

  await storeSession(page, signedIn.session)

  return { userId: created.user.id, profileId: profile.id, displayName }
}

/**
 * Signs up the way an emailed link does: the test project makes the link, and
 * following it is swapped for the session it would have given. No name is ever
 * supplied, which is the point.
 */
export async function signUpByEmailLink(
  page: Page,
): Promise<{ email: string; userId: string; profileId: string }> {
  const email = `link-${crypto.randomUUID()}@example.com`
  const { data: link, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (error) throw error
  madeUsers.push(link.user.id)
  madeProfiles.push(link.user.id) // the sign-up trigger gives both the same id

  const { data, error: verifyError } = await createClient(url!, publishableKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
  }).auth.verifyOtp({ type: 'email', token_hash: link.properties.hashed_token })
  if (verifyError) throw verifyError

  await storeSession(page, data.session)
  return { email, userId: link.user.id, profileId: link.user.id }
}

/** Signs the browser back out for the "what a visitor sees" half of a journey. */
export async function signOut(page: Page): Promise<void> {
  await page.addInitScript(() => window.localStorage.clear())
  await page.context().clearCookies()
}

/**
 * A person's page with no login behind it — enough to own a submission when a
 * journey only needs something in the library to look at. Cheaper and steadier
 * than minting an auth user for a read-only view.
 */
export async function seedProfile(displayName: string): Promise<string> {
  const { data, error } = await admin
    .from('profiles')
    .insert({
      display_name: displayName,
      type: 'person',
      status: 'approved',
      slug: `journey-${crypto.randomUUID()}`,
    })
    .select('id')
    .single()
  if (error) throw error
  madeProfiles.push(data.id)
  return data.id
}

export async function seedSubmission(
  submittedBy: string,
  description: string,
  title?: string,
): Promise<string> {
  const { data, error } = await admin
    .from('submissions')
    .insert({
      url: `https://example.com/${crypto.randomUUID()}`,
      description,
      title,
      source_site: 'manual',
      submitted_by: submittedBy,
    })
    .select('id')
    .single()
  if (error) throw error
  madeSubmissions.push(data.id)
  return data.id
}

/**
 * Puts a tag from the controlled vocabulary on a seeded submission. The link
 * row needs no cleanup of its own — it cascades when the submission goes.
 */
export async function tagSubmission(
  submissionId: string,
  tagName: string,
): Promise<void> {
  const { data: tag, error } = await admin
    .from('tags')
    .select('id')
    .eq('name', tagName)
    .single()
  if (error) throw error

  const { error: linkError } = await admin
    .from('submission_tags')
    .insert({ submission_id: submissionId, tag_id: tag.id })
  if (linkError) throw linkError
}

/** Credits a profile as one of the people who made a submission. */
export async function creditProfile(
  submissionId: string,
  profileId: string,
): Promise<void> {
  const { error } = await admin
    .from('submission_attributions')
    .insert({ submission_id: submissionId, profile_id: profileId })
  if (error) throw error
}

/**
 * Registers a page the *app* created mid-journey (an unclaimed creator page,
 * say) so teardown takes it with everything else. Looked up by name because
 * the browser is the only thing that knows its id.
 */
export async function trackProfileNamed(displayName: string): Promise<void> {
  const { data } = await admin
    .from('profiles')
    .select('id')
    .eq('display_name', displayName)
  for (const row of data ?? []) madeProfiles.push(row.id)
}

/** Registers a submission the *app* created mid-journey, so teardown takes it. */
export async function trackSubmissionAt(url: string): Promise<void> {
  const { data } = await admin.from('submissions').select('id').eq('url', url)
  for (const row of data ?? []) madeSubmissions.push(row.id)
}

/** Removes everything this worker made. Safe to call when nothing was made. */
export async function cleanUp(): Promise<void> {
  const submissions = madeSubmissions.splice(0)
  const profiles = madeProfiles.splice(0)
  const users = madeUsers.splice(0)

  if (submissions.length > 0) {
    // An entry submitted through the form has a thumbnail image stored for
    // it; that goes too, or the test project fills up with pictures.
    const { data, error } = await admin
      .from('submissions')
      .select('thumbnail_path')
      .in('id', submissions)
      .not('thumbnail_path', 'is', null)
    if (error) throw error
    const images = data.map((row) => row.thumbnail_path as string)
    if (images.length > 0) {
      const removed = await admin.storage.from('thumbnails').remove(images)
      if (removed.error) throw removed.error
    }
    const gone = await admin.from('submissions').delete().in('id', submissions)
    if (gone.error) throw gone.error
  }
  await removeProfiles(admin, profiles)
  for (const id of users) {
    const { error } = await admin.auth.admin.deleteUser(id)
    if (error) throw error
  }
}
