-- Vibe "Rätselfolge" für alle Rätselfolgen (Quelle: dreimetadaten.de, Liste "Raetselfolgen.txt").
-- Eindeutige Fälle und Grenzfälle bekommen den Vibe.
-- Hauptserie über die ID, Specials über den Titel, Kids über "Kids <Nummer>:" bzw. den Titel des Adventskalenders.
-- Mehrfach ausführbar: vorhandene Vibes bleiben, nichts wird doppelt.

do $$
declare
  col_type text;
begin
  select data_type into col_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'episodes' and column_name = 'vibes';

  create temporary table raetsel_ids on commit drop as
  select id from public.episodes
  where (type = 'episode' and id in (
          '1','5','9','17','89','91','95','103','109','116','118','119','125','138',
          '148','150','154','159','166','190','213','223',                      -- eindeutig
          '34','100','107','129','132','135','153','168','169','187','205','245')) -- Grenzfälle
     or (type = 'special' and title in (
          'und der Super-Papagei 2004',
          'High Strung: Unter Hochspannung',
          'und das Grab der Maya',                -- eindeutig
          'Master of Chess (Live & Unplugged)',
          'Böser die Glocken nie klingen'))       -- Grenzfälle
     or (type = 'kids' and (
          substring(title from '^Kids (\d+):')::int in (7, 13, 69, 91)
          or title ilike '%24 Tage Weihnachtsspuk%'));

  if col_type = 'ARRAY' then
    execute $q$
      update public.episodes e
      set vibes = array_append(coalesce(e.vibes, '{}'), 'Rätselfolge')
      where e.id in (select id from raetsel_ids)
        and not ('Rätselfolge' = any (coalesce(e.vibes, '{}')))
    $q$;
  else
    execute $q$
      update public.episodes e
      set vibes = coalesce(e.vibes, '[]'::jsonb) || '["Rätselfolge"]'::jsonb
      where e.id in (select id from raetsel_ids)
        and not (coalesce(e.vibes, '[]'::jsonb) ? 'Rätselfolge')
    $q$;
  end if;
end $$;

-- Kontrolle: erwartet 44 Folgen (34 Hauptserie, 5 Specials, 5 Kids), sofern alle im Katalog sind.
select type, count(*) as folgen
from public.episodes
where vibes::text like '%Rätselfolge%'
group by type
order by type;
