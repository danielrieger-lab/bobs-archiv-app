import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { PlaylistCover, PlaylistEpisodes } from '@/components/PlaylistParts';
import { Text } from '@/components/Themed';
import { episodeCountText, fetchReceivedPlaylist, followPlaylist, type Playlist } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Eine Playlist aus der Telefonlawine: ansehen und in die eigene Übersicht aufnehmen.
// Es ist die Playlist des Freundes, spätere Änderungen erscheinen also auch hier.
export function ReceivedPlaylist({
  id,
  sender,
  saved,
  onSaved,
  onEpisode,
  onClose,
}: {
  id: string;
  sender: string;
  saved: boolean;
  onSaved: () => void;
  onEpisode: (id: string) => void;
  onClose: () => void;
}) {
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetchReceivedPlaylist(id).then((res) => {
      if (!active) return;
      setPlaylist(res.data);
      setError(res.error);
    });
    return () => {
      active = false;
    };
  }, [id]);

  const save = async () => {
    setSaving(true);
    setError('');
    const res = await followPlaylist(id, true);
    setSaving(false);
    if (res.error) setError(res.error);
    else onSaved();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content}>
            {playlist ? (
              <>
                <View style={styles.head}>
                  <PlaylistCover playlist={playlist} size={110} />
                  <View style={styles.headText}>
                    <Text style={styles.title}>{playlist.title}</Text>
                    <Text style={styles.muted}>{episodeCountText(playlist.episodes.length)}</Text>
                    <Text style={styles.muted}>Von {sender}</Text>
                  </View>
                </View>
                {playlist.description ? <Text style={styles.description}>{playlist.description}</Text> : null}
                {saved ? (
                  <Text style={styles.success}>Liegt in deinen Playlists.</Text>
                ) : (
                  <Pressable style={[styles.button, saving && styles.disabled]} onPress={save} disabled={saving} accessibilityRole="button">
                    {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Zu meinen Playlists hinzufügen</Text>}
                  </Pressable>
                )}
                <PlaylistEpisodes episodes={playlist.episodes} onOpen={onEpisode} />
              </>
            ) : !error ? (
              <ActivityIndicator color={colors.accent} />
            ) : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Pressable onPress={onClose} accessibilityRole="button">
              <Text style={styles.close}>Schließen</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 520, maxHeight: '85%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  content: { padding: 18, gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headText: { flex: 1, gap: 4 },
  title: { fontSize: 20, fontWeight: '800' },
  description: { fontSize: 14, lineHeight: 20, color: colors.textSoft },
  muted: { fontSize: 14, color: colors.muted },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  success: { backgroundColor: colors.successBg, color: colors.successText, padding: 10, borderRadius: 8, fontSize: 15, textAlign: 'center', overflow: 'hidden' },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  close: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
});
