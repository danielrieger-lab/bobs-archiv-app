import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type TextInputInstance } from 'react-native';
import { Image } from 'expo-image';
import { EpisodePicker, FriendPicker } from '@/components/FriendEpisodePicker';
import { Text, TextInput } from '@/components/Themed';
import {
  BINGO_FIELDS,
  bingoStatusText,
  createBingo,
  deleteBingo,
  fetchBingos,
  FIELD_MAX_LENGTH,
  inviteToBingo,
  isMarked,
  markBingo,
  startBingo,
  winningFields,
  type BingoGame,
  type BingoResult,
} from '@/lib/bingoGames';
import { coverUrl } from '@/lib/covers';
import type { Friend } from '@/lib/friends';
import type { Row } from '@/lib/offline';
import { colors } from '@/lib/theme';

const CELLS = Array.from({ length: BINGO_FIELDS }, (_, i) => i);
const POLL_MS = 4000; // so oft wird nach dem Mitspieler gesehen, solange ein Spiel zu zweit offen ist
const CELL_GAP = 6;
const SIDE = 12; // Abstand des Fensters zum Rand
const PADDING = 14;
const MAX_WIDTH = 520;

function useCellSize(): number {
  const { width } = useWindowDimensions();
  return Math.floor((Math.min(width - SIDE * 2, MAX_WIDTH) - 2 - PADDING * 2 - CELL_GAP * 3) / 4);
}

// 16 Felder ausfüllen. Mit "pickEpisode" wird zuerst die Folge gewählt (eigenes Bingo), bei einer Einladung steht sie fest.
function BoardEditor({
  submitLabel,
  pickEpisode = false,
  onSubmit,
  onDirty,
}: {
  submitLabel: string;
  pickEpisode?: boolean;
  onSubmit: (fields: string[], episodeId: string) => Promise<string>; // Fehlermeldung oder ''
  onDirty: (dirty: boolean) => void;
}) {
  const size = useCellSize();
  const inputs = useRef<(TextInputInstance | null)[]>([]);
  const [episode, setEpisode] = useState<Row | null>(null);
  const [fields, setFields] = useState<string[]>(() => CELLS.map(() => ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const filled = fields.filter((f) => f.trim()).length;
  const ready = filled === BINGO_FIELDS && (!pickEpisode || !!episode) && !busy;

  const change = (index: number, text: string) => {
    const next = fields.map((f, i) => (i === index ? text.replace(/\s*\n\s*/g, ' ') : f));
    setFields(next);
    onDirty(next.some((f) => f.trim()));
  };

  const submit = async () => {
    setBusy(true);
    setError('');
    const message = await onSubmit(
      fields.map((f) => f.trim()),
      (episode?.id as string) ?? '',
    );
    // Bei Erfolg wechselt das Fenster die Ansicht.
    if (!message) return;
    setError(message);
    setBusy(false);
  };

  return (
    <>
      {pickEpisode ? (
        <>
          <Text style={styles.label}>Folge</Text>
          <EpisodePicker value={episode} onChange={setEpisode} />
        </>
      ) : null}
      <Text style={styles.label}>
        Deine Felder ({filled} von {BINGO_FIELDS} belegt)
      </Text>
      <View style={styles.grid}>
        {CELLS.map((i) => (
          <TextInput
            key={i}
            ref={(el) => {
              inputs.current[i] = el;
            }}
            style={[styles.cell, styles.cellInput, { width: size, height: size }, !!fields[i].trim() && styles.cellFilled]}
            value={fields[i]}
            onChangeText={(t) => change(i, t)}
            placeholder={String(i + 1)}
            multiline
            maxLength={FIELD_MAX_LENGTH}
            submitBehavior={i < BINGO_FIELDS - 1 ? 'submit' : 'blurAndSubmit'}
            returnKeyType={i < BINGO_FIELDS - 1 ? 'next' : 'done'}
            onSubmitEditing={() => inputs.current[i + 1]?.focus()}
            accessibilityLabel={`Feld ${i + 1}`}
          />
        ))}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={[styles.button, !ready && styles.disabled]} onPress={submit} disabled={!ready} accessibilityRole="button">
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{submitLabel}</Text>}
      </Pressable>
    </>
  );
}

// Einen Freund zu einem Bingo einladen: Freund und Folge wählen.
function Invite({ friends, onSent }: { friends: Friend[]; onSent: (name: string) => void }) {
  const [friendId, setFriendId] = useState(friends.length === 1 ? friends[0].id : '');
  const [episode, setEpisode] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const friend = friends.find((f) => f.id === friendId);
  const ready = !!friend && !!episode && !busy;

  const send = async () => {
    if (!friend || !episode) return;
    setBusy(true);
    setError('');
    const res = await inviteToBingo(friend.id, episode.id as string);
    setBusy(false);
    if (res.error) setError(res.error);
    else onSent(friend.name);
  };

  return (
    <>
      <Text style={styles.label}>Freund</Text>
      <FriendPicker friends={friends} value={friendId} onChange={setFriendId} />
      <Text style={styles.label}>Folge</Text>
      <EpisodePicker value={episode} onChange={setEpisode} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={[styles.button, !ready && styles.disabled]} onPress={send} disabled={!ready} accessibilityRole="button">
        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Einladen</Text>}
      </Pressable>
    </>
  );
}

function resultText(game: BingoGame, hasLine: boolean): string {
  if (game.solo) return hasLine ? 'Du hast gewonnen' : '';
  if (game.won === null) return '';
  return game.won ? 'Du hast gewonnen' : `${game.friend} hat gewonnen`;
}

// Das Spielfeld. Antippen markiert, erneutes Antippen nimmt die Markierung zurück.
function PlayBoard({ game, onToggle }: { game: BingoGame; onToggle: (field: number) => void }) {
  const size = useCellSize();
  const winning = winningFields(game.marks);
  const result = resultText(game, winning.length > 0);
  const playing = game.status === 'playing';
  return (
    <>
      {result ? (
        <Text style={[styles.result, game.won === false && styles.resultLost]} accessibilityLiveRegion="polite">
          {result}
        </Text>
      ) : (
        <Text style={styles.status}>
          {playing
            ? `${game.solo ? '' : `Du spielst gegen ${game.friend}. `}Tippe an, was in der Folge passiert. Vier in einer Reihe gewinnen.`
            : `Warte, bis ${game.friend} das Feld ausgefüllt hat. Dann geht es los.`}
        </Text>
      )}
      <View style={styles.grid}>
        {CELLS.map((i) => {
          const marked = isMarked(game.marks, i);
          return (
            <Pressable
              key={i}
              style={[styles.cell, styles.playCell, { width: size, height: size }, marked && styles.cellMarked, winning.includes(i) && styles.cellWinning]}
              onPress={() => onToggle(i)}
              disabled={!playing}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: marked, disabled: !playing }}
              accessibilityLabel={game.fields?.[i]}
            >
              <Text style={styles.cellText} adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={5}>
                {game.fields?.[i]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

type Screen = { name: 'list' | 'create' | 'invite' } | { name: 'game'; id: string };
const LIST: Screen = { name: 'list' };

// Bingo-Fenster: Liste, Bingo erstellen, Freund einladen und Spielen. Mit "gameId" öffnet es direkt dieses Spiel
// (aus der Telefonlawine). Es wird bei jedem Öffnen neu eingehängt.
export function BingoWindow({ friends, gameId, onClose }: { friends: Friend[]; gameId?: string; onClose: () => void }) {
  const [screen, setScreen] = useState<Screen>(gameId ? { name: 'game', id: gameId } : LIST);
  const [games, setGames] = useState<BingoGame[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const dirty = useRef(false);
  const changes = useRef(0); // zählt eigene Markierungen, damit eine ältere Antwort sie nicht überschreibt
  const pending = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback(async () => {
    const before = changes.current;
    const res = await fetchBingos();
    if (pending.current > 0 || before !== changes.current) return;
    if (res.data) setGames(res.data);
    setError(res.error);
  }, []);

  const game = screen.name === 'game' ? games?.find((g) => g.id === screen.id) : undefined;
  const live = (games ?? []).some((g) => !g.solo && g.status !== 'finished' && g.status !== 'declined');

  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [live, load]);

  const go = (next: Screen) => {
    dirty.current = false;
    setError('');
    setNotice('');
    setScreen(next);
  };

  // Ausgefüllte Felder gehen beim Verlassen verloren, deshalb vorher nachfragen.
  const back = () => {
    const leave = () => (screen.name === 'list' || gameId ? onClose() : go(LIST));
    if (!dirty.current) {
      leave();
      return;
    }
    Alert.alert('Eingaben verwerfen?', 'Deine ausgefüllten Felder sind noch nicht gespeichert.', [
      { text: 'Weiter ausfüllen', style: 'cancel' },
      { text: 'Verwerfen', style: 'destructive', onPress: leave },
    ]);
  };

  const finishEditor = async (res: BingoResult, next: Screen) => {
    if (res.error) return res.error;
    await load();
    go(next);
    return '';
  };

  const toggle = async (g: BingoGame, field: number) => {
    const on = !isMarked(g.marks, field);
    const flip = (x: BingoGame) => ({ ...x, marks: x.marks ^ (1 << field) });
    changes.current += 1;
    pending.current += 1;
    setError('');
    setGames((list) => list?.map((x) => (x.id === g.id ? flip(x) : x)) ?? null);
    // Nacheinander senden, damit schnelles Tippen in der richtigen Reihenfolge ankommt.
    const sent = queue.current.then(() => markBingo(g.id, field, on));
    queue.current = sent;
    const res = await sent;
    pending.current -= 1;
    if (pending.current === 0) await load();
    if (!res.error) return;
    // Nicht angekommen: Markierung zurücknehmen, falls der neu geladene Stand das nicht schon getan hat.
    setError(res.error);
    setGames((list) => list?.map((x) => (x.id === g.id && x.status === 'playing' && isMarked(x.marks, field) === on ? flip(x) : x)) ?? null);
  };

  const confirmDelete = (g: BingoGame) =>
    Alert.alert('Bingo löschen?', g.solo ? g.episodeTitle : `${g.episodeTitle}\nEs verschwindet auch bei ${g.friend}.`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          const message = await deleteBingo(g.id);
          if (message) setError(message);
          else await load();
        },
      },
    ]);

  const setDirty = (value: boolean) => {
    dirty.current = value;
  };

  const title = screen.name === 'create' ? 'Bingo erstellen' : screen.name === 'invite' ? 'Freund einladen' : 'Bingo';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={back}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <Text style={styles.title}>{title}</Text>

            {screen.name === 'list' ? (
              <>
                <Pressable style={styles.button} onPress={() => go({ name: 'create' })} accessibilityRole="button">
                  <Text style={styles.buttonText}>Bingo erstellen</Text>
                </Pressable>
                <Pressable style={[styles.button, styles.secondary]} onPress={() => go({ name: 'invite' })} accessibilityRole="button">
                  <Text style={styles.buttonText}>Freund zu einem Bingo einladen</Text>
                </Pressable>
                {notice ? <Text style={styles.success}>{notice}</Text> : null}
                {games === null && !error ? <ActivityIndicator color={colors.accent} /> : null}
                {games?.length === 0 ? <Text style={styles.status}>Du hast noch kein Bingo.</Text> : null}
                {games?.map((g) => (
                  <View key={g.id} style={styles.row}>
                    <Pressable
                      style={styles.rowMain}
                      onPress={() => go({ name: 'game', id: g.id })}
                      disabled={g.status === 'invited' || g.status === 'declined'}
                      accessibilityRole="button"
                    >
                      <Image source={{ uri: coverUrl(g.coverPath) }} style={styles.cover} contentFit="cover" />
                      <View style={styles.rowText}>
                        <Text style={styles.rowTitle} numberOfLines={2}>
                          {g.episodeTitle}
                        </Text>
                        <Text style={styles.muted}>{bingoStatusText(g)}</Text>
                      </View>
                    </Pressable>
                    <Pressable onPress={() => confirmDelete(g)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Bingo zu ${g.episodeTitle} löschen`}>
                      <Text style={styles.delete}>Löschen</Text>
                    </Pressable>
                  </View>
                ))}
              </>
            ) : null}

            {screen.name === 'create' ? (
              <BoardEditor
                pickEpisode
                submitLabel="Speichern"
                onDirty={setDirty}
                onSubmit={async (fields, episodeId) => finishEditor(await createBingo(episodeId, fields), LIST)}
              />
            ) : null}

            {screen.name === 'invite' ? (
              <Invite
                friends={friends}
                onSent={(name) => {
                  go(LIST);
                  setNotice(`Deine Einladung an ${name} ist raus.`);
                  void load();
                }}
              />
            ) : null}

            {game ? (
              <>
                <View style={styles.gameHead}>
                  <Image source={{ uri: coverUrl(game.coverPath) }} style={styles.cover} contentFit="cover" />
                  <Text style={[styles.rowTitle, styles.rowText]} numberOfLines={2}>
                    {game.episodeTitle}
                  </Text>
                </View>
                {game.fields ? (
                  <PlayBoard game={game} onToggle={(field) => void toggle(game, field)} />
                ) : (
                  <BoardEditor
                    submitLabel="Jetzt spielen"
                    onDirty={setDirty}
                    onSubmit={async (fields) => finishEditor(await startBingo(game.id, fields), screen)}
                  />
                )}
              </>
            ) : null}
            {screen.name === 'game' && !game && games ? <Text style={styles.status}>Dieses Bingo gibt es nicht mehr.</Text> : null}
            {screen.name === 'game' && !games && !error ? <ActivityIndicator color={colors.accent} /> : null}

            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Pressable onPress={back} accessibilityRole="button">
              <Text style={styles.close}>{screen.name === 'list' || gameId ? 'Schließen' : 'Zurück'}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: SIDE, paddingVertical: 16 },
  sheet: { width: '100%', maxWidth: MAX_WIDTH, maxHeight: '88%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  content: { padding: PADDING, gap: 12 },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  label: { fontSize: 14, fontWeight: '600', color: colors.textSoft },
  button: { backgroundColor: colors.accent, borderWidth: 1, borderColor: colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  secondary: { backgroundColor: colors.surfaceAlt, borderColor: colors.borderStrong },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  status: { fontSize: 15, color: colors.muted, textAlign: 'center' },
  muted: { fontSize: 14, color: colors.muted },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  success: { backgroundColor: colors.successBg, color: colors.successText, padding: 10, borderRadius: 8, fontSize: 15, overflow: 'hidden' },
  result: { backgroundColor: colors.successBg, color: colors.successText, padding: 12, borderRadius: 10, fontSize: 22, fontWeight: '800', textAlign: 'center', overflow: 'hidden' },
  resultLost: { backgroundColor: colors.dangerBg, color: colors.danger },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: CELL_GAP },
  cell: { borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.background },
  cellInput: { padding: 5, paddingTop: 5, fontSize: 12, textAlign: 'center', textAlignVertical: 'center' },
  cellFilled: { borderColor: colors.accent },
  playCell: { padding: 4, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontSize: 12, textAlign: 'center' },
  cellMarked: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  cellWinning: { backgroundColor: colors.successBg, borderColor: colors.success },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, backgroundColor: colors.background },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  gameHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  cover: { width: 48, height: 48, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  delete: { color: colors.danger, fontSize: 14, fontWeight: '600' },
  close: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
});
