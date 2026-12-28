-- Neue Formel für die Gesamtbewertung: Nostalgie zählt nur noch 10 % und nur, wenn sie vergeben ist.
--
--   M = (Atmosphäre + Story + Charakterdynamik + Wiederhörenswert) / 4
--   mit Nostalgie:  0,9 * M + 0,1 * Nostalgie
--   ohne Nostalgie: M
--
-- Die Formel steht jetzt nur noch in overall_rating(); alle Auswertungen benutzen sie. In der App rechnet
-- src/lib/rating.ts genauso. Die vergebenen Sterne bleiben unverändert.
-- Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

-- Ohne Punkte null: solche Zeilen zählen nirgends mit.
create or replace function public.overall_rating(
  p_atmosphere numeric, p_story numeric, p_character_dynamics numeric, p_replay_value numeric, p_nostalgia numeric
)
returns numeric
language sql
immutable
set search_path = public
as $$
  select case
    when not (a > 0 or s > 0 or c > 0 or v > 0 or n <> 0) then null
    when n <> 0 then 0.9 * (a + s + c + v) / 4 + 0.1 * n
    else (a + s + c + v) / 4
  end
  from (
    select coalesce(p_atmosphere, 0) as a, coalesce(p_story, 0) as s, coalesce(p_character_dynamics, 0) as c,
           coalesce(p_replay_value, 0) as v, coalesce(p_nostalgia, 0) as n
  ) x;
$$;

-- Nur für die Funktionen unten, nicht direkt aus der App.
revoke all on function public.overall_rating(numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;

-- Durchschnitt aller Nutzer für eine Folge (ohne die eigene Bewertung, die rechnet die App dazu).
create or replace function public.episode_rating_summary(p_episode_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with overall as (
    select public.overall_rating(r.atmosphere::numeric, r.story::numeric, r.character_dynamics::numeric, r.replay_value::numeric, r.nostalgia::numeric) as rating
    from public.ratings r
    where r.episode_id::text = p_episode_id
      and r.user_id is distinct from (select auth.uid())
  )
  select jsonb_build_object('sum', coalesce(sum(rating), 0), 'count', count(rating))
  from overall;
$$;

-- Dasselbe für mehrere Folgen auf einmal.
create or replace function public.rating_summaries(p_episode_ids text[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with overall as (
    select r.episode_id::text as episode_id,
           public.overall_rating(r.atmosphere::numeric, r.story::numeric, r.character_dynamics::numeric, r.replay_value::numeric, r.nostalgia::numeric) as rating
    from public.ratings r
    where r.episode_id::text = any (p_episode_ids)
      and r.user_id is distinct from (select auth.uid())
  ),
  grouped as (
    select episode_id, sum(rating) as total, count(*) as cnt
    from overall
    where rating is not null
    group by episode_id
  )
  select coalesce(jsonb_object_agg(episode_id, jsonb_build_object('sum', total, 'count', cnt)), '{}'::jsonb)
  from grouped;
$$;

-- Vergleich mit einem Freund (Rückseite der Visitenkarte).
create or replace function public.friend_comparison(p_friend uuid)
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  with overall as (
    select r.user_id, r.episode_id::text as episode_id,
           public.overall_rating(r.atmosphere::numeric, r.story::numeric, r.character_dynamics::numeric, r.replay_value::numeric, r.nostalgia::numeric) as rating
    from public.ratings r
    where r.user_id in ((select auth.uid()), p_friend)
      and public.is_friend(p_friend)
  )
  select jsonb_build_object(
    'episode_id', e.id,
    'title', e.title,
    'cover_path', e.cover_path,
    'mine', m.rating,
    'theirs', t.rating
  )
  from overall m
  join overall t on t.episode_id = m.episode_id and t.user_id = p_friend
  join public.episodes e on e.id::text = m.episode_id
  where m.user_id = (select auth.uid())
    and m.rating is not null
    and t.rating is not null;
$$;

-- Folge des Monats. Nur "best" rechnet mit der Gesamtbewertung, der Rest ist unverändert.
create or replace function public.episode_of_month()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with period as (
    select (date_trunc('month', now() at time zone 'Europe/Berlin') - interval '1 month')::date as first_day,
           date_trunc('month', now() at time zone 'Europe/Berlin')::date as next_month
  ),
  overall as (
    select r.episode_id::text as episode_id,
           public.overall_rating(r.atmosphere::numeric, r.story::numeric, r.character_dynamics::numeric, r.replay_value::numeric, r.nostalgia::numeric) as rating
    from public.ratings r, period
    where nullif(r.rated_on::text, '')::date >= period.first_day
      and nullif(r.rated_on::text, '')::date < period.next_month
  ),
  best as (
    select e.id, e.title, e.cover_path, avg(o.rating) as average, count(*) as cnt
    from overall o
    join public.episodes e on e.id::text = o.episode_id
    where o.rating is not null
    group by e.id, e.title, e.cover_path
    order by average desc, cnt desc, e.title
    limit 1
  ),
  per_user as (
    select h.episode_id, h.user_id, count(*) as days
    from public.heard_days h, period
    where h.heard_on >= period.first_day and h.heard_on < period.next_month
    group by h.episode_id, h.user_id
  ),
  most as (
    select e.id, e.title, e.cover_path,
           sum(case when e.is_advent then 1 else p.days end) as plays, count(*) as listeners
    from per_user p
    join public.episodes e on e.id::text = p.episode_id
    group by e.id, e.title, e.cover_path
    order by plays desc, listeners desc, e.title
    limit 1
  )
  select jsonb_build_object(
    'month', (select first_day from period),
    'best', (select jsonb_build_object('episode_id', id, 'title', title, 'cover_path', cover_path, 'average', average, 'count', cnt) from best),
    'most', (select jsonb_build_object('episode_id', id, 'title', title, 'cover_path', cover_path, 'plays', plays) from most)
  );
$$;

revoke all on function public.episode_rating_summary(text) from public, anon;
revoke all on function public.rating_summaries(text[]) from public, anon;
revoke all on function public.friend_comparison(uuid) from public, anon;
revoke all on function public.episode_of_month() from public, anon;
grant execute on function public.episode_rating_summary(text) to authenticated;
grant execute on function public.rating_summaries(text[]) to authenticated;
grant execute on function public.friend_comparison(uuid) to authenticated;
grant execute on function public.episode_of_month() to authenticated;

-- Adventskalender mit einzelnen Tagen: In "ratings" steht der Mittelwert der Tage. Damit die Formel daraus genau den
-- Durchschnitt der Tages-Gesamtbewertungen ergibt, zählt ein Tag ohne Nostalgie dort neutral mit dem Durchschnitt
-- seiner anderen vier Kategorien (wie aggregateAdvent in src/lib/advent.ts). Hat kein Tag Nostalgie, bleibt sie 0.
with days as (
  select d.user_id, d.episode_id,
         coalesce(d.nostalgia, 0)::numeric as n,
         (coalesce(d.atmosphere, 0) + coalesce(d.story, 0) + coalesce(d.character_dynamics, 0) + coalesce(d.replay_value, 0))::numeric / 4 as m
  from public.advent_ratings d
  where public.overall_rating(d.atmosphere::numeric, d.story::numeric, d.character_dynamics::numeric, d.replay_value::numeric, d.nostalgia::numeric) is not null
),
means as (
  select user_id, episode_id,
         case when bool_or(n <> 0) then round(avg(case when n <> 0 then n else m end), 4) else 0 end as nostalgia
  from days
  group by user_id, episode_id
)
update public.ratings r
set nostalgia = means.nostalgia
from means
where r.user_id = means.user_id
  and r.episode_id::text = means.episode_id::text
  and r.description ~ '^Adventskalender: \d+ von 24 Tagen bewertet$'
  and r.nostalgia is distinct from means.nostalgia;

commit;

notify pgrst, 'reload schema';

-- Kontrolle: erwartet 4.0 (ohne Nostalgie), 4.1 (Nostalgie 5) und 3.2 (M = 3, Nostalgie 5).
select round(public.overall_rating(4, 4, 4, 4, 0), 2) as ohne_nostalgie,
       round(public.overall_rating(4, 4, 4, 4, 5), 2) as mit_nostalgie,
       round(public.overall_rating(3, 3, 3, 3, 5), 2) as klassiker;
