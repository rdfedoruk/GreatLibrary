-- Bounties: which entries are still missing something, worked out in the
-- database so the Bounties page can ask for twenty at a time (and a count)
-- instead of downloading every entry and sorting them in the browser.
--
-- One row per entry, one yes/no column per bounty:
--   no_approved_tag      no approved topic tag (suggested ones don't count)
--   no_tag               no topic tag at all, suggested or approved
--   no_approved_version  the same, for version tags
--   no_version
--   no_credit            nobody credited (a suggested name counts)
-- Medium tags count for none of these.
--
-- Read-only. security_invoker makes the view obey the same read rules as
-- the tables under it, so it grants nobody anything new.

create view public.submission_bounties
with (security_invoker = true) as
select
  s.id,
  s.created_at,
  not exists (
    select 1 from public.submission_tags st
    join public.tags t on t.id = st.tag_id
    where st.submission_id = s.id and t.type = 'general' and t.status = 'approved'
  ) as no_approved_tag,
  not exists (
    select 1 from public.submission_tags st
    join public.tags t on t.id = st.tag_id
    where st.submission_id = s.id and t.type = 'general'
  ) as no_tag,
  not exists (
    select 1 from public.submission_tags st
    join public.tags t on t.id = st.tag_id
    where st.submission_id = s.id and t.type = 'version' and t.status = 'approved'
  ) as no_approved_version,
  not exists (
    select 1 from public.submission_tags st
    join public.tags t on t.id = st.tag_id
    where st.submission_id = s.id and t.type = 'version'
  ) as no_version,
  not exists (
    select 1 from public.submission_attributions a
    where a.submission_id = s.id
  ) as no_credit
from public.submissions s;

grant select on public.submission_bounties to anon, authenticated;
