import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Text, TextInput } from '@/components/Themed';
import { pickCover } from '@/lib/pickCover';
import { createPlaylist, PLAYLIST_TITLE_MAX_LENGTH } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Neue Playlist: Titel und auf Wunsch ein Coverbild. Mit episodeId kommt die Folge gleich hinein.
export function PlaylistForm({ episodeId, onCreated, onCancel }: { episodeId?: string; onCreated: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState('');
  const [cover, setCover] = useState('');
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
      if (picked) setCover(picked);
    } catch {
      setError('Dieses Bild konnte nicht geladen werden. Wähle bitte ein anderes.');
    }
    setPicking(false);
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    setError('');
    const res = await createPlaylist(title, cover, episodeId);
    setSaving(false);
    if (res.error) setError(res.error);
    else onCreated();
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
      <Text style={styles.label}>Coverbild (optional)</Text>
      <View style={styles.coverRow}>
        {cover ? <Image source={{ uri: `data:image/jpeg;base64,${cover}` }} style={styles.cover} contentFit="cover" /> : null}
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
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Playlist erstellen</Text>}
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
