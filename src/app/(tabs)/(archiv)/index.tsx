import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type FlatList,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { HourglassBadge } from '@/components/HourglassBadge';
import { MultiSelectDropdown } from '@/components/MultiSelectDropdown';
import { Text, TextInput } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import { charactersInCast, MIT_CHARACTERS } from '@/lib/characters';
import { expireTags, fetchTags, matchesTags, optionsFrom, readTagsCache, toggleValue, type TagMap } from '@/lib/episodeTags';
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
  expireEpisodes,
  fetchEpisodes,
  fetchMyRatings,
  flushOutbox,
  getCurrentUserId,
  isNetworkError,
  pendingEpisodeIds,
  keepSame,
  readEpisodesCache,
  readMyRatings,
  signOutLocal,
  subscribeOffline,
  type Row,
} from '@/lib/offline';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';

type Episode = { id: string; type: string; title: string; release_year: number | null; cover_path: string | null; cast_list?: unknown };

// Farben des Startreiters (nach dem Entwurf): dunkles Marineblau, Reiter in Weiß, Rot und Blau.
const PAGE_BG = '#051D30';
const FIELD_BG = '#0A4468';
const CHIP_BG = '#0A3C5A';
const CHIP_TEXT = '#8FB5CF';
const RED = '#E31B23';
const BLUE = '#00A3E0';
const TAB_COLORS = ['#FFFFFF', RED, BLUE];
// Beschriftung der Filter auf der Startseite
const CHIP_LABEL: Record<string, string> = {
  recent: 'kürzlich gelöst',
  unheard: 'ungelöst',
  classic: 'Klassiker',
  bobcast: 'Bobcast',
};

const TAB_HEIGHT = 44;
const COLUMNS = 3;
const GAP = 6;
const PADDING = 6;
const NO_CONNECTION = 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.';

// Cover, die schon im Hintergrund geladen wurden (damit sie auch offline da sind).
const prefetched = new Set<string>();

export default function EpisodeList() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const u = screenWidth / 1080; // Maßstab des Entwurfs (1080 Pixel Breite)
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [ratings, setRatings] = useState<Record<string, Row>>({});
  const rated = useMemo(() => new Set(Object.keys(ratings)), [ratings]);
  const [filters, setFilters] = useState<Filters>(noFilters);
  const [tags, setTags] = useState<TagMap>({});
  const [vibes, setVibes] = useState<string[]>([]); // gewählte Vibes (mindestens einer muss passen)
  const [mit, setMit] = useState<string[]>([]); // gewählte Charaktere (alle müssen vorkommen)
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState(0); // 0 = ???, 1 = ??? Kids, 2 = Specials
  const [pageWidth, setPageWidth] = useState(0);
  const [pageHeight, setPageHeight] = useState(0);
  const pagerRef = useRef<ScrollViewInstance>(null);
  // Einklappbarer Kopf: Titel, Suche und Filter schieben sich beim Scrollen nach oben weg, die Reiter bleiben oben stehen.
  const [headerHeight, setHeaderHeight] = useState(0);
  const [scrollY] = useState(() => new Animated.Value(0));
  // Listen und ihre Scrollpositionen (veränderliche Ablage, löst kein Neuzeichnen aus).
  const [lists] = useState(() => ({ refs: [] as (FlatList<Episode> | null)[], offsets: [0, 0, 0] }));
  const headerShift = scrollY.interpolate({
    inputRange: [0, Math.max(headerHeight, 1)],
    outputRange: [0, -Math.max(headerHeight, 1)],
    extrapolate: 'clamp',
  });
  // Ein Scroll-Handler je Reiter: bewegt den Kopf (nativ) und merkt sich die Position der Liste.
  const [scrollHandlers] = useState(() =>
    [0, 1, 2].map((index) =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
        listener: (e: { nativeEvent: { contentOffset: { y: number } } }) => {
          lists.offsets[index] = e.nativeEvent.contentOffset.y;
        },
      }),
    ),
  );
  const [setListRef] = useState(() => (index: number) => (list: FlatList<Episode> | null) => {
    lists.refs[index] = list;
  });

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
        setRatings(keepSame(ratings));
        setPending(keepSame(pend));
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
          setRatings(keepSame(cachedRatings));
          setPending(keepSame(pend));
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
          setRatings(keepSame(mine.data));
          setPending(keepSame(stillPending));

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

  // Vibe und Charaktere je Folge: erst Zwischenspeicher, dann Server. Fehlt etwas, bleibt der Filter einfach leer.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const cached = await readTagsCache();
        if (active && cached) setTags(cached);
        const fresh = await fetchTags();
        if (active && fresh) setTags(fresh);
      })();
      return () => {
        active = false;
      };
    }, [reloadKey]),
  );

  const vibeOptions = useMemo(() => optionsFrom(tags, 'vibes'), [tags]);
  // "mit": feste, alphabetisch sortierte Liste; die Zuordnung kommt aus der Sprecherliste der Folge (plus Handpflege).
  const mitOptions = MIT_CHARACTERS;
  const charactersByEpisode = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const e of episodes) {
      const found = new Set(charactersInCast(e.cast_list));
      for (const c of tags[e.id]?.characters ?? []) if (MIT_CHARACTERS.includes(c)) found.add(c);
      if (found.size > 0) map[e.id] = [...found];
    }
    return map;
  }, [episodes, tags]);

  const retry = () => {
    expireEpisodes();
    expireTags();
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const filtersActive = anyFilterActive(filters) || vibes.length > 0 || mit.length > 0;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const cutoff = recentCutoff();
    return episodes.filter((e) => {
      if (q && !(e.title.toLowerCase().includes(q) || e.id.toLowerCase() === q)) return false;
      if (!matchesTags({ vibes: tags[e.id]?.vibes ?? [], characters: charactersByEpisode[e.id] ?? [] }, vibes, mit)) return false;
      return matchesFilters(ratings[e.id], filters, cutoff);
    });
  }, [episodes, query, ratings, filters, tags, charactersByEpisode, vibes, mit]);

  // Aktenreiter: "???" = Originalserie (reguläre Folgennummer), "??? Kids" = Die drei ??? Kids,
  // "Specials" = alles andere (Specials inkl. Adventskalender, Kurzgeschichten, DiE DR3i).
  const originals = useMemo(() => filtered.filter((e) => e.type === 'episode'), [filtered]);
  const kids = useMemo(() => filtered.filter((e) => e.type === 'kids'), [filtered]);
  const specials = useMemo(() => filtered.filter((e) => e.type !== 'episode' && e.type !== 'kids'), [filtered]);
  const tabs = [
    { key: 'original', label: '???', items: originals },
    { key: 'kids', label: '??? Kids', items: kids },
    { key: 'special', label: 'Specials', items: specials },
  ];

  // Vor einem Reiterwechsel die anderen Listen an den Kopf angleichen, damit er beim Wechsel nicht springt.
  const syncLists = (from: number) => {
    const shown = Math.min(Math.max(lists.offsets[from] ?? 0, 0), headerHeight);
    lists.refs.forEach((list, i) => {
      if (i === from || !list) return;
      const own = lists.offsets[i] ?? 0;
      const target = shown < headerHeight ? shown : Math.max(own, headerHeight);
      if (target === own) return;
      lists.offsets[i] = target;
      list.scrollToOffset({ offset: target, animated: false });
    });
  };

  const goToTab = (index: number) => {
    syncLists(tab);
    setTab(index);
    pagerRef.current?.scrollTo({ x: index * pageWidth, animated: true });
  };

  // Suche oder Filter aktiv, aber im aktuellen Reiter gibt es keinen Treffer: zum ersten Reiter mit Treffern springen.
  // Gibt es im aktuellen Reiter Treffer, bleibt er stehen (der Nutzer kann danach frei wischen).
  const searching = query.trim() !== '' || filtersActive;
  useEffect(() => {
    if (!searching || pageWidth <= 0) return;
    if (tabs[tab].items.length > 0) return;
    const target = tabs.findIndex((t) => t.items.length > 0);
    if (target < 0) return;
    // Im nächsten Frame wechseln statt direkt im Effect: vermeidet einen zweiten Render-Durchlauf in derselben Runde.
    const frame = requestAnimationFrame(() => goToTab(target));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, query, originals.length, kids.length, specials.length, pageWidth, vibes, mit, filters]);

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
      <Stack.Screen options={{ headerShown: false }} />
      <View
        style={[styles.folder, { marginTop: insets.top + TAB_HEIGHT, backgroundColor: TAB_COLORS[tab] ?? '#FFFFFF' }]}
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
            onScrollBeginDrag={() => syncLists(tab)}
            onMomentumScrollEnd={(e) => setTab(Math.round(e.nativeEvent.contentOffset.x / pageWidth))}
          >
            {tabs.map((t, index) => (
              <View key={t.key} style={{ width: pageWidth, height: pageHeight }}>
                <Animated.FlatList
                  ref={setListRef(index)}
                  data={t.items}
                  numColumns={COLUMNS}
                  keyExtractor={(item: Episode) => item.id}
                  keyboardShouldPersistTaps="handled"
                  columnWrapperStyle={{ gap: GAP }}
                  contentContainerStyle={{
                    padding: PADDING,
                    gap: GAP,
                    paddingTop: PADDING + headerHeight,
                    paddingBottom: PADDING + FLOATING_BAR_CLEARANCE,
                  }}
                  scrollIndicatorInsets={{ top: headerHeight }}
                  scrollEventThrottle={16}
                  onScroll={scrollHandlers[index]}
                  initialNumToRender={24}
                  maxToRenderPerBatch={24}
                  windowSize={9}
                  ListEmptyComponent={!loading && !error ? <Text style={styles.empty}>Keine Treffer.</Text> : undefined}
                  renderItem={renderCover}
                />
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>
      <Animated.View style={[styles.header, { paddingTop: insets.top, transform: [{ translateY: headerShift }] }]}>
      <View style={styles.collapsible} onLayout={(e) => setHeaderHeight(Math.round(e.nativeEvent.layout.height))}>
        <View style={[styles.topLinks, { top: 4 }]}>
          <Pressable onPress={() => router.push('/import')} hitSlop={8}>
            <Text style={styles.headerLink}>Import</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              void signOutLocal();
            }}
            hitSlop={8}
          >
            <Text style={styles.headerLink}>Abmelden</Text>
          </Pressable>
        </View>
        <View style={styles.hero}>
          <Text style={[styles.heroSmall, { fontSize: 92 * u, lineHeight: 110 * u }]}>Bobs</Text>
          <Text
            style={[styles.heroBig, { fontSize: 235 * u, lineHeight: 250 * u }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            accessibilityLabel="Archiv"
          >
            <Text style={styles.heroWhite}>AR</Text>
            <Text style={styles.heroRed}>CH</Text>
            <Text style={styles.heroBlue}>IV</Text>
          </Text>
          <Text style={[styles.heroSub, { fontSize: 82 * u, lineHeight: 100 * u, marginTop: 20 * u }]}>
            das ???-Fallometer
          </Text>
        </View>
      <TextInput
        style={styles.searchPill}
        placeholder="Suche"
        placeholderTextColor="#CFE3F0"
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
      />
      <View style={styles.filterBlock}>
        <View style={styles.filterRow}>
          {FILTER_LABELS.filter(({ key }) => key === 'recent' || key === 'unheard' || key === 'classic').map(({ key, label }) => {
            const active = filters[key as FilterKey];
            return (
            <Pressable
              key={key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setFilters((current) => toggleFilter(current, key))}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{CHIP_LABEL[key] ?? label}</Text>
            </Pressable>
            );
          })}
        </View>
        <View style={styles.filterRow}>
          <MultiSelectDropdown
            label="Vibe"
            triggerText="Vibe ▼"
            options={vibeOptions}
            selected={vibes}
            onToggle={(v) => setVibes((cur) => toggleValue(cur, v))}
            onClear={() => setVibes([])}
            emptyText="Noch keine Vibes hinterlegt."
          />
          {FILTER_LABELS.filter(({ key }) => key === 'bobcast').map(({ key, label }) => {
            const active = filters[key as FilterKey];
            return (
            <Pressable
              key={key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setFilters((current) => toggleFilter(current, key))}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{CHIP_LABEL[key] ?? label}</Text>
            </Pressable>
            );
          })}
          <MultiSelectDropdown
            label="mit"
            triggerText="mit: ▼"
            options={mitOptions}
            selected={mit}
            onToggle={(v) => setMit((cur) => toggleValue(cur, v))}
            onClear={() => setMit([])}
            emptyText="Keine Charaktere verfügbar."
          />
        </View>
        {filtersActive ? (
          <Pressable
            onPress={() => {
              setFilters(noFilters);
              setVibes([]);
              setMit([]);
            }}
            accessibilityLabel="Filter zurücksetzen"
          >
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
      </View>
      <View style={styles.tabRow}>
        {tabs.map((t, index) => {
          const active = tab === index;
          // Der gewählte Reiter liegt ganz vorn (beide Ecken sichtbar), die anderen schieben sich je weiter weg, desto weiter hinten.
          return (
            <Pressable
              key={t.key}
              style={[
                styles.fileTab,
                { backgroundColor: TAB_COLORS[index], marginLeft: index === 0 ? 0 : -28, zIndex: 10 - Math.abs(index - tab) },
              ]}
              onPress={() => goToTab(index)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${t.label === '???' ? 'Die drei Fragezeichen' : t.label}, ${t.items.length} Folgen`}
            >
              <Text style={[styles.fileTabText, active && styles.fileTabTextActive]}>{t.label}</Text>
              {/* Anzahl der Folgen in diesem Reiter (bei Suche/Filter: Anzahl der Treffer) */}
              <View style={[styles.countBadge, active && styles.countBadgeActive]}>
                <Text style={styles.countText}>{t.items.length}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      </Animated.View>
      {/* Deckt die Statusleiste ab, damit der weggeschobene Kopf nicht hinter Uhrzeit und Akku durchscheint. */}
      <View style={[styles.statusCover, { height: insets.top }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: PAGE_BG },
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
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  chip: { backgroundColor: CHIP_BG, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 14, borderWidth: 1, borderColor: 'transparent' },
  chipActive: { borderColor: BLUE, backgroundColor: 'rgba(0, 163, 224, 0.28)' },
  chipText: { fontSize: 14, color: CHIP_TEXT },
  chipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  topLinks: { position: 'absolute', right: 16, flexDirection: 'row', gap: 16, zIndex: 5 },
  hero: { alignItems: 'center', paddingHorizontal: 16, paddingTop: 28 },
  heroSmall: { color: '#FFFFFF', fontWeight: '800' },
  heroBig: { fontWeight: '900', color: '#FFFFFF', textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 2, height: 3 }, textShadowRadius: 3 },
  heroWhite: { color: '#FFFFFF' },
  heroRed: { color: RED },
  heroBlue: { color: BLUE },
  heroSub: { color: '#FFFFFF', fontWeight: '400' },
  searchPill: { alignSelf: 'center', width: '56%', marginTop: 16, backgroundColor: FIELD_BG, borderRadius: 20, paddingVertical: 8, paddingHorizontal: 16, fontSize: 18, textAlign: 'center' },
  filterBlock: { alignItems: 'center', gap: 8, marginTop: 16, marginBottom: 8 },
  resetLink: { color: colors.accentText, fontSize: 13, fontWeight: '600', paddingVertical: 6 },
  // Aktenreiter: Reiter oben, Mappe darunter. Der aktive Reiter hat die Farbe der Mappe und verdeckt deren Oberkante.
  header: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: PAGE_BG },
  collapsible: { paddingBottom: 8 },
  statusCover: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: PAGE_BG },
  tabRow: { flexDirection: 'row', alignItems: 'flex-end', zIndex: 1 },
  fileTab: {
    flex: 1,
    height: TAB_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 34,
    borderTopRightRadius: 34,
    paddingHorizontal: 10,
    flexDirection: 'row',
    gap: 6,
  },
  fileTabText: { fontSize: 17, fontWeight: '600', color: '#000000' },
  fileTabTextActive: { fontWeight: '800' },
  // Kleine Zahl auf dem Reiter: dunkel durchscheinend, damit sie auf Weiß, Rot und Blau gleich gut lesbar ist.
  countBadge: { minWidth: 22, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 9, backgroundColor: 'rgba(0, 0, 0, 0.14)', alignItems: 'center' },
  countBadgeActive: { backgroundColor: 'rgba(0, 0, 0, 0.22)' },
  countText: { fontSize: 11, fontWeight: '700', color: '#000000' },
  folder: { flex: 1, overflow: 'hidden' },
  cover: { flex: 1, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  headerButtons: { flexDirection: 'row', gap: 18 },
  headerLink: { color: CHIP_TEXT, fontSize: 14 },
  offlineBox: { marginHorizontal: 12, marginBottom: 6, padding: 12, borderRadius: 8, backgroundColor: colors.warnBg, gap: 6 },
  offlineText: { color: colors.warnText, fontSize: 15 },
  errorBox: { marginHorizontal: 12, marginBottom: 6, padding: 12, borderRadius: 8, backgroundColor: colors.dangerBg, gap: 6 },
  errorText: { color: colors.danger, fontSize: 15 },
  retry: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 24 },
});
