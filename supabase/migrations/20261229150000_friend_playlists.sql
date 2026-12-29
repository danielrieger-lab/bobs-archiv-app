-- Playlists der Freunde durchsuchen und speichern.
--
-- Neu: Freunde sehen ALLE Playlists voneinander, nicht nur die per Telefonlawine verschickten. Ändern kann sie weiterhin
-- nur der Besitzer. Endet die Freundschaft, sind sie nicht mehr sichtbar. Gespeichert wird mit follow_playlist().
--
-- Setzt 20261229120000_playlist_description.sql voraus. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

-- Darf ich diese Playlist sehen? Eigene immer, fremde nur von Freunden.
create or replace function public.playlist_visible(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.playlists l
    where l.id = p_id and (l.owner_id = (select auth.uid()) or public.is_friend(l.owner_id))
  );
$$;

-- Playlists meiner Freunde, die ich noch nicht gespeichert habe. Gesucht wird in Titel, Beschreibung, Name des Freundes
-- und Folgentiteln, Treffer im Titel zuerst. Ohne Suchbegriff die neuesten. Leere Playlists fehlen.
create or replace function public.search_friend_playlists(p_query text default '')
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.playlist_json(id)
  from (
    select l.id, l.created_at, position(q.term in lower(l.title)) > 0 as in_title
    from (select lower(btrim(coalesce(p_query, ''), E' \t\r\n')) as term) q
    cross join public.playlists l
    join public.profiles p on p.id = l.owner_id
    where l.owner_id <> (select auth.uid())
      and public.is_friend(l.owner_id)
      and exists (select 1 from public.playlist_episodes pe where pe.playlist_id = l.id)
      and not exists (select 1 from public.playlist_followers f where f.playlist_id = l.id and f.user_id = (select auth.uid()))
      and (
        position(q.term in lower(l.title)) > 0
        or position(q.term in lower(l.description)) > 0
        or position(q.term in lower(coalesce(p.display_name, ''))) > 0
        or exists (
          select 1 from public.playlist_episodes pe join public.episodes e on e.id = pe.episode_id
          where pe.playlist_id = l.id and position(q.term in lower(e.title)) > 0
        )
      )
    order by in_title desc, l.created_at desc, l.id
    limit 30
  ) found
  order by in_title desc, created_at desc, id;
$$;

revoke all on function public.playlist_visible(uuid) from public, anon, authenticated;
revoke all on function public.search_friend_playlists(text) from public, anon;
grant execute on function public.search_friend_playlists(text) to authenticated;

commit;

-- Die App soll die neue Funktion sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet "suchfunktion = 1".
select count(*) as suchfunktion from pg_proc
where pronamespace = 'public'::regnamespace and proname = 'search_friend_playlists';
