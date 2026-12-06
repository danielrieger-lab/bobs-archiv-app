import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text, TextInput } from '@/components/Themed';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';
import { useFocusEffect } from 'expo-router';
import { getCurrentUserId, isNetworkError } from '@/lib/offline';
import {
  BINGO_SIZE,
  deleteBingoCard,
  emptyDraft,
  fetchBingoCards,
  readBingoCache,
  saveBingoCard,
  type BingoCard,
  type BingoDraft,
} from '@/lib/bingo';

const GRID = Array.from({ length: BINGO_SIZE }, (_, i) => i);
const noMarks = () => GRID.map(() => false);

export default function BingoScreen() {
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const editorY = useRef(0);

  const [userId, setUserId] = useState('');
  const [cards, setCards] = useState<BingoCard[]>([]);
  const [draft, setDraft] = useState<BingoDraft>(emptyDraft());
  const [activeId, setActiveId] = useState('');
  const [marks, setMarks] = useState<boolean[]>(noMarks());
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);

  // Karten laden: erst aus dem Zwischenspeicher, dann vom Server.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const uid = await getCurrentUserId();
        if (!active) return;
        if (!uid) {
          setOffline(true);
          setLoading(false);
          return;
        }
        setUserId(uid);
        const cached = await readBingoCache(uid);
        if (!active) return;
        if (cached) {
          setCards(cached);
          setLoading(false);
        }
        const res = await fetchBingoCards(uid);
        if (!active) return;
        if (res.data) {
          setCards(res.data);
          setOffline(false);
        } else if (isNetworkError(res.error)) {
          setOffline(true);
        } else {
          setMessage(`Karten konnten nicht geladen werden: ${res.error}`);
        }
        setLoading(false);
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  const activeCard = cards.find((c) => c.id === activeId);
  const markedCount = marks.filter(Boolean).length;
  const hasWon = markedCount === BINGO_SIZE;

  // Spielraster: 4 Spalten wie in der PWA
  const playCell = (width - 32 - 8 * 3) / 4;
  // Editor: 2 Spalten, damit die Felder auf dem Handy bequem zu tippen sind
  const editCell = (width - 32 - 8) / 2;

  const updateField = (index: number, value: string) => {
    setDraft((current) => {
      const fields = current.fields.slice();
      fields[index] = value;
      return { ...current, fields };
    });
  };

  const startNew = () => {
    setDraft(emptyDraft());
    setMessage('');
  };

  const startEdit = (card: BingoCard) => {
    setDraft({ id: card.id, title: card.title, fields: card.fields.slice() });
    setMessage('');
    scrollRef.current?.scrollTo({ y: Math.max(0, editorY.current - 8), animated: true });
  };

  const saveCard = async () => {
    const title = draft.title.trim();
    if (!title) {
      setMessage('Bitte gib deiner Bingocard einen Titel.');
      return;
    }
    if (!draft.fields.some((f) => f.trim().length > 0)) {
      setMessage('Bitte fülle mindestens ein Feld aus.');
      return;
    }
    if (!userId) {
      setMessage('Zum Speichern brauchst du eine Internetverbindung.');
      return;
    }
    setBusy(true);
    const res = await saveBingoCard(userId, draft, cards);
    setBusy(false);
    if (res.data) {
      setCards(res.data);
      setDraft(emptyDraft());
      setMessage('Bingocard gespeichert. Du kannst sie jetzt in der Liste spielen.');
    } else {
      setMessage(
        res.offline
          ? 'Zum Speichern brauchst du eine Internetverbindung.'
          : `Speichern fehlgeschlagen: ${res.error}`,
      );
    }
  };

  const play = (card: BingoCard) => {
    setActiveId(card.id);
    setMarks(noMarks());
    setMessage(`"${card.title}" ist jetzt zum Spielen geöffnet.`);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const toggleCell = (index: number) => {
    setMarks((current) => current.map((m, i) => (i === index ? !m : m)));
  };

  const resetGame = () => {
    setMarks(noMarks());
    setMessage('Bingo-Feld wurde zurückgesetzt.');
  };

  const confirmDelete = (card: BingoCard) => {
    Alert.alert(`"${card.title}" löschen?`, 'Die Karte wird endgültig entfernt.', [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          const res = await deleteBingoCard(userId, card.id, cards);
          if (res.data) {
            setCards(res.data);
            if (draft.id === card.id) setDraft(emptyDraft());
            if (activeId === card.id) setActiveId('');
            setMessage('Bingocard gelöscht.');
          } else {
            setMessage(
              res.offline ? 'Zum Löschen brauchst du eine Internetverbindung.' : `Löschen fehlgeschlagen: ${res.error}`,
            );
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

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.screen}
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      {offline ? (
        <Text style={styles.banner}>
          Offline – gespeicherte Karten bleiben sichtbar. Zum Anlegen, Ändern und Löschen brauchst du Internet.
        </Text>
      ) : null}
      {message ? <Text style={[styles.message, hasWon && activeCard ? styles.win : null]}>{message}</Text> : null}

      {/* Spielmodus */}
      <View style={styles.sectionHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.h2}>{activeCard ? activeCard.title : 'Spielmodus'}</Text>
          <Text style={styles.muted}>
            {activeCard ? `${markedCount}/${BINGO_SIZE} markiert` : 'Wähle eine gespeicherte Karte zum Spielen.'}
          </Text>
        </View>
        <Pressable
          style={[styles.secondaryButton, !activeCard && styles.disabled]}
          onPress={resetGame}
          disabled={!activeCard}
        >
          <Text style={styles.secondaryText}>Zurücksetzen</Text>
        </Pressable>
      </View>

      {activeCard ? (
        <>
          <View style={styles.playGrid}>
            {GRID.map((index) => (
              <Pressable
                key={index}
                onPress={() => toggleCell(index)}
                style={[styles.playCell, { width: playCell, height: playCell }, marks[index] && styles.playCellMarked]}
              >
                <Text
                  style={[styles.playCellText, marks[index] && styles.playCellTextMarked]}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                  numberOfLines={5}
                >
                  {activeCard.fields[index] || `Feld ${index + 1}`}
                </Text>
              </Pressable>
            ))}
          </View>
          {hasWon ? (
            <Text style={styles.winBanner}>Bingo! Alle Felder sind markiert.</Text>
          ) : (
            <Text style={styles.muted}>Markiere Felder, sobald sie passieren.</Text>
          )}
        </>
      ) : (
        <Text style={styles.empty}>Noch keine Karte zum Spielen ausgewählt.</Text>
      )}

      {/* Gespeicherte Karten */}
      <Text style={[styles.h2, { marginTop: 24 }]}>Gespeicherte Karten</Text>
      {cards.length === 0 ? (
        <Text style={styles.empty}>Noch keine Bingocards gespeichert.</Text>
      ) : (
        cards.map((card) => (
          <View key={card.id} style={[styles.card, activeId === card.id && styles.cardActive]}>
            <View style={styles.cardMeta}>
              <Text style={styles.cardTitle}>{card.title}</Text>
              <Text style={styles.muted}>{card.fields.filter((f) => f.trim().length > 0).length}/16 Felder</Text>
            </View>
            <View style={styles.cardActions}>
              <Pressable style={styles.primaryButton} onPress={() => play(card)}>
                <Text style={styles.primaryText}>Spielen</Text>
              </Pressable>
              <Pressable style={styles.secondaryButton} onPress={() => startEdit(card)}>
                <Text style={styles.secondaryText}>Bearbeiten</Text>
              </Pressable>
              <Pressable style={styles.secondaryButton} onPress={() => confirmDelete(card)}>
                <Text style={[styles.secondaryText, { color: colors.danger }]}>Löschen</Text>
              </Pressable>
            </View>
          </View>
        ))
      )}

      {/* Editor */}
      <View onLayout={(e) => (editorY.current = e.nativeEvent.layout.y)} style={{ marginTop: 24 }}>
        <Text style={styles.h2}>{draft.id ? 'Bingocard bearbeiten' : 'Neue Bingocard'}</Text>

        <Text style={styles.label}>Titel</Text>
        <TextInput
          style={styles.input}
          value={draft.title}
          onChangeText={(title) => setDraft((current) => ({ ...current, title }))}
          placeholder="z. B. Grusel-Bingo"
        />

        <View style={styles.editGrid}>
          {GRID.map((index) => (
            <View key={index} style={{ width: editCell }}>
              <Text style={styles.cellLabel}>Feld {index + 1}</Text>
              <TextInput
                style={[styles.input, styles.cellInput]}
                value={draft.fields[index] ?? ''}
                onChangeText={(value) => updateField(index, value)}
                placeholder="Text …"
                multiline
              />
            </View>
          ))}
        </View>

        <View style={styles.cardActions}>
          <Pressable style={styles.primaryButton} onPress={saveCard} disabled={busy}>
            {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Speichern</Text>}
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={startNew}>
            <Text style={styles.secondaryText}>Neu</Text>
          </Pressable>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 10, paddingBottom: FLOATING_BAR_CLEARANCE + 16 },
  h2: { fontSize: 20, fontWeight: '700' },
  label: { fontSize: 15, fontWeight: '600', marginTop: 10, marginBottom: 4 },
  muted: { color: colors.muted, fontSize: 14 },
  empty: { color: colors.muted, fontSize: 15 },
  banner: { backgroundColor: colors.warnBg, color: colors.warnText, padding: 10, borderRadius: 8, fontSize: 14, overflow: 'hidden' },
  message: { backgroundColor: colors.infoBg, color: colors.infoText, padding: 10, borderRadius: 8, fontSize: 14, overflow: 'hidden' },
  win: { backgroundColor: colors.successBg, color: colors.successText, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  playGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  playCell: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCellMarked: { backgroundColor: '#166534', borderColor: colors.success },
  playCellText: { color: '#fff', fontWeight: '700', textAlign: 'center', fontSize: 13 },
  playCellTextMarked: { color: '#dcfce7', textDecorationLine: 'line-through' },
  winBanner: { color: colors.successText, fontWeight: '800', fontSize: 17 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12, gap: 10, backgroundColor: colors.surface },
  cardActive: { borderColor: colors.accent, backgroundColor: colors.infoBg },
  cardMeta: { gap: 2 },
  cardTitle: { fontSize: 16, fontWeight: '700' },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  primaryButton: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  secondaryButton: { borderWidth: 1, borderColor: colors.accent, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 10, padding: 10, fontSize: 16 },
  editGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  cellLabel: { fontSize: 13, color: colors.muted, marginBottom: 2 },
  cellInput: { minHeight: 64, textAlignVertical: 'top' },
});
