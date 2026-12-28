// Offline-Zwischenspeicher und Warteschlange für Bewertungen.
//
// Prinzip: Der Server (Supabase) bleibt die Wahrheit, das Handy hält nur eine Kopie.
//  - Lesen:   Bildschirme zeigen sofort die gespeicherte Kopie und aktualisieren sie im Hintergrund.
//  - Schreiben: Bewertungen, die ohne Internet gespeichert werden, landen in einer Warteschlange ("Outbox")
//    und werden automatisch hochgeladen, sobald wieder Verbindung besteht (letzte Änderung gewinnt).
//  - Kommentare brauchen weiterhin eine Verbindung zum Schreiben, gelesen werden sie aus dem Zwischenspeicher.

import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';

// Zeilen aus der Datenbank, ohne feste Typen (wie bisher in den Bildschirmen).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

export type OutboxItem = { episodeId: string; payload: Row; queuedAt: string };
// Gesamtratings aller anderen Accounts zu einer Folge (Freunde und Nicht-Freunde), ohne die eigene Bewertung.
export type RatingSummary = { sum: number; count: number };

const KEY_UID = 'cache:uid';
const KEY_EPISODES = 'cache:episodes';
const keyRatings = (uid: string) => `cache:ratings:${uid}`;
const keyOthers = (uid: string, episodeId: string) => `cache:others:${uid}:${episodeId}`;
const keyComments = (uid: string, episodeId: string) => `cache:comments:${uid}:${episodeId}`;
const keySummary = (uid: string, episodeId: string) => `cache:summary:${uid}:${episodeId}`;
const keyOutbox = (uid: string) => `outbox:${uid}`;

export const EPISODE_COLUMNS = 'id,type,title,release_year,cover_path,cast_list,duration_ms,author';
const COMMENT_COLUMNS = 'id, user_id, body, created_at, profiles(display_name)';

// ---------------------------------------------------------------------------
// Hilfsfunktionen
// ---------------------------------------------------------------------------
export function isNetworkError(message: string | null | undefined): boolean {
  return /network|fetch|timeout|timed out|offline|internet|connection|abort/i.test(message ?? '');
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

// Für reine Kopien: schlägt das Schreiben fehl, ist das nicht schlimm (die Daten kommen wieder vom Server).
async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Zwischenspeicher ist nur ein Zusatz */
  }
}

// Gleicher Inhalt? Damit Bildschirme bei unveränderten Daten nicht neu rechnen und zeichnen.
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every((v) => b.has(v));
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Row;
  const y = b as Row;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => k in y && sameData(x[k], y[k]));
}

// Für setState: behält den bisherigen Stand, wenn sich nichts geändert hat.
export const keepSame =
  <T,>(next: T) =>
  (current: T): T =>
    sameData(current, next) ? current : next;

// Benachrichtigungen, damit offene Bildschirme sich aus dem Zwischenspeicher aktualisieren.
const listeners = new Set<() => void>();
export function subscribeOffline(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function notify() {
  listeners.forEach((l) => l());
}

// Für Module, die den Zwischenspeicher selbst ändern (z. B. der Import): offene Bildschirme auffrischen.
export function notifyDataChanged(): void {
  notify();
}

// ---------------------------------------------------------------------------
// Angemeldeter Nutzer (auch ohne Internet verfügbar)
// ---------------------------------------------------------------------------
export async function readCachedUserId(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(KEY_UID);
  } catch {
    return null;
  }
}

export async function getCurrentUserId(): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (uid) {
      await writeJson(KEY_UID, uid);
      return uid;
    }
    // Ohne Internet kann das Login-Token nicht erneuert werden: dann den gemerkten Nutzer verwenden.
    if (error && isNetworkError(`${error.name} ${error.message}`)) return readCachedUserId();
    return null;
  } catch {
    return readCachedUserId();
  }
}

const signOutListeners = new Set<() => void>();
export function subscribeSignOut(listener: () => void): () => void {
  signOutListeners.add(listener);
  return () => {
    signOutListeners.delete(listener);
  };
}

export async function signOutLocal(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY_UID);
  } catch {
    /* egal */
  }
  try {
    // "local": funktioniert auch ohne Internet
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    /* egal */
  }
  signOutListeners.forEach((l) => l());
}

// ---------------------------------------------------------------------------
// Folgenkatalog
// ---------------------------------------------------------------------------
// Der Katalog ändert sich selten: Er bleibt im Arbeitsspeicher und wird nach dem Start der App nur alle paar Stunden
// neu geladen. Alle Bildschirme bekommen dieselbe Liste (nicht verändern!), dadurch zeichnen sie auch nicht unnötig neu.
export const CATALOG_MAX_AGE = 3 * 60 * 60 * 1000;
let catalog: Row[] | null = null;
let catalogLoadedAt = 0; // 0 = seit dem Start noch nicht vom Server geladen

export async function readEpisodesCache(): Promise<Row[] | null> {
  if (catalog) return catalog;
  const stored = await readJson<Row[]>(KEY_EPISODES);
  // Inzwischen kann der Server schon geantwortet haben, dann gilt dessen Stand.
  if (!catalog && stored?.length) catalog = stored;
  return catalog ?? stored;
}

// Beim nächsten fetchEpisodes() auf jeden Fall den Server fragen.
export function expireEpisodes(): void {
  catalogLoadedAt = 0;
}

export async function fetchEpisodes(): Promise<{ data: Row[] | null; error: string }> {
  if (catalog && catalogLoadedAt > 0 && Date.now() - catalogLoadedAt < CATALOG_MAX_AGE) return { data: catalog, error: '' };
  try {
    const { data, error } = await supabase
      .from('episodes')
      .select(EPISODE_COLUMNS)
      .order('release_date', { ascending: true, nullsFirst: false })
      .order('id');
    if (error) return { data: null, error: error.message };
    await writeJson(KEY_EPISODES, data);
    // Eine leere Antwort (z. B. ohne gültige Anmeldung) nicht als aktuellen Katalog merken.
    if (data.length > 0) {
      if (!sameData(catalog, data)) catalog = data as Row[];
      catalogLoadedAt = Date.now();
      return { data: catalog, error: '' };
    }
    return { data: data as Row[], error: '' };
  } catch (e) {
    return { data: null, error: String(e) };
  }
}

// ---------------------------------------------------------------------------
// Eigene Bewertungen
// ---------------------------------------------------------------------------
export async function readMyRatings(uid: string): Promise<Record<string, Row>> {
  return (await readJson<Record<string, Row>>(keyRatings(uid))) ?? {};
}

async function mergeIntoRatingsCache(uid: string, episodeId: string, payload: Row): Promise<void> {
  const map = await readMyRatings(uid);
  map[episodeId] = { user_id: uid, episode_id: episodeId, ...(map[episodeId] ?? {}), ...payload };
  await writeJson(keyRatings(uid), map);
}

export async function fetchMyRatings(uid: string): Promise<{ data: Record<string, Row> | null; error: string }> {
  try {
    const { data, error } = await supabase.from('ratings').select('*').eq('user_id', uid);
    if (error) return { data: null, error: error.message };
    const map: Record<string, Row> = {};
    for (const r of data ?? []) map[r.episode_id as string] = r;
    // Noch nicht übertragene Änderungen bleiben sichtbar.
    for (const item of await readOutbox(uid)) {
      map[item.episodeId] = { user_id: uid, episode_id: item.episodeId, ...(map[item.episodeId] ?? {}), ...item.payload };
    }
    await writeJson(keyRatings(uid), map);
    return { data: map, error: '' };
  } catch (e) {
    return { data: null, error: String(e) };
  }
}

export async function fetchMyRating(
  uid: string,
  episodeId: string,
): Promise<{ data: Row | null; error: string }> {
  try {
    // Liegt für diese Folge eine noch nicht übertragene Änderung vor, gilt die lokale Fassung.
    const pending = (await readOutbox(uid)).some((i) => i.episodeId === episodeId);
    if (pending) return { data: (await readMyRatings(uid))[episodeId] ?? null, error: '' };

    const { data, error } = await supabase
      .from('ratings')
      .select('*')
      .eq('user_id', uid)
      .eq('episode_id', episodeId)
      .maybeSingle();
    if (error) return { data: null, error: error.message };

    const map = await readMyRatings(uid);
    if (data) map[episodeId] = data;
    else delete map[episodeId];
    await writeJson(keyRatings(uid), map);
    return { data: data ?? null, error: '' };
  } catch (e) {
    return { data: null, error: String(e) };
  }
}

// ---------------------------------------------------------------------------
// Bewertungen der Freunde und Kommentare (nur lesen)
//  - Bewertungen anderer gibt es nur von Freunden und ohne die Notizen zu den Kategorien
//    (Datenbankfunktion friend_ratings, siehe supabase/migrations).
//  - Kommentare sieht jeder von jedem.
// ---------------------------------------------------------------------------
export function readOthers(uid: string, episodeId: string): Promise<Row[] | null> {
  return readJson<Row[]>(keyOthers(uid, episodeId));
}

export async function fetchOthers(uid: string, episodeId: string): Promise<{ data: Row[] | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('friend_ratings', { p_episode_id: episodeId });
    if (error) return { data: null, error: error.message };
    await writeJson(keyOthers(uid, episodeId), data);
    return { data: (data ?? []) as Row[], error: '' };
  } catch (e) {
    return { data: null, error: String(e) };
  }
}

// Durchschnitt aller Nutzer: Summe und Anzahl der Gesamtratings aller anderen Accounts (Datenbankfunktion
// episode_rating_summary). Die eigene Bewertung rechnet der Bildschirm selbst dazu.
export function readRatingSummary(uid: string, episodeId: string): Promise<RatingSummary | null> {
  return readJson<RatingSummary>(keySummary(uid, episodeId));
}

export async function fetchRatingSummary(
  uid: string,
  episodeId: string,
): Promise<{ data: RatingSummary | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('episode_rating_summary', { p_episode_id: episodeId });
    if (error) return { data: null, error: error.message };
    const raw = (data ?? {}) as { sum?: unknown; count?: unknown };
    const summary: RatingSummary = { sum: Number(raw.sum) || 0, count: Number(raw.count) || 0 };
    await writeJson(keySummary(uid, episodeId), summary);
    return { data: summary, error: '' };
  } catch (e) {
    return { data: null, error: String(e) };
  }
}

export function readComments(uid: string, episodeId: string): Promise<Row[] | null> {
  return readJson<Row[]>(keyComments(uid, episodeId));
}

export async function fetchComments(uid: string, episodeId: string): Promise<{ data: Row[] | null; error: string }> {
  try {
    const { data, error } = await supabase
      .from('comments')
      .select(COMMENT_COLUMNS)
      .eq('episode_id', episodeId)
      .order('created_at', { ascending: true });
    if (error) return { data: null, error: error.message };
    await writeJson(keyComments(uid, episodeId), data);
    return { data: (data ?? []) as Row[], error: '' };
  } catch (e) {
    return { data: null, error: String(e) };
  }
}

// ---------------------------------------------------------------------------
// Warteschlange für Bewertungen, die ohne Internet gespeichert wurden
// ---------------------------------------------------------------------------
export async function readOutbox(uid: string): Promise<OutboxItem[]> {
  return (await readJson<OutboxItem[]>(keyOutbox(uid))) ?? [];
}

export async function pendingEpisodeIds(uid: string): Promise<Set<string>> {
  return new Set((await readOutbox(uid)).map((i) => i.episodeId));
}

// Wirft einen Fehler, wenn die Warteschlange nicht gespeichert werden kann (dann darf die App nicht
// so tun, als wäre die Bewertung gesichert).
export async function queueRating(uid: string, episodeId: string, payload: Row): Promise<void> {
  const outbox = await readOutbox(uid);
  const existing = outbox.find((i) => i.episodeId === episodeId);
  if (existing) {
    // Spätere Änderungen überschreiben frühere; Zeitpunkt der Vergabe (rated_on/rated_time) bleibt erhalten.
    existing.payload = { ...existing.payload, ...payload };
  } else {
    outbox.push({ episodeId, payload, queuedAt: new Date().toISOString() });
  }
  await AsyncStorage.setItem(keyOutbox(uid), JSON.stringify(outbox));
  await mergeIntoRatingsCache(uid, episodeId, payload);
  notify();
}

// Nach einem erfolgreichen Speichern online: Kopie aktualisieren und eine ältere offene Änderung verwerfen,
// damit sie die neuere Fassung später nicht überschreibt.
export async function cacheSavedRating(uid: string, episodeId: string, payload: Row): Promise<void> {
  const outbox = await readOutbox(uid);
  if (outbox.some((i) => i.episodeId === episodeId)) {
    await writeJson(
      keyOutbox(uid),
      outbox.filter((i) => i.episodeId !== episodeId),
    );
  }
  await mergeIntoRatingsCache(uid, episodeId, payload);
  notify();
}

// Nach dem Löschen auf dem Server: Kopie und offene Änderungen dieser Folge vergessen.
export async function forgetRating(uid: string, episodeId: string): Promise<void> {
  await writeJson(
    keyOutbox(uid),
    (await readOutbox(uid)).filter((i) => i.episodeId !== episodeId),
  );
  const map = await readMyRatings(uid);
  delete map[episodeId];
  await writeJson(keyRatings(uid), map);
  notify();
}

let flushing: Promise<number> | null = null;

// Lädt alle wartenden Bewertungen hoch. Gibt die Zahl der übertragenen Einträge zurück.
export function flushOutbox(uid: string): Promise<number> {
  if (flushing) return flushing;
  flushing = (async () => {
    let flushed = 0;
    try {
      const items = await readOutbox(uid);
      for (const item of items) {
        const { error } = await supabase.from('ratings').upsert(item.payload, { onConflict: 'user_id,episode_id' });
        if (error) {
          if (isNetworkError(error.message)) break; // noch offline: später erneut versuchen
          continue; // anderer Fehler: Eintrag bleibt liegen, die übrigen werden trotzdem gesendet
        }
        // Nur entfernen, wenn der Eintrag zwischenzeitlich nicht erneut geändert wurde.
        const current = await readOutbox(uid);
        const sent = JSON.stringify(item.payload);
        const rest = current.filter((i) => !(i.episodeId === item.episodeId && JSON.stringify(i.payload) === sent));
        await writeJson(keyOutbox(uid), rest);
        flushed++;
      }
    } catch {
      /* offline oder Speicherfehler: beim nächsten Mal erneut */
    } finally {
      flushing = null;
    }
    if (flushed > 0) notify();
    return flushed;
  })();
  return flushing;
}

// Startet die automatische Übertragung: beim Start, wenn die Verbindung zurückkehrt und wenn die App
// wieder in den Vordergrund kommt. Gibt eine Funktion zum Beenden zurück.
export function startSync(uid: string): () => void {
  const run = () => {
    void flushOutbox(uid);
  };
  run();
  const unsubscribeNet = NetInfo.addEventListener((state) => {
    if (state.isConnected && state.isInternetReachable !== false) run();
  });
  const appStateSub = AppState.addEventListener('change', (s) => {
    if (s === 'active') run();
  });
  return () => {
    unsubscribeNet();
    appStateSub.remove();
  };
}
