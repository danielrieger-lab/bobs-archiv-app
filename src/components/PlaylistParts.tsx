import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { Text } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import type { Playlist, PlaylistEpisode } from '@/lib/playlists';
import { colors } from '@/lib/theme';

const FOLDER_BACK = '#C98A1B';
const FOLDER_FRONT = '#F2B84B';
const PAPER = '#F8FAFC';
const INK = '#14121F';

// Fallakte: gelbe Mappe mit Reiter und Papier, auf Wunsch mit Pluszeichen.
export function CaseFileIcon({ size, plus = false }: { size: number; plus?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path d="M4 12 C4 10 5 9 7 9 H18 L22 14 H41 C43 14 44 15 44 17 V38 C44 40 43 41 41 41 H7 C5 41 4 40 4 38 Z" fill={FOLDER_BACK} />
      <Path d="M9 13 H37 V34 H9 Z" fill={PAPER} transform="rotate(-3 24 24)" />
      <Path d="M4 21 H44 V38 C44 40 43 41 41 41 H7 C5 41 4 40 4 38 Z" fill={FOLDER_FRONT} />
      {plus ? <Path d="M24 25 V37 M18 31 H30" stroke={INK} strokeWidth={3.4} strokeLinecap="round" /> : null}
    </Svg>
  );
}

// Cover einer Playlist: das eigene Bild, sonst die Titelbilder der ersten Folgen, sonst eine leere Akte.
export function PlaylistCover({ playlist, size }: { playlist: Playlist; size: number }) {
  const box = { width: size, height: size, borderRadius: Math.max(6, size * 0.08) };
  if (playlist.cover) return <Image source={{ uri: playlist.cover }} style={[styles.cover, box]} contentFit="cover" />;
  const covers = playlist.episodes.map((e) => coverUrl(e.coverPath)).filter(Boolean);
  if (covers.length === 0) {
    return (
      <View style={[styles.cover, styles.empty, box]}>
        <CaseFileIcon size={size * 0.6} />
      </View>
    );
  }
  if (covers.length < 4) return <Image source={{ uri: covers[0] }} style={[styles.cover, box]} contentFit="cover" />;
  return (
    <View style={[styles.cover, styles.collage, box]}>
      {covers.slice(0, 4).map((uri, i) => (
        <Image key={i} source={{ uri }} style={styles.quarter} contentFit="cover" />
      ))}
    </View>
  );
}

// Folgen einer Playlist. Antippen öffnet die Folge, onRemove blendet "Entfernen" ein.
export function PlaylistEpisodes({
  episodes,
  onOpen,
  onRemove,
}: {
  episodes: PlaylistEpisode[];
  onOpen: (id: string) => void;
  onRemove?: (episode: PlaylistEpisode) => void;
}) {
  return episodes.map((e) => (
    <View key={e.id} style={styles.row}>
      <Pressable style={styles.rowMain} onPress={() => onOpen(e.id)} accessibilityRole="button" accessibilityLabel={`${e.title} öffnen`}>
        <Image source={{ uri: coverUrl(e.coverPath) }} style={styles.rowCover} contentFit="cover" />
        <Text style={styles.rowTitle} numberOfLines={2}>
          {e.title}
        </Text>
      </Pressable>
      {onRemove ? (
        <Pressable onPress={() => onRemove(e)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`${e.title} aus der Playlist entfernen`}>
          <Text style={styles.remove}>Entfernen</Text>
        </Pressable>
      ) : null}
    </View>
  ));
}

const styles = StyleSheet.create({
  cover: { backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  empty: { alignItems: 'center', justifyContent: 'center' },
  collage: { flexDirection: 'row', flexWrap: 'wrap' },
  quarter: { width: '50%', height: '50%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowCover: { width: 48, height: 48, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  rowTitle: { flex: 1, fontSize: 15 },
  remove: { color: colors.danger, fontSize: 14, fontWeight: '600' },
});
