import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { HourglassBadge } from '@/components/HourglassBadge';
import { Text, TextInput } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import {
  anyFilterActive,
  FILTER_LABELS,
  matchesFilters,
  noFilters,
  recentCutoff,
  toggleFilter,
  type FilterKey,
  type Filters,
} from '@/lib/filters';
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
  type Row,
} from '@/lib/offline';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';

type Episode = { id: string; type: string; title: string; release_year: number | null; cover_path: string | null };

const COLUMNS = 3;
const GAP = 6;
const PADDING = 6;
const NO_CONNECTION = 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.';

// Cover, die schon im Hintergrund geladen wurden (damit sie auch offline da sind).
const prefetched = new Set<string>();

export default function EpisodeList() {
  const router = useRouter();
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [ratings, setRatings] = useState<Record<string, Row>>({});
  const rated = useMemo(() => new Set(Object.keys(ratings)), [ratings]);
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState(0); // 0 = Originalserie, 1 = Sonderfolgen
  const [pageWidth, setPageWidth] = useState(0);
  const [pageHeight, setPageHeight] = useState(0);
  const pagerRef = useRef<ScrollView>(null);

  const size = Math.floor((pageWidth - PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS);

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
        setRatings(ratings);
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
          setRatings(cachedRatings);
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
          setRatings(mine.data);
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

  const filtersActive = anyFilterActive(filters);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cutoff = recentCutoff();
    return episodes.filter((e) => {
      if (q && !(e.title.toLowerCase().includes(q) || e.id.toLowerCase() === q)) return false;
      return matchesFilters(ratings[e.id], filters, cutoff);
    });
  }, [episodes, query, ratings, filters]);

  // Aktenreiter: Originalserie = Folgen mit regulärer Folgennummer. Sonderfolgen = alles andere
  // (Specials inkl. Adventskalender, Kurzgeschichten).
  const originals = useMemo(() => filtered.filter((e) => e.type === 'episode'), [filtered]);
  const specials = useMemo(() => filtered.filter((e) => e.type !== 'episode'), [filtered]);
  const tabs = [
    { key: 'original', label: 'Originalserie', items: originals },
    { key: 'special', label: 'Sonderfolgen', items: specials },
  ];

  const goToTab = (index: number) => {
    setTab(index);
    pagerRef.current?.scrollTo({ x: index * pageWidth, animated: true });
  };

  const renderCover = ({ item }: { item: Episode }) => {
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
  };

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
      <View style={styles.filterRow}>
        {FILTER_LABELS.map(({ key, label }) => {
          const active = filters[key as FilterKey];
          return (
            <Pressable
              key={key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setFilters((current) => toggleFilter(current, key))}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
        {filtersActive ? (
          <Pressable onPress={() => setFilters(noFilters)} accessibilityLabel="Filter zurücksetzen">
            <Text style={styles.resetLink}>Zurücksetzen</Text>
          </Pressable>
        ) : null}
      </View>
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
      <View style={styles.tabRow}>
        {tabs.map((t, index) => {
          const active = tab === index;
          return (
            <Pressable
              key={t.key}
              style={[styles.fileTab, active ? styles.fileTabActive : styles.fileTabInactive]}
              onPress={() => goToTab(index)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${t.label}, ${t.items.length} Folgen`}
            >
              <Text style={[styles.fileTabText, active && styles.fileTabTextActive]}>{t.label}</Text>
              <View style={[styles.countBadge, active && styles.countBadgeActive]}>
                <Text style={[styles.countText, active && styles.countTextActive]}>{t.items.length}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View
        style={[styles.folder, tab === 0 && styles.folderFlatLeft, tab === tabs.length - 1 && styles.folderFlatRight]}
        onLayout={(e) => {
          // Die Unterseiten brauchen eine feste Größe, damit die Listen darin scrollen und Zellen sich einteilen.
          setPageWidth(Math.floor(e.nativeEvent.layout.width) - 1 * 2);
          setPageHeight(Math.floor(e.nativeEvent.layout.height) - 1);
        }}
      >
        {pageWidth > 0 && pageHeight > 0 ? (
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => setTab(Math.round(e.nativeEvent.contentOffset.x / pageWidth))}
          >
            {tabs.map((t) => (
              <View key={t.key} style={{ width: pageWidth, height: pageHeight }}>
                <FlatList
                  data={t.items}
                  numColumns={COLUMNS}
                  keyExtractor={(item) => item.id}
                  keyboardShouldPersistTaps="handled"
                  columnWrapperStyle={{ gap: GAP }}
                  contentContainerStyle={{ padding: PADDING, gap: GAP, paddingBottom: PADDING + FLOATING_BAR_CLEARANCE }}
                  initialNumToRender={24}
                  maxToRenderPerBatch={24}
                  windowSize={9}
                  ListEmptyComponent={!loading && !error ? <Text style={styles.empty}>Keine Treffer.</Text> : null}
                  renderItem={renderCover}
                />
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>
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
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 6 },
  chip: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  chipText: { fontSize: 13, color: colors.textSoft },
  chipTextActive: { color: colors.accentText, fontWeight: '700' },
  resetLink: { color: colors.accentText, fontSize: 13, fontWeight: '600', paddingVertical: 6 },
  // Aktenreiter: Reiter oben, Mappe darunter. Der aktive Reiter hat die Farbe der Mappe und verdeckt deren Oberkante.
  tabRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginHorizontal: 8, zIndex: 1 },
  fileTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    paddingHorizontal: 10,
  },
  fileTabActive: { height: 46, backgroundColor: colors.surface, borderColor: colors.border, marginBottom: -1 },
  fileTabInactive: { height: 38, backgroundColor: colors.background, borderColor: colors.border },
  fileTabText: { fontSize: 15, fontWeight: '600', color: colors.muted },
  fileTabTextActive: { color: colors.text, fontWeight: '700' },
  countBadge: { minWidth: 24, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center' },
  countBadgeActive: { backgroundColor: colors.accent },
  countText: { fontSize: 12, fontWeight: '700', color: colors.muted },
  countTextActive: { color: '#fff' },
  folder: {
    flex: 1,
    marginHorizontal: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderColor: colors.border,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
  },
  folderFlatLeft: { borderTopLeftRadius: 0 },
  folderFlatRight: { borderTopRightRadius: 0 },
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
