-- Vibe "Sportfolge" für alle Sportfolgen (Quelle: dreimetadaten.de, Liste "Sportfolgen.txt").
-- Hauptserie: ID = Folgennummer. Kids: Titel beginnt mit "Kids <Nummer>:".
-- Eindeutige Fälle und Grenzfälle bekommen den Vibe. Mehrfach ausführbar: vorhandene Vibes bleiben, nichts wird doppelt.

do $$
declare
  col_type text;
begin
  select data_type into col_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'episodes' and column_name = 'vibes';

  if col_type is null then
    alter table public.episodes add column vibes text[] not null default '{}';
    col_type := 'ARRAY';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'episodes' and column_name = 'characters'
  ) then
    alter table public.episodes add column characters text[] not null default '{}';
  end if;

  create temporary table sport_ids on commit drop as
  select id from public.episodes
  where (type = 'episode' and id in (
          '55','60','63','77','81','120','141','142','152','153','176','243', -- eindeutig
          '123','133','164','197'))                                          -- Grenzfälle
     or (type = 'kids' and substring(title from '^Kids (\d+):')::int in (
          26,42,47,59,75,81,83,84,87,99,103, -- eindeutig
          19,40,43,51,71,73));               -- Grenzfälle

  if col_type = 'ARRAY' then
    execute $q$
      update public.episodes e
      set vibes = array_append(coalesce(e.vibes, '{}'), 'Sportfolge')
      where e.id in (select id from sport_ids)
        and not ('Sportfolge' = any (coalesce(e.vibes, '{}')))
    $q$;
  else
    execute $q$
      update public.episodes e
      set vibes = coalesce(e.vibes, '[]'::jsonb) || '["Sportfolge"]'::jsonb
      where e.id in (select id from sport_ids)
        and not (coalesce(e.vibes, '[]'::jsonb) ? 'Sportfolge')
    $q$;
  end if;
end $$;

-- Kontrolle: sollte 16 Folgen der Hauptserie und 17 Kids-Folgen zeigen (sofern alle schon im Katalog sind).
select type, count(*) as folgen
from public.episodes
where vibes::text like '%Sportfolge%'
group by type;
