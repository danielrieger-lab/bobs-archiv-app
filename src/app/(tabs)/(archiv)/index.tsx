import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { HourglassBadge } from '@/components/HourglassBadge';
import { Text, TextInput } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import {
  fetchEpisodes,
  fetchMyRatings,
  flushOutbox,
  getCurrentUserId,
  isNetworkError,
  pendingEpisodeIds,
  readEpisodesCache,
  readMyRatings,
  signOutLocal,
  subscribeOffline,
} from '@/lib/offline';
import { colors } from '@/lib/theme';

type Episode = { id: string; type: string; title: string; release_year: number | null; cover_path: string | null };

const COLUMNS = 3;
const GAP = 6;
const PADDING = 6;
const NO_CONNECTION = 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.';

// Cover, die schon im Hintergrund geladen wurden (damit sie auch offline da sind).
const prefetched = new Set<string>();

export default function EpisodeList() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [rated, setRated] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const size = Math.floor((width - PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS);

  // Lädt die Liste, sobald der Bildschirm sichtbar wird: erst aus dem Zwischenspeicher (sofort),
  // dann vom Server (aktualisiert die Anzeige und den Zwischenspeicher).
  useFocusEffect(
    useCallback(() => {
      let active = true;

      const refreshLocal = async () => {
        const uid = await getCurrentUserId();
        if (!uid) return;
        const [ratings, pend] = await Promise.all([readMyRatings(uid), pendingEpisodeIds(uid)]);
        if (!active) return;
        setRated(new Set(Object.keys(ratings)));
        setPending(pend);
      };

      (async () => {
        const uid = await getCurrentUserId();
        if (!active) return;
        if (!uid) {
          setError(NO_CONNECTION);
          setLoading(false);
          return;
        }

        // 1) Sofort aus dem Zwischenspeicher anzeigen.
        const [cachedEpisodes, cachedRatings, pend] = await Promise.all([
          readEpisodesCache(),
          readMyRatings(uid),
          pendingEpisodeIds(uid),
        ]);
        if (!active) return;
        if (cachedEpisodes) {
          setEpisodes(cachedEpisodes as Episode[]);
          setRated(new Set(Object.keys(cachedRatings)));
          setPending(pend);
          setLoading(false);
        }

        // 2) Wartende Bewertungen senden, danach aktuelle Daten holen.
        await flushOutbox(uid);
        const [eps, mine] = await Promise.all([fetchEpisodes(), fetchMyRatings(uid)]);
        if (!active) return;

        const failure = eps.error || mine.error;
        if (failure) {
          if (isNetworkError(failure)) {
            setOffline(true);
            setError(cachedEpisodes ? '' : NO_CONNECTION);
          } else {
            setError(failure);
          }
        } else if (eps.data && mine.data) {
          const stillPending = await pendingEpisodeIds(uid);
          setOffline(false);
          setError('');
          setEpisodes(eps.data as Episode[]);
          setRated(new Set(Object.keys(mine.data)));
          setPending(stillPending);

          // Die jeweils benötigte Fassung (farbig oder Graustufen) im Hintergrund laden.
          const urls = (eps.data as Episode[])
            .map((e) => coverUrl(e.cover_path, !(mine.data![e.id] && !stillPending.has(e.id))))
            .filter((u) => u !== '' && !prefetched.has(u));
          if (urls.length > 0) {
            urls.forEach((u) => prefetched.add(u));
            Image.prefetch(urls, 'disk').catch(() => urls.forEach((u) => prefetched.delete(u)));
          }
        }
        setLoading(false);
      })();

      // Ändert sich der Zwischenspeicher im Hintergrund (z. B. Übertragung fertig), Anzeige auffrischen.
      const unsubscribe = subscribeOffline(refreshLocal);
      return () => {
        active = false;
        unsubscribe();
      };
    }, [reloadKey]),
  );

  const retry = () => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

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
            <View style={styles.headerButtons}>
              <Pressable onPress={() => router.push('/import')}>
                <Text style={styles.headerLink}>Import</Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  void signOutLocal();
                }}
              >
                <Text style={styles.headerLink}>Abmelden</Text>
              </Pressable>
            </View>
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
      {loading ? <ActivityIndicator style={{ marginTop: 24 }} color={colors.text} /> : null}
      {offline && !error ? (
        <View style={styles.offlineBox}>
          <Text style={styles.offlineText}>Offline – es wird der zuletzt gespeicherte Stand angezeigt.</Text>
          <Pressable onPress={retry}>
            <Text style={styles.retry}>Erneut laden</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={retry}>
            <Text style={styles.retry}>Erneut laden</Text>
          </Pressable>
        </View>
      ) : null}
      <FlatList
        data={filtered}
        numColumns={COLUMNS}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ padding: PADDING, gap: GAP }}
        initialNumToRender={24}
        maxToRenderPerBatch={24}
        windowSize={9}
        ListEmptyComponent={
          !loading && !error ? <Text style={styles.empty}>Keine Treffer.</Text> : null
        }
        renderItem={({ item }) => {
          const isPending = pending.has(item.id);
          // Farbig nur, wenn bewertet UND schon hochgeladen. Sonst Graustufen.
          const colored = rated.has(item.id) && !isPending;
          const state = isPending ? 'noch nicht hochgeladen' : colored ? 'bewertet' : 'nicht bewertet';
          return (
            <Pressable
              style={{ width: size, height: size }}
              onPress={() => router.push(`/episode/${item.id}`)}
              accessibilityLabel={`${item.title}, ${state}`}
            >
              <Image
                source={{ uri: coverUrl(item.cover_path, !colored) }}
                style={styles.cover}
                contentFit="cover"
                transition={120}
              />
              {isPending ? <HourglassBadge /> : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  search: {
    margin: 12,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 10,
    fontSize: 16,
  },
  cover: { flex: 1, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  headerButtons: { flexDirection: 'row', gap: 18 },
  headerLink: { color: colors.accentText, fontSize: 16 },
  offlineBox: { marginHorizontal: 12, marginBottom: 6, padding: 12, borderRadius: 8, backgroundColor: colors.warnBg, gap: 6 },
  offlineText: { color: colors.warnText, fontSize: 15 },
  errorBox: { marginHorizontal: 12, marginBottom: 6, padding: 12, borderRadius: 8, backgroundColor: colors.dangerBg, gap: 6 },
  errorText: { color: colors.danger, fontSize: 15 },
  retry: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 24 },
});
