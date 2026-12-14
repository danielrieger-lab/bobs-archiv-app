-- Folge des Monats (Social-Tab): die im vergangenen Kalendermonat am besten bewertete und die am häufigsten gehörte Folge,
-- jeweils über alle Nutzer. Die App bekommt nur das Ergebnis, keine einzelnen Bewertungen oder Hördaten.
--
-- Warum eine eigene Tabelle? In "ratings" stehen nur die Gesamtzahl der Wiedergaben und das erste und letzte Hördatum.
-- Wer eine Folge im Dezember noch einmal hört, überschreibt damit das Datum aus dem November. heard_days merkt sich
-- deshalb jeden Tag, an dem ein Nutzer eine Folge gehört hat (mehrmals am selben Tag zählt einmal).
-- Für die Zeit vor dieser Migration sind nur das erste und das letzte Hördatum bekannt.
--
-- Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

create table if not exists public.heard_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  episode_id text not null,
  heard_on date not null,
  primary key (user_id, episode_id, heard_on)
);
create index if not exists heard_days_heard_on on public.heard_days (heard_on);

-- Keine Zugriffsregeln = kein direkter Zugriff aus der App.
alter table public.heard_days enable row level security;
revoke all on public.heard_days from anon, authenticated;

-- Hält heard_days bei jeder Änderung einer Bewertung aktuell.
create or replace function public.track_heard_days()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_first date;
  v_old_last date;
  v_first date;
  v_last date;
begin
  if tg_op = 'DELETE' then
    delete from public.heard_days where user_id = old.user_id and episode_id = old.episode_id::text;
    return old;
  end if;

  v_first := nullif(new.first_heard_on::text, '')::date;
  v_last := nullif(new.last_heard_on::text, '')::date;

  if tg_op = 'UPDATE' then
    v_old_first := nullif(old.first_heard_on::text, '')::date;
    v_old_last := nullif(old.last_heard_on::text, '')::date;
    -- Neues Datum ohne zusätzliche Wiedergabe = Korrektur: das alte Datum gilt nicht mehr.
    if coalesce(new.play_count, 0) <= coalesce(old.play_count, 0) then
      delete from public.heard_days
      where user_id = new.user_id
        and episode_id = new.episode_id::text
        and (heard_on = v_old_first or heard_on = v_old_last)
        and heard_on is distinct from v_first
        and heard_on is distinct from v_last;
    end if;
  end if;

  insert into public.heard_days (user_id, episode_id, heard_on)
  select new.user_id, new.episode_id::text, d
  from (select v_first as d union select v_last) dates
  where d is not null
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists ratings_track_heard_days on public.ratings;
create trigger ratings_track_heard_days
  after insert or update or delete on public.ratings
  for each row execute function public.track_heard_days();

-- Bekannte Hördaten aus den vorhandenen Bewertungen übernehmen.
insert into public.heard_days (user_id, episode_id, heard_on)
select user_id, episode_id::text, nullif(first_heard_on::text, '')::date from public.ratings where nullif(first_heard_on::text, '') is not null
union
select user_id, episode_id::text, nullif(last_heard_on::text, '')::date from public.ratings where nullif(last_heard_on::text, '') is not null
on conflict do nothing;

-- Ergebnis: {"month": "2026-11-01", "best": {...} | null, "most": {...} | null}
--  - best: höchster Durchschnitt der Gesamtratings, die im Monat vergeben wurden; bei Gleichstand mehr Bewertungen.
--  - most: meiste Hörtage aller Nutzer zusammen; bei Gleichstand mehr Hörer. Ein Adventskalender zählt je Nutzer einmal,
--    sonst läge er mit seinen 24 Tagen immer vorn.
create or replace function public.episode_of_month()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with period as (
    select (date_trunc('month', now() at time zone 'Europe/Berlin') - interval '1 month')::date as first_day,
           date_trunc('month', now() at time zone 'Europe/Berlin')::date as next_month
  ),
  scored as (
    select
      r.episode_id::text as episode_id,
      coalesce(r.atmosphere, 0)::numeric as a,
      coalesce(r.story, 0)::numeric as s,
      coalesce(r.character_dynamics, 0)::numeric as c,
      coalesce(r.replay_value, 0)::numeric as v,
      coalesce(r.nostalgia, 0)::numeric as n
    from public.ratings r, period
    where nullif(r.rated_on::text, '')::date >= period.first_day
      and nullif(r.rated_on::text, '')::date < period.next_month
  ),
  best as (
    select e.id, e.title, e.cover_path, avg((a + s + c + v + n) / 5) as average, count(*) as cnt
    from scored
    join public.episodes e on e.id::text = scored.episode_id
    where a > 0 or s > 0 or c > 0 or v > 0 or n <> 0
    group by e.id, e.title, e.cover_path
    order by average desc, cnt desc, e.title
    limit 1
  ),
  per_user as (
    select h.episode_id, h.user_id, count(*) as days
    from public.heard_days h, period
    where h.heard_on >= period.first_day and h.heard_on < period.next_month
    group by h.episode_id, h.user_id
  ),
  most as (
    select e.id, e.title, e.cover_path,
           sum(case when e.is_advent then 1 else p.days end) as plays, count(*) as listeners
    from per_user p
    join public.episodes e on e.id::text = p.episode_id
    group by e.id, e.title, e.cover_path
    order by plays desc, listeners desc, e.title
    limit 1
  )
  select jsonb_build_object(
    'month', (select first_day from period),
    'best', (select jsonb_build_object('episode_id', id, 'title', title, 'cover_path', cover_path, 'average', average, 'count', cnt) from best),
    'most', (select jsonb_build_object('episode_id', id, 'title', title, 'cover_path', cover_path, 'plays', plays) from most)
  );
$$;

revoke all on function public.track_heard_days() from public, anon, authenticated;
revoke all on function public.episode_of_month() from public, anon;
grant execute on function public.episode_of_month() to authenticated;

commit;

-- Die App soll die neue Funktion sofort finden.
notify pgrst, 'reload schema';

-- Kontrolle: zeigt die Folge des Monats für den vergangenen Kalendermonat.
select jsonb_pretty(public.episode_of_month()) as folge_des_monats;
