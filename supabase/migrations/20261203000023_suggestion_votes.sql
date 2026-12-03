-- Votes on suggestions (2026-12-03): up or down, one per account per
-- suggestion, shown as a net score — the same as votes on entries.
--
-- Additive: the live code before this lands doesn't know the table exists.

create table public.suggestion_votes (
  suggestion_id uuid not null references public.suggestions (id) on delete cascade,
  user_id uuid not null default auth.uid()
    references public.profiles (id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (suggestion_id, user_id)
);

alter table public.suggestion_votes enable row level security;

create policy "suggestion votes are publicly readable"
  on public.suggestion_votes for select using (true);

create policy "accounts can cast their own suggestion votes"
  on public.suggestion_votes for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "accounts can change their own suggestion votes"
  on public.suggestion_votes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "accounts can retract their own suggestion votes"
  on public.suggestion_votes for delete to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.suggestion_votes from anon, authenticated;
grant select on public.suggestion_votes to anon, authenticated;
grant insert, update, delete on public.suggestion_votes to authenticated;
