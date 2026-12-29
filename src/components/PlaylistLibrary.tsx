import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { PlaylistCover } from '@/components/PlaylistParts';
import { Text, TextInput } from '@/components/Themed';
import { episodeCountText, type Playlist } from '@/lib/playlists';
import { colors } from '@/lib/theme';

const COLUMNS = 3;
const GAP = 12;
const PADDING = 16;

const ICONS = {
  back: 'M15 5 L8 12 L15 19',
  close: 'M6 6 L18 18 M18 6 L6 18',
  plus: 'M12 4.5 V19.5 M4.5 12 H19.5',
  search: 'M10.5 4 A6.5 6.5 0 1 0 10.5 17 A6.5 6.5 0 1 0 10.5 4 M15.5 15.5 L20.5 20.5',
  sort: 'M8 5 V19 M4.5 8.5 L8 5 L11.5 8.5 M16 19 V5 M12.5 15.5 L16 19 L19.5 15.5',
} as const;

export function LineIcon({ name, size = 26, color = colors.text }: { name: keyof typeof ICONS; size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={ICONS[name]} stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

export function IconButton({ name, label, onPress }: { name: keyof typeof ICONS; label: string; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [styles.icon, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <LineIcon name={name} />
    </Pressable>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

// Der Server liefert die zuletzt angelegten oder übernommenen Playlists zuerst.
const SORTS = [
  { key: 'recent', label: 'Zuletzt hinzugefügt' },
  { key: 'title', label: 'Alphabetisch' },
  { key: 'size', label: 'Meiste Folgen' },
] as const;

type Source = '' | 'mine' | 'friends';

// Übersicht aller Playlists: Plus und Suche oben rechts, Filter als Chips, Sortierung und ein Raster mit drei Spalten.
export function PlaylistLibrary({
  playlists,
  error,
  onOpen,
  onCreate,
  onClose,
}: {
  playlists: Playlist[] | null;
  error: string;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const { width } = useWindowDimensions();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<Source>('');
  const [owner, setOwner] = useState(''); // ein bestimmter Freund
  const [sort, setSort] = useState(0);

  const tile = Math.floor((width - 2 * PADDING - (COLUMNS - 1) * GAP) / COLUMNS);
  const owners = useMemo(
    () => [...new Set((playlists ?? []).filter((p) => !p.mine).map((p) => p.owner))].sort((a, b) => a.localeCompare(b, 'de')),
    [playlists],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (playlists ?? []).filter((p) => {
      if (source === 'mine' && !p.mine) return false;
      if (source === 'friends' && (p.mine || (owner && p.owner !== owner))) return false;
      // Die Suche findet Playlists auch über Beschreibung, Folgen und den Namen des Freundes.
      return (
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        (!p.mine && p.owner.toLowerCase().includes(q)) ||
        p.episodes.some((e) => e.title.toLowerCase().includes(q))
      );
    });
    if (SORTS[sort].key === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'de', { numeric: true }));
    if (SORTS[sort].key === 'size') list.sort((a, b) => b.episodes.length - a.episodes.length);
    return list;
  }, [playlists, query, source, owner, sort]);

  const choose = (next: Source) => {
    setSource(next);
    setOwner('');
  };
  const endSearch = () => {
    setSearching(false);
    setQuery('');
  };

  return (
    <View style={styles.screen}>
      <View style={styles.bar}>
        <IconButton name="back" label="Playlists schließen" onPress={onClose} />
        {searching ? (
          <TextInput
            style={styles.search}
            value={query}
            onChangeText={setQuery}
            placeholder="Playlist, Folge oder Freund"
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Playlists durchsuchen"
          />
        ) : (
          <Text style={styles.title}>Playlists</Text>
        )}
        <IconButton
          name={searching ? 'close' : 'search'}
          label={searching ? 'Suche beenden' : 'Playlists suchen'}
          onPress={() => (searching ? endSearch() : setSearching(true))}
        />
        <IconButton
          name="plus"
          label="Neue Playlist"
          onPress={() => {
            // Damit die neue Playlist danach auch zu sehen ist.
            endSearch();
            choose('');
            onCreate();
          }}
        />
      </View>

      <ScrollView horizontal style={styles.chips} contentContainerStyle={styles.chipRow} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {source ? (
          <Pressable style={styles.clear} onPress={() => choose('')} accessibilityRole="button" accessibilityLabel="Filter entfernen">
            <LineIcon name="close" size={16} />
          </Pressable>
        ) : null}
        {source !== 'friends' ? <Chip label="Von mir" active={source === 'mine'} onPress={() => choose(source === 'mine' ? '' : 'mine')} /> : null}
        {source !== 'mine' ? (
          <Chip label="Von Freunden" active={source === 'friends'} onPress={() => choose(source === 'friends' ? '' : 'friends')} />
        ) : null}
        {source === 'friends' && owners.length > 1
          ? owners.map((name) => <Chip key={name} label={name} active={owner === name} onPress={() => setOwner(owner === name ? '' : name)} />)
          : null}
      </ScrollView>

      <ScrollView style={styles.list} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Pressable
          style={styles.sort}
          onPress={() => setSort((sort + 1) % SORTS.length)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Sortierung: ${SORTS[sort].label}`}
        >
          <LineIcon name="sort" size={18} />
          <Text style={styles.sortText}>{SORTS[sort].label}</Text>
        </Pressable>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!playlists && !error ? <ActivityIndicator color={colors.accent} /> : null}
        {playlists && shown.length === 0 ? (
          <Text style={styles.empty}>
            {playlists.length === 0
              ? 'Du hast noch keine Playlist. Tippe oben rechts auf das Plus.'
              : query.trim()
                ? 'Keine passende Playlist gefunden.'
                : source === 'friends'
                  ? 'Noch keine Playlist von Freunden. Sie kommen per Telefonlawine zu dir.'
                  : 'Du hast noch keine eigene Playlist.'}
          </Text>
        ) : null}
        <View style={styles.grid}>
          {shown.map((p) => (
            <Pressable
              key={p.id}
              style={({ pressed }) => [{ width: tile }, pressed && styles.pressed]}
              onPress={() => onOpen(p.id)}
              accessibilityRole="button"
              accessibilityLabel={`${p.title}, ${p.mine ? '' : `von ${p.owner}, `}${episodeCountText(p.episodes.length)}`}
            >
              <PlaylistCover playlist={p} size={tile} />
              <Text style={styles.name} numberOfLines={2}>
                {p.title}
              </Text>
              <Text style={styles.sub} numberOfLines={1}>
                {p.mine ? episodeCountText(p.episodes.length) : `Von ${p.owner}`}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, minHeight: 52 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  title: { flex: 1, fontSize: 24, fontWeight: '800' },
  search: { flex: 1, backgroundColor: colors.surfaceAlt, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 9, fontSize: 16 },
  chips: { flexGrow: 0 },
  chipRow: { gap: 8, paddingHorizontal: PADDING, paddingVertical: 8, alignItems: 'center' },
  chip: { backgroundColor: colors.surfaceAlt, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, maxWidth: 180 },
  chipActive: { backgroundColor: colors.accent },
  chipText: { fontSize: 14, lineHeight: 18 },
  chipTextActive: { color: '#000000', fontWeight: '600' },
  clear: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  list: { flex: 1 },
  content: { paddingHorizontal: PADDING, paddingTop: 8, paddingBottom: 40, gap: 14 },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  sortText: { fontSize: 14, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: 18 },
  name: { fontSize: 14, lineHeight: 18, fontWeight: '600', marginTop: 8 },
  sub: { fontSize: 12, lineHeight: 16, color: colors.muted, marginTop: 1 },
  empty: { fontSize: 15, color: colors.muted, textAlign: 'center', paddingVertical: 24 },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
});
