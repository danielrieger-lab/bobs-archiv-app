import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Text, TextInput } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import type { Friend } from '@/lib/friends';
import { fetchEpisodes, readEpisodesCache, type Row } from '@/lib/offline';
import { colors } from '@/lib/theme';

const MAX_RESULTS = 8;

// Einen Freund aus der Freundesliste auswählen.
export function FriendPicker({ friends, value, onChange }: { friends: Friend[]; value: string; onChange: (id: string) => void }) {
  if (friends.length === 0) return <Text style={styles.muted}>Füge zuerst auf der Seite „Social“ einen Freund hinzu.</Text>;
  return (
    <View style={styles.chips}>
      {friends.map((f) => (
        <Pressable
          key={f.id}
          style={[styles.chip, f.id === value && styles.chipActive]}
          onPress={() => onChange(f.id)}
          accessibilityRole="radio"
          accessibilityState={{ checked: f.id === value }}
        >
          <Text style={[styles.chipText, f.id === value && styles.chipTextActive]}>{f.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Eine Folge über die Suche auswählen.
export function EpisodePicker({ value, onChange }: { value: Row | null; onChange: (episode: Row | null) => void }) {
  const [episodes, setEpisodes] = useState<Row[]>([]);
  const [query, setQuery] = useState('');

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

  if (value) {
    return (
      <View style={[styles.row, styles.chosen]}>
        <Image source={{ uri: coverUrl(value.cover_path as string | null) }} style={styles.cover} contentFit="cover" />
        <Text style={styles.title} numberOfLines={2}>
          {value.title as string}
        </Text>
        <Pressable onPress={() => onChange(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Andere Folge wählen">
          <Text style={styles.link}>Ändern</Text>
        </Pressable>
      </View>
    );
  }
  return (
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
        <Pressable key={e.id as string} style={styles.row} onPress={() => onChange(e)} accessibilityRole="button">
          <Image source={{ uri: coverUrl(e.cover_path as string | null) }} style={styles.cover} contentFit="cover" />
          <Text style={styles.title} numberOfLines={2}>
            {e.title as string}
          </Text>
        </Pressable>
      ))}
      {q && hits.length === 0 ? <Text style={styles.muted}>Keine Folge gefunden.</Text> : null}
      {hits.length > MAX_RESULTS ? (
        <Text style={styles.muted}>{hits.length - MAX_RESULTS} weitere Treffer. Gib mehr vom Titel ein.</Text>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: 14, color: colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingVertical: 8, paddingHorizontal: 14 },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  chipText: { fontSize: 15, color: colors.muted },
  chipTextActive: { color: colors.text, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: 10, padding: 10, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  chosen: { borderWidth: 1, borderColor: colors.accent, borderRadius: 10, padding: 8 },
  cover: { width: 48, height: 48, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  title: { flex: 1, fontSize: 15 },
  link: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
});
