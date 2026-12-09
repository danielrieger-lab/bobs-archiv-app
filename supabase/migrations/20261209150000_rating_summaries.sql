-- Durchschnitt aller Hörenden für mehrere Folgen auf einmal (für "größte Abweichung" auf der Profilseite).
-- Wie episode_rating_summary: je Folge nur Summe und Anzahl der Gesamtratings ANDERER Nutzer, keine einzelnen Bewertungen.
-- Gesamtrating: (Atmosphäre + Story + Charakterdynamik + Wiederhörenswert + Nostalgie) / 5; Zeilen ohne Punkte zählen nicht.
-- Die eigene Bewertung rechnet die App selbst dazu.
--
-- Ausführen: Supabase-Dashboard -> SQL Editor -> diesen Inhalt einfügen -> Run.

begin;

create or replace function public.rating_summaries(p_episode_ids text[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with scored as (
    select
      r.episode_id::text as episode_id,
      coalesce(r.atmosphere, 0)::numeric as a,
      coalesce(r.story, 0)::numeric as s,
      coalesce(r.character_dynamics, 0)::numeric as c,
      coalesce(r.replay_value, 0)::numeric as v,
      coalesce(r.nostalgia, 0)::numeric as n
    from public.ratings r
    where r.episode_id::text = any (p_episode_ids)
      and r.user_id is distinct from (select auth.uid())
  ),
  grouped as (
    select episode_id, sum((a + s + c + v + n) / 5) as total, count(*) as cnt
    from scored
    where a > 0 or s > 0 or c > 0 or v > 0 or n <> 0
    group by episode_id
  )
  select coalesce(jsonb_object_agg(episode_id, jsonb_build_object('sum', total, 'count', cnt)), '{}'::jsonb)
  from grouped;
$$;

revoke all on function public.rating_summaries(text[]) from public, anon;
grant execute on function public.rating_summaries(text[]) to authenticated;

commit;
