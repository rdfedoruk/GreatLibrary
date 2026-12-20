# Claiming (archived 2026-12-20)

Moved out of `docs/data-model.md`. Claiming a profile was designed and partly
built, then stripped from the site on 2026-11-16, to be dealt with later. This
is history, not a plan. The four tables below are still in the database.

### profile_identities
How we know which platform accounts belong to a profile. Replaces the earlier `creator_identities` name and, before that, the fixed identity columns (`youtube_channel_id`, etc.), which couldn't scale — every new platform meant a migration, and one creator can hold many identities.

- `id`
- `profile_id` → `profiles.id`
- `platform` — youtube / linkedin / sn_community / podcast / website / etc. Open-ended; new platforms are new rows, never schema changes.
- `identity_value` — the channel ID / profile URL / username / domain.

- `verified` / `verified_at` — **added 2026-07-18.** Whether the platform itself vouched for this identity.

These rows do two jobs:
1. **Attribution matching** — a submitted YouTube video's channel ID routes it to the right profile automatically. Never match on `display_name` alone (collides, changes).
2. **Claim evidence** — when someone claims a profile, these identities are what the moderator is verifying they actually control.

### Claiming is manual (decided 2026-07-18, supersedes the automation below)

**A claim request goes to the admin, who approves the whole thing in one go, or doesn't.** No automatic verification, no automatic attribution. Identities are *evidence a human reads*, not something the app acts on.

Why: with one admin and near-zero volume, a person beats any automation, and the automated path was solving a scale problem that doesn't exist yet. This also makes the two-pages merge case a non-build — folding them together is just part of what the admin does when approving.

The automation described below was **built, then shelved** — working code is at commit `c69fb16` (`verify-youtube` Edge Function, OAuth channel proof, oEmbed content matching). The `verified` / `verified_at` columns and the shelved function file remain; nothing in the app sets or reads them. Un-shelve when manual review actually stops scaling.

### Verified vs. asserted identities (shelved 2026-07-18 — see above)

Typing "this channel is mine" proves nothing — anyone can type someone else's channel and pull their content onto their own page. So identities come in two kinds:

- **Verified** — the platform confirmed it. Earns automatic attribution, and is the only kind safe to build removal rights on later.
- **Asserted** (typed) — inert. Doesn't pull in content, doesn't lock anyone out, displays as unchecked.

Rules that enforce this:
- `verified` can only be set by the `verify-youtube` Edge Function via the service role key. The user-facing insert policy has `with check (verified = false)`. A client-side check would be forgeable, and a badge that means nothing is worse than no badge.
- The unique constraint on `(platform, identity_value)` is now a **partial** index covering only verified rows. The old blanket constraint let a squatter type someone else's channel and permanently lock the real owner out of ever proving it.
- Self-attribution requires the profile to hold at least one verified identity.

**What can actually be verified** (researched 2026-07-18):

| Platform | Provable? | Content scan? |
|---|---|---|
| YouTube | Yes — Google sign-in returns the channel the account owns | Yes (oEmbed, built) |
| Podcast | Yes — Apple-style code placed in the RSS feed (not built) | Yes — one feed fetch lists every episode |
| Website | Yes — DNS record or well-known file (not built) | Yes — URLs on that domain |
| LinkedIn | **No** — sign-in returns a pairwise id and no public profile URL; reading posts needs partner-only API access | **No** |
| SN Community | Not investigated | Not investigated |

The general principle, taken from how Yelp and Apple Podcasts do it: verify **control of the asset**, checked against something already on the record — never identity of the person, and never a value the claimant typed during the claim.

### entity_members
Who can act for an entity. Entities are never claimed; instead, claimed *people* are linked to them.

- `entity_id` → `profiles.id` (type = entity)
- `person_id` → `profiles.id` (type = person)

A claimed person who is a member of an entity can act on its behalf (removal requests, bio edits). Verification stays human-scale: you verify a *person* once (their own claim), then eyeball their relationship to the entity — you never have to "verify ServiceNow." Doubles as public info: the entity page lists its members ("Hosts: CJ, TheDuke"), and each person's page lists their entities.

ServiceNow-the-company stays memberless and unclaimed forever, which is fine — takedowns on its behalf go through the open-request moderation path.

### Claiming
Person-only. There is **no automatic join key** between an email signup and a pre-existing page — emails won't match, names collide. The connection is always an explicit claim, manually verified:

1. User signs up (name + email, or Google).
2. Signup flow asks "are you any of these people?" — a search over unclaimed person profiles. This catches most claims at the door and avoids the merge case below.
3. Claim request routes through the same moderation queue as submissions (no separate review system at this scale). Admin verifies against `profile_identities` and approves.
4. On approval, `profiles.linked_user_id` is set. All existing and future attributed content displays as the now-claimed page retroactively — no submission rows touched.

#### claims
- `id`
- `user_id` → `auth.users.id`
- `profile_id` → `profiles.id` (must be type = person, unclaimed)
- `status` — pending / approved / rejected
- `created_at`

### Merging (the Mark-commented-first case)
If someone signs up and is active *before* claiming, they have two pages: a young member page (a few comments/votes) and an old attributed page (the heavy one, with inbound links). The fix is asymmetric, not a true merge: keep the attributed page, repoint the auth user's link to it, move the member page's few activity rows over (`UPDATE ... SET profile_id`), and set `merged_into` on the retired member page so stray links redirect.

Collision edge (e.g. he upvoted his own attributed submission from the member account, tripping one-vote-per-user): on conflict, keep one, drop the other. Rare, admin-initiated, acceptable at this scale. The signup-time "are you one of these?" prompt is the real mitigation.

### removal_requests
Two separate mechanisms (revised 2026-07-18) — a single mechanism couldn't cover both a verified individual and an unclaimable entity like ServiceNow:

1. **Verified self-removal.** A claimed person can pull content attributed to them directly — and, via `entity_members`, content attributed to an entity they belong to. No moderation queue for this action — identity was already checked once, at claim time. This is also why `submission_attributions` doesn't need a role field: any linked person can remove their own attributed content regardless of whether they were the "author," a "co-host," or just "featured."
2. **Open takedown request.** Anyone can file one against any profile, claimed or not, with a required freeform reason ("I'm Ben from NowBen, please take this down"). Always goes through manual moderation, since nothing backs the identity claim. This is the realistic path for memberless entities.

- `id`
- `profile_id` → `profiles.id`
- `submission_id` → `submissions.id`
- `path` — enum: `verified_self` / `open_request`. Keeps the two visually/procedurally distinct in the moderation queue.
- `requested_by_user_id` → `auth.users.id`. **Open question:** does filing an `open_request` require being logged in, or fully anonymous? Not settled — see `todo.md` § Authors.
- `status` — pending / approved / rejected, for `open_request`. `verified_self` executes immediately; its row is just an audit record.
- `reason` — optional for `verified_self`, effectively required for `open_request`.
