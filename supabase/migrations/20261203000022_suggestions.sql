-- Suggestions (2026-12-03): a page where signed-in accounts suggest things
-- for the site, each with a state of Considering or Implemented. Anyone can
-- read the list. Changing a state or deleting a suggestion needs the new
-- manage_suggestions capability (granted to Robert Fedoruk, in the database).
--
-- Additive: the live code before this lands doesn't know the table exists.

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  body text not null
    check (btrim(body, E' \t\r\n') <> '' and char_length(body) <= 1000),
  state text not null default 'considering'
    check (state in ('considering', 'implemented')),
  -- Who suggested it. Kept in the database; the page doesn't show it.
  suggested_by uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

insert into public.capabilities (name, description) values
  ('manage_suggestions', 'Can change a suggestion''s state, and delete suggestions');

-- ---------------------------------------------------------------------------
-- PERMISSIONS
-- ---------------------------------------------------------------------------

alter table public.suggestions enable row level security;

create policy "suggestions are publicly readable"
  on public.suggestions for select using (true);

-- A new suggestion is always the signer-in's own, and always starts as
-- Considering.
create policy "signed-in accounts can suggest"
  on public.suggestions for insert to authenticated
  with check (suggested_by = (select auth.uid()) and state = 'considering');

create policy "accounts that manage suggestions can change them"
  on public.suggestions for update to authenticated
  using ((select public.has_capability('manage_suggestions')))
  with check ((select public.has_capability('manage_suggestions')));

create policy "accounts that manage suggestions can delete them"
  on public.suggestions for delete to authenticated
  using ((select public.has_capability('manage_suggestions')));

-- Only the state can be changed, never the wording or who suggested it.
revoke all on public.suggestions from anon, authenticated;
grant select on public.suggestions to anon, authenticated;
grant insert (body) on public.suggestions to authenticated;
grant update (state) on public.suggestions to authenticated;
grant delete on public.suggestions to authenticated;
