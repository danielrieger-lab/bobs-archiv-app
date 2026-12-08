-- Kommentare wieder für alle, Notizen privat
-- Setzt auf 20261208120000_friend_codes.sql auf (die muss vorher gelaufen sein).
--
--  - Kommentare: alle angemeldeten Accounts sehen alle Kommentare.
--  - Profile: Namen sind für alle sichtbar (für die Kommentare). Der Freundecode ist nur noch über
--    my_friend_code() für einen selbst lesbar, damit niemand fremde Codes abgreifen kann.
--  - Bewertungen: Die Tabelle gibt nur noch die eigenen Zeilen heraus. Freunde bekommen ihre Bewertungen über
--    friend_ratings(), und zwar ohne die Notizen zu den Kategorien (Spalte notes).
--  - Adventskalender-Tagesbewertungen: nur noch die eigenen (Freunde sehen die Gesamtbewertung über friend_ratings()).
--
-- Ausführen: Supabase-Dashboard -> SQL Editor -> diesen Inhalt einfügen -> Run. Eine Transaktion: ganz oder gar nicht.

begin;

do $$
begin
  if to_regclass('public.friendships') is null
     or not exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'profiles' and column_name = 'friend_code'
     ) then
    raise exception 'Abgebrochen, nichts geändert: Bitte zuerst 20261208120000_friend_codes.sql ausführen.';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Leseregeln neu setzen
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

create policy "Lesen: alle Kommentare" on public.comments
  for select to authenticated
  using (true);

create policy "Lesen: alle Profile (nur Name, siehe Spaltenrechte)" on public.profiles
  for select to authenticated
  using (true);

create policy "Lesen: nur eigene" on public.ratings
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Lesen: nur eigene" on public.advent_ratings
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Profile: aus der App nur id und display_name lesbar (der Freundecode nicht)
-- ---------------------------------------------------------------------------
revoke select on public.profiles from anon, authenticated;
grant select (id, display_name) on public.profiles to authenticated;

create or replace function public.my_friend_code()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select friend_code from public.profiles where id = (select auth.uid());
$$;

-- ---------------------------------------------------------------------------
-- 3. Bewertungen der Freunde zu einer Folge, ohne Notizen
--    Jede Zeile ist ein JSON-Objekt mit allen Spalten außer notes, plus profiles.display_name.
-- ---------------------------------------------------------------------------
create or replace function public.friend_ratings(p_episode_id text)
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  select (to_jsonb(r) - 'notes') || jsonb_build_object('profiles', jsonb_build_object('display_name', p.display_name))
  from public.ratings r
  join public.friendships f on f.friend_id = r.user_id and f.user_id = (select auth.uid())
  left join public.profiles p on p.id = r.user_id
  where r.episode_id::text = p_episode_id;
$$;

revoke all on function public.my_friend_code() from public, anon;
revoke all on function public.friend_ratings(text) from public, anon;
grant execute on function public.my_friend_code() to authenticated;
grant execute on function public.friend_ratings(text) to authenticated;

commit;
