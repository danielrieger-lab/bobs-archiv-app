-- Playlists werden geteilt statt kopiert, und Titel und Coverbild lassen sich nachträglich ändern.
--
-- Eine verschickte Nachricht zeigt jetzt direkt auf die Playlist des Absenders. Der Empfänger sieht immer ihren
-- aktuellen Stand und kann sie in seine Übersicht aufnehmen (playlist_followers), aber nicht verändern.
-- Endet die Freundschaft oder löscht der Besitzer die Playlist, ist sie auch beim Freund weg.
--
-- Setzt 20261228180000_playlists.sql voraus. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

create table if not exists public.playlist_followers (
  playlist_id uuid not null references public.playlists (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (playlist_id, user_id)
);
create index if not exists playlist_followers_user on public.playlist_followers (user_id);
alter table public.playlist_followers enable row level security;
revoke all on public.playlist_followers from anon, authenticated;

-- Kopien gibt es nicht mehr. Falls schon welche verschickt wurden, werden daraus normale Playlists (nichts geht verloren).
drop function if exists public.save_playlist(uuid);
drop function if exists public.playlist_copy(uuid, uuid, boolean);
alter table public.playlists drop column if exists source_id;
alter table public.playlists drop column if exists is_snapshot;

-- ---------------------------------------------------------------------------
-- Hilfsfunktionen (nur intern)
-- ---------------------------------------------------------------------------
-- Darf ich diese Playlist sehen? Eigene immer, fremde nur, wenn ein Freund sie mir geschickt hat.
create or replace function public.playlist_visible(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.playlists l
    where l.id = p_id
      and (
        l.owner_id = (select auth.uid())
        or (
          public.is_friend(l.owner_id)
          and exists (select 1 from public.phone_messages m where m.playlist_id = l.id and m.recipient_id = (select auth.uid()))
        )
      )
  );
$$;

-- cover_key ändert sich mit dem Bild. Daran erkennt die App, ob sie es neu laden muss.
create or replace function public.playlist_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', l.id,
    'title', l.title,
    'cover_key', md5(l.cover),
    'mine', l.owner_id = (select auth.uid()),
    'owner_name', p.display_name,
    'episodes', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'cover_path', e.cover_path) order by pe.pos)
      from public.playlist_episodes pe
      join public.episodes e on e.id = pe.episode_id
      where pe.playlist_id = l.id
    ), '[]'::jsonb)
  )
  from public.playlists l
  join public.profiles p on p.id = l.owner_id
  where l.id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Funktionen für die App
-- ---------------------------------------------------------------------------
-- Eigene und aufgenommene Playlists, neueste zuerst.
create or replace function public.my_playlists()
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.playlist_json(id)
  from (
    select id, created_at from public.playlists where owner_id = (select auth.uid())
    union all
    select playlist_id, created_at from public.playlist_followers
    where user_id = (select auth.uid()) and public.playlist_visible(playlist_id)
  ) listed
  order by created_at desc, id;
$$;

-- Eine Playlist ansehen, die mir geschickt wurde. Sonst null.
create or replace function public.received_playlist(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when public.playlist_visible(p_id) then public.playlist_json(p_id) end;
$$;

-- Coverbilder sichtbarer Playlists: {"<cover_key>": "<Base64>"}.
create or replace function public.playlist_covers(p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(md5(cover), cover), '{}'::jsonb)
  from public.playlists
  where id = any (p_ids) and cover is not null and public.playlist_visible(id);
$$;

create or replace function public.create_playlist(p_title text, p_cover text default null, p_episode_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''), E' \t\r\n');
  v_cover text := nullif(p_cover, '');
  v_id uuid;
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if char_length(v_title) not between 1 and 60 then return jsonb_build_object('status', 'title'); end if;
  if char_length(v_cover) > 300000 or v_cover !~ '^[A-Za-z0-9+/]+=*$' then return jsonb_build_object('status', 'cover'); end if;
  if p_episode_id is not null and not exists (select 1 from public.episodes where id = p_episode_id) then
    return jsonb_build_object('status', 'no_episode');
  end if;
  if (select count(*) from public.playlists where owner_id = v_me) >= 200 then return jsonb_build_object('status', 'too_many'); end if;
  insert into public.playlists (owner_id, title, cover) values (v_me, v_title, v_cover) returning id into v_id;
  if p_episode_id is not null then
    insert into public.playlist_episodes (playlist_id, episode_id) values (v_id, p_episode_id);
  end if;
  return jsonb_build_object('status', 'ok', 'id', v_id);
end $$;

-- Titel und Coverbild ändern. p_cover: null = Bild behalten, '' = Bild entfernen, sonst neues Bild.
create or replace function public.update_playlist(p_id uuid, p_title text, p_cover text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''), E' \t\r\n');
begin
  if char_length(v_title) not between 1 and 60 then return jsonb_build_object('status', 'title'); end if;
  if char_length(p_cover) > 300000 or (p_cover <> '' and p_cover !~ '^[A-Za-z0-9+/]+=*$') then
    return jsonb_build_object('status', 'cover');
  end if;
  update public.playlists
     set title = v_title, cover = case when p_cover is null then cover else nullif(p_cover, '') end
   where id = p_id and owner_id = auth.uid();
  if not found then return jsonb_build_object('status', 'gone'); end if;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

create or replace function public.set_playlist_episode(p_id uuid, p_episode_id text, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.playlists where id = p_id and owner_id = auth.uid()) then
    return jsonb_build_object('status', 'gone');
  end if;
  if p_on then
    if not exists (select 1 from public.episodes where id = p_episode_id) then return jsonb_build_object('status', 'no_episode'); end if;
    insert into public.playlist_episodes (playlist_id, episode_id) values (p_id, p_episode_id) on conflict do nothing;
  else
    delete from public.playlist_episodes where playlist_id = p_id and episode_id = p_episode_id;
  end if;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

-- Löscht die Playlist für alle, auch die Nachrichten, mit denen sie verschickt wurde.
create or replace function public.delete_playlist(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.playlists where id = p_id and owner_id = (select auth.uid());
$$;

-- Playlist per Telefonlawine an einen Freund schicken. Die Nachricht trägt zusätzlich die erste Folge der Playlist,
-- damit auch ältere App-Versionen etwas Sinnvolles anzeigen. Leere Playlists lassen sich deshalb nicht verschicken.
create or replace function public.send_playlist(p_to uuid, p_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  v_first text;
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if p_to is null or not public.is_friend(p_to) then return jsonb_build_object('status', 'not_friend'); end if;
  if char_length(v_body) > 1000 then return jsonb_build_object('status', 'too_long'); end if;
  if not exists (select 1 from public.playlists where id = p_id and owner_id = v_me) then return jsonb_build_object('status', 'gone'); end if;
  select episode_id into v_first from public.playlist_episodes where playlist_id = p_id order by pos limit 1;
  if v_first is null then return jsonb_build_object('status', 'empty'); end if;
  insert into public.phone_messages (sender_id, recipient_id, episode_id, body, playlist_id)
  values (v_me, p_to, v_first, v_body, p_id);
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

-- Empfangene Playlist in die eigene Übersicht aufnehmen (p_on) oder wieder herausnehmen.
create or replace function public.follow_playlist(p_id uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if p_on then
    if not public.playlist_visible(p_id) or exists (select 1 from public.playlists where id = p_id and owner_id = v_me) then
      return jsonb_build_object('status', 'gone');
    end if;
    insert into public.playlist_followers (playlist_id, user_id) values (p_id, v_me) on conflict do nothing;
  else
    delete from public.playlist_followers where playlist_id = p_id and user_id = v_me;
  end if;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

-- playlist_saved heißt jetzt: in der eigenen Übersicht.
create or replace function public.my_phone_messages()
returns table (
  id uuid, sender_name text, body text, created_at timestamptz, read_at timestamptz,
  episode_id text, episode_title text, cover_path text, bingo_id uuid, bingo_status text,
  playlist_id uuid, playlist_title text, playlist_count bigint, playlist_saved boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, p.display_name::text, m.body, m.created_at, m.read_at,
         e.id::text, e.title::text, e.cover_path::text, g.id, g.status,
         l.id, l.title,
         (select count(*) from public.playlist_episodes pe where pe.playlist_id = l.id),
         exists (select 1 from public.playlist_followers f where f.playlist_id = l.id and f.user_id = m.recipient_id)
  from public.phone_messages m
  join public.profiles p on p.id = m.sender_id
  join public.episodes e on e.id = m.episode_id
  left join public.bingo_games g on g.id = m.bingo_id
  left join public.playlists l on l.id = m.playlist_id
  where m.recipient_id = (select auth.uid())
  order by m.created_at desc, m.id
  limit 100;
$$;

drop function if exists public.playlist_received(uuid);

revoke all on function public.playlist_visible(uuid) from public, anon, authenticated;
revoke all on function public.playlist_json(uuid) from public, anon, authenticated;
revoke all on function public.update_playlist(uuid, text, text) from public, anon;
revoke all on function public.follow_playlist(uuid, boolean) from public, anon;
grant execute on function public.update_playlist(uuid, text, text) to authenticated;
grant execute on function public.follow_playlist(uuid, boolean) to authenticated;

commit;

-- Die App soll die neuen Funktionen sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet "playlist_funktionen = 9".
select count(*) as playlist_funktionen from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('my_playlists', 'received_playlist', 'playlist_covers', 'create_playlist', 'update_playlist',
                  'set_playlist_episode', 'delete_playlist', 'send_playlist', 'follow_playlist');
