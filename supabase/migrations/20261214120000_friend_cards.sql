-- Visitenkarten der Freunde für den Reiter "Social".
-- Gibt nur die Karten von Accounts heraus, mit denen man befreundet ist: Name, Name auf der Karte, Rang, Profilbild,
-- Mitgliedsnummer und Erstellungsdatum des Kontos. Freundecode und E-Mail-Adresse bleiben geheim.
-- Setzt 20261209120000_profile_card.sql voraus. Mehrfach ausführbar.

create or replace function public.friend_cards()
returns setof jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'display_name', p.display_name,
    'card_name', p.card_name,
    'rank', p.rank,
    'avatar', p.avatar,
    'member_number', p.member_number,
    'created_at', u.created_at
  )
  from public.friendships f
  join public.profiles p on p.id = f.friend_id
  join auth.users u on u.id = p.id
  where f.user_id = (select auth.uid());
$$;

revoke all on function public.friend_cards() from public, anon;
grant execute on function public.friend_cards() to authenticated;

-- Die App soll die neue Funktion sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: erwartet eine Zeile mit "friend_cards".
select proname from pg_proc where pronamespace = 'public'::regnamespace and proname = 'friend_cards';
