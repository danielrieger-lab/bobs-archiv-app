import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text, TextInput } from '@/components/Themed';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CharacterInput, DropdownScrollView, type CharacterOption } from '@/components/CharacterInput';
import { coverUrl } from '@/lib/covers';
import {
  cacheSavedRating,
  fetchComments,
  fetchEpisodes,
  fetchMyRating,
  fetchOthers,
  flushOutbox,
  getCurrentUserId,
  isNetworkError,
  pendingEpisodeIds,
  queueRating,
  readComments,
  readEpisodesCache,
  readMyRatings,
  readOthers,
  subscribeOffline,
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
  notes: Record<string, string>;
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
    notes: notesFrom(r.notes),
  };
}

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
    if (!id) return;
    const res = await fetchComments(id);
    if (res.data) setComments(res.data.map(mapComment));
  }, [id]);

  useEffect(() => {
    if (!id) return;
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const showEpisode = (eps: Row[] | null): boolean => {
      const ep = eps?.find((e) => e.id === id);
      if (!ep) return false;
      setTitle(ep.title as string);
      setCover(coverUrl(ep.cover_path as string | null));
      setCharacters(castOptions(ep.cast_list));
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
      const [cachedEpisodes, cachedRatings, cachedOthers, cachedComments, pend] = await Promise.all([
        readEpisodesCache(),
        readMyRatings(uid),
        readOthers(uid, id),
        readComments(id),
        pendingEpisodeIds(uid),
      ]);
      if (!active) return;
      const haveEpisode = showEpisode(cachedEpisodes);
      applyMine(cachedRatings[id]);
      if (cachedOthers) setOthers(cachedOthers.map(mapOtherRating));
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

      const [mine, theirs, cmts] = await Promise.all([
        fetchMyRating(uid, id),
        fetchOthers(uid, id),
        fetchComments(id),
      ]);
      if (!active) return;

      const failure = [eps, mine, theirs, cmts].find((r) => r && r.error)?.error;
      if (failure) {
        if (isNetworkError(failure)) setOfflineNote(true);
        else setLoadError(friendly(failure));
      } else {
        setOfflineNote(false);
        setLoadError('');
      }
      if (!mine.error) applyMine(mine.data);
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
    if (!hasRating) {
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
    <DropdownScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Stack.Screen options={{ title: 'Bewertung' }} />
      {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" transition={150} /> : null}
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

      <Text style={styles.section}>Meine Bewertung</Text>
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
          <View style={styles.scoreRow}>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                style={[styles.dot, scores[key] === n && styles.dotActive]}
                onPress={() => setScores((s) => ({ ...s, [key]: n }))}
              >
                <Text style={[styles.dotText, scores[key] === n && styles.dotTextActive]}>{n}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={[styles.input, styles.noteInput]}
            value={notes[noteKey] ?? ''}
            onChangeText={(text) => setNotes((current) => ({ ...current, [noteKey]: text }))}
            placeholder="Notiz …"
            multiline
          />
        </View>
      ))}

      <Text style={styles.label}>Lieblingscharakter</Text>
      <CharacterInput value={favorite} onChangeText={setFavorite} options={characters} />

      <Text style={styles.label}>Meistgehasster Charakter</Text>
      <CharacterInput value={mostHated} onChangeText={setMostHated} options={characters} />

      <Text style={styles.label}>Beschreibung / Notizen</Text>
      <TextInput
        style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]}
        value={description}
        onChangeText={setDescription}
        multiline
      />

      <View style={styles.switchRow}>
        <Text style={styles.label}>Bobcast gehört</Text>
        <Switch value={bobcast} onValueChange={setBobcast} trackColor={{ false: colors.border, true: colors.accent }} />
      </View>

      <View style={styles.switchRow}>
        <Text style={styles.label}>Klassiker</Text>
        <Switch value={isClassic} onValueChange={setIsClassic} trackColor={{ false: colors.border, true: colors.accent }} />
      </View>

      <Pressable style={styles.button} onPress={save} disabled={saving}>
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Speichern</Text>}
      </Pressable>

      <Text style={styles.section}>Bewertungen der anderen</Text>
      {others.length === 0 ? (
        <Text style={styles.muted}>Noch niemand sonst hat diese Folge bewertet.</Text>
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
            {SCORES.filter(({ noteKey }) => o.notes[noteKey]).map(({ key, label, noteKey }) => (
              <Text key={`note-${key}`} style={styles.cardLine}>
                <Text style={styles.noteLabel}>{label}: </Text>
                {o.notes[noteKey]}
              </Text>
            ))}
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
    </DropdownScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 8, paddingBottom: FLOATING_BAR_CLEARANCE + 16 },
  cover: { width: 220, height: 220, borderRadius: 12, alignSelf: 'center', marginVertical: 8, backgroundColor: colors.surfaceAlt },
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
  noteLabel: { color: colors.accentText, fontWeight: '700' },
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
