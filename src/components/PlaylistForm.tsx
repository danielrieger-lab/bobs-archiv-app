import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Text, TextInput } from '@/components/Themed';
import { pickCover } from '@/lib/pickCover';
import { createPlaylist, PLAYLIST_DESCRIPTION_MAX_LENGTH, PLAYLIST_TITLE_MAX_LENGTH, updatePlaylist, type Playlist } from '@/lib/playlists';
import { colors } from '@/lib/theme';

const PREFIX = 'data:image/jpeg;base64,';

// Titel und auf Wunsch Beschreibung und Coverbild: für eine neue Playlist (mit episodeId kommt die Folge gleich hinein)
// oder zum Ändern einer vorhandenen (playlist).
export function PlaylistForm({
  playlist,
  episodeId,
  onSaved,
  onCancel,
}: {
  playlist?: Playlist;
  episodeId?: string;
  onSaved: (id: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(playlist?.title ?? '');
  const [description, setDescription] = useState(playlist?.description ?? '');
  const [cover, setCover] = useState(playlist?.cover ?? ''); // data-URI
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const busy = picking || saving;
  const canSave = title.trim() !== '' && !busy;

  const choose = async () => {
    setPicking(true);
    setError('');
    try {
      const picked = await pickCover();
      if (picked) setCover(PREFIX + picked);
    } catch {
      setError('Dieses Bild konnte nicht geladen werden. Wähle bitte ein anderes.');
    }
    setPicking(false);
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    const base64 = cover.replace(PREFIX, '');
    const res = playlist
      ? await updatePlaylist(playlist.id, title, description, cover === playlist.cover ? null : base64)
      : await createPlaylist(title, description, base64, episodeId);
    setSaving(false);
    if (res.error) setError(res.error);
    else onSaved(res.id);
  };

  return (
    <>
      <Text style={styles.label}>Titel</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        placeholder="z. B. Zum Einschlafen"
        maxLength={PLAYLIST_TITLE_MAX_LENGTH}
        returnKeyType="done"
        accessibilityLabel="Titel der Playlist"
      />
      <Text style={styles.label}>Beschreibung (optional)</Text>
      <TextInput
        style={[styles.input, styles.description]}
        value={description}
        onChangeText={setDescription}
        placeholder="Worum geht es in dieser Playlist?"
        maxLength={PLAYLIST_DESCRIPTION_MAX_LENGTH}
        multiline
        accessibilityLabel="Beschreibung der Playlist"
      />
      <Text style={styles.label}>Coverbild (optional)</Text>
      <View style={styles.coverRow}>
        {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" /> : null}
        <View style={styles.coverActions}>
          <Pressable style={[styles.button, styles.secondary, busy && styles.disabled]} onPress={choose} disabled={busy} accessibilityRole="button">
            {picking ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{cover ? 'Anderes Bild' : 'Bild auswählen'}</Text>}
          </Pressable>
          {cover ? (
            <Pressable onPress={() => setCover('')} disabled={busy} accessibilityRole="button">
              <Text style={styles.link}>Bild entfernen</Text>
            </Pressable>
          ) : (
            <Text style={styles.muted}>Ohne Bild erscheinen die Titelbilder deiner Folgen.</Text>
          )}
        </View>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={[styles.button, !canSave && styles.disabled]} onPress={save} disabled={!canSave} accessibilityRole="button">
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>{playlist ? 'Speichern' : 'Playlist erstellen'}</Text>}
      </Pressable>
      <Pressable onPress={onCancel} disabled={busy} accessibilityRole="button">
        <Text style={styles.link}>Abbrechen</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '600', color: colors.textSoft },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: 10, padding: 10, fontSize: 16 },
  description: { minHeight: 80, textAlignVertical: 'top' },
  coverRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cover: { width: 96, height: 96, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  coverActions: { flex: 1, gap: 6 },
  button: { backgroundColor: colors.accent, borderWidth: 1, borderColor: colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  secondary: { backgroundColor: colors.surfaceAlt, borderColor: colors.borderStrong },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  muted: { fontSize: 13, color: colors.muted },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  link: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
});
