import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PlaylistForm } from '@/components/PlaylistForm';
import { LineIcon } from '@/components/PlaylistLibrary';
import { PlaylistCover } from '@/components/PlaylistParts';
import { Text } from '@/components/Themed';
import { episodeCountText, fetchPlaylists, setPlaylistEpisode, type Playlist } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Blaues Listensymbol mit Plus für die feste Kopfzeile der Folgenseite. Öffnet AddToPlaylist.
export function AddToPlaylistButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.icon, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Zu einer Playlist hinzufügen"
    >
      <LineIcon name="playlistAdd" size={28} color={colors.accent} />
    </Pressable>
  );
}

// Fenster, in dem man die Folge in Playlists legt oder wieder herausnimmt. Gehört in die Seite, nicht in die Kopfzeile.
export function AddToPlaylist({ episodeId, episodeTitle, onClose }: { episodeId: string; episodeTitle: string; onClose: () => void }) {
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    const res = await fetchPlaylists();
    if (res.data) setPlaylists(res.data.filter((p) => p.mine));
    setError(res.error);
  };

  useEffect(() => {
    let active = true;
    fetchPlaylists().then((res) => {
      if (!active) return;
      if (res.data) setPlaylists(res.data.filter((p) => p.mine));
      setError(res.error);
    });
    return () => {
      active = false;
    };
  }, []);

  const toggle = async (playlist: Playlist, on: boolean) => {
    if (busyId) return;
    setBusyId(playlist.id);
    const res = await setPlaylistEpisode(playlist.id, episodeId, on);
    await load();
    setBusyId('');
    if (res.error) setError(res.error);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => (creating ? setCreating(false) : onClose())}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>{creating ? 'Neue Playlist' : 'Zu Playlist hinzufügen'}</Text>
            <Text style={styles.episode} numberOfLines={2}>
              {episodeTitle}
            </Text>
            {creating ? (
              <PlaylistForm
                episodeId={episodeId}
                onSaved={() => {
                  setCreating(false);
                  void load();
                }}
                onCancel={() => setCreating(false)}
              />
            ) : (
              <>
                {error ? <Text style={styles.error}>{error}</Text> : null}
                {!playlists && !error ? <ActivityIndicator color={colors.accent} /> : null}
                {playlists?.length === 0 ? <Text style={styles.muted}>Du hast noch keine Playlist.</Text> : null}
                {(playlists ?? []).map((p) => {
                  const included = p.episodes.some((e) => e.id === episodeId);
                  return (
                    <Pressable
                      key={p.id}
                      style={[styles.row, included && styles.rowOn]}
                      onPress={() => void toggle(p, !included)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: included, busy: busyId === p.id }}
                      accessibilityLabel={p.title}
                    >
                      <PlaylistCover playlist={p} size={48} />
                      <View style={styles.rowText}>
                        <Text style={styles.rowTitle} numberOfLines={2}>
                          {p.title}
                        </Text>
                        <Text style={styles.count}>{episodeCountText(p.episodes.length)}</Text>
                      </View>
                      {busyId === p.id ? (
                        <ActivityIndicator color={colors.accent} />
                      ) : (
                        <Svg width={26} height={26} viewBox="0 0 26 26">
                          <Path
                            d={included ? 'M5 13.5 L11 19 L21 7.5' : 'M13 5 V21 M5 13 H21'}
                            stroke={included ? colors.success : colors.muted}
                            strokeWidth={3}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            fill="none"
                          />
                        </Svg>
                      )}
                    </Pressable>
                  );
                })}
                <Pressable style={styles.button} onPress={() => setCreating(true)} accessibilityRole="button">
                  <Text style={styles.buttonText}>Neue Playlist</Text>
                </Pressable>
                <Pressable onPress={onClose} accessibilityRole="button">
                  <Text style={styles.close}>Fertig</Text>
                </Pressable>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 480, maxHeight: '85%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  content: { padding: 18, gap: 12 },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  episode: { fontSize: 15, color: colors.muted, textAlign: 'center' },
  muted: { fontSize: 14, color: colors.muted, textAlign: 'center' },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10, backgroundColor: colors.background },
  rowOn: { borderColor: colors.success },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  count: { fontSize: 13, color: colors.muted },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  close: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
});
