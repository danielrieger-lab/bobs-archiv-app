import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from '@/components/Themed';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { RatingStars, IconToggle } from '@/components/RatingIcons';
import { CharacterCard } from '@/components/CharacterCarousel';
import { DropdownScrollView, type CharacterOption } from '@/components/CharacterInput';
import {
  activeMode,
  ADVENT_DAYS,
  aggregateAdvent,
  byDay,
  meanOverall,
  rowScores,
  wholeRating,
  type AdventMode,
  type DayRow,
} from '@/lib/advent';
import { coverUrl } from '@/lib/covers';
import {
  cacheSavedRating,
  fetchComments,
  fetchEpisodes,
  fetchMyRating,
  fetchOthers,
  fetchRatingSummary,
  flushOutbox,
  getCurrentUserId,
  isNetworkError,
  pendingEpisodeIds,
  queueRating,
  readComments,
  readEpisodesCache,
  readMyRatings,
  readOthers,
  readRatingSummary,
  subscribeOffline,
  type RatingSummary,
  type Row,
} from '@/lib/offline';
import { supabase } from '@/lib/supabase';

// Skala 0-5 (0 = noch nicht bewertet). Die Skalen für Nostalgie und Gruselfaktor
// aus der PWA sind noch nicht geklärt, hier vorerst ebenfalls 0-5.
const SCORES = [
  { key: 'atmosphere', label: 'Atmosphäre', noteKey: 'atmosphaere' },
  { key: 'story', label: 'Story', noteKey: 'story' },
  { key: 'character_dynamics', label: 'Charakterdynamik', noteKey: 'charakterdynamik' },
  { key: 'replay_value', label: 'Wiederhörenswert', noteKey: 'wiederhoerenswert' },
  { key: 'nostalgia', label: 'Nostalgie', noteKey: 'nostalgie' },
  { key: 'scariness', label: 'Gruselfaktor', noteKey: 'gruselfaktor' },
] as const;

type ScoreKey = (typeof SCORES)[number]['key'];
type Scores = Record<ScoreKey, number>;

const EMPTY_SCORES: Scores = {
  atmosphere: 0,
  story: 0,
  character_dynamics: 0,
  replay_value: 0,
  nostalgia: 0,
  scariness: 0,
};

const pad = (n: number) => String(n).padStart(2, '0');

// Datum als "JJJJ-MM-TT" in LOKALER Zeit (toISOString würde in UTC umrechnen und den Tag verschieben).
function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function todayIso(): string {
  return toIsoDate(new Date());
}
function nowHHMM(): string {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function formatIsoDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
// Die Datenbank liefert Zeiten als "14:05:00", angezeigt wird "14:05".
// Abstand im Charakter-Raster (drei Spalten)
const CAST_GAP = 12;

const shortTime = (t: string) => t.slice(0, 5);

// Aus der Sprecherliste der Folge (episodes.cast_list) die Charakternamen für die Vorschläge bilden.
// Rollen heißen z. B. "Justus Jonas, Erster Detektiv": als Name zählt der Teil vor dem Komma.
// Die reine Rolle "Erzähler" ist kein Charakter und wird weggelassen.
function castOptions(raw: unknown): CharacterOption[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CharacterOption[] = [];
  for (const entry of raw) {
    const e = entry as { rolle?: unknown; sprecher?: unknown } | null;
    if (!e || typeof e.rolle !== 'string') continue;
    const name = e.rolle.split(',')[0].trim();
    const key = name.toLowerCase();
    if (!name || key === 'erzähler' || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, speaker: typeof e.sprecher === 'string' ? e.sprecher : '' });
  }
  return out;
}

// Komplette Sprecherliste (Rolle, Sprecher, ggf. Pseudonym) für den Reiter "Charaktere".
function fullCast(raw: unknown): Array<{ role: string; speaker: string; pseudonym: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ role: string; speaker: string; pseudonym: string }> = [];
  for (const entry of raw) {
    const e = entry as { rolle?: unknown; sprecher?: unknown; pseudonym?: unknown } | null;
    const role = typeof e?.rolle === 'string' ? e.rolle.trim() : '';
    const speaker = typeof e?.sprecher === 'string' ? e.sprecher.trim() : '';
    if (!role && !speaker) continue;
    out.push({ role, speaker, pseudonym: typeof e?.pseudonym === 'string' ? e.pseudonym.trim() : '' });
  }
  return out;
}

function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} Std. ${pad(m)} Min.` : `${m} Min.`;
}

type OtherRating = {
  userId: string;
  name: string;
  scores: Scores;
  favorite: string;
  mostHated: string;
  description: string;
  isClassic: boolean;
  bobcast: boolean;
  playCount: number;
  firstHeard: string;
  lastHeard: string;
  ratedOn: string;
  ratedTime: string;
};

type Comment = {
  id: string;
  userId: string;
  name: string;
  body: string;
  createdAt: string;
};

// Das verknüpfte Profil kann je nach Antwort ein Objekt oder eine Liste sein.
function nameOf(profile: unknown): string {
  const p = (Array.isArray(profile) ? profile[0] : profile) as { display_name?: string } | null | undefined;
  return p?.display_name || 'Unbekannt';
}

function friendly(message: string): string {
  return isNetworkError(message)
    ? 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.'
    : message;
}

// Notizen je Kategorie als einfache Liste "Schlüssel -> Text" (nur Texte, ungültige Werte werden ignoriert).
function notesFrom(raw: unknown): Record<string, string> {
  if (typeof raw !== 'object' || raw === null) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'string' && value.trim() !== '') out[key] = value;
  }
  return out;
}

function mapOtherRating(r: Row): OtherRating {
  return {
    userId: r.user_id as string,
    name: nameOf(r.profiles),
    scores: {
      atmosphere: Number(r.atmosphere),
      story: Number(r.story),
      character_dynamics: Number(r.character_dynamics),
      replay_value: Number(r.replay_value),
      nostalgia: Number(r.nostalgia),
      scariness: Number(r.scariness),
    },
    favorite: (r.favorite_character as string) ?? '',
    mostHated: (r.most_hated_character as string) ?? '',
    description: (r.description as string) ?? '',
    isClassic: r.is_classic === true,
    bobcast: r.heard_in_bobcast === true,
    playCount: Number(r.play_count) || 0,
    firstHeard: (r.first_heard_on as string) ?? '',
    lastHeard: (r.last_heard_on as string) ?? '',
    ratedOn: (r.rated_on as string) ?? '',
    ratedTime: r.rated_time ? shortTime(r.rated_time as string) : '',
  };
}

// Gesamtrating wie in der Statistik: Atmosphäre + Story + Charakterdynamik + Wiederhörenswert + Nostalgie, geteilt durch 5.
// Ohne Punkte in diesen Kategorien gibt es (noch) kein Gesamtrating.
function overall(s: Scores): number | null {
  const sum = s.atmosphere + s.story + s.character_dynamics + s.replay_value + s.nostalgia;
  const rated = s.atmosphere > 0 || s.story > 0 || s.character_dynamics > 0 || s.replay_value > 0 || s.nostalgia !== 0;
  return rated ? sum / 5 : null;
}
const formatRating = (v: number | null) => (v === null ? '–' : `${v.toFixed(1)}/5`);

function mapComment(c: Row): Comment {
  return {
    id: c.id as string,
    userId: c.user_id as string,
    name: nameOf(c.profiles),
    body: c.body as string,
    createdAt: c.created_at as string,
  };
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Datumsauswahl mit "Datum festlegen" und "Datum entfernen" (für "zuerst" und "zuletzt gehört am").
function DateField({ label, value, onChange }: { label: string; value: string; onChange: (iso: string) => void }) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      {value ? (
        <View style={styles.dateRow}>
          <DateTimePicker
            value={fromIsoDate(value)}
            mode="date"
            display="compact"
            themeVariant="dark"
            maximumDate={new Date()}
            onChange={(event: DateTimePickerEvent, date?: Date) => {
              if (event.type === 'set' && date) onChange(toIsoDate(date));
            }}
          />
          <Pressable onPress={() => onChange('')}>
            <Text style={styles.deleteLink}>Datum entfernen</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable style={styles.secondaryButton} onPress={() => onChange(todayIso())}>
          <Text style={styles.secondaryText}>Datum festlegen</Text>
        </Pressable>
      )}
    </>
  );
}

export default function EpisodeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  const [title, setTitle] = useState('');
  const [cover, setCover] = useState('');
  const [author, setAuthor] = useState('');
  const [year, setYear] = useState<number | null>(null);
  const [releaseDate, setReleaseDate] = useState('');
  const [durationMs, setDurationMs] = useState(0);
  const [castList, setCastList] = useState<Array<{ role: string; speaker: string; pseudonym: string }>>([]);
  const [isAdvent, setIsAdvent] = useState(false);
  const [adventRows, setAdventRows] = useState<Record<number, DayRow>>({});
  const [day, setDay] = useState(0); // 0 = noch kein Tag gewählt
  const [mine, setMine] = useState<Row | null>(null); // eigene Zeile aus "ratings" (die Fassung, die zählt)
  const [chosenMode, setChosenMode] = useState<AdventMode | null>(null); // Auswahl auf dieser Seite
  const [switching, setSwitching] = useState(false);
  // Sobald ein Tag oder eine Bewertungsart gewählt ist, darf ein später Ladevorgang das Formular nicht überschreiben.
  const formTaken = useRef(false);
  const { width: screenWidth } = useWindowDimensions();
  const [section, setSection] = useState(0); // 0 = Bewertung, 1 = Kommentare, 2 = Charaktere
  const [castGridWidth, setCastGridWidth] = useState(0);
  const [markTarget, setMarkTarget] = useState<string | null>(null); // Rolle, für die das Popup offen ist
  const [characters, setCharacters] = useState<CharacterOption[]>([]);
  const [scores, setScores] = useState<Scores>(EMPTY_SCORES);
  const [favorite, setFavorite] = useState('');
  const [description, setDescription] = useState('');
  const [isClassic, setIsClassic] = useState(false);
  const [mostHated, setMostHated] = useState('');
  const [bobcast, setBobcast] = useState(false);
  const [playCount, setPlayCount] = useState(0);
  const [firstHeard, setFirstHeard] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [ratedOn, setRatedOn] = useState('');
  const [ratedTime, setRatedTime] = useState('');
  const [hasRating, setHasRating] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [userId, setUserId] = useState('');
  const [others, setOthers] = useState<OtherRating[]>([]);
  const [ratingSummary, setRatingSummary] = useState<RatingSummary | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [newComment, setNewComment] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [posting, setPosting] = useState(false);
  const [offlineNote, setOfflineNote] = useState(false);
  const [pendingHere, setPendingHere] = useState(false);

  // Eigene Bewertung in die Eingabefelder übernehmen.
  const applyMine = useCallback((r: Row | null | undefined) => {
    if (!r) return;
    setScores({
      atmosphere: Number(r.atmosphere),
      story: Number(r.story),
      character_dynamics: Number(r.character_dynamics),
      replay_value: Number(r.replay_value),
      nostalgia: Number(r.nostalgia),
      scariness: Number(r.scariness),
    });
    setFavorite(r.favorite_character ?? '');
    setDescription(r.description ?? '');
    setIsClassic(r.is_classic === true);
    setMostHated(r.most_hated_character ?? '');
    setBobcast(r.heard_in_bobcast === true);
    setPlayCount(Number(r.play_count) || 0);
    setFirstHeard(r.first_heard_on ?? '');
    setLastHeard(r.last_heard_on ?? '');
    setRatedOn(r.rated_on ?? '');
    setRatedTime(r.rated_time ? shortTime(r.rated_time as string) : '');
    setNotes(notesFrom(r.notes));
    setHasRating(true);
  }, []);

  const reloadComments = useCallback(async () => {
    if (!id || !userId) return;
    const res = await fetchComments(userId, id);
    if (res.data) setComments(res.data.map(mapComment));
  }, [id, userId]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const showEpisode = (eps: Row[] | null): boolean => {
      const ep = eps?.find((e) => e.id === id);
      if (!ep) return false;
      setTitle(ep.title as string);
      setCover(coverUrl(ep.cover_path as string | null));
      setAuthor(typeof ep.author === 'string' ? ep.author.trim() : '');
      setYear(typeof ep.release_year === 'number' ? ep.release_year : null);
      setCharacters(castOptions(ep.cast_list));
      setDurationMs(Number(ep.duration_ms) > 0 ? Number(ep.duration_ms) : 0);
      setCastList(fullCast(ep.cast_list));
      return true;
    };

    (async () => {
      const uid = await getCurrentUserId();
      if (!active) return;
      if (!uid) {
        setLoadError('Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.');
        setLoading(false);
        return;
      }
      setUserId(uid);

      // 1) Sofort aus dem Zwischenspeicher anzeigen.
      const [cachedEpisodes, cachedRatings, cachedOthers, cachedComments, cachedSummary, pend] = await Promise.all([
        readEpisodesCache(),
        readMyRatings(uid),
        readOthers(uid, id),
        readComments(uid, id),
        readRatingSummary(uid, id),
        pendingEpisodeIds(uid),
      ]);
      if (!active) return;
      const haveEpisode = showEpisode(cachedEpisodes);
      setMine(cachedRatings[id] ?? null);
      applyMine(cachedRatings[id]);
      if (cachedOthers) setOthers(cachedOthers.map(mapOtherRating));
      if (cachedSummary) setRatingSummary(cachedSummary);
      if (cachedComments) setComments(cachedComments.map(mapComment));
      setPendingHere(pend.has(id));
      if (haveEpisode) setLoading(false);

      // Wird eine offene Übertragung im Hintergrund fertig, den Hinweis aktualisieren.
      unsubscribe = subscribeOffline(async () => {
        const now = await pendingEpisodeIds(uid);
        if (active) setPendingHere(now.has(id));
      });

      // 2) Wartende Bewertungen senden, danach aktuelle Daten vom Server holen.
      await flushOutbox(uid);
      if (!active) return;
      const eps = haveEpisode ? null : await fetchEpisodes();
      if (!active) return;
      if (eps?.data) showEpisode(eps.data);

      const [mine, theirs, cmts, summary] = await Promise.all([
        fetchMyRating(uid, id),
        fetchOthers(uid, id),
        fetchComments(uid, id),
        fetchRatingSummary(uid, id),
      ]);
      if (!active) return;
      // Fehlt die Funktion auf dem Server noch, bleibt es beim Ersatz (Freunde) statt einer Fehlermeldung.
      if (summary.data) setRatingSummary(summary.data);
      if (!active) return;

      const failure = [eps, mine, theirs, cmts].find((r) => r && r.error)?.error;
      if (failure) {
        if (isNetworkError(failure)) setOfflineNote(true);
        else setLoadError(friendly(failure));
      } else {
        setOfflineNote(false);
        setLoadError('');
      }
      if (!mine.error) {
        setMine(mine.data);
        if (!formTaken.current) applyMine(mine.data);
      }
      if (theirs.data) setOthers(theirs.data.map(mapOtherRating));
      if (cmts.data) setComments(cmts.data.map(mapComment));
      setPendingHere((await pendingEpisodeIds(uid)).has(id));
      setLoading(false);
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [id, applyMine]);

  // Zusatzangaben der Folge, die nicht im Katalog-Zwischenspeicher stehen: Erscheinungsdatum und Adventskalender-Kennzeichen.
  useEffect(() => {
    if (!id) return;
    let active = true;
    const key = `cache:episode-extra:${id}`;
    (async () => {
      try {
        const cached = await AsyncStorage.getItem(key);
        if (active && cached) {
          const j = JSON.parse(cached) as { date?: string; advent?: boolean };
          if (typeof j.date === 'string') setReleaseDate(j.date);
          setIsAdvent(j.advent === true);
        }
      } catch {
        /* Zwischenspeicher ist nur ein Zusatz */
      }
      try {
        let res = await supabase.from('episodes').select('release_date,is_advent').eq('id', id).maybeSingle();
        if (res.error) {
          // Spalte is_advent fehlt noch (Migration nicht ausgeführt): wenigstens das Datum laden.
          res = (await supabase.from('episodes').select('release_date').eq('id', id).maybeSingle()) as typeof res;
        }
        const data = res.data as { release_date?: string | null; is_advent?: boolean } | null;
        if (active && !res.error && data) {
          const date = typeof data.release_date === 'string' ? data.release_date : '';
          const advent = data.is_advent === true;
          setReleaseDate(date);
          setIsAdvent(advent);
          AsyncStorage.setItem(key, JSON.stringify({ date, advent })).catch(() => {});
        }
      } catch {
        /* offline: gespeicherter Wert */
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  // Adventskalender: eigene Tagesbewertungen laden (erst Zwischenspeicher, dann Server).
  useEffect(() => {
    if (!id || !userId || !isAdvent) return;
    let active = true;
    const key = `cache:advent:${userId}:${id}`;
    (async () => {
      try {
        const cached = await AsyncStorage.getItem(key);
        if (active && cached) setAdventRows(JSON.parse(cached) as Record<number, DayRow>);
      } catch {
        /* Zwischenspeicher ist nur ein Zusatz */
      }
      try {
        const { data, error } = await supabase.from('advent_ratings').select('*').eq('user_id', userId).eq('episode_id', id);
        if (active && !error && data) {
          const map = byDay(data as DayRow[]);
          setAdventRows(map);
          AsyncStorage.setItem(key, JSON.stringify(map)).catch(() => {});
        }
      } catch {
        /* offline: Zwischenspeicher */
      }
    })();
    return () => {
      active = false;
    };
  }, [id, userId, isAdvent]);

  const resetForm = () => {
    setScores(EMPTY_SCORES);
    setFavorite('');
    setDescription('');
    setIsClassic(false);
    setMostHated('');
    setBobcast(false);
    setPlayCount(0);
    setFirstHeard('');
    setLastHeard('');
    setRatedOn('');
    setRatedTime('');
    setNotes({});
  };

  // Tag wählen: Bewertung dieses Tages in das Formular laden (oder leeres Formular).
  const selectDay = (n: number) => {
    formTaken.current = true;
    setDay(n);
    const row = adventRows[n];
    if (row) applyMine(row);
    else resetForm();
  };

  // Adventskalender: gewählte Bewertungsart, sonst die der vorhandenen Bewertung. null = noch nichts gewählt.
  const adventMode: AdventMode | null =
    chosenMode ?? activeMode(mine) ?? (Object.keys(adventRows).length > 0 ? 'days' : null);
  const byDays = isAdvent && adventMode !== 'whole';

  // Holt alle Tagesbewertungen vom Server und macht ihren Mittelwert zur Bewertung, die zählt. Eine Bewertung als
  // ganze Folge bleibt dabei erhalten. Ohne bewertete Tage passiert nichts (false).
  const activateDays = async (rated?: { on: string; time: string }): Promise<boolean> => {
    if (!id) return false;
    const all = await supabase.from('advent_ratings').select('*').eq('user_id', userId).eq('episode_id', id);
    if (all.error) throw new Error(all.error.message);
    const rows = (all.data ?? []) as DayRow[];
    const map = byDay(rows);
    setAdventRows(map);
    AsyncStorage.setItem(`cache:advent:${userId}:${id}`, JSON.stringify(map)).catch(() => {});
    if (rows.length === 0) return false;

    const current = await fetchMyRating(userId, id);
    if (current.error) throw new Error(current.error);
    const aggregate: Row = { user_id: userId, episode_id: id, ...aggregateAdvent(rows, wholeRating(current.data)) };
    if (!current.data) {
      aggregate.rated_on = rated?.on ?? todayIso();
      aggregate.rated_time = rated?.time ?? nowHHMM();
    }
    const total = await supabase.from('ratings').upsert(aggregate, { onConflict: 'user_id,episode_id' });
    if (total.error) throw new Error(total.error.message);
    await cacheSavedRating(userId, id, aggregate);
    setMine({ ...(current.data ?? {}), ...aggregate });
    setHasRating(true);
    return true;
  };

  // Macht eine vorhandene Bewertung als ganze Folge wieder zu der, die zählt (offline später übertragen).
  const activateWhole = async (whole: DayRow) => {
    if (!id) return;
    const payload: Row = { user_id: userId, episode_id: id, ...whole };
    let errorMessage = '';
    try {
      const res = await supabase.from('ratings').upsert(payload, { onConflict: 'user_id,episode_id' });
      errorMessage = res.error ? res.error.message : '';
    } catch (e) {
      errorMessage = String(e);
    }
    if (errorMessage && !isNetworkError(errorMessage)) throw new Error(errorMessage);
    if (errorMessage) await queueRating(userId, id, payload);
    else await cacheSavedRating(userId, id, payload);
    setMine(payload);
  };

  // Bewertungsart wählen. Gibt es für sie schon eine Bewertung, zählt diese sofort, sonst erst nach dem Speichern.
  const chooseMode = async (next: AdventMode) => {
    if (switching || saving || next === adventMode) return;
    const first = adventMode === null;
    const whole = wholeRating(mine);
    formTaken.current = true;
    setSwitching(true);
    try {
      if (next === 'days') {
        // Ohne bekannte Tage genügt die Anzeige, dann geht die Auswahl auch offline.
        if (Object.keys(adventRows).length > 0) await activateDays();
      } else if (whole && activeMode(mine) !== 'whole') {
        await activateWhole(whole);
      }
      setChosenMode(next);
      setDay(0);
      // Bei der allerersten Auswahl bleiben schon markierte Charaktere im Formular.
      if (!first) resetForm();
      if (next === 'whole' && whole) applyMine(whole);
    } catch (e) {
      const message = String(e instanceof Error ? e.message : e);
      Alert.alert(
        'Umschalten fehlgeschlagen',
        isNetworkError(message) ? 'Zum Umschalten auf die einzelnen Tage brauchst du eine Internetverbindung.' : message,
      );
    }
    setSwitching(false);
  };

  // Speichert die Bewertung des gewählten Tages und aktualisiert danach die Gesamtbewertung der Folge
  // (Mittelwert der bewerteten Tage) in der normalen Bewertungstabelle. Braucht eine Internetverbindung.
  const saveAdvent = async () => {
    if (!id || day < 1) return;
    setSaving(true);
    const existingDay = adventRows[day];
    const payload: Row = {
      user_id: userId,
      episode_id: id,
      day,
      ...scores,
      favorite_character: favorite.trim(),
      most_hated_character: mostHated.trim(),
      description: description.trim(),
      is_classic: isClassic,
      heard_in_bobcast: bobcast,
      play_count: playCount,
      first_heard_on: firstHeard || null,
      last_heard_on: lastHeard || null,
      notes: Object.fromEntries(
        SCORES.map(({ noteKey }) => [noteKey, (notes[noteKey] ?? '').trim()] as const).filter(([, text]) => text !== ''),
      ),
    };
    if (!existingDay) {
      payload.rated_on = firstHeard || todayIso();
      payload.rated_time = nowHHMM();
    }
    try {
      const saved = await supabase.from('advent_ratings').upsert(payload, { onConflict: 'user_id,episode_id,day' });
      if (saved.error) throw new Error(saved.error.message);

      await activateDays(existingDay ? undefined : { on: payload.rated_on as string, time: payload.rated_time as string });
      setChosenMode('days');
      setRatedOn(existingDay ? ratedOn : (payload.rated_on as string));
      setRatedTime(existingDay ? ratedTime : (payload.rated_time as string));
      Alert.alert('Gespeichert', `Tag ${day} ist gespeichert. Du kannst jetzt einen weiteren Tag wählen.`);
    } catch (e) {
      const message = String(e instanceof Error ? e.message : e);
      Alert.alert(
        'Speichern fehlgeschlagen',
        isNetworkError(message)
          ? 'Adventskalender-Bewertungen brauchen eine Internetverbindung. Bitte versuche es online erneut.'
          : message,
      );
    }
    setSaving(false);
  };

  const save = async () => {
    if (!id) return;
    setSaving(true);
    const payload: Row = {
      user_id: userId,
      episode_id: id,
      ...scores,
      favorite_character: favorite.trim(),
      most_hated_character: mostHated.trim(),
      description: description.trim(),
      is_classic: isClassic,
      heard_in_bobcast: bobcast,
      play_count: playCount,
      first_heard_on: firstHeard || null,
      last_heard_on: lastHeard || null,
      notes: Object.fromEntries(
        SCORES.map(({ noteKey }) => [noteKey, (notes[noteKey] ?? '').trim()] as const).filter(([, text]) => text !== ''),
      ),
    };
    // Nur bei einer NEUEN Bewertung: Zeitpunkt festhalten.
    // Datum = "zuerst gehört am", falls gesetzt, sonst heute; Uhrzeit = jetzt (Stunden:Minuten).
    // Im Adventskalender zählt dafür nur eine frühere Bewertung als ganze Folge, nicht die der Tage.
    const isNew = isAdvent ? wholeRating(mine) === null : !hasRating;
    if (isNew) {
      payload.rated_on = firstHeard || todayIso();
      payload.rated_time = nowHHMM();
    }

    let errorMessage = '';
    try {
      const res = await supabase.from('ratings').upsert(payload, { onConflict: 'user_id,episode_id' });
      errorMessage = res.error ? res.error.message : '';
    } catch (e) {
      errorMessage = String(e);
    }

    // Echter Fehler der Datenbank (nicht nur fehlendes Internet): nichts zwischenspeichern.
    if (errorMessage && !isNetworkError(errorMessage)) {
      setSaving(false);
      Alert.alert('Speichern fehlgeschlagen', errorMessage);
      return;
    }

    const offlineSave = errorMessage !== '';
    try {
      if (offlineSave) await queueRating(userId, id, payload); // später übertragen
      else await cacheSavedRating(userId, id, payload); // Zwischenspeicher aktualisieren
    } catch {
      setSaving(false);
      Alert.alert('Speichern fehlgeschlagen', 'Die Bewertung konnte nicht auf dem Gerät gesichert werden.');
      return;
    }
    setSaving(false);

    if (offlineSave) {
      Alert.alert(
        'Offline gespeichert',
        'Die Bewertung liegt auf deinem Gerät und wird übertragen, sobald du wieder online bist.',
        [{ text: 'OK', onPress: () => router.back() }],
      );
    } else {
      router.back();
    }
  };

  // Markierungen werden sofort gespeichert, wenn die angezeigte Bewertung schon gespeichert ist (nie bei einzelnen Tagen).
  const savedDirectly = isAdvent ? adventMode === 'whole' && activeMode(mine) === 'whole' : hasRating;

  // Rolle als Most loved / Most hated markieren oder die Markierung wieder entfernen (kind 'none'). Eine Rolle kann nicht beides sein.
  // Gibt es schon eine Bewertung, wird nur diese Angabe sofort gespeichert (offline später übertragen).
  // Sonst (und bei den Tagen im Adventskalender) landet sie im Formular und wird mit "Speichern" übernommen.
  const markCharacter = async (name: string, kind: 'loved' | 'hated' | 'none') => {
    setMarkTarget(null);
    const same = (a: string) => a.trim().toLowerCase() === name.toLowerCase();
    let nextFavorite = favorite;
    let nextHated = mostHated;
    if (kind === 'none') {
      if (same(favorite)) nextFavorite = '';
      if (same(mostHated)) nextHated = '';
    } else if (kind === 'loved') {
      nextFavorite = name;
      if (same(mostHated)) nextHated = '';
    } else {
      nextHated = name;
      if (same(favorite)) nextFavorite = '';
    }
    setFavorite(nextFavorite);
    setMostHated(nextHated);
    if (!id || !savedDirectly) return;

    const changes: Row = { favorite_character: nextFavorite, most_hated_character: nextHated };
    setMine((current) => (current ? { ...current, ...changes } : current));
    try {
      // Liegt schon eine nicht übertragene Änderung vor, wird diese ergänzt, damit nichts verloren geht.
      if ((await pendingEpisodeIds(userId)).has(id)) {
        await queueRating(userId, id, changes);
        void flushOutbox(userId);
        return;
      }
      const res = await supabase.from('ratings').update(changes).eq('user_id', userId).eq('episode_id', id);
      if (!res.error) {
        await cacheSavedRating(userId, id, changes);
        return;
      }
      if (!isNetworkError(res.error.message)) throw new Error(res.error.message);
      const saved = (await readMyRatings(userId))[id] ?? {};
      await queueRating(userId, id, { ...saved, user_id: userId, episode_id: id, ...changes });
    } catch (e) {
      const message = String(e instanceof Error ? e.message : e);
      if (isNetworkError(message)) {
        const saved = (await readMyRatings(userId))[id] ?? {};
        await queueRating(userId, id, { ...saved, user_id: userId, episode_id: id, ...changes }).catch(() => {});
      } else {
        Alert.alert('Speichern fehlgeschlagen', message);
      }
    }
  };

  const postComment = async () => {
    const body = newComment.trim();
    if (!body) return;
    setPosting(true);
    let errorMessage = '';
    try {
      const res = await supabase.from('comments').insert({ episode_id: id, user_id: userId, body });
      errorMessage = res.error ? res.error.message : '';
    } catch (e) {
      errorMessage = String(e);
    }
    setPosting(false);
    if (errorMessage) {
      Alert.alert(
        'Kommentar konnte nicht gesendet werden',
        isNetworkError(errorMessage) ? 'Kommentare brauchen eine Internetverbindung.' : errorMessage,
      );
      return;
    }
    setNewComment('');
    await reloadComments();
    setSection(1); // gleich zum Ergebnis wechseln
  };

  const deleteComment = (commentId: string) => {
    Alert.alert('Kommentar löschen?', undefined, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          let errorMessage = '';
          try {
            const res = await supabase.from('comments').delete().eq('id', commentId);
            errorMessage = res.error ? res.error.message : '';
          } catch (e) {
            errorMessage = String(e);
          }
          if (errorMessage) {
            Alert.alert(
              'Löschen fehlgeschlagen',
              isNetworkError(errorMessage) ? 'Kommentare brauchen eine Internetverbindung.' : errorMessage,
            );
          } else {
            await reloadComments();
          }
        },
      },
    ]);
  };

  // Kopfbereich: eigenes Gesamtrating (live, auch während der Eingabe) und Durchschnitt aller Nutzer.
  const myOverall = byDays
    ? meanOverall([
        ...Object.entries(adventRows)
          .filter(([d]) => Number(d) !== day)
          .map(([, r]) => rowScores(r)),
        ...(day > 0 ? [scores] : []),
      ])
    : overall(scores);
  // Ø alle Nutzer: Gesamtratings ALLER anderen Accounts (auch Nicht-Freunde) vom Server plus das eigene (live).
  // Solange es dafür noch keine Zahl gibt (z. B. erster Aufruf ohne Internet), ersatzweise die Bewertungen der Freunde.
  const otherSummary = ratingSummary ?? {
    sum: others.map((o) => overall(o.scores)).reduce<number>((t, v) => t + (v ?? 0), 0),
    count: others.filter((o) => overall(o.scores) !== null).length,
  };
  const ratingCount = otherSummary.count + (myOverall !== null ? 1 : 0);
  const avgOverall = ratingCount > 0 ? (otherSummary.sum + (myOverall ?? 0)) / ratingCount : null;
  const metaLine = [author, year ? String(year) : ''].filter(Boolean).join(' · ');
  const markOf = (role: string): 'loved' | 'hated' | null => {
    const name = role.split(',')[0].trim().toLowerCase();
    if (name && favorite.trim().toLowerCase() === name) return 'loved';
    if (name && mostHated.trim().toLowerCase() === name) return 'hated';
    return null;
  };
  const targetMark = markTarget ? markOf(markTarget) : null;

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.text} />
      </View>
    );
  }

  if (loadError && !title) {
    return (
      <View style={styles.errorScreen}>
        <Text style={styles.errorText}>{loadError}</Text>
        <Pressable onPress={() => router.back()}>
          <Text style={styles.link}>Zurück</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
    <Stack.Screen options={{ title: 'Bewertung' }} />
    {/* Kopf (Cover, Ratings) scrollt mit nach oben weg, die Reiter bleiben oben stehen. */}
    <DropdownScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
      stickyHeaderIndices={[1]}
    >
    <View style={styles.header}>
      {metaLine ? <Text style={styles.metaLine}>{metaLine}</Text> : null}
      {cover ? (
        <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" transition={150} accessibilityLabel={`Titelbild: ${title}`} />
      ) : (
        <View style={styles.cover} />
      )}
      <View style={styles.ratingRow}>
        <View style={styles.ratingBox}>
          <Text style={styles.ratingLabel}>Mein Rating</Text>
          <Text style={styles.ratingValue}>{formatRating(myOverall)}</Text>
        </View>
        <View style={styles.ratingBox}>
          <Text style={styles.ratingLabel}>Ø alle Nutzer</Text>
          <Text style={styles.ratingValue}>{formatRating(avgOverall)}</Text>
          {ratingCount > 0 ? (
            <Text style={styles.ratingCount}>{ratingCount === 1 ? '1 Bewertung' : `${ratingCount} Bewertungen`}</Text>
          ) : null}
        </View>
      </View>
    </View>
    <View style={styles.tabBarWrap}>
      <View style={styles.tabBar}>
        {(['Bewertung', comments.length > 0 ? `Kommentare (${comments.length})` : 'Kommentare', 'Charaktere'] as const).map((label, index) => (
          <Pressable
            key={index}
            style={[styles.tabButton, section === index && styles.tabButtonActive]}
            onPress={() => setSection(index)}
            accessibilityRole="tab"
            accessibilityState={{ selected: section === index }}
          >
            <Text style={[styles.tabText, section === index && styles.tabTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      {offlineNote ? (
        <Text style={styles.banner}>Offline – es wird der zuletzt gespeicherte Stand angezeigt.</Text>
      ) : null}
      {pendingHere ? (
        <Text style={styles.banner}>
          ⏳ Deine Änderungen sind noch nicht übertragen und werden automatisch gesendet, sobald du online bist.
        </Text>
      ) : null}
      {loadError ? <Text style={styles.errorText}>{loadError}</Text> : null}

      {section === 0 ? (
        <>
      {isAdvent ? (
        <>
          <Text style={styles.section}>Adventskalender</Text>
          <Text style={styles.muted}>Wie möchtest du diese Folge bewerten?</Text>
          <View style={styles.modeBar} accessibilityRole="radiogroup">
            {(
              [
                ['days', '24 einzelne Tage'],
                ['whole', 'Ganze Folge'],
              ] as const
            ).map(([mode, label]) => (
              <Pressable
                key={mode}
                style={[styles.tabButton, adventMode === mode && styles.tabButtonActive]}
                onPress={() => chooseMode(mode)}
                disabled={switching || saving}
                accessibilityRole="radio"
                accessibilityState={{ checked: adventMode === mode, disabled: switching || saving }}
              >
                <Text style={[styles.tabText, adventMode === mode && styles.tabTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {switching ? <ActivityIndicator color={colors.text} /> : null}
          {adventMode && activeMode(mine) && activeMode(mine) !== adventMode ? (
            <Text style={styles.muted}>
              {adventMode === 'whole'
                ? 'Bis du speicherst, zählt weiter der Mittelwert deiner Tage.'
                : 'Bis du einen Tag speicherst, zählt weiter deine Bewertung der ganzen Folge.'}
            </Text>
          ) : null}
        </>
      ) : null}
      {isAdvent && adventMode === 'days' ? (
        <>
          <Text style={styles.muted}>
            Wähle einen Tag und bewerte ihn. Die Gesamtbewertung der Folge ist der Mittelwert der Gesamtbewertungen aller bewerteten
            Tage ({Object.values(adventRows).filter((r) => meanOverall([rowScores(r)]) !== null).length} von 24).
          </Text>
          <View style={styles.dayGrid}>
            {ADVENT_DAYS.map((n) => {
              const cell = Math.floor((screenWidth - 32 - 8 * 5) / 6);
              const rated = !!adventRows[n];
              return (
                <Pressable
                  key={n}
                  style={[styles.dayCell, { width: cell, height: cell }, rated && styles.dayCellRated, day === n && styles.dayCellActive]}
                  onPress={() => selectDay(n)}
                  accessibilityRole="button"
                  accessibilityLabel={`Tag ${n}${rated ? ', bewertet' : ''}`}
                  accessibilityState={{ selected: day === n }}
                >
                  <Text style={[styles.dayText, (rated || day === n) && styles.dayTextOn]}>{n}</Text>
                </Pressable>
              );
            })}
          </View>
          {day === 0 ? <Text style={styles.muted}>Bitte zuerst einen Tag auswählen.</Text> : null}
        </>
      ) : null}
      {!isAdvent || adventMode === 'whole' || (adventMode === 'days' && day > 0) ? (
        <>
      <Text style={styles.section}>{byDays ? `Tag ${day} – Meine Bewertung` : 'Meine Bewertung'}</Text>
      {ratedOn ? (
        <Text style={styles.muted}>
          Bewertet am {formatIsoDate(ratedOn)}
          {ratedTime ? ` um ${ratedTime} Uhr` : ''}
        </Text>
      ) : null}

      <Text style={styles.label}>Wiedergaben</Text>
      <View style={styles.stepper}>
        <Pressable style={styles.stepButton} onPress={() => setPlayCount((n) => Math.max(0, n - 1))}>
          <Text style={styles.stepText}>−</Text>
        </Pressable>
        <Text style={styles.stepValue}>{playCount}</Text>
        <Pressable style={styles.stepButton} onPress={() => {
            setPlayCount((n) => n + 1);
            setLastHeard(todayIso()); // erneutes Hören: zuletzt gehört = heute
          }}>
          <Text style={styles.stepText}>+</Text>
        </Pressable>
      </View>

      <DateField label="Zuerst gehört am" value={firstHeard} onChange={setFirstHeard} />
      <DateField label="Zuletzt gehört am" value={lastHeard} onChange={setLastHeard} />
      <Text style={styles.muted}>Mit „+“ bei den Wiedergaben wird „zuletzt gehört“ automatisch auf heute gesetzt.</Text>

      {SCORES.map(({ key, label, noteKey }) => (
        <View key={key} style={styles.scoreBlock}>
          <Text style={styles.label}>{label}</Text>
          <RatingStars category={key} value={scores[key]} label={label} onChange={(next) => setScores((s) => ({ ...s, [key]: next }))} />
          <TextInput
            style={[styles.input, styles.noteInput]}
            value={notes[noteKey] ?? ''}
            onChangeText={(text) => setNotes((current) => ({ ...current, [noteKey]: text }))}
            placeholder="Notiz …"
            multiline
          />
        </View>
      ))}

      <Text style={styles.label}>Beschreibung / Notizen</Text>
      <TextInput
        style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]}
        value={description}
        onChangeText={setDescription}
        multiline
      />

      <IconToggle kind="bobcast" value={bobcast} onChange={setBobcast} label="Bobcast gehört" />
      <IconToggle kind="classic" value={isClassic} onChange={setIsClassic} label="Klassiker" />

      <Pressable style={styles.button} onPress={byDays ? saveAdvent : save} disabled={saving || switching}>
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Speichern</Text>}
      </Pressable>

        </>
      ) : null}

        </>
      ) : null}
      {section === 1 ? (
        <>
      <Text style={styles.section}>Kommentar schreiben</Text>
      <TextInput
        style={[styles.input, { minHeight: 70, textAlignVertical: 'top' }]}
        placeholder="Kommentar schreiben …"
        value={newComment}
        onChangeText={setNewComment}
        multiline
        maxLength={2000}
      />
      <Pressable style={styles.button} onPress={postComment} disabled={posting || !newComment.trim()}>
        {posting ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Senden</Text>}
      </Pressable>

      <Text style={styles.section}>Bewertungen deiner Freunde</Text>
      {others.length === 0 ? (
        <Text style={styles.muted}>Noch keiner deiner Freunde hat diese Folge bewertet. Freunde fügst du auf der Seite „Social“ hinzu.</Text>
      ) : (
        others.map((o) => (
          <View key={o.userId} style={styles.card}>
            <Text style={styles.cardName}>
              {o.name}
              {o.isClassic ? '  ★ Klassiker' : ''}
            </Text>
            <View style={styles.chips}>
              {SCORES.filter(({ key }) => o.scores[key] > 0).map(({ key, label }) => (
                <View key={key} style={styles.chip}>
                  <Text style={styles.chipText}>
                    {label} {o.scores[key]}
                  </Text>
                </View>
              ))}
            </View>
            {o.favorite ? <Text style={styles.cardLine}>Lieblingscharakter: {o.favorite}</Text> : null}
            {o.mostHated ? <Text style={styles.cardLine}>Meistgehasster Charakter: {o.mostHated}</Text> : null}
            {o.playCount > 0 || o.firstHeard || o.lastHeard || o.bobcast ? (
              <Text style={styles.muted}>
                {[
                  o.playCount > 0 ? `Wiedergaben: ${o.playCount}` : '',
                  o.firstHeard ? `Zuerst gehört: ${formatIsoDate(o.firstHeard)}` : '',
                  o.lastHeard ? `Zuletzt gehört: ${formatIsoDate(o.lastHeard)}` : '',
                  o.bobcast ? 'Bobcast gehört' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            ) : null}
            {o.description ? <Text style={styles.cardLine}>{o.description}</Text> : null}
            {o.ratedOn ? (
              <Text style={styles.muted}>
                Bewertet am {formatIsoDate(o.ratedOn)}
                {o.ratedTime ? ` um ${o.ratedTime} Uhr` : ''}
              </Text>
            ) : null}
          </View>
        ))
      )}

      <Text style={styles.section}>Kommentare</Text>
      {comments.length === 0 ? <Text style={styles.muted}>Noch keine Kommentare.</Text> : null}
      {comments.map((c) => (
        <View key={c.id} style={styles.card}>
          <View style={styles.commentHead}>
            <Text style={styles.cardName}>{c.name}</Text>
            <Text style={styles.muted}>{formatDate(c.createdAt)}</Text>
          </View>
          <Text style={styles.cardLine}>{c.body}</Text>
          {c.userId === userId ? (
            <Pressable onPress={() => deleteComment(c.id)}>
              <Text style={styles.deleteLink}>Löschen</Text>
            </Pressable>
          ) : null}
        </View>
      ))}

        </>
      ) : null}
      {section === 2 ? (
        <>
          <Text style={styles.section}>Charaktere</Text>
          <Text style={styles.muted}>Halte eine Rolle gedrückt, um sie als Most loved (grüner Rahmen) oder Most hated (roter Rahmen) zu markieren oder die Markierung zu entfernen.</Text>
          {castList.length === 0 ? (
            <Text style={styles.muted}>Für diese Folge ist noch keine Sprecherliste hinterlegt.</Text>
          ) : (
            <View style={styles.castGrid} onLayout={(e) => setCastGridWidth(Math.floor(e.nativeEvent.layout.width))}>
              {castGridWidth > 0
                ? castList.map((c, index) => (
                    <CharacterCard
                      key={`${c.role}-${c.speaker}-${index}`}
                      role={c.role}
                      name={c.role.split(',')[0].trim()}
                      speaker={c.pseudonym ? `${c.speaker || '–'} (als ${c.pseudonym})` : c.speaker}
                      width={Math.floor((castGridWidth - CAST_GAP * 2) / 3)}
                      mark={markOf(c.role)}
                      onLongPress={() => setMarkTarget(c.role.split(',')[0].trim())}
                    />
                  ))
                : null}
            </View>
          )}

          <Text style={styles.section}>Informationen</Text>
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Erscheinungsdatum</Text>
              <Text style={styles.infoValue}>
                {releaseDate ? formatIsoDate(releaseDate.slice(0, 10)) : year ? String(year) : '–'}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Spieldauer</Text>
              <Text style={styles.infoValue}>{durationMs > 0 ? formatDuration(durationMs) : '–'}</Text>
            </View>
            {author ? (
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Autor</Text>
                <Text style={styles.infoValue}>{author}</Text>
              </View>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
    </DropdownScrollView>
    <Modal visible={markTarget !== null} transparent animationType="fade" onRequestClose={() => setMarkTarget(null)}>
      <Pressable style={styles.modalBackdrop} onPress={() => setMarkTarget(null)}>
        <Pressable style={styles.modalCard} onPress={() => {}}>
          <Text style={styles.modalTitle}>{markTarget}</Text>
          {targetMark !== 'loved' ? (
            <Pressable style={[styles.modalButton, { borderColor: colors.success }]} onPress={() => markTarget && markCharacter(markTarget, 'loved')}>
              <Text style={styles.modalButtonText}>Als Most loved markieren</Text>
            </Pressable>
          ) : null}
          {targetMark !== 'hated' ? (
            <Pressable style={[styles.modalButton, { borderColor: colors.danger }]} onPress={() => markTarget && markCharacter(markTarget, 'hated')}>
              <Text style={styles.modalButtonText}>Als Most hated markieren</Text>
            </Pressable>
          ) : null}
          {targetMark ? (
            <Pressable style={[styles.modalButton, { borderColor: colors.borderStrong }]} onPress={() => markTarget && markCharacter(markTarget, 'none')}>
              <Text style={styles.modalButtonText}>
                {targetMark === 'loved' ? 'Most loved' : 'Most hated'} entfernen
              </Text>
            </Pressable>
          ) : null}
          {!savedDirectly ? (
            <Text style={styles.modalNote}>
              {isAdvent && adventMode === 'days' ? 'Gilt für den gewählten Tag. ' : ''}Wird mit deiner Bewertung gespeichert (Reiter „Bewertung“ → Speichern).
            </Text>
          ) : null}
          <Pressable onPress={() => setMarkTarget(null)}>
            <Text style={styles.modalCancel}>Abbrechen</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 8 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  modalCard: { alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 18, gap: 10 },
  modalTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  modalButton: { borderWidth: 1.5, borderRadius: 12, paddingVertical: 12, alignItems: 'center' },
  modalButtonText: { fontSize: 16, fontWeight: '600' },
  modalNote: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  modalCancel: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingTop: 6 },
  scrollContent: { paddingBottom: FLOATING_BAR_CLEARANCE + 16 },
  tabBarWrap: { backgroundColor: colors.background, paddingBottom: 6 },
  scroll: { flex: 1, backgroundColor: colors.background },
  header: { alignItems: 'center', gap: 8, paddingTop: 8, paddingBottom: 10, paddingHorizontal: 16, backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  metaLine: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  cover: { width: 220, height: 220, borderRadius: 12, alignSelf: 'center', backgroundColor: colors.surfaceAlt },
  ratingRow: { flexDirection: 'row', gap: 12, alignSelf: 'stretch' },
  ratingBox: { flex: 1, alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 8, backgroundColor: colors.surface },
  ratingLabel: { color: colors.muted, fontSize: 12 },
  ratingValue: { color: colors.accentText, fontSize: 22, fontWeight: '800' },
  tabBar: { flexDirection: 'row', gap: 6, marginHorizontal: 12, marginTop: 10, marginBottom: 2, padding: 4, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  modeBar: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tabButton: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 9, borderRadius: 9 },
  tabButtonActive: { backgroundColor: colors.accent },
  tabText: { fontSize: 14, fontWeight: '600', color: colors.textSoft },
  tabTextActive: { color: '#fff', fontWeight: '800' },
  infoCard: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 12 },
  castGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: CAST_GAP, rowGap: 16 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  infoLabel: { color: colors.muted, fontSize: 15 },
  infoValue: { fontSize: 15, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dayCell: { borderRadius: 10, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  dayCellRated: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  dayCellActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  dayText: { fontSize: 16, color: colors.textSoft },
  dayTextOn: { color: '#fff', fontWeight: '800' },
  ratingCount: { color: colors.muted, fontSize: 11 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 4 },
  section: { fontSize: 18, fontWeight: '700', marginTop: 20 },
  label: { fontSize: 15, fontWeight: '600', marginTop: 8 },
  scoreBlock: { gap: 6 },
  scoreRow: { flexDirection: 'row', gap: 8 },
  dot: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  dotActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  dotText: { fontSize: 16, color: colors.textSoft },
  dotTextActive: { color: '#fff', fontWeight: '700' },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 10, padding: 10, fontSize: 16 },
  noteInput: { minHeight: 44, fontSize: 15, textAlignVertical: 'top' },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  button: { backgroundColor: colors.accent, borderRadius: 10, padding: 14, alignItems: 'center', marginTop: 12 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 14 },
  banner: { backgroundColor: colors.warnBg, color: colors.warnText, padding: 10, borderRadius: 8, fontSize: 14, overflow: 'hidden' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  stepButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, color: colors.textSoft },
  stepValue: { fontSize: 20, fontWeight: '600', minWidth: 32, textAlign: 'center' },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  secondaryButton: { alignSelf: 'flex-start', borderWidth: 1, borderColor: colors.accent, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14 },
  secondaryText: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 6, backgroundColor: colors.surface },
  cardName: { fontSize: 16, fontWeight: '700' },
  cardLine: { fontSize: 15, color: colors.textSoft },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: colors.accentSoft, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontSize: 13, color: colors.accentText },
  commentHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  deleteLink: { color: colors.danger, fontSize: 13, marginTop: 2 },
  errorScreen: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12, backgroundColor: colors.background },
  errorText: { color: colors.danger, fontSize: 15, textAlign: 'center' },
  link: { color: colors.accentText, fontSize: 16, fontWeight: '600' },
});
