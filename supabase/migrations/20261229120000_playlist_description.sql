-- Playlists bekommen eine Beschreibung (höchstens 300 Zeichen), beim Erstellen oder später änderbar.
-- Wer die Playlist sehen darf, sieht auch die Beschreibung.
--
-- Setzt 20261228220000_shared_playlists.sql voraus. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

alter table public.playlists add column if not exists description text not null default ''
  check (char_length(description) <= 300);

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
    'description', l.description,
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

-- Die Fassungen ohne Beschreibung entfernen, sonst gäbe es jede Funktion doppelt. Ältere App-Versionen
-- rufen die neuen einfach ohne p_description auf.
drop function if exists public.create_playlist(text, text, text);
drop function if exists public.update_playlist(uuid, text, text);

create or replace function public.create_playlist(
  p_title text, p_cover text default null, p_episode_id text default null, p_description text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''), E' \t\r\n');
  v_description text := btrim(coalesce(p_description, ''), E' \t\r\n');
  v_cover text := nullif(p_cover, '');
  v_id uuid;
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if char_length(v_title) not between 1 and 60 then return jsonb_build_object('status', 'title'); end if;
  if char_length(v_description) > 300 then return jsonb_build_object('status', 'description'); end if;
  if char_length(v_cover) > 300000 or v_cover !~ '^[A-Za-z0-9+/]+=*$' then return jsonb_build_object('status', 'cover'); end if;
  if p_episode_id is not null and not exists (select 1 from public.episodes where id = p_episode_id) then
    return jsonb_build_object('status', 'no_episode');
  end if;
  if (select count(*) from public.playlists where owner_id = v_me) >= 200 then return jsonb_build_object('status', 'too_many'); end if;
  insert into public.playlists (owner_id, title, cover, description) values (v_me, v_title, v_cover, v_description) returning id into v_id;
  if p_episode_id is not null then
    insert into public.playlist_episodes (playlist_id, episode_id) values (v_id, p_episode_id);
  end if;
  return jsonb_build_object('status', 'ok', 'id', v_id);
end $$;

-- Titel, Coverbild und Beschreibung ändern. p_cover: null = Bild behalten, '' = Bild entfernen, sonst neues Bild.
-- p_description: null = Beschreibung behalten.
create or replace function public.update_playlist(
  p_id uuid, p_title text, p_cover text default null, p_description text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text := btrim(coalesce(p_title, ''), E' \t\r\n');
  v_description text := btrim(p_description, E' \t\r\n');
begin
  if char_length(v_title) not between 1 and 60 then return jsonb_build_object('status', 'title'); end if;
  if char_length(v_description) > 300 then return jsonb_build_object('status', 'description'); end if;
  if char_length(p_cover) > 300000 or (p_cover <> '' and p_cover !~ '^[A-Za-z0-9+/]+=*$') then
    return jsonb_build_object('status', 'cover');
  end if;
  update public.playlists
     set title = v_title, cover = case when p_cover is null then cover else nullif(p_cover, '') end,
         description = coalesce(v_description, description)
   where id = p_id and owner_id = auth.uid();
  if not found then return jsonb_build_object('status', 'gone'); end if;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

revoke all on function public.playlist_json(uuid) from public, anon, authenticated;
revoke all on function public.create_playlist(text, text, text, text) from public, anon;
revoke all on function public.update_playlist(uuid, text, text, text) from public, anon;
grant execute on function public.create_playlist(text, text, text, text) to authenticated;
grant execute on function public.update_playlist(uuid, text, text, text) to authenticated;

commit;

-- Die App soll die geänderten Funktionen sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet "beschreibung_funktionen = 2".
select count(*) as beschreibung_funktionen from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('create_playlist', 'update_playlist') and 'p_description' = any (proargnames);
