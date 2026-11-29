-- Leaderboards: how many entries each profile is credited on, counted in
-- the database so the site can ask for "the top 10" instead of fetching
-- every profile (the API hands back at most 1,000 rows at a time).
--
-- Read-only. security_invoker makes the view obey the same read rules as
-- the tables under it (profiles and credits are both public to read), so
-- this grants nobody anything new. Merged-away duplicates are left out.

create view public.profile_credit_counts
with (security_invoker = true) as
select
  p.id,
  p.display_name,
  p.slug,
  p.type,
  p.status,
  count(*)::int as entries
from public.profiles p
join public.submission_attributions a on a.profile_id = p.id
where p.merged_into is null
group by p.id;

grant select on public.profile_credit_counts to anon, authenticated;
