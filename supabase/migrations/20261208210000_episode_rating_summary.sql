-- Durchschnitt aller Nutzer je Folge
-- Bewertungen anderer sind nur für Freunde lesbar. Für den Durchschnitt zählen aber alle Gesamtratings einer Folge,
-- egal ob von Freunden oder nicht. Diese Funktion liefert dafür nur Summe und Anzahl, keine einzelnen Bewertungen.
--
-- Gesamtrating wie in der App: (Atmosphäre + Story + Charakterdynamik + Wiederhörenswert + Nostalgie) / 5.
-- Zeilen ohne Punkte in diesen Kategorien zählen nicht mit.
-- Die eigene Bewertung ist absichtlich NICHT enthalten: die App rechnet sie selbst dazu, damit auch eine gerade
-- geänderte oder noch nicht hochgeladene eigene Bewertung sofort richtig mitzählt.
--
-- Ausführen: Supabase-Dashboard -> SQL Editor -> diesen Inhalt einfügen -> Run.

begin;

create or replace function public.episode_rating_summary(p_episode_id text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with scored as (
    select
      coalesce(r.atmosphere, 0)::numeric as a,
      coalesce(r.story, 0)::numeric as s,
      coalesce(r.character_dynamics, 0)::numeric as c,
      coalesce(r.replay_value, 0)::numeric as v,
      coalesce(r.nostalgia, 0)::numeric as n
    from public.ratings r
    where r.episode_id::text = p_episode_id
      and r.user_id is distinct from (select auth.uid())
  )
  select jsonb_build_object(
    'sum', coalesce(sum((a + s + c + v + n) / 5), 0),
    'count', count(*)
  )
  from scored
  where a > 0 or s > 0 or c > 0 or v > 0 or n <> 0;
$$;

revoke all on function public.episode_rating_summary(text) from public, anon;
grant execute on function public.episode_rating_summary(text) to authenticated;

commit;
