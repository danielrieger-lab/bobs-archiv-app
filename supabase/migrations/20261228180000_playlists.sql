-- Playlists: Folgen sammeln und per Telefonlawine an Freunde verschicken.
--
-- Verschickt wird immer eine Momentaufnahme (is_snapshot), auf die die Nachricht zeigt. Übernimmt der Empfänger sie,
-- bekommt er eine eigene Kopie (source_id = Momentaufnahme). So ändert niemand die Playlist eines anderen, und eine
-- verschickte Playlist bleibt lesbar, auch wenn der Absender seine löscht.
--
-- Das Coverbild ist ein kleines JPEG (die App verkleinert es vorher) als Base64-Text direkt in der Tabelle.
-- Die Tabellen sind für die App gesperrt, alles läuft über die Funktionen unten.
-- Setzt 20261215120000_bingo_games.sql voraus. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  cover text check (char_length(cover) <= 300000),
  is_snapshot boolean not null default false,
  source_id uuid references public.playlists (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists playlists_owner on public.playlists (owner_id, created_at desc);
-- Jede verschickte Playlist lässt sich nur einmal übernehmen, auch bei doppeltem Tippen.
create unique index if not exists playlists_saved_once on public.playlists (owner_id, source_id) where source_id is not null;

create table if not exists public.playlist_episodes (
  playlist_id uuid not null references public.playlists (id) on delete cascade,
  episode_id text not null references public.episodes (id) on delete cascade,
  pos bigint generated always as identity,
  primary key (playlist_id, episode_id)
);

alter table public.playlists enable row level security;
alter table public.playlist_episodes enable row level security;
revoke all on public.playlists from anon, authenticated;
revoke all on public.playlist_episodes from anon, authenticated;

alter table public.phone_messages add column if not exists playlist_id uuid references public.playlists (id) on delete cascade;
create index if not exists phone_messages_playlist on public.phone_messages (playlist_id) where playlist_id is not null;

-- ---------------------------------------------------------------------------
-- Hilfsfunktionen (nur intern)
-- ---------------------------------------------------------------------------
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
    'has_cover', l.cover is not null,
    'from_name', sender.display_name,
    'episodes', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'cover_path', e.cover_path) order by pe.pos)
      from public.playlist_episodes pe
      join public.episodes e on e.id = pe.episode_id
      where pe.playlist_id = l.id
    ), '[]'::jsonb)
  )
  from public.playlists l
  left join public.playlists source on source.id = l.source_id
  left join public.profiles sender on sender.id = source.owner_id
  where l.id = p_id;
$$;

-- Wurde mir diese Playlist geschickt?
create or replace function public.playlist_received(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.phone_messages where playlist_id = p_id and recipient_id = (select auth.uid()));
$$;

-- Kopiert Titel, Cover und Folgen in eine neue Playlist.
create or replace function public.playlist_copy(p_id uuid, p_owner uuid, p_snapshot boolean)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.playlists (owner_id, title, cover, is_snapshot, source_id)
  select p_owner, title, cover, p_snapshot, case when p_snapshot then null else id end
  from public.playlists where id = p_id
  on conflict do nothing
  returning id into v_id;
  insert into public.playlist_episodes (playlist_id, episode_id)
  select v_id, episode_id from public.playlist_episodes where playlist_id = p_id and v_id is not null order by pos;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- Funktionen für die App. Ergebnis meist: {"status": "ok" | Grund, "id": ...}
-- ---------------------------------------------------------------------------
-- Eigene Playlists mit ihren Folgen, neueste zuerst. Die Coverbilder kommen getrennt (playlist_covers).
create or replace function public.my_playlists()
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.playlist_json(id)
  from public.playlists
  where owner_id = (select auth.uid()) and not is_snapshot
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
  select case when public.playlist_received(p_id) then public.playlist_json(p_id) end;
$$;

-- Coverbilder eigener und empfangener Playlists: {"<id>": "<Base64>"}.
create or replace function public.playlist_covers(p_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(id, cover), '{}'::jsonb)
  from public.playlists
  where id = any (p_ids)
    and cover is not null
    and (owner_id = (select auth.uid()) or public.playlist_received(id));
$$;

-- Neue Playlist, auf Wunsch gleich mit einer ersten Folge.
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
  if (select count(*) from public.playlists where owner_id = v_me and not is_snapshot) >= 200 then
    return jsonb_build_object('status', 'too_many');
  end if;
  insert into public.playlists (owner_id, title, cover) values (v_me, v_title, v_cover) returning id into v_id;
  if p_episode_id is not null then
    insert into public.playlist_episodes (playlist_id, episode_id) values (v_id, p_episode_id);
  end if;
  return jsonb_build_object('status', 'ok', 'id', v_id);
end $$;

-- Folge aufnehmen (p_on) oder entfernen. Mehrfaches Aufnehmen schadet nicht.
create or replace function public.set_playlist_episode(p_id uuid, p_episode_id text, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.playlists where id = p_id and owner_id = auth.uid() and not is_snapshot) then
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

create or replace function public.delete_playlist(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.playlists where id = p_id and owner_id = (select auth.uid()) and not is_snapshot;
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
  v_copy uuid;
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if p_to is null or not public.is_friend(p_to) then return jsonb_build_object('status', 'not_friend'); end if;
  if char_length(v_body) > 1000 then return jsonb_build_object('status', 'too_long'); end if;
  if not exists (select 1 from public.playlists where id = p_id and owner_id = v_me and not is_snapshot) then
    return jsonb_build_object('status', 'gone');
  end if;
  select episode_id into v_first from public.playlist_episodes where playlist_id = p_id order by pos limit 1;
  if v_first is null then return jsonb_build_object('status', 'empty'); end if;
  v_copy := public.playlist_copy(p_id, v_me, true);
  insert into public.phone_messages (sender_id, recipient_id, episode_id, body, playlist_id)
  values (v_me, p_to, v_first, v_body, v_copy);
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

-- Empfangene Playlist als eigene übernehmen.
create or replace function public.save_playlist(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if not public.playlist_received(p_id) then return jsonb_build_object('status', 'gone'); end if;
  if (select count(*) from public.playlists where owner_id = v_me and not is_snapshot) >= 200 then
    return jsonb_build_object('status', 'too_many');
  end if;
  perform public.playlist_copy(p_id, v_me, false);
  return jsonb_build_object('status', 'ok', 'id', (select id from public.playlists where owner_id = v_me and source_id = p_id));
end $$;

-- Nachrichten bringen jetzt auch mit, ob sie eine Playlist enthalten und ob ich sie schon übernommen habe.
drop function if exists public.my_phone_messages();
create function public.my_phone_messages()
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
         exists (select 1 from public.playlists mine where mine.owner_id = m.recipient_id and mine.source_id = l.id)
  from public.phone_messages m
  join public.profiles p on p.id = m.sender_id
  join public.episodes e on e.id = m.episode_id
  left join public.bingo_games g on g.id = m.bingo_id
  left join public.playlists l on l.id = m.playlist_id
  where m.recipient_id = (select auth.uid())
  order by m.created_at desc, m.id
  limit 100;
$$;

revoke all on function public.playlist_json(uuid) from public, anon, authenticated;
revoke all on function public.playlist_received(uuid) from public, anon, authenticated;
revoke all on function public.playlist_copy(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.my_playlists() from public, anon;
revoke all on function public.received_playlist(uuid) from public, anon;
revoke all on function public.playlist_covers(uuid[]) from public, anon;
revoke all on function public.create_playlist(text, text, text) from public, anon;
revoke all on function public.set_playlist_episode(uuid, text, boolean) from public, anon;
revoke all on function public.delete_playlist(uuid) from public, anon;
revoke all on function public.send_playlist(uuid, uuid, text) from public, anon;
revoke all on function public.save_playlist(uuid) from public, anon;
revoke all on function public.my_phone_messages() from public, anon;
grant execute on function public.my_playlists() to authenticated;
grant execute on function public.received_playlist(uuid) to authenticated;
grant execute on function public.playlist_covers(uuid[]) to authenticated;
grant execute on function public.create_playlist(text, text, text) to authenticated;
grant execute on function public.set_playlist_episode(uuid, text, boolean) to authenticated;
grant execute on function public.delete_playlist(uuid) to authenticated;
grant execute on function public.send_playlist(uuid, uuid, text) to authenticated;
grant execute on function public.save_playlist(uuid) to authenticated;
grant execute on function public.my_phone_messages() to authenticated;

commit;

-- Die App soll die neuen Funktionen sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet "playlist_funktionen = 8".
select count(*) as playlist_funktionen from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('my_playlists', 'received_playlist', 'playlist_covers', 'create_playlist',
                  'set_playlist_episode', 'delete_playlist', 'send_playlist', 'save_playlist');
