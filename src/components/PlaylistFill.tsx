import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Path } from 'react-native-svg';
import { Text, TextInput } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import { fetchEpisodes, readEpisodesCache, type Row } from '@/lib/offline';
import { episodeCountText, setPlaylistEpisode, type Playlist } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Eigene Playlist mit Folgen befüllen: suchen und antippen, nochmal antippen nimmt die Folge wieder heraus.
// Jede Änderung wird sofort gespeichert. onDone wird erst aufgerufen, wenn alles übertragen ist.
export function PlaylistFill({ playlist, onDone }: { playlist: Playlist; onDone: () => void }) {
  const [episodes, setEpisodes] = useState<Row[] | null>(null);
  const [query, setQuery] = useState('');
  const [included, setIncluded] = useState(() => new Set(playlist.episodes.map((e) => e.id)));
  const [error, setError] = useState('');
  const [finishing, setFinishing] = useState(false);
  // Nacheinander speichern, damit die Folgen in der angetippten Reihenfolge in der Playlist stehen.
  const queue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    (async () => {
      const cached = await readEpisodesCache();
      if (active && cached?.length) setEpisodes(cached);
      if (cached?.length) return;
      const fresh = await fetchEpisodes();
      if (!active) return;
      setEpisodes(fresh.data ?? []);
      if (!fresh.data) setError('Die Folgen konnten nicht geladen werden. Prüfe dein Internet.');
    })();
    return () => {
      active = false;
    };
  }, []);

  const mark = (id: string, on: boolean) =>
    setIncluded((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggle = (id: string, on: boolean) => {
    setError('');
    mark(id, on);
    queue.current = queue.current.then(async () => {
      const res = await setPlaylistEpisode(playlist.id, id, on);
      if (!res.error) return;
      mark(id, !on);
      setError(res.error);
    });
  };

  const finish = async () => {
    setFinishing(true);
    await queue.current;
    onDone();
  };

  const q = query.trim().toLowerCase();
  const hits = (episodes ?? []).filter((e) => !q || String(e.title ?? '').toLowerCase().includes(q));

  return (
    <View style={styles.content}>
      <Text style={styles.title}>Folgen hinzufügen</Text>
      <Text style={styles.sub} numberOfLines={1}>
        {playlist.title} · {episodeCountText(included.size)}
      </Text>
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={setQuery}
        placeholder="Folge suchen"
        autoCorrect={false}
        clearButtonMode="while-editing"
        accessibilityLabel="Folge suchen"
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        style={styles.list}
        data={hits}
        extraData={included}
        keyExtractor={(e) => String(e.id)}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={episodes ? <Text style={styles.sub}>Keine Folge gefunden.</Text> : <ActivityIndicator color={colors.accent} />}
        renderItem={({ item }) => {
          const id = String(item.id);
          const on = included.has(id);
          return (
            <Pressable
              style={styles.row}
              onPress={() => toggle(id, !on)}
              disabled={finishing}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={String(item.title ?? '')}
            >
              <Image source={{ uri: coverUrl(item.cover_path as string | null) }} style={styles.cover} contentFit="cover" />
              <Text style={styles.rowTitle} numberOfLines={2}>
                {String(item.title ?? '')}
              </Text>
              <Svg width={26} height={26} viewBox="0 0 26 26">
                <Path
                  d={on ? 'M5 13.5 L11 19 L21 7.5' : 'M13 5 V21 M5 13 H21'}
                  stroke={on ? colors.success : colors.muted}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
              </Svg>
            </Pressable>
          );
        }}
      />
      <Pressable style={styles.button} onPress={finish} disabled={finishing} accessibilityRole="button">
        {finishing ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Fertig</Text>}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 16, gap: 10 },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  sub: { fontSize: 14, color: colors.muted, textAlign: 'center' },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: 10, padding: 10, fontSize: 16 },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  list: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  cover: { width: 48, height: 48, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  rowTitle: { flex: 1, fontSize: 15 },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
