-- Visitenkarte auf der Profilseite: Name auf der Karte, Rang, Profilbild und eine feste Mitgliedsnummer.
-- Die Mitgliedsnummer wird einmal nach Kontoalter vergeben (ältestes Konto = 1) und danach nie mehr geändert.
-- Neue Konten bekommen die nächste freie Nummer.
-- Lesen und Ändern läuft nur über die Funktionen my_profile() und update_my_profile() und nur für das eigene Profil.

alter table public.profiles add column if not exists member_number integer;
alter table public.profiles add column if not exists card_name text;
alter table public.profiles add column if not exists rank text;
alter table public.profiles add column if not exists avatar text;

-- Bestehende Profile nach Kontoalter durchnummerieren (nur die, die noch keine Nummer haben).
with ordered as (
  select p.id,
         (select coalesce(max(member_number), 0) from public.profiles)
           + row_number() over (order by u.created_at, p.id) as n
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.member_number is null
)
update public.profiles p set member_number = o.n from ordered o where o.id = p.id;

create sequence if not exists public.profiles_member_number_seq;
select setval('public.profiles_member_number_seq', greatest(1, (select coalesce(max(member_number), 0) from public.profiles)),
              (select count(*) > 0 from public.profiles where member_number is not null));
alter table public.profiles alter column member_number set default nextval('public.profiles_member_number_seq');
alter sequence public.profiles_member_number_seq owned by public.profiles.member_number;
create unique index if not exists profiles_member_number_key on public.profiles (member_number);

alter table public.profiles drop constraint if exists profiles_card_name_length;
alter table public.profiles add constraint profiles_card_name_length check (card_name is null or char_length(card_name) <= 40);
alter table public.profiles drop constraint if exists profiles_rank_length;
alter table public.profiles add constraint profiles_rank_length check (rank is null or char_length(rank) <= 40);
alter table public.profiles drop constraint if exists profiles_avatar_format;
alter table public.profiles add constraint profiles_avatar_format check (avatar is null or avatar ~ '^[a-z0-9-]{1,40}$');

-- Eigenes Profil für die Visitenkarte, inklusive Erstellungsdatum des Kontos.
create or replace function public.my_profile()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'display_name', p.display_name,
    'card_name', p.card_name,
    'rank', p.rank,
    'avatar', p.avatar,
    'member_number', p.member_number,
    'created_at', u.created_at
  )
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = auth.uid();
$$;

-- Name auf der Karte, Rang und Profilbild ändern. Leere Werte setzen auf den Standard zurück.
create or replace function public.update_my_profile(p_card_name text, p_rank text, p_avatar text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Nicht angemeldet';
  end if;
  update public.profiles
     set card_name = nullif(btrim(p_card_name), ''),
         rank = nullif(btrim(p_rank), ''),
         avatar = nullif(btrim(p_avatar), '')
   where id = auth.uid();
  return public.my_profile();
end $$;

revoke all on function public.my_profile() from public, anon;
revoke all on function public.update_my_profile(text, text, text) from public, anon;
grant execute on function public.my_profile() to authenticated;
grant execute on function public.update_my_profile(text, text, text) to authenticated;
