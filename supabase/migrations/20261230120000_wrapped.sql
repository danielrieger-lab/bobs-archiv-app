-- Wrapped 2026: was die App nicht selbst berechnen kann. Alles andere rechnet src/lib/wrapped.ts.
--  - days:    eigene Hörtage in 2026 (für die längste Serie)
--  - later:   eigene Hörtage je Folge ab 2027; sie werden von den Wiedergaben abgezogen, solange das Wrapped im Januar läuft
--  - friends: Anzahl gehörter Folgen je Freund (nur die Zahl, keine einzelnen Folgen)
--
-- Zum Jahr 2026 zählen ALLE eingetragenen Folgen, auch ohne oder mit älterem Datum. Nur was erst ab 2027 dazukam, fehlt.
-- "Gehört" ist dieselbe Regel wie isHeard() in src/lib/stats.ts.
--
-- Setzt 20261214210000_episode_of_month.sql voraus. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

create or replace function public.wrapped_2026()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'days', coalesce((
      select jsonb_agg(distinct h.heard_on)
      from public.heard_days h
      where h.user_id = (select auth.uid()) and h.heard_on between date '2026-01-01' and date '2026-12-31'
    ), '[]'::jsonb),
    'later', coalesce((
      select jsonb_object_agg(x.episode_id, x.cnt)
      from (
        select h.episode_id, count(*) as cnt
        from public.heard_days h
        where h.user_id = (select auth.uid()) and h.heard_on > date '2026-12-31'
        group by h.episode_id
      ) x
    ), '{}'::jsonb),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'count', (
        select count(*)
        from public.ratings r
        join public.episodes e on e.id::text = r.episode_id::text
        where r.user_id = p.id
          and coalesce(nullif(r.first_heard_on::text, ''), nullif(r.rated_on::text, ''), '2026-01-01')::date <= date '2026-12-31'
          and (
            greatest(r.atmosphere, r.story, r.character_dynamics, r.replay_value, r.nostalgia, r.scariness, r.play_count, 0) > 0
            or nullif(r.first_heard_on::text, '') is not null
            or nullif(r.last_heard_on::text, '') is not null
            or btrim(concat(r.favorite_character, r.most_hated_character, r.description)) <> ''
            or exists (
              select 1
              from jsonb_each_text(case when jsonb_typeof(to_jsonb(r.notes)) = 'object' then to_jsonb(r.notes) else '{}'::jsonb end) n
              where btrim(n.value) <> ''
            )
          )
      )))
      from public.profiles p
      where p.id <> (select auth.uid()) and public.is_friend(p.id)
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.wrapped_2026() from public, anon;
grant execute on function public.wrapped_2026() to authenticated;

commit;

-- Die App soll die neue Funktion sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet "wrapped_funktion = 1".
select count(*) as wrapped_funktion from pg_proc
where pronamespace = 'public'::regnamespace and proname = 'wrapped_2026';
