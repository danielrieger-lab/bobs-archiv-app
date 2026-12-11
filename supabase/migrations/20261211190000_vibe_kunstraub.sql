-- Vibe "Kunstraub" für alle Kunstraubfolgen (Quelle: dreimetadaten.de, Liste "Kunstraubfolgen.txt").
-- Eindeutige Fälle, Grenzfälle und die weitere Folge mit Victor Hugenay bekommen den Vibe.
-- Hauptserie über die ID, Specials über den Titel, Kids über "Kids <Nummer>:".
-- Mehrfach ausführbar: vorhandene Vibes bleiben, nichts wird doppelt.

do $$
declare
  col_type text;
begin
  select data_type into col_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'episodes' and column_name = 'vibes';

  create temporary table kunstraub_ids on commit drop as
  select id from public.episodes
  where (type = 'episode' and id in (
          '1','3','9','12','22','37','58','86','103','125','127','151','161','212','215','237', -- eindeutig
          '75','115','130','160','172','205','211','217','239',                              -- Grenzfälle
          '73'))                                                                              -- mit Victor Hugenay
     or (type = 'special' and title in (
          'und der Super-Papagei 2004',
          'Das Grab der Inka-Mumie',              -- eindeutig
          'und der dreiäugige Totenkopf',
          'Gruselige Weihnacht überall',
          'und das Grab der Maya'))               -- Grenzfälle
     or (type = 'kids' and substring(title from '^Kids (\d+):')::int in (
          68, 79,        -- eindeutig
          25, 33, 58));  -- Grenzfälle

  if col_type = 'ARRAY' then
    execute $q$
      update public.episodes e
      set vibes = array_append(coalesce(e.vibes, '{}'), 'Kunstraub')
      where e.id in (select id from kunstraub_ids)
        and not ('Kunstraub' = any (coalesce(e.vibes, '{}')))
    $q$;
  else
    execute $q$
      update public.episodes e
      set vibes = coalesce(e.vibes, '[]'::jsonb) || '["Kunstraub"]'::jsonb
      where e.id in (select id from kunstraub_ids)
        and not (coalesce(e.vibes, '[]'::jsonb) ? 'Kunstraub')
    $q$;
  end if;
end $$;

-- Kontrolle: erwartet 36 Folgen (26 Hauptserie, 5 Specials, 5 Kids), sofern alle im Katalog sind.
select type, count(*) as folgen
from public.episodes
where vibes::text like '%Kunstraub%'
group by type
order by type;
