# Data Model

Status: core entities and relationships are decided, including the tagging taxonomy and the unified-profiles identity model (revised 2026-07-18, superseding the earlier users-vs-content_creators split). Full column-level schema is not yet finalized (see Open Questions). Treat this as a strong first draft, not a final migration.

Applied to the live schema by `supabase/migrations/20260718000003_unified_profiles.sql` (2026-07-18); `src/lib/database.types.ts` regenerated to match.

## The Identity Model (revised 2026-07-18)

**One page per public identity.** Every person or entity that appears on the site — a creator, a company, a podcast, or an ordinary member — has exactly one `profiles` row, which backs one public page with a stable URL. There is no separate "content creator" object; the profile *is* the creator record, whether or not anyone has logged in behind it.

Plain-English version of the whole design (canonical explanation lives in `decisions-log.md` § Unified Profiles):

- A page can exist before its person joins — created the first time content is attributed to them.
- Joining the site never creates a *second* public identity for someone who already has a page; claiming attaches a login to the page that already exists. Same URL, same content — the page just gains a claimed badge, an editable bio, and the owner's rights.
- Members who sign up fresh (never pre-attributed) get the same shape of page, just born already-claimed. There is only one kind of person-page on the site.
- Entities never log in. Real, claimed people are linked to them as members and act on their behalf.

### profiles
The single public-identity table. Replaces both the old `profiles` and `content_creators` tables.

- `id`
- `display_name` — must contain at least one non-whitespace character (2026-08-10).
- `slug` — unique, readable URL label (`robert-fedoruk`, then `-2`, `-3` on collision). Generated from the display name; the permanent identity is `id`, so a slug can change.
- `type` — enum: `person` / `entity`. Drives UI treatment (entity chips/pages render distinctly) — not a behavioral fork in the schema, with one exception: only `person` profiles can be claimed. Any signed-in account can switch a *suggested* profile between person and entity (`set_suggested_profile_type`, migration `20261117000016`); an approved profile's type is a hand edit.
- `linked_user_id` → Supabase `auth.users.id`, nullable. Set when a person claims the profile (or immediately at signup for a fresh member). **Always null for entities — permanently.** One auth user links to at most one profile.
- `status` — `suggested` or `approved` (migration `20261117000013`). A name a member types in while crediting an entry starts suggested; signing up makes an approved profile. Any signed-in account can rename a suggested profile (`rename_suggested_profile`, migration `20261117000014`; its slug follows the new name), approve it, merge it into an approved one (its credits move over and it is deleted), or delete it, through `approve_profile`, `merge_profile` and `delete_suggested_profile`. A suggested profile no entry credits any more deletes itself. Approved profiles cannot be merged or deleted from the app.
- `merged_into` → `profiles.id`, nullable. Tombstone pointer for the duplicate-page case (see Merging below). A profile with this set is retired; anything resolving it should follow the pointer.
- `created_at`

**Who can create one (2026-08-10).** Signup creates a member's own page. Beyond that, any signed-in member can create an *unclaimed person* page — never one attached to a login, never one born already-merged. This is what makes "a page can exist before its person joins" actually true rather than aspirational: it's how a submitter credits a creator who has never heard of the site. Entity pages are still a hand edit, as is merging duplicates. Creation goes through `create_unclaimed_profile()` so the slug is derived server-side and two people adding the same name at once can't collide.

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

## Content Entities

### submissions
- `submitted_by` → `profiles.id` — the member who found and posted the link. Fixed at submission time, never reassigned. (Note: references the profile, not the auth user — this is what lets a person's member activity and authored content live on one page.)
- `url` — the resolved, canonical URL (see browser-plugin-spec.md for per-site resolution rules)
- `description` — short, user-provided or auto-suggested (never full scraped content)
- `source_site` — which handler produced this (linkedin / youtube / sn_community / manual / generic)
- Tags — many-to-many via a join table (see Tagging below)
- `title` — worked out from the link when it is submitted (migration `20261117000011`). Empty on entries from before that; they are shown by their description instead. `description` is now optional, but an entry must have a title or a description. Any signed-in account can change an entry's title, and nothing else on the row (migration `20261117000015`).
- `thumbnail_path` — the name of the entry's thumbnail image in the public `thumbnails` storage bucket (images only, 5 MB at most). `thumbnail_strategy`, `thumbnail_rubric` and `thumbnail_notes` record how the picture was chosen, so a bad one can be traced to the rule behind it. Any signed-in account can add an image, remove one it added, and remove any image no entry is using. Any signed-in account can swap an entry's thumbnail (the four `thumbnail_*` columns) — the curation page's "Regenerate thumbnail" draws a fresh card from the current title and deletes the old image.
- `published_on` / `updated_on` — when the content itself was published, and when it was last updated if the source says so separately and it is later (GitHub's last push, a page's "modified" date). Plain dates, worked out from the link when it is submitted (migration `20261120000019`); empty when the source doesn't say. Nobody can change them from the app. The site shows `published_on` wherever an entry shows a date; `created_at` is still when the entry was added to the library, and still decides feed order.
- Attribution — many-to-many via `submission_attributions` (below), not a single FK.

### submission_attributions
Who actually made a submission's content — many-to-many (replaces the interim `submission_creators` name). Content can have co-creators (a podcast's co-hosts) or multiple attributed parties, including an entity *and* its people: one episode shows up on the podcast's page and on both hosts' pages.

- `submission_id` → `submissions.id`
- `profile_id` → `profiles.id`

**No role field** (author / publisher / featured — considered, dropped: see removal_requests below for why it turned out unnecessary). Attribution works like tagging: the submitter picks whichever profiles they recognize, can miss someone, and it's correctable later — unlike `submitted_by`, which is permanently fixed.

**Who can write one.** Since migration `20261117000015`, any signed-in account can add or remove any credit on any entry ("everyone signed in is an admin for now"). The narrower rules below are still in place underneath, for when roles arrive. Originally: the submitter of that submission, or a profile attributing *itself* (which additionally requires a verified identity, and is unreachable today — nothing in the app can grant verification). Rows can be deleted by the submitter of the submission, added 2026-08-10 so a mistyped credit isn't permanent. That delete rule is deliberately as wide as the insert rule, which means a submitter can also strip a self-attribution someone else added — worth revisiting when self-attribution gets a UI.

### profile_credit_counts (view)
Read-only count of how many entries each profile is credited on, for the leaderboards (migration `20261129000020`). Leaves out merged-away duplicates and profiles credited on nothing. Obeys the same read rules as `profiles` and `submission_attributions`, so it grants nothing new.

### submission_bounties (view)
Read-only, one row per entry, saying which Bounties tabs it belongs on (migration `20261129000021`): `no_approved_tag` / `no_tag` (topic tags, approved only or any), `no_approved_version` / `no_version`, and `no_credit`. Medium tags count for none. Lets the Bounties page ask for twenty at a time and for counts, instead of loading every entry. Obeys the read rules of the tables under it, so it grants nothing new.

### votes
**Resolved (2026-07-17): upvote/downvote net score** (not star rating, not upvote-only). One vote per profile per submission; `value` is +1 or -1, displayed as a net score. The downvote doubles as a light "wrong/outdated" quality signal alongside moderation.

### comments
- `comment_type` enum: `comment` / `suggestion` / `critique`
- References `profiles.id` for the author.
- Critiques may eventually carry structured sub-tags (accuracy, outdated, wrong version) rather than just freeform text — not required for v1, worth leaving room for.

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

## Tagging

Replaced 2026-11-16 by the suggest-and-approve model from the ContentTagger proof of concept (migration `20261116000010`).

### tags
- `name` — at most 40 characters, unique whatever the capitals and across every type. The casing someone typed is kept.
- `status` — `suggested` or `approved`. A tag someone types on an entry starts out suggested.
- `type` — `general`, `version` or `medium`. A tag has exactly one. General tags share one unlabelled line on an entry; each other type gets its own labelled line. A new type is one more allowed value in the database plus one row in `TAG_TYPES` (`src/features/tags/api.ts`).

### submission_tags
Which entries carry which tags — one row per pair, no limit per entry.

### Rules the database enforces
- A suggested tag that no entry carries any more is deleted automatically, so taking a typo off its only entry cleans the typo up.
- Merging (`merge_tag`) moves every entry from one tag to another and deletes the first, in one step.
- Deleting a tag takes it off every entry.

### Who can do what
Reading is public. **Every signed-in account can do everything else** — tag and untag any entry, and approve, rename, retype, merge and delete tags. This is deliberately wide until a roles layer exists; the policies to narrow are at the bottom of the migration.

## Auth / Account Model

**Decision (revised 2026-07-18): hybrid sign-in.** Google OAuth plus a dedicated email sign-in path (magic-link, no password) — Google-only did not survive contact with the target audience. See `decisions-log.md` § Auth / Account Model for full reasoning and history.

Provider: Supabase Auth (bundles both providers + Postgres in one service). Auth users are plumbing, not public identity — the public identity is the `profiles` row an auth user links to.

Revisit if: users ask for password-based sign-in (additive, not a redesign — Supabase treats it as a separate provider against the same accounts).

## Capabilities

Named things an account is allowed to do, granted one account at a time (migration 18). Permission rules ask `has_capability('<name>')`, never who someone is. Roles, which would be bundles of capabilities, are not built yet. They can be added later without changing any rule.

### capabilities
`name` (e.g. `delete_entries`), `description`. Readable by anyone.

### capability_grants
`user_id` (the account, not the profile, because a profile may have no login), `capability`, `granted_at`. Accounts can see only their own grants. Nobody can grant through the site: grants are made directly in the database.

| Capability | Lets an account | Held by |
|---|---|---|
| `delete_entries` | delete any entry, with its tags, credits, votes and comments | Robert Fedoruk |
| `manage_suggestions` | change a suggestion's state, and delete suggestions | Robert Fedoruk |

## Suggestions

Ideas for the site itself, from the Suggestions page (migration 22).

### suggestions
- `body` — the suggestion, 1 to 1000 characters, not blank. Can't be edited.
- `state` — `considering` (every new one starts here) or `implemented`.
- `suggested_by` → `profiles.id` — the signed-in account that made it, filled in by the database. Not shown on the page.
- `created_at` — the page lists newest first.

Anyone can read them. Any signed-in account can add one. Only an account holding `manage_suggestions` can change the state or delete one.

### suggestion_votes
Up or down votes on suggestions, shown as a net score — the same as `votes` on entries (migration 23). One per account per suggestion: `suggestion_id`, `user_id` → `profiles.id`, `value` +1 or -1. Anyone can read them; a signed-in account can cast, change and retract only its own. Deleting a suggestion deletes its votes.

## Moderation

Manual at launch; communal moderation is the long-term goal, not built yet. New-user submissions and claims both route through the same manual review queue — don't build separate systems per entity type. Submission friction alone (e.g. requiring an account) is *not* sufficient anti-spam — a review queue and/or rate limits for new accounts are the intended real hedges, not yet built.
