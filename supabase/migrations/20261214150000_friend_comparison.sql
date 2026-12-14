-- Vergleich mit einem Freund für die Rückseite der Visitenkarte (größte Übereinstimmung, größte Abweichung).
-- Liefert alle Folgen, die beide bewertet haben, mit den beiden Gesamtratings. Ohne Freundschaft kommt nichts zurück.
-- Gesamtrating: (Atmosphäre + Story + Charakterdynamik + Wiederhörenswert + Nostalgie) / 5; Zeilen ohne Punkte zählen nicht.
-- Setzt 20261208120000_friend_codes.sql voraus. Mehrfach ausführbar.

create or replace function public.friend_comparison(p_friend uuid)
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  with scored as (
    select
      r.user_id,
      r.episode_id::text as episode_id,
      coalesce(r.atmosphere, 0)::numeric as a,
      coalesce(r.story, 0)::numeric as s,
      coalesce(r.character_dynamics, 0)::numeric as c,
      coalesce(r.replay_value, 0)::numeric as v,
      coalesce(r.nostalgia, 0)::numeric as n
    from public.ratings r
    where r.user_id in ((select auth.uid()), p_friend)
      and public.is_friend(p_friend)
  ),
  overall as (
    select user_id, episode_id, (a + s + c + v + n) / 5 as rating
    from scored
    where a > 0 or s > 0 or c > 0 or v > 0 or n <> 0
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
  where m.user_id = (select auth.uid());
$$;

revoke all on function public.friend_comparison(uuid) from public, anon;
grant execute on function public.friend_comparison(uuid) to authenticated;

-- Die App soll die neue Funktion sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet eine Zeile mit "friend_comparison".
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname = 'friend_comparison';
