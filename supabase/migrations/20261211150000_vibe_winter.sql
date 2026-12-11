-- Vibe "Winter" für alle Winterfolgen (Quelle: dreimetadaten.de, Liste "Winterfolgen.txt").
-- Hauptserie über die ID, Specials über den Titel, Kids über "Kids <Nummer>:" bzw. den Titel des Adventskalenders.
-- Mehrfach ausführbar: vorhandene Vibes bleiben, nichts wird doppelt.

do $$
declare
  col_type text;
begin
  select data_type into col_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'episodes' and column_name = 'vibes';

  create temporary table winter_ids on commit drop as
  select id from public.episodes
  where (type = 'episode' and id in ('64', '77', '142', '202'))
     or (type = 'special' and title in (
          'und der 5. Advent',
          'Stille Nacht, düstere Nacht',
          'O du finstere',
          'Eine schreckliche Bescherung',
          'Böser die Glocken nie klingen',
          'Gruselige Weihnacht überall',
          'O Geisterbaum'))
     or (type = 'kids' and (
          title ~ '^Kids 57:'
          or title ~* '^Adventskalender( \(2012\))?$'
          or title ilike any (array[
               '%Ein Rätsel in 24 Tagen%',
               '%24 Tage im Weihnachtsland%',
               '%24 Tage im Weihnachtszirkus%',
               '%24 Tage Chaos im Zoo%',
               '%24 Tage eingeschneit%',
               '%24 Tage Weihnachtsspuk%',
               '%24 Tage Elfen-Alarm%',
               '%24 Tage Weihnachtsparade%'])));

  if col_type = 'ARRAY' then
    execute $q$
      update public.episodes e
      set vibes = array_append(coalesce(e.vibes, '{}'), 'Winter')
      where e.id in (select id from winter_ids)
        and not ('Winter' = any (coalesce(e.vibes, '{}')))
    $q$;
  else
    execute $q$
      update public.episodes e
      set vibes = coalesce(e.vibes, '[]'::jsonb) || '["Winter"]'::jsonb
      where e.id in (select id from winter_ids)
        and not (coalesce(e.vibes, '[]'::jsonb) ? 'Winter')
    $q$;
  end if;
end $$;

-- Kontrolle: erwartet 21 Folgen (4 Hauptserie, 7 Specials, 10 Kids), sofern alle im Katalog sind.
select type, id, title
from public.episodes
where vibes::text like '%"Winter"%' or vibes::text like '%{Winter%' or vibes::text like '%,Winter%'
order by type, title;
