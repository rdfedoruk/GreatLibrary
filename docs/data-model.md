# Data Model

What the database holds. Where this disagrees with the files in
`supabase/migrations/`, the migrations are right and this needs fixing.

## Accounts and profiles

Two different things:

- **An account** is what you sign in with. Accounts comment, tag, vote and submit.
- **A profile** is a public page at `/profile/<slug>`. It can exist for someone with no account, such as an author whose content someone else posted. An author's name on an entry links to their profile, which lists everything they are credited on.

Signing up makes an account and gives it an approved profile of its own. Entities (a company, a podcast) have profiles but never an account.

Claiming — attaching an account to a profile that already exists — is set aside: its write-up is in `docs/archive/claiming.md`, and its tables (`claims`, `profile_identities`, `entity_members`, `removal_requests`) sit unused in the database until it is reworked.

### profiles
Every public page: people and entities, with or without an account.

- `id`
- `display_name` — the public name. Can't be blank. Decided 2026-12-20 and arriving with migration `20261220000024`: it can never contain an email address; someone who signs up by email link is "Member" until they give a name; and an account changes its own name with `rename_own_profile`, the only thing it can change on its profile.
- `slug` — unique, readable URL label (`robert-fedoruk`, then `-2`, `-3` on collision). Generated from the display name and follows it when the name changes; the old address is not forwarded. The permanent identity is `id`.
- `type` — enum: `person` / `entity`. Entities are drawn differently, and can never have an account. Any signed-in account can switch a *suggested* profile between person and entity (`set_suggested_profile_type`, migration `20261117000016`); an approved profile's type is a hand edit.
- `linked_user_id` → Supabase `auth.users.id`, nullable. The account this profile belongs to, set at sign-up. Empty for a profile with no account, and always for entities. One account has at most one profile.
- `status` — `suggested` or `approved` (migration `20261117000013`). A name a member types in while crediting an entry starts suggested; signing up makes an approved profile. Any signed-in account can rename a suggested profile (`rename_suggested_profile`, migration `20261117000014`; its slug follows the new name), approve it, merge it into an approved one (its credits move over and it is deleted), or delete it, through `approve_profile`, `merge_profile` and `delete_suggested_profile`. A suggested profile no entry credits any more deletes itself. Approved profiles cannot be merged or deleted from the app.
- `merged_into` → `profiles.id`, nullable. Set on a retired duplicate, pointing at the profile that replaced it; its page forwards there. Only set by hand.
- `created_at`

**Who can create one.** Signing up makes an account's own. Any signed-in account can also suggest a person's profile by typing a new name while crediting an entry — never one attached to an account. It goes through `create_unclaimed_profile`, so two people adding the same name at once can't collide. Merging two approved profiles is a hand edit.

## Content Entities

### submissions
- `submitted_by` → `profiles.id` — the profile of the account that posted the link. Never reassigned.
- `url` — the resolved, canonical URL
- `description` — short, user-provided or auto-suggested (never full scraped content)
- `source_site` — which handler produced this (linkedin / youtube / sn_community / manual / generic)
- Tags — many-to-many via a join table (see Tagging below)
- `title` — worked out from the link when it is submitted (migration `20261117000011`). Empty on entries from before that; they are shown by their description instead. `description` is now optional, but an entry must have a title or a description. Any signed-in account can change an entry's title (migration `20261117000015`) and swap its thumbnail (below), and nothing else on the row.
- `thumbnail_path` — the name of the entry's thumbnail image in the public `thumbnails` storage bucket (images only, 5 MB at most). `thumbnail_strategy`, `thumbnail_rubric` and `thumbnail_notes` record how the picture was chosen, so a bad one can be traced to the rule behind it. Any signed-in account can add an image, remove one it added, and remove any image no entry is using. Any signed-in account can swap an entry's thumbnail (the four `thumbnail_*` columns) — the curation page's "Regenerate thumbnail" draws a fresh card from the current title and deletes the old image.
- `published_on` / `updated_on` — when the content itself was published, and when it was last updated if the source says so separately and it is later (GitHub's last push, a page's "modified" date). Plain dates, worked out from the link when it is submitted (migration `20261120000019`); empty when the source doesn't say. Nobody can change them from the app. The site shows `published_on` wherever an entry shows a date; `created_at` is still when the entry was added to the library, and still decides feed order.
- Attribution — many-to-many via `submission_attributions` (below), not a single FK.

### submission_attributions
Who actually made a submission's content — many-to-many. Content can have co-creators (a podcast's co-hosts) or multiple attributed parties, including an entity *and* its people: one episode shows up on the podcast's page and on both hosts' pages.

- `submission_id` → `submissions.id`
- `profile_id` → `profiles.id`

A credit carries no role (author, host, publisher). Any signed-in account can add or remove any credit on any entry (migration `20261117000015`). The narrower, submitter-only rules from before that are still in place underneath, for when roles arrive.

### profile_credit_counts (view)
Read-only count of how many entries each profile is credited on, for the leaderboards (migration `20261129000020`). Leaves out merged-away duplicates and profiles credited on nothing. Obeys the same read rules as `profiles` and `submission_attributions`, so it grants nothing new.

### submission_bounties (view)
Read-only, one row per entry, saying which Bounties tabs it belongs on (migration `20261129000021`): `no_approved_tag` / `no_tag` (topic tags, approved only or any), `no_approved_version` / `no_version`, and `no_credit`. Medium tags count for none. Lets the Bounties page ask for twenty at a time and for counts, instead of loading every entry. Obeys the read rules of the tables under it, so it grants nothing new.

### votes
Up or down, shown as a net score. One vote per account per entry; `value` is +1 or -1.

### comments
- `comment_type` enum: `comment` / `suggestion` / `critique`
- `user_id` → `profiles.id` — the author.
- `body` — can't be blank.
- `edited_at` — stamped by the database when the author edits it; empty if never edited. Authors can edit and delete only their own.

## Tagging

Suggest and approve, as in ContentTagger (migration `20261116000010`).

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

## Signing in

Google, or a link sent by email. No passwords. Supabase runs it and keeps the account, including its email address, which is not public.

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

Everyone signed in is an admin for now, apart from what the capabilities above hold back. There is no review queue for new entries: they appear as soon as they are submitted.
