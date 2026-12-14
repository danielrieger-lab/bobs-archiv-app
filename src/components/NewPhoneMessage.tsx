import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Text, TextInput } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import type { Friend } from '@/lib/friends';
import { fetchEpisodes, readEpisodesCache, type Row } from '@/lib/offline';
import { MESSAGE_MAX_LENGTH, sendPhoneMessage } from '@/lib/phoneMessages';
import { colors } from '@/lib/theme';

const MAX_RESULTS = 8;

// Popup "Neue Nachricht": Freund auswählen, Folge suchen, Nachricht anfügen, senden.
// Es wird bei jedem Öffnen neu eingehängt und startet daher leer.
export function NewPhoneMessage({ friends, onClose, onSent }: { friends: Friend[]; onClose: () => void; onSent: (name: string) => void }) {
  const [friendId, setFriendId] = useState(friends.length === 1 ? friends[0].id : '');
  const [episodes, setEpisodes] = useState<Row[]>([]);
  const [query, setQuery] = useState('');
  const [episode, setEpisode] = useState<Row | null>(null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      const cached = await readEpisodesCache();
      if (active && cached) setEpisodes(cached);
      if (cached?.length) return;
      const fresh = await fetchEpisodes();
      if (active && fresh.data) setEpisodes(fresh.data);
    })();
    return () => {
      active = false;
    };
  }, []);

  const q = query.trim().toLowerCase();
  const hits = q ? episodes.filter((e) => String(e.title ?? '').toLowerCase().includes(q)) : [];
  const friend = friends.find((f) => f.id === friendId);
  const canSend = !!friend && !!episode && !sending;

  const send = async () => {
    if (!friend || !episode) return;
    setSending(true);
    setError('');
    const message = await sendPhoneMessage(friend.id, episode.id as string, body);
    setSending(false);
    if (message) setError(message);
    else onSent(friend.name);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Neue Nachricht</Text>

            <Text style={styles.label}>An</Text>
            {friends.length === 0 ? (
              <Text style={styles.muted}>Füge zuerst auf der Seite „Social“ einen Freund hinzu.</Text>
            ) : (
              <View style={styles.chips}>
                {friends.map((f) => (
                  <Pressable
                    key={f.id}
                    style={[styles.chip, f.id === friendId && styles.chipActive]}
                    onPress={() => setFriendId(f.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: f.id === friendId }}
                  >
                    <Text style={[styles.chipText, f.id === friendId && styles.chipTextActive]}>{f.name}</Text>
                  </Pressable>
                ))}
              </View>
            )}

            <Text style={styles.label}>Folge</Text>
            {episode ? (
              <View style={[styles.episodeRow, styles.episodeChosen]}>
                <Image source={{ uri: coverUrl(episode.cover_path as string | null) }} style={styles.cover} contentFit="cover" />
                <Text style={styles.episodeTitle} numberOfLines={2}>
                  {episode.title as string}
                </Text>
                <Pressable onPress={() => setEpisode(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Andere Folge wählen">
                  <Text style={styles.link}>Ändern</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <TextInput
                  style={styles.input}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Folge suchen"
                  autoCorrect={false}
                  accessibilityLabel="Folge suchen"
                />
                {hits.slice(0, MAX_RESULTS).map((e) => (
                  <Pressable key={e.id as string} style={styles.episodeRow} onPress={() => setEpisode(e)} accessibilityRole="button">
                    <Image source={{ uri: coverUrl(e.cover_path as string | null) }} style={styles.cover} contentFit="cover" />
                    <Text style={styles.episodeTitle} numberOfLines={2}>
                      {e.title as string}
                    </Text>
                  </Pressable>
                ))}
                {q && hits.length === 0 ? <Text style={styles.muted}>Keine Folge gefunden.</Text> : null}
                {hits.length > MAX_RESULTS ? (
                  <Text style={styles.muted}>{hits.length - MAX_RESULTS} weitere Treffer. Gib mehr vom Titel ein.</Text>
                ) : null}
              </>
            )}

            <Text style={styles.label}>Nachricht (optional)</Text>
            <TextInput
              style={[styles.input, styles.body]}
              value={body}
              onChangeText={setBody}
              placeholder="Nachricht schreiben …"
              multiline
              maxLength={MESSAGE_MAX_LENGTH}
              accessibilityLabel="Nachricht"
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Pressable style={[styles.button, !canSend && styles.disabled]} onPress={send} disabled={!canSend} accessibilityRole="button">
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Senden</Text>}
            </Pressable>
            <Pressable onPress={onClose} disabled={sending} accessibilityRole="button">
              <Text style={styles.cancel}>Abbrechen</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 16 },
  sheet: { maxHeight: '90%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  content: { padding: 18, gap: 8 },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.textSoft, marginTop: 8 },
  muted: { fontSize: 14, color: colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingVertical: 8, paddingHorizontal: 14 },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  chipText: { fontSize: 15, color: colors.muted },
  chipTextActive: { color: colors.text, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: 10, padding: 10, fontSize: 16 },
  body: { minHeight: 90, textAlignVertical: 'top' },
  episodeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  episodeChosen: { borderWidth: 1, borderColor: colors.accent, borderRadius: 10, padding: 8 },
  cover: { width: 48, height: 48, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  episodeTitle: { flex: 1, fontSize: 15 },
  link: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 14 },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  cancel: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 8 },
});
