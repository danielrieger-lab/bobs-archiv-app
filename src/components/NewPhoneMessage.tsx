import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { EpisodePicker, FriendPicker } from '@/components/FriendEpisodePicker';
import { PlaylistPicker } from '@/components/PlaylistPicker';
import { Text, TextInput } from '@/components/Themed';
import type { Friend } from '@/lib/friends';
import type { Row } from '@/lib/offline';
import { MESSAGE_MAX_LENGTH, sendPhoneMessage } from '@/lib/phoneMessages';
import { sendPlaylist, type Playlist } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Popup "Neue Nachricht": Freund auswählen, Folge oder Playlist wählen, Nachricht anfügen, senden.
// Mit playlist ist die Playlist schon ausgewählt.
// Es wird bei jedem Öffnen neu eingehängt und startet daher leer.
export function NewPhoneMessage({
  friends,
  playlist: preset,
  onClose,
  onSent,
}: {
  friends: Friend[];
  playlist?: Playlist;
  onClose: () => void;
  onSent: (name: string) => void;
}) {
  const [friendId, setFriendId] = useState(friends.length === 1 ? friends[0].id : '');
  const [kind, setKind] = useState<'episode' | 'playlist'>(preset ? 'playlist' : 'episode');
  const [episode, setEpisode] = useState<Row | null>(null);
  const [playlist, setPlaylist] = useState<Playlist | null>(preset ?? null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const friend = friends.find((f) => f.id === friendId);
  const canSend = !!friend && !!(kind === 'episode' ? episode : playlist) && !sending;

  const send = async () => {
    if (!friend || !canSend) return;
    setSending(true);
    setError('');
    const message =
      kind === 'playlist'
        ? (await sendPlaylist(friend.id, playlist?.id ?? '', body)).error
        : await sendPhoneMessage(friend.id, episode?.id as string, body);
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
            <FriendPicker friends={friends} value={friendId} onChange={setFriendId} />

            <View style={styles.kinds} accessibilityRole="radiogroup">
              {(
                [
                  ['episode', 'Folge'],
                  ['playlist', 'Playlist'],
                ] as const
              ).map(([value, label]) => (
                <Pressable
                  key={value}
                  style={[styles.kind, kind === value && styles.kindActive]}
                  onPress={() => setKind(value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: kind === value }}
                >
                  <Text style={[styles.kindText, kind === value && styles.kindTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {kind === 'episode' ? (
              <EpisodePicker value={episode} onChange={setEpisode} />
            ) : (
              <PlaylistPicker value={playlist} onChange={setPlaylist} />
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
  kinds: { flexDirection: 'row', gap: 6, padding: 4, marginTop: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
  kind: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 9 },
  kindActive: { backgroundColor: colors.accent },
  kindText: { fontSize: 15, fontWeight: '600', color: colors.textSoft },
  kindTextActive: { color: '#fff', fontWeight: '800' },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: 10, padding: 10, fontSize: 16 },
  body: { minHeight: 90, textAlignVertical: 'top' },
  error: { color: colors.danger, fontSize: 14 },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  cancel: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 8 },
});
