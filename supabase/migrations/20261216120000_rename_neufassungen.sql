-- Die beiden Planetariums-Neufassungen heißen in der Datenquelle genauso wie die Originalfolgen 4 und 25.
-- Mit dem Zusatz "(Neufassung)" sind sie in der App zu unterscheiden.
-- Zuordnung über die dreimetadaten-ID. Der tägliche Folgen-Sync erkennt die Einträge daran wieder und lässt
-- vorhandene Titel stehen. IDs und damit Bewertungen bleiben unverändert. Mehrfach ausführbar.

update public.episodes set title = 'und die schwarze Katze (Neufassung)'
where type = 'special' and dmd_id = 269;

update public.episodes set title = 'und die singende Schlange (Neufassung)'
where type = 'special' and dmd_id = 434;

-- Kontrolle: erwartet zwei Zeilen, beide mit "(Neufassung)".
select id, title, release_date from public.episodes
where type = 'special' and dmd_id in (269, 434)
order by release_date;
