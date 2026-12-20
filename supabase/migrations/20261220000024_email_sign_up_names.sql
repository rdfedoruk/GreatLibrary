-- Email-link sign-ups stop showing their email (docs/plan.md, 2026-12-20).
--
-- Before: someone signing up by email link got a public profile named after
--         their email address, with the address in its web address too.
-- After:  they start as "Member" and the site asks them for a name. No
--         profile name can contain an email address, whoever types it.
--
-- PERMISSIONS: an account could change any column of its own profile. Now the
-- only thing it can change is its name, through rename_own_profile, so the
-- web address always follows the name.
--
-- Safe to apply before the code that uses it: the live site never updates a
-- profile directly, and an unnamed account simply shows as "Member".

-- The web address of an unnamed profile: "member-1a2b3c4d". Numbering them
-- member, member-2… would make two people signing up at the same moment
-- collide, and the second sign-up would fail.
create function public.unnamed_profile_slug()
returns text
language sql
volatile
set search_path = ''
as $$
  select public.generate_profile_slug('member ' || left(gen_random_uuid()::text, 8))
$$;

-- ---------------------------------------------------------------------------
-- Existing profiles named after an email. Old addresses are not forwarded.
-- ---------------------------------------------------------------------------
update public.profiles
set display_name = 'Member',
    slug = public.unnamed_profile_slug()
where display_name ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+';

alter table public.profiles
  add constraint display_name_not_an_email
  check (display_name !~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+');

-- ---------------------------------------------------------------------------
-- Signing up: the name Google gives, or "Member" if there isn't a usable one.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', ''));
begin
  if name !~ '[^[:space:]]' or name ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+' then
    name := 'Member';
  end if;
  insert into public.profiles (id, display_name, linked_user_id, slug, status)
  values (
    new.id,
    name,
    new.id,
    case when name = 'Member' then public.unnamed_profile_slug()
         else public.generate_profile_slug(name) end,
    'approved'
  );
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Changing your own name. Returns the new web address.
-- ---------------------------------------------------------------------------
create function public.rename_own_profile(p_display_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  name text := btrim(p_display_name);
  new_slug text;
begin
  update public.profiles p
  set display_name = name,
      -- Changing only capitals or punctuation keeps the address.
      slug = case
        when public.slugify(name) = public.slugify(p.display_name) then p.slug
        else public.generate_profile_slug(name)
      end
  where p.linked_user_id = auth.uid()
  returning p.slug into new_slug;
  if not found then
    raise exception 'Sign in to change your name';
  end if;
  return new_slug;
end;
$$;

revoke execute on function public.rename_own_profile(text) from public, anon;
grant execute on function public.rename_own_profile(text) to authenticated;
revoke execute on function public.unnamed_profile_slug() from public, anon, authenticated;

drop policy "users can update their own profile" on public.profiles;
revoke update on public.profiles from anon, authenticated;
