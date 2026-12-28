// Speichert Änderungen an der eigenen Bewertung. Übertragen werden nur die geänderten Angaben, damit nichts
// überschrieben wird, was die Seite noch nicht geladen hat oder was auf einem anderen Gerät geändert wurde.

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { activeMode, aggregateAdvent, byDay, wholeRating, type DayRow } from '@/lib/advent';
import { nowHHMM, todayIso } from '@/lib/dates';
import {
  cacheSavedRating,
  fetchMyRating,
  flushOutbox,
  forgetRating,
  isNetworkError,
  pendingEpisodeIds,
  queueRating,
  readMyRatings,
  type Row,
} from '@/lib/offline';
import { supabase } from '@/lib/supabase';

// Geänderte Angaben mit den Spaltennamen der Datenbank. "notes" enthält nur die geänderten Notizen ('' = gelöscht).
export type Patch = Row;

export function mergePatch(older: Patch, newer: Patch): Patch {
  const out = { ...older, ...newer };
  if (older.notes && newer.notes) out.notes = { ...older.notes, ...newer.notes };
  return out;
}

const EMPTY: Row = {
  atmosphere: 0,
  story: 0,
  character_dynamics: 0,
  replay_value: 0,
  nostalgia: 0,
  scariness: 0,
  favorite_character: '',
  most_hated_character: '',
  description: '',
  is_classic: false,
  heard_in_bobcast: false,
  play_count: 0,
  first_heard_on: null,
  last_heard_on: null,
  notes: {},
};

const mergedNotes = (base: unknown, changed: Record<string, string>): Record<string, unknown> => ({
  ...Object.fromEntries(
    Object.entries({ ...(base && typeof base === 'object' ? base : {}), ...changed })
      .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v] as const)
      .filter(([, v]) => v !== ''),
  ),
});

// Zeile mit den Änderungen darin, für die Anzeige.
export function applyPatch(row: Row | null | undefined, patch: Patch): Row {
  const base = row ?? EMPTY;
  return { ...base, ...patch, notes: patch.notes ? mergedNotes(base.notes, patch.notes) : base.notes };
}

function toColumns(row: Row | null, patch: Patch): Row {
  const out = { ...patch };
  for (const key of ['favorite_character', 'most_hated_character', 'description']) {
    if (typeof out[key] === 'string') out[key] = out[key].trim();
  }
  if (out.notes) out.notes = mergedNotes(row?.notes, out.notes);
  return out;
}

// Steht überhaupt etwas drin? Antippen und gleich wieder Zurücknehmen soll keine leere Bewertung anlegen.
const hasContent = (columns: Row): boolean =>
  Object.values(columns).some((v) => (v && typeof v === 'object' ? Object.keys(v).length > 0 : Boolean(v)));

// Neue Bewertung: Datum = "zuerst gehört am", falls gesetzt, sonst heute. Wird sie gerade erst angelegt (fresh),
// zieht ein danach gesetztes "zuerst gehört am" das Datum noch mit.
const stamp = (columns: Row): Row => ({ rated_on: columns.first_heard_on || todayIso(), rated_time: nowHHMM() });
const restamp = (columns: Row, fresh: boolean): Row =>
  fresh && 'first_heard_on' in columns ? { rated_on: columns.first_heard_on || todayIso() } : {};

const fail = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};

// Normale Bewertung (auch Adventskalender als ganze Folge). Ohne Internet landet sie in der Warteschlange.
// Gibt die gespeicherte Zeile zurück und ob sie neu angelegt wurde.
export async function saveRating(uid: string, id: string, patch: Patch, fresh: boolean): Promise<{ row: Row | null; created: boolean }> {
  let row: Row | null = (await readMyRatings(uid))[id] ?? null;
  if (!row && (await NetInfo.fetch()).isConnected !== false) {
    const server = await fetchMyRating(uid, id);
    if (server.error && !isNetworkError(server.error)) throw new Error(server.error);
    row = server.data;
  }
  const whole = wholeRating(row);
  const columns = toColumns(whole, patch);
  if (!whole && !hasContent(columns)) return { row, created: false };

  // Vorhandene Zeile: nur die Änderungen. Sonst (oder wenn dort der Mittelwert der Tage steht) die ganze Bewertung.
  const partial = row !== null && activeMode(row) === 'whole';
  const keys = { user_id: uid, episode_id: id };
  const changes: Row = partial
    ? { ...columns, ...restamp(columns, fresh) }
    : { ...keys, ...EMPTY, ...(whole ?? stamp(columns)), ...columns, ...restamp(columns, fresh) };
  const full: Row = { ...(row ?? {}), ...keys, ...changes };
  const result = { row: full, created: !whole };

  // Liegt schon eine nicht übertragene Änderung vor, wird diese ergänzt, damit nichts verloren geht.
  if ((await pendingEpisodeIds(uid)).has(id)) {
    await queueRating(uid, id, changes);
    void flushOutbox(uid);
    return result;
  }
  try {
    let missing = !partial;
    if (partial) {
      const res = await supabase.from('ratings').update(changes).eq('user_id', uid).eq('episode_id', id).select('episode_id');
      fail(res.error);
      missing = (res.data ?? []).length === 0;
    }
    if (missing) fail((await supabase.from('ratings').upsert(full, { onConflict: 'user_id,episode_id' })).error);
  } catch (e) {
    if (!isNetworkError(String(e instanceof Error ? e.message : e))) throw e;
    await queueRating(uid, id, full);
    return result;
  }
  await cacheSavedRating(uid, id, full);
  return result;
}

export type DaysResult = { days: Record<number, DayRow>; row: Row | null };

// Holt alle Tagesbewertungen vom Server und macht ihren Mittelwert zur Bewertung, die zählt. Eine Bewertung als
// ganze Folge bleibt dabei erhalten (außer mit dropWhole). Ohne bewertete Tage ändert sich nichts (row = null).
export async function activateDays(uid: string, id: string, dropWhole = false): Promise<DaysResult> {
  const all = await supabase.from('advent_ratings').select('*').eq('user_id', uid).eq('episode_id', id);
  fail(all.error);
  const rows = (all.data ?? []) as DayRow[];
  const days = byDay(rows);
  AsyncStorage.setItem(`cache:advent:${uid}:${id}`, JSON.stringify(days)).catch(() => {});
  if (rows.length === 0) return { days, row: null };

  const current = await fetchMyRating(uid, id);
  if (current.error) throw new Error(current.error);
  const aggregate: Row = { user_id: uid, episode_id: id, ...aggregateAdvent(rows, dropWhole ? null : wholeRating(current.data)) };
  if (!current.data) {
    aggregate.rated_on = rows[0].rated_on ?? todayIso();
    aggregate.rated_time = rows[0].rated_time ?? nowHHMM();
  }
  fail((await supabase.from('ratings').upsert(aggregate, { onConflict: 'user_id,episode_id' })).error);
  await cacheSavedRating(uid, id, aggregate);
  return { days, row: { ...(current.data ?? {}), ...aggregate } };
}

// Bewertung eines Tages im Adventskalender, danach der Mittelwert der Folge. Braucht eine Internetverbindung.
export async function saveDay(
  uid: string,
  id: string,
  day: number,
  patch: Patch,
  fresh: boolean,
): Promise<{ result: DaysResult | null; created: boolean }> {
  const found = await supabase.from('advent_ratings').select('*').eq('user_id', uid).eq('episode_id', id).eq('day', day).maybeSingle();
  fail(found.error);
  const row = found.data as Row | null;
  const columns = toColumns(row, patch);
  if (!row && !hasContent(columns)) return { result: null, created: false };
  if (row) {
    const changes = { ...columns, ...restamp(columns, fresh) };
    fail((await supabase.from('advent_ratings').update(changes).eq('user_id', uid).eq('episode_id', id).eq('day', day)).error);
  } else {
    const full = { user_id: uid, episode_id: id, day, ...EMPTY, ...stamp(columns), ...columns };
    fail((await supabase.from('advent_ratings').upsert(full, { onConflict: 'user_id,episode_id,day' })).error);
  }
  return { result: await activateDays(uid, id), created: !row };
}

// Macht eine vorhandene Bewertung als ganze Folge wieder zu der, die zählt (offline später übertragen).
export async function activateWhole(uid: string, id: string, whole: DayRow): Promise<Row> {
  const payload: Row = { user_id: uid, episode_id: id, ...whole };
  try {
    fail((await supabase.from('ratings').upsert(payload, { onConflict: 'user_id,episode_id' })).error);
  } catch (e) {
    if (!isNetworkError(String(e instanceof Error ? e.message : e))) throw e;
    await queueRating(uid, id, payload);
    return payload;
  }
  await cacheSavedRating(uid, id, payload);
  return payload;
}

// Löscht die eigene Bewertung: die der ganzen Folge (day 0) oder die eines Tages im Adventskalender. Danach zählt,
// was noch da ist: die übrigen Tage oder die Bewertung als ganze Folge. Braucht eine Internetverbindung.
export async function deleteRating(uid: string, id: string, day: number, isAdvent: boolean): Promise<DaysResult> {
  await flushOutbox(uid);
  if ((await pendingEpisodeIds(uid)).has(id)) throw new Error('offline');
  const current = await fetchMyRating(uid, id);
  if (current.error) throw new Error(current.error);

  if (day > 0) {
    fail((await supabase.from('advent_ratings').delete().eq('user_id', uid).eq('episode_id', id).eq('day', day)).error);
  }
  if (isAdvent) {
    const left = await activateDays(uid, id, day === 0);
    if (day > 0 && left.days[day]) throw new Error(NOT_ALLOWED);
    if (left.row) return left;
    const whole = day > 0 ? wholeRating(current.data) : null;
    if (whole) return { days: {}, row: await activateWhole(uid, id, whole) };
  }

  fail((await supabase.from('ratings').delete().eq('user_id', uid).eq('episode_id', id)).error);
  // Ohne Berechtigung löscht die Datenbank nichts, meldet aber auch keinen Fehler: deshalb nachsehen.
  const after = await supabase.from('ratings').select('episode_id').eq('user_id', uid).eq('episode_id', id);
  fail(after.error);
  if ((after.data ?? []).length > 0) throw new Error(NOT_ALLOWED);
  await forgetRating(uid, id);
  return { days: {}, row: null };
}

const NOT_ALLOWED = 'Die Datenbank hat das Löschen nicht erlaubt.';
