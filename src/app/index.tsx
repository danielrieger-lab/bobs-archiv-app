import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';

type Episode = { id: string; type: string; title: string; release_year: number | null };

const TYPE_LABEL: Record<string, string> = { episode: 'Folge', special: 'Special', kurz: 'Kurzgeschichte' };

export default function EpisodeList() {
  const router = useRouter();
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [rated, setRated] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Lädt die Liste jedes Mal neu, wenn der Bildschirm wieder sichtbar wird (z. B. nach dem Speichern).
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const { data: sessionData } = await supabase.auth.getSession();
        const userId = sessionData.session?.user.id;
        if (!userId) return;

        const [eps, mine] = await Promise.all([
          supabase
            .from('episodes')
            .select('id,type,title,release_year')
            .order('release_date', { ascending: true, nullsFirst: false })
            .order('id'),
          supabase.from('ratings').select('episode_id').eq('user_id', userId),
        ]);
        if (!active) return;

        if (eps.error || mine.error) {
          setError((eps.error ?? mine.error)!.message);
        } else {
          setError('');
          setEpisodes(eps.data as Episode[]);
          setRated(new Set((mine.data ?? []).map((r) => r.episode_id as string)));
        }
        setLoading(false);
      })();
      return () => {
        active = false;
      };
    }, []),
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return episodes;
    return episodes.filter((e) => e.title.toLowerCase().includes(q) || e.id.toLowerCase() === q);
  }, [episodes, query]);

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => supabase.auth.signOut()}>
              <Text style={styles.signOut}>Abmelden</Text>
            </Pressable>
          ),
        }}
      />
      <TextInput
        style={styles.search}
        placeholder="Folge suchen …"
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
      />
      {loading ? <ActivityIndicator style={{ marginTop: 24 }} /> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => router.push(`/episode/${item.id}`)}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowSub}>
                {TYPE_LABEL[item.type] ?? item.type}
                {item.release_year ? ` · ${item.release_year}` : ''}
              </Text>
            </View>
            {rated.has(item.id) ? <Text style={styles.check}>✓</Text> : null}
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  search: { margin: 12, borderWidth: 1, borderColor: '#bbb', borderRadius: 8, padding: 10, fontSize: 16 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#ccc' },
  rowTitle: { fontSize: 16, fontWeight: '500' },
  rowSub: { fontSize: 13, color: '#666', marginTop: 2 },
  check: { fontSize: 20, color: '#1f8a3b', marginLeft: 8 },
  signOut: { color: '#1f4e8c', fontSize: 16 },
  error: { color: '#b00020', marginHorizontal: 12 },
});
