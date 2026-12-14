-- Telefonlawine: Hinweise (Folge plus optionale Nachricht) an Freunde, dargestellt wie ein Anrufbeantworter.
-- Die Tabelle selbst ist für die App gesperrt. Gesendet, gelesen und abgehakt wird nur über die drei Funktionen:
--  - send_phone_message(): nur an Freunde
--  - my_phone_messages(): nur die Nachrichten, die man selbst bekommen hat
--  - read_phone_message(): nur eigene empfangene Nachrichten als gehört markieren
-- Setzt 20261208120000_friend_codes.sql voraus. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

create table if not exists public.phone_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  episode_id text not null references public.episodes (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);
create index if not exists phone_messages_recipient_time on public.phone_messages (recipient_id, created_at desc);

-- Keine Zugriffsregeln = kein direkter Zugriff aus der App.
alter table public.phone_messages enable row level security;
revoke all on public.phone_messages from anon, authenticated;

-- Ergebnis: 'ok' | 'not_signed_in' | 'not_friend' | 'no_episode' | 'too_long'
create or replace function public.send_phone_message(p_to uuid, p_episode_id text, p_body text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  if v_me is null then return 'not_signed_in'; end if;
  if p_to is null or not public.is_friend(p_to) then return 'not_friend'; end if;
  if not exists (select 1 from public.episodes where id = p_episode_id) then return 'no_episode'; end if;
  if char_length(v_body) > 1000 then return 'too_long'; end if;
  insert into public.phone_messages (sender_id, recipient_id, episode_id, body)
  values (v_me, p_to, p_episode_id, v_body);
  return 'ok';
end $$;

-- Die letzten 100 empfangenen Nachrichten, neueste zuerst.
create or replace function public.my_phone_messages()
returns table (
  id uuid, sender_name text, body text, created_at timestamptz, read_at timestamptz,
  episode_id text, episode_title text, cover_path text
)
language sql
stable
security definer
set search_path = public
as $$
  select m.id, p.display_name::text, m.body, m.created_at, m.read_at,
         e.id::text, e.title::text, e.cover_path::text
  from public.phone_messages m
  join public.profiles p on p.id = m.sender_id
  join public.episodes e on e.id = m.episode_id
  where m.recipient_id = (select auth.uid())
  order by m.created_at desc, m.id
  limit 100;
$$;

create or replace function public.read_phone_message(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.phone_messages set read_at = now()
  where id = p_id and recipient_id = (select auth.uid()) and read_at is null;
$$;

revoke all on function public.send_phone_message(uuid, text, text) from public, anon;
revoke all on function public.my_phone_messages() from public, anon;
revoke all on function public.read_phone_message(uuid) from public, anon;
grant execute on function public.send_phone_message(uuid, text, text) to authenticated;
grant execute on function public.my_phone_messages() to authenticated;
grant execute on function public.read_phone_message(uuid) to authenticated;

commit;

-- Die App soll die neuen Funktionen sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet drei Zeilen.
select proname from pg_proc
where pronamespace = 'public'::regnamespace
  and proname in ('send_phone_message', 'my_phone_messages', 'read_phone_message')
order by proname;
