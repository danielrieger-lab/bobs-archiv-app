-- Bewertung löschen: Jeder darf seine EIGENEN Bewertungen löschen (ganze Folgen und einzelne Adventskalender-Tage).
-- Fremde Bewertungen bleiben geschützt. Mehrfach ausführbar. Eine Transaktion: ganz oder gar nicht.

begin;

grant delete on public.ratings, public.advent_ratings to authenticated;

drop policy if exists "Löschen: nur eigene" on public.ratings;
create policy "Löschen: nur eigene" on public.ratings
  for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Löschen: nur eigene" on public.advent_ratings;
create policy "Löschen: nur eigene" on public.advent_ratings
  for delete to authenticated
  using (user_id = (select auth.uid()));

commit;

notify pgrst, 'reload schema';

-- Kontrolle: alle Löschregeln der beiden Tabellen. Es sollten nur Regeln mit user_id = auth.uid() erscheinen.
select tablename, policyname, cmd, roles, qual
from pg_policies
where schemaname = 'public' and tablename in ('ratings', 'advent_ratings') and cmd in ('DELETE', 'ALL')
order by tablename, policyname;
