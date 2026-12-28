import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { PlaylistCover } from '@/components/PlaylistParts';
import { Text } from '@/components/Themed';
import { episodeCountText, fetchPlaylists, type Playlist } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Eine eigene Playlist zum Verschicken auswählen. Leere Playlists fehlen hier.
export function PlaylistPicker({ value, onChange }: { value: Playlist | null; onChange: (playlist: Playlist | null) => void }) {
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchPlaylists().then((res) => {
      if (!active) return;
      if (res.data) setPlaylists(res.data.filter((p) => p.mine && p.episodes.length > 0));
      setError(res.error);
    });
    return () => {
      active = false;
    };
  }, []);

  const label = (p: Playlist) => (
    <>
      <PlaylistCover playlist={p} size={48} />
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={2}>
          {p.title}
        </Text>
        <Text style={styles.muted}>{episodeCountText(p.episodes.length)}</Text>
      </View>
    </>
  );

  if (value) {
    return (
      <View style={[styles.row, styles.chosen]}>
        {label(value)}
        <Pressable onPress={() => onChange(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Andere Playlist wählen">
          <Text style={styles.link}>Ändern</Text>
        </Pressable>
      </View>
    );
  }
  if (error) return <Text style={styles.error}>{error}</Text>;
  if (!playlists) return <ActivityIndicator color={colors.accent} />;
  if (playlists.length === 0) return <Text style={styles.muted}>Du hast noch keine Playlist mit Folgen.</Text>;
  return playlists.map((p) => (
    <Pressable key={p.id} style={styles.row} onPress={() => onChange(p)} accessibilityRole="button" accessibilityLabel={p.title}>
      {label(p)}
    </Pressable>
  ));
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  chosen: { borderWidth: 1, borderColor: colors.accent, borderRadius: 10, padding: 8 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '600' },
  muted: { fontSize: 14, color: colors.muted },
  error: { color: colors.danger, fontSize: 14 },
  link: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
});
