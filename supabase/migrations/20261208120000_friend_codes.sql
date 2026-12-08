-- Freundecodes
-- Bewertungen, Adventskalender-Bewertungen, Kommentare und Profile sind danach nur noch für einen selbst
-- und für Freunde lesbar. Freund wird man, indem man den 6-stelligen Freundecode eines anderen Accounts eingibt
-- (die Freundschaft gilt dann für beide Seiten).
--
-- Ausführen: Supabase-Dashboard -> SQL Editor -> diesen Inhalt einfügen -> Run.
-- Alles läuft in einer Transaktion: Bricht ein Schritt ab, bleibt die Datenbank unverändert.

begin;

-- ---------------------------------------------------------------------------
-- 0. Vorabprüfung: nur weitermachen, wenn die Ausgangslage so ist wie erwartet.
-- ---------------------------------------------------------------------------
do $$
declare
  bad text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'id'
  ) then
    raise exception 'Abgebrochen, nichts geändert: Tabelle public.profiles mit Spalte id nicht gefunden.';
  end if;

  -- Regeln für "ALL" erlauben auch das Lesen. Die kann dieses Skript nicht sicher ersetzen, ohne das Schreiben
  -- zu verändern; dann lieber abbrechen und von Hand aufteilen.
  select string_agg(format('%s auf %s', policyname, tablename), ', ') into bad
  from pg_policies
  where schemaname = 'public'
    and tablename in ('ratings', 'advent_ratings', 'comments', 'profiles')
    and cmd = 'ALL';
  if bad is not null then
    raise exception 'Abgebrochen, nichts geändert. Diese Regeln gelten für alle Befehle (auch Lesen): %', bad;
  end if;

  select string_agg(c.relname, ', ') into bad
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in ('ratings', 'advent_ratings', 'comments', 'profiles')
    and not c.relrowsecurity;
  if bad is not null then
    raise exception 'Abgebrochen, nichts geändert. Zeilenschutz (RLS) ist hier ausgeschaltet: %', bad;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Freundecode je Profil (6 Zeichen, ohne leicht verwechselbare Zeichen wie 0/O und 1/I)
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists friend_code text;

create or replace function public.new_friend_code()
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 Zeichen
  bytes bytea;
  code text;
begin
  loop
    bytes := decode(md5(gen_random_uuid()::text), 'hex');
    code := '';
    for i in 0..5 loop
      code := code || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where friend_code = code);
  end loop;
  return code;
end $$;

-- Bestehende Profile: einzeln, damit jeder neue Code die vorher vergebenen schon sieht.
do $$
declare
  r record;
begin
  for r in select id from public.profiles where friend_code is null loop
    update public.profiles set friend_code = public.new_friend_code() where id = r.id;
  end loop;
end $$;

alter table public.profiles alter column friend_code set not null;
create unique index if not exists profiles_friend_code_key on public.profiles (friend_code);
alter table public.profiles drop constraint if exists profiles_friend_code_format;
alter table public.profiles add constraint profiles_friend_code_format check (friend_code ~ '^[A-HJ-NP-Z2-9]{6}$');

-- Neue Profile bekommen automatisch einen Code.
create or replace function public.set_friend_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.friend_code is null then
    new.friend_code := public.new_friend_code();
  end if;
  return new;
end $$;

drop trigger if exists profiles_set_friend_code on public.profiles;
create trigger profiles_set_friend_code
  before insert on public.profiles
  for each row execute function public.set_friend_code();

-- ---------------------------------------------------------------------------
-- 2. Freundschaften (je Freundschaft zwei Zeilen, eine pro Richtung)
-- ---------------------------------------------------------------------------
create table if not exists public.friendships (
  user_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
alter table public.friendships enable row level security;

drop policy if exists "Eigene Freundschaften lesen" on public.friendships;
create policy "Eigene Freundschaften lesen" on public.friendships
  for select to authenticated
  using (user_id = (select auth.uid()));
-- Schreiben nur über die Funktionen unten.

-- Fehlversuche beim Code-Eingeben, gegen das Durchprobieren von Codes. Kein direkter Zugriff aus der App.
create table if not exists public.friend_code_attempts (
  user_id uuid not null,
  attempted_at timestamptz not null default now()
);
create index if not exists friend_code_attempts_user_time on public.friend_code_attempts (user_id, attempted_at);
alter table public.friend_code_attempts enable row level security;

-- ---------------------------------------------------------------------------
-- 3. Funktionen für die App
-- ---------------------------------------------------------------------------
create or replace function public.is_friend(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships where user_id = (select auth.uid()) and friend_id = other
  );
$$;

-- Ergebnis: {"status": "ok" | "not_found" | "self" | "too_many" | "not_signed_in", "id", "display_name"}
-- Absichtlich ohne raise, damit der Fehlversuch gespeichert bleibt.
create or replace function public.add_friend(code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_target uuid;
begin
  if v_me is null then
    return jsonb_build_object('status', 'not_signed_in');
  end if;

  delete from public.friend_code_attempts where attempted_at < now() - interval '1 day';
  if (
    select count(*) from public.friend_code_attempts
    where user_id = v_me and attempted_at > now() - interval '1 hour'
  ) >= 10 then
    return jsonb_build_object('status', 'too_many');
  end if;

  select p.id into v_target from public.profiles p where p.friend_code = v_code;
  if v_target is null then
    insert into public.friend_code_attempts (user_id) values (v_me);
    return jsonb_build_object('status', 'not_found');
  end if;
  if v_target = v_me then
    return jsonb_build_object('status', 'self');
  end if;

  insert into public.friendships (user_id, friend_id)
  values (v_me, v_target), (v_target, v_me)
  on conflict do nothing;

  return jsonb_build_object(
    'status', 'ok',
    'id', v_target,
    'display_name', (select p.display_name from public.profiles p where p.id = v_target)
  );
end $$;

create or replace function public.remove_friend(friend uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.friendships
  where (user_id = (select auth.uid()) and friend_id = friend)
     or (user_id = friend and friend_id = (select auth.uid()));
$$;

create or replace function public.list_friends()
returns table (id uuid, display_name text, since timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.display_name::text, f.created_at
  from public.friendships f
  join public.profiles p on p.id = f.friend_id
  where f.user_id = (select auth.uid())
  order by lower(p.display_name::text), p.id;
$$;

-- Neuen eigenen Code erzeugen (z. B. wenn der alte an die falsche Person gegangen ist). Bestehende Freunde bleiben.
create or replace function public.regenerate_friend_code()
returns text
language sql
security definer
set search_path = public
as $$
  update public.profiles set friend_code = public.new_friend_code()
  where id = (select auth.uid())
  returning friend_code;
$$;

revoke all on function public.new_friend_code() from public, anon, authenticated;
revoke all on function public.set_friend_code() from public, anon, authenticated;
revoke all on function public.is_friend(uuid) from public, anon;
revoke all on function public.add_friend(text) from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
revoke all on function public.list_friends() from public, anon;
revoke all on function public.regenerate_friend_code() from public, anon;
grant execute on function public.is_friend(uuid) to authenticated;
grant execute on function public.add_friend(text) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.list_friends() to authenticated;
grant execute on function public.regenerate_friend_code() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Leseregeln: nur eigene Zeilen und die von Freunden
--    (bisherige Leseregeln dieser Tabellen werden ersetzt; Schreibregeln bleiben unverändert)
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('ratings', 'advent_ratings', 'comments', 'profiles')
      and cmd = 'SELECT'
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "Lesen: eigene und von Freunden" on public.ratings
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_friend(user_id));

create policy "Lesen: eigene und von Freunden" on public.advent_ratings
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_friend(user_id));

create policy "Lesen: eigene und von Freunden" on public.comments
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_friend(user_id));

create policy "Lesen: eigenes Profil und Freunde" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_friend(id));

commit;
