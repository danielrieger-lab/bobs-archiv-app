-- Bingo zu einer Folge, allein oder gegen einen Freund.
--
-- Ablauf eines Spiels zu zweit (Spalte status):
--   invited  -> Einladung verschickt (liegt als Nachricht in der Telefonlawine)
--   declined -> abgelehnt
--   filling  -> angenommen, beide füllen ihr eigenes Feld aus
--   playing  -> beide haben "Jetzt spielen" gedrückt
--   finished -> winner_id hat zuerst vier in einer Reihe, Spalte oder Diagonale
-- Ein Bingo ohne Mitspieler (guest_id leer) ist sofort "playing" und bleibt es: Markierungen lassen sich immer ändern.
--
-- Die Tabellen sind für die App gesperrt, alles läuft über die Funktionen unten. Wer gewinnt, entscheidet der Server.
-- Die alte Tabelle bingo_cards (frühere Bingo-Seite) bleibt unberührt.
-- Setzt 20261214180000_phone_messages.sql voraus. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

create table if not exists public.bingo_games (
  id uuid primary key default gen_random_uuid(),
  episode_id text not null references public.episodes (id) on delete cascade,
  host_id uuid not null references public.profiles (id) on delete cascade,
  guest_id uuid references public.profiles (id) on delete cascade,
  status text not null check (status in ('invited', 'declined', 'filling', 'playing', 'finished')),
  winner_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  check (host_id <> guest_id)
);
create index if not exists bingo_games_host on public.bingo_games (host_id);
create index if not exists bingo_games_guest on public.bingo_games (guest_id);

-- Ein Feld je Spieler: 16 Texte, Zeile für Zeile. marks ist eine Bitmaske (Bit 0 = oben links, Bit 15 = unten rechts).
create table if not exists public.bingo_boards (
  game_id uuid not null references public.bingo_games (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  fields text[] not null check (cardinality(fields) = 16),
  marks integer not null default 0 check (marks between 0 and 65535),
  primary key (game_id, user_id)
);

alter table public.bingo_games enable row level security;
alter table public.bingo_boards enable row level security;
revoke all on public.bingo_games from anon, authenticated;
revoke all on public.bingo_boards from anon, authenticated;

-- Einladungen sind Nachrichten in der Telefonlawine. Wird das Bingo gelöscht, verschwindet auch die Einladung.
alter table public.phone_messages add column if not exists bingo_id uuid references public.bingo_games (id) on delete cascade;

-- ---------------------------------------------------------------------------
-- Hilfsfunktionen (nur intern)
-- ---------------------------------------------------------------------------
-- Vier in einer Zeile, Spalte oder Diagonale?
create or replace function public.bingo_has_line(p_marks integer)
returns boolean
language sql
immutable
as $$
  select exists (
    select 1
    from unnest(array[15, 240, 3840, 61440, 4369, 8738, 17476, 34952, 33825, 4680]) as line
    where p_marks & line = line
  );
$$;

-- Genau 16 ausgefüllte Felder mit je höchstens 60 Zeichen, sonst null.
create or replace function public.bingo_clean_fields(p_fields text[])
returns text[]
language sql
immutable
as $$
  select case
    when count(*) = 16 and bool_and(char_length(f) between 1 and 60) then array_agg(f order by pos)
  end
  from (select btrim(coalesce(raw, ''), E' \t\r\n') as f, pos from unnest(p_fields) with ordinality as t(raw, pos)) cleaned;
$$;

-- ---------------------------------------------------------------------------
-- Funktionen für die App. Ergebnis meist: {"status": "ok" | Grund, "id": ...}
-- ---------------------------------------------------------------------------
-- Alle eigenen Bingos, neueste zuerst. Das Feld des Mitspielers wird nicht verraten, nur ob es fertig ist.
create or replace function public.my_bingos()
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', g.id,
    'episode_id', e.id,
    'title', e.title,
    'cover_path', e.cover_path,
    'status', g.status,
    'is_host', g.host_id = me.id,
    'friend_name', p.display_name,
    'solo', g.guest_id is null,
    'won', case when g.winner_id is null then null else g.winner_id = me.id end,
    'fields', mine.fields,
    'marks', coalesce(mine.marks, 0),
    'friend_ready', theirs.user_id is not null,
    'created_at', g.created_at
  )
  from (select auth.uid() as id) me
  join public.bingo_games g on me.id in (g.host_id, g.guest_id)
  join public.episodes e on e.id = g.episode_id
  left join public.profiles p on p.id = case when g.host_id = me.id then g.guest_id else g.host_id end
  left join public.bingo_boards mine on mine.game_id = g.id and mine.user_id = me.id
  left join public.bingo_boards theirs on theirs.game_id = g.id and theirs.user_id <> me.id
  -- Offene und abgelehnte Einladungen sieht der Eingeladene nur in der Telefonlawine.
  where g.host_id = me.id or g.status not in ('invited', 'declined')
  order by g.created_at desc, g.id
  limit 100;
$$;

create or replace function public.create_bingo(p_episode_id text, p_fields text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_fields text[] := public.bingo_clean_fields(p_fields);
  v_id uuid;
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if v_fields is null then return jsonb_build_object('status', 'fields'); end if;
  if not exists (select 1 from public.episodes where id = p_episode_id) then return jsonb_build_object('status', 'no_episode'); end if;
  insert into public.bingo_games (episode_id, host_id, status) values (p_episode_id, v_me, 'playing') returning id into v_id;
  insert into public.bingo_boards (game_id, user_id, fields) values (v_id, v_me, v_fields);
  return jsonb_build_object('status', 'ok', 'id', v_id);
end $$;

create or replace function public.invite_bingo(p_friend uuid, p_episode_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if v_me is null then return jsonb_build_object('status', 'not_signed_in'); end if;
  if p_friend is null or not public.is_friend(p_friend) then return jsonb_build_object('status', 'not_friend'); end if;
  if not exists (select 1 from public.episodes where id = p_episode_id) then return jsonb_build_object('status', 'no_episode'); end if;
  insert into public.bingo_games (episode_id, host_id, guest_id, status)
  values (p_episode_id, v_me, p_friend, 'invited') returning id into v_id;
  insert into public.phone_messages (sender_id, recipient_id, episode_id, body, bingo_id)
  values (v_me, p_friend, p_episode_id, 'Ich lade dich zum Bingo ein!', v_id);
  return jsonb_build_object('status', 'ok', 'id', v_id);
end $$;

-- Einladung annehmen oder ablehnen (nur der Eingeladene, nur einmal).
create or replace function public.answer_bingo(p_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.bingo_games
     set status = case when p_accept then 'filling' else 'declined' end
   where id = p_id and guest_id = auth.uid() and status = 'invited';
  if not found then return jsonb_build_object('status', 'gone'); end if;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

-- "Jetzt spielen": eigenes Feld abgeben. Das Spiel beginnt, sobald beide Felder da sind.
create or replace function public.start_bingo(p_id uuid, p_fields text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_fields text[] := public.bingo_clean_fields(p_fields);
begin
  if v_fields is null then return jsonb_build_object('status', 'fields'); end if;
  -- Sperrt das Spiel, damit zwei gleichzeitige Abgaben sich gegenseitig sehen.
  perform 1 from public.bingo_games
    where id = p_id and v_me in (host_id, guest_id) and status = 'filling' for update;
  if not found then return jsonb_build_object('status', 'gone'); end if;
  insert into public.bingo_boards (game_id, user_id, fields) values (p_id, v_me, v_fields) on conflict do nothing;
  if (select count(*) from public.bingo_boards where game_id = p_id) = 2 then
    update public.bingo_games set status = 'playing' where id = p_id;
  end if;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

-- Ein Feld (0 bis 15) markieren oder die Markierung entfernen. Die erste volle Reihe gewinnt und beendet das Spiel.
create or replace function public.mark_bingo(p_id uuid, p_field integer, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_guest uuid;
  v_marks integer;
begin
  if p_field is null or p_field not between 0 and 15 then return jsonb_build_object('status', 'fields'); end if;
  select guest_id into v_guest from public.bingo_games
    where id = p_id and v_me in (host_id, guest_id) and status = 'playing' for update;
  if not found then return jsonb_build_object('status', 'gone'); end if;
  update public.bingo_boards
     set marks = case when p_on then marks | (1 << p_field) else marks & ~(1 << p_field) end
   where game_id = p_id and user_id = v_me
   returning marks into v_marks;
  if v_guest is not null and public.bingo_has_line(v_marks) then
    update public.bingo_games set status = 'finished', winner_id = v_me where id = p_id;
  end if;
  return jsonb_build_object('status', 'ok', 'id', p_id);
end $$;

-- Löscht das Bingo für alle Beteiligten.
create or replace function public.delete_bingo(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.bingo_games where id = p_id and (select auth.uid()) in (host_id, guest_id);
$$;

-- Nachrichten bringen jetzt mit, ob sie eine Bingo-Einladung sind und ob diese noch offen ist.
drop function if exists public.my_phone_messages();
create function public.my_phone_messages()
returns table (
  id uuid, sender_name text, body text, created_at timestamptz, read_at timestamptz,
  episode_id text, episode_title text, cover_path text, bingo_id uuid, bingo_status text
)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, p.display_name::text, m.body, m.created_at, m.read_at,
         e.id::text, e.title::text, e.cover_path::text, g.id, g.status
  from public.phone_messages m
  join public.profiles p on p.id = m.sender_id
  join public.episodes e on e.id = m.episode_id
  left join public.bingo_games g on g.id = m.bingo_id
  where m.recipient_id = (select auth.uid())
  order by m.created_at desc, m.id
  limit 100;
$$;

revoke all on function public.bingo_has_line(integer) from public, anon, authenticated;
revoke all on function public.bingo_clean_fields(text[]) from public, anon, authenticated;
revoke all on function public.my_bingos() from public, anon;
revoke all on function public.create_bingo(text, text[]) from public, anon;
revoke all on function public.invite_bingo(uuid, text) from public, anon;
revoke all on function public.answer_bingo(uuid, boolean) from public, anon;
revoke all on function public.start_bingo(uuid, text[]) from public, anon;
revoke all on function public.mark_bingo(uuid, integer, boolean) from public, anon;
revoke all on function public.delete_bingo(uuid) from public, anon;
revoke all on function public.my_phone_messages() from public, anon;
grant execute on function public.my_bingos() to authenticated;
grant execute on function public.create_bingo(text, text[]) to authenticated;
grant execute on function public.invite_bingo(uuid, text) to authenticated;
grant execute on function public.answer_bingo(uuid, boolean) to authenticated;
grant execute on function public.start_bingo(uuid, text[]) to authenticated;
grant execute on function public.mark_bingo(uuid, integer, boolean) to authenticated;
grant execute on function public.delete_bingo(uuid) to authenticated;
grant execute on function public.my_phone_messages() to authenticated;

commit;

-- Die App soll die neuen Funktionen sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet "bingo_funktionen = 7".
select count(*) as bingo_funktionen from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('my_bingos', 'create_bingo', 'invite_bingo', 'answer_bingo', 'start_bingo', 'mark_bingo', 'delete_bingo');
