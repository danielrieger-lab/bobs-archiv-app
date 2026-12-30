import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/Themed';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { CategoryDonut } from '@/components/CategoryDonut';
import { ProfileCard } from '@/components/ProfileCard';
import { ProfileEditModal } from '@/components/ProfileEditModal';
import { Badge, Collapsible, FolderTab, Tile } from '@/components/ProfileSections';
import { CharacterPortrait } from '@/components/CharacterCarousel';
import { WrappedTile } from '@/components/WrappedTile';
import { coverUrl } from '@/lib/covers';
import { todayIso } from '@/lib/dates';
import {
  fetchEpisodes,
  fetchMyRatings,
  flushOutbox,
  getCurrentUserId,
  isNetworkError,
  keepSame,
  readEpisodesCache,
  readMyRatings,
  subscribeOffline,
  type Row,
} from '@/lib/offline';
import {
  fetchProfile,
  fetchSummaries,
  readProfileCache,
  readSummariesCache,
  updateProfile,
  type Profile,
  type Summaries,
} from '@/lib/profile';
import { buildPlays, computeStats, formatDurationLong, hasGeneralRating, isHeard, type Play } from '@/lib/stats';
import { wrappedVisible } from '@/lib/wrapped';

const NO_CONNECTION = 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.';

// Farben der drei Kategorien (wie die Reiter der Startseite)
const CATEGORY_COLORS = { original: '#FFFFFF', kids: '#E31B23', special: '#00A3E0' } as const;
const categoryOf = (type: unknown): keyof typeof CATEGORY_COLORS =>
  type === 'episode' ? 'original' : type === 'kids' ? 'kids' : 'special';

export default function ProfilScreen() {
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState('');
  const [editing, setEditing] = useState(false);
  const [episodes, setEpisodes] = useState<Row[]>([]);
  const [ratings, setRatings] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [summaries, setSummaries] = useState<Summaries>({});
  const [openCharacter, setOpenCharacter] = useState<string | null>(null); // Charakter, dessen Bewertungen gezeigt werden

  // Daten laden: erst aus dem Zwischenspeicher (sofort), dann vom Server.
  useFocusEffect(
    useCallback(() => {
      let active = true;

      (async () => {
        const uid = await getCurrentUserId();
        if (!active) return;
        if (!uid) {
          setError(NO_CONNECTION);
          setLoading(false);
          return;
        }
        const [cachedEpisodes, cachedRatings, cachedProfile] = await Promise.all([
          readEpisodesCache(),
          readMyRatings(uid),
          readProfileCache(uid),
        ]);
        if (!active) return;
        if (cachedProfile) setProfile(cachedProfile);
        readSummariesCache(uid).then((cached) => {
          if (active && cached) setSummaries(cached);
        });
        fetchProfile(uid).then((res) => {
          if (!active) return;
          if (res.data) {
            setProfile(res.data);
            setProfileError('');
          } else if (!isNetworkError(res.error)) {
            setProfileError(res.error);
          }
        });
        if (cachedEpisodes) {
          setEpisodes(cachedEpisodes);
          setRatings(keepSame(cachedRatings));
          setLoading(false);
        }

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
          setOffline(false);
          setError('');
          setEpisodes(eps.data);
          setRatings(keepSame(mine.data));
          const fresh = await fetchSummaries(uid, Object.keys(mine.data));
          if (active && fresh) setSummaries(fresh);
        }
        setLoading(false);
      })();

      // Ändert sich der Zwischenspeicher im Hintergrund (z. B. Übertragung fertig), Zahlen auffrischen.
      const unsubscribe = subscribeOffline(async () => {
        const uid = await getCurrentUserId();
        if (!uid) return;
        const fresh = await readMyRatings(uid);
        if (active) setRatings(keepSame(fresh));
      });
      return () => {
        active = false;
        unsubscribe();
      };
    }, []),
  );

  const stats = useMemo(() => computeStats(buildPlays(episodes, ratings)), [episodes, ratings]);

  // Je Kategorie: Anzahl der Folgen, davon bewertet und davon gehört.
  const categories = useMemo(() => {
    const plays = buildPlays(episodes, ratings);
    const out = {
      original: { total: 0, rated: 0, heard: 0 },
      kids: { total: 0, rated: 0, heard: 0 },
      special: { total: 0, rated: 0, heard: 0 },
    };
    plays.forEach((p, i) => {
      const c = out[categoryOf(episodes[i]?.type)];
      c.total += 1;
      if (hasGeneralRating(p)) c.rated += 1;
      if (isHeard(p)) c.heard += 1;
    });
    return out;
  }, [episodes, ratings]);
  const totalEpisodes = categories.original.total + categories.kids.total + categories.special.total;
  const totalRated = categories.original.rated + categories.kids.rated + categories.special.rated;
  const share = (n: number) => (totalEpisodes > 0 ? n / totalEpisodes : 0);

  const saveProfile = async (changes: { cardName: string; rank: string; avatar: string }) => {
    const uid = await getCurrentUserId();
    if (!uid) return 'Nicht angemeldet.';
    const res = await updateProfile(uid, changes);
    if (res.data) setProfile(res.data);
    return res.error;
  };

  const openEpisode = (id: string) => router.push(`/episode/${id}`);

  // Alle eigenen Bewertungen, in denen ein Charakter als Most loved oder Most hated markiert ist.
  const plays = useMemo(() => buildPlays(episodes, ratings), [episodes, ratings]);
  const characterRatings = useMemo(() => {
    if (!openCharacter) return [];
    const key = openCharacter.trim().toLowerCase();
    return plays
      .filter((p) => p.favorite.toLowerCase() === key || p.hated.toLowerCase() === key)
      .map((p) => ({ play: p, loved: p.favorite.toLowerCase() === key }))
      .sort((a, b) => Number(b.loved) - Number(a.loved) || a.play.title.localeCompare(b.play.title, 'de'));
  }, [plays, openCharacter]);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.text} />
      </View>
    );
  }

  // Sonderfälle: am häufigsten gehört, höchste Nostalgie, größte Abweichung zum Durchschnitt aller Hörenden.
  const mostPlayed = stats.repeat[0];
  const mostNostalgic = stats.nostalgia[0];
  let deviation: { play: Play; diff: number } | undefined;
  for (const { play, rating } of stats.ranked) {
    const other = summaries[play.id];
    if (!other || other.count <= 0) continue;
    const average = (other.sum + rating) / (other.count + 1); // Durchschnitt inklusive der eigenen Bewertung
    const diff = rating - average;
    if (!deviation || Math.abs(diff) > Math.abs(deviation.diff)) deviation = { play, diff };
  }
  const flop = [...stats.ranked].reverse().slice(0, 10);

  // Raster wie im Entwurf: drei Kacheln je Reihe
  const side = Math.round(screenWidth * 0.11);
  const gap = Math.round(screenWidth * 0.045);
  const tile = Math.floor((screenWidth - side * 2 - gap * 2) / 3);
  const badge = Math.round(tile * 0.27);

  const coverTile = (play: Play | undefined, badgeNode: React.ReactNode, label: string) => (
    <Tile
      width={tile}
      height={tile}
      radius={tile * 0.11}
      shadowColor="#7CC7F0"
      label={play ? `${label}: ${play.title}` : `${label}: noch keine Folge`}
      onPress={play ? () => openEpisode(play.id) : undefined}
      badge={badgeNode}
    >
      {play ? <Image source={{ uri: coverUrl(play.coverPath) }} style={{ width: tile, height: tile }} contentFit="cover" /> : null}
    </Tile>
  );

  const characterTile = (entry: [string, number] | undefined, place: number) => (
    <View style={{ width: tile }}>
    <Tile
      onPress={entry ? () => setOpenCharacter(entry[0]) : undefined}
      width={tile}
      height={Math.round(tile * 1.2)}
      radius={tile * 0.06}
      shadowColor="#000000"
      label={entry ? `Platz ${place}: ${entry[0]}` : `Platz ${place}: noch kein Charakter`}
      badge={<Badge size={badge} place={place} />}
    >
      {entry ? <CharacterPortrait name={entry[0]} speaker="" width={tile} /> : null}
    </Tile>
    <Text style={styles.tileName} numberOfLines={2}>
      {entry ? entry[0] : ''}
    </Text>
    </View>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {offline ? (
        <Text style={styles.banner}>Offline – es wird der zuletzt gespeicherte Stand angezeigt.</Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {/* Visitenkarte */}
      {profile ? (
        <ProfileCard profile={profile} width={Math.min(screenWidth - 32, 520)} onEdit={() => setEditing(true)} />
      ) : (
        <View style={[styles.cardPlaceholder, { width: Math.min(screenWidth - 32, 520) }]}>
          <Text style={styles.muted}>{profileError || 'Visitenkarte wird geladen …'}</Text>
        </View>
      )}
      {profile && profileError ? <Text style={styles.error}>{profileError}</Text> : null}

      {wrappedVisible(todayIso()) && episodes.length > 0 ? (
        <WrappedTile episodes={episodes} ratings={ratings} summaries={summaries} profile={profile} />
      ) : null}

      {/* Bewertet je Kategorie (Kreis), gesamte Hörzeit und gehörte Folgen je Kategorie */}
      <View style={styles.overview}>
        <CategoryDonut
          size={Math.min(160, (screenWidth - 48) / 2)}
          label={`${totalEpisodes > 0 ? Math.round((totalRated / totalEpisodes) * 100) : 0} %`}
          segments={[
            { value: share(categories.original.rated), color: CATEGORY_COLORS.original },
            { value: share(categories.kids.rated), color: CATEGORY_COLORS.kids },
            { value: share(categories.special.rated), color: CATEGORY_COLORS.special },
          ]}
        />
        <View style={styles.overviewRight}>
          <Text style={styles.time}>{formatDurationLong(stats.totalHeardTimeMs)}</Text>
          <Text style={styles.timeLabel}>T:S:M</Text>
          {(['original', 'kids', 'special'] as const).map((key) => (
            <View key={key} style={[styles.pill, { backgroundColor: CATEGORY_COLORS[key] }]}>
              <Text style={styles.pillText}>
                {categories[key].heard} von {categories[key].total}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Weißer Reiter: beste Folgen, Flop-Folgen, Sonderfälle */}
      <View style={styles.bleed}>
        <FolderTab label="Spezialgelagerte Sonderfälle" color={WHITE} textColor="#000000" background={colors.background} />
        <View style={[styles.whiteBody, { paddingHorizontal: side }]}>
          <View style={[styles.row, { gap }]}>
            {[0, 1, 2].map((i) => (
              <View key={i}>{coverTile(stats.top3[i]?.play, <Badge size={badge} place={i + 1} />, `Platz ${i + 1}`)}</View>
            ))}
          </View>

          <View style={styles.lists}>
            <Collapsible title="Plätze 4–10" color="#000000" lineColor="#00000033">
              {stats.ranked.slice(3, 10).length === 0 ? (
                <Text style={styles.emptyDark}>Noch nicht genug Bewertungen</Text>
              ) : (
                stats.ranked.slice(3, 10).map((item, index) => (
                  <EpisodeRow key={item.play.id} rank={index + 4} play={item.play} score={item.rating} onPress={() => openEpisode(item.play.id)} />
                ))
              )}
            </Collapsible>
            <Collapsible title="Flop 10" color="#000000" lineColor="#00000033" divider>
              {flop.length === 0 ? (
                <Text style={styles.emptyDark}>Noch keine Bewertungen</Text>
              ) : (
                flop.map((item, index) => (
                  <EpisodeRow key={item.play.id} rank={index + 1} play={item.play} score={item.rating} onPress={() => openEpisode(item.play.id)} />
                ))
              )}
            </Collapsible>
          </View>

          <View style={[styles.row, { gap, marginTop: 24 }]}>
            {coverTile(mostPlayed?.play, <Badge size={badge} icon="repeat" />, 'Am häufigsten gehört')}
            {coverTile(mostNostalgic?.play, <Badge size={badge} icon="thought" />, 'Höchster Nostalgiewert')}
            {coverTile(deviation?.play, <Badge size={badge} icon="bolt" />, 'Größte Abweichung zum Durchschnitt')}
          </View>
        </View>

        {/* Roter Reiter: Charaktere */}
        <FolderTab label="Charaktere" color={RED} textColor="#FFFFFF" background={WHITE} align="right" />
        <View style={[styles.redBody, { paddingHorizontal: side }]}>
          <View style={[styles.row, { gap }]}>
            {[0, 1, 2].map((i) => (
              <View key={i}>{characterTile(stats.topCharacters[i], i + 1)}</View>
            ))}
          </View>
          <View style={styles.lists}>
            <Collapsible title="10 most loved Characters" color="#FFFFFF" lineColor="#FFFFFF">
              {stats.topCharacters.length === 0 ? (
                <Text style={styles.emptyLight}>Noch keine Lieblingscharaktere</Text>
              ) : (
                stats.topCharacters.map(([name, score], index) => (
                  <CharacterRow key={name} rank={index + 1} name={name} score={score} onPress={() => setOpenCharacter(name)} />
                ))
              )}
            </Collapsible>
            <Collapsible title="10 most hated Characters" color="#FFFFFF" lineColor="#FFFFFF" divider>
              {stats.hatedCharacters.length === 0 ? (
                <Text style={styles.emptyLight}>Noch keine meistgehassten Charaktere</Text>
              ) : (
                stats.hatedCharacters.map(([name, score], index) => (
                  <CharacterRow key={name} rank={index + 1} name={name} score={Math.abs(score)} onPress={() => setOpenCharacter(name)} />
                ))
              )}
            </Collapsible>
          </View>
        </View>

        {/* Blauer Reiter: Top 5 Autor*innen (Mittelwert des Autoren-Ratings ihrer bewerteten Folgen) */}
        <FolderTab label="Autor*innen Ranking" color={BLUE} textColor="#FFFFFF" background={RED} />
        <View style={[styles.blueBody, { paddingHorizontal: side }]}>
          {stats.authors.length === 0 ? (
            <Text style={styles.emptyLight}>Noch keine bewerteten Folgen mit Autor*in</Text>
          ) : (
            stats.authors.slice(0, 5).map((item, index) => (
              <View
                key={item.author}
                style={[styles.authorRow, index > 0 && styles.authorDivider]}
                accessibilityLabel={`Platz ${index + 1}: ${item.author}, ${item.mean.toFixed(2)}, ${item.count} Folgen`}
              >
                <Text style={styles.authorRank}>{index + 1}.</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.authorName} numberOfLines={2}>
                    {item.author}
                  </Text>
                  <Text style={styles.authorCount}>{item.count === 1 ? '1 Folge' : `${item.count} Folgen`}</Text>
                </View>
                <Text style={styles.authorScore}>{item.mean.toFixed(2)}</Text>
              </View>
            ))
          )}
        </View>
      </View>

      <Modal visible={openCharacter !== null} transparent animationType="fade" onRequestClose={() => setOpenCharacter(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpenCharacter(null)}>
          <Pressable style={styles.modalSheet} onPress={() => {}}>
            <View style={styles.modalHead}>
              <View style={styles.modalPortrait}>
                {openCharacter ? <CharacterPortrait name={openCharacter} speaker="" width={56} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{openCharacter}</Text>
                <Text style={styles.muted}>
                  {characterRatings.filter((r) => r.loved).length}× Most loved · {characterRatings.filter((r) => !r.loved).length}× Most hated
                </Text>
              </View>
            </View>
            <ScrollView style={styles.modalList}>
              {characterRatings.map(({ play, loved }) => (
                <Pressable
                  key={play.id}
                  style={styles.modalRow}
                  onPress={() => {
                    setOpenCharacter(null);
                    openEpisode(play.id);
                  }}
                  accessibilityLabel={`${play.title}, ${loved ? 'Most loved' : 'Most hated'}`}
                >
                  <Image source={{ uri: coverUrl(play.coverPath) }} style={[styles.listCover, { borderWidth: 2, borderColor: loved ? colors.success : colors.danger }]} contentFit="cover" />
                  <Text style={styles.modalRowTitle} numberOfLines={2}>
                    {play.title}
                  </Text>
                  <Text style={[styles.modalTag, { color: loved ? colors.successText : colors.danger }]}>{loved ? 'loved' : 'hated'}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable onPress={() => setOpenCharacter(null)}>
              <Text style={styles.modalClose}>Schließen</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {editing && profile ? (
        <ProfileEditModal profile={profile} onClose={() => setEditing(false)} onSave={saveProfile} />
      ) : null}
    </ScrollView>
  );
}

const WHITE = '#FFFFFF';
const RED = '#E31B23';
const BLUE = '#05A6E2';

function EpisodeRow({ rank, play, score, onPress }: { rank: number; play: Play; score: number; onPress: () => void }) {
  return (
    <Pressable style={styles.listRow} onPress={onPress} accessibilityLabel={`Platz ${rank}: ${play.title}, ${score.toFixed(1)} von 5`}>
      <Text style={[styles.listRank, { color: '#000000' }]}>{rank}.</Text>
      <Image source={{ uri: coverUrl(play.coverPath) }} style={styles.listCover} contentFit="cover" />
      <Text style={[styles.listTitle, { color: '#000000' }]} numberOfLines={2}>
        {play.title}
      </Text>
      <Text style={[styles.listScore, { color: '#000000' }]}>{score.toFixed(1)}</Text>
    </Pressable>
  );
}

function CharacterRow({ rank, name, score, onPress }: { rank: number; name: string; score: number; onPress: () => void }) {
  return (
    <Pressable style={styles.listRow} onPress={onPress} accessibilityRole="button" accessibilityLabel={`Platz ${rank}: ${name}, ${score} Mal`}>
      <Text style={[styles.listRank, { color: '#FFFFFF' }]}>{rank}.</Text>
      <View style={styles.listPortrait}>
        <CharacterPortrait name={name} speaker="" width={40} />
      </View>
      <Text style={[styles.listTitle, { color: '#FFFFFF' }]} numberOfLines={1}>
        {name}
      </Text>
      <Text style={[styles.listScore, { color: '#FFFFFF' }]}>{score}×</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 10 },
  banner: { backgroundColor: colors.warnBg, color: colors.warnText, padding: 10, borderRadius: 8, fontSize: 14 },
  error: { color: colors.danger, fontSize: 15 },
  muted: { color: colors.muted, fontSize: 14 },
  cardPlaceholder: { alignSelf: 'center', aspectRatio: 864 / 474, borderRadius: 24, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', padding: 16 },
  overview: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginTop: 18 },
  overviewRight: { flex: 1, alignItems: 'center', gap: 10 },
  time: { fontSize: 30, fontWeight: '800', color: '#FFFFFF' },
  timeLabel: { fontSize: 13, color: '#FFFFFF', marginTop: -10, marginBottom: 4 },
  pill: { alignSelf: 'stretch', borderRadius: 20, paddingVertical: 6, alignItems: 'center' },
  pillText: { fontSize: 18, color: '#000000' },
  // Die Reiter gehen über die ganze Breite (gleicht das Seiten-Padding aus).
  bleed: { marginHorizontal: -16, marginTop: 28, marginBottom: -16 },
  whiteBody: { backgroundColor: WHITE, paddingTop: 28, paddingBottom: 36 },
  redBody: { backgroundColor: RED, paddingTop: 36, paddingBottom: 40 },
  blueBody: { backgroundColor: BLUE, paddingTop: 24, paddingBottom: FLOATING_BAR_CLEARANCE + 24 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  authorDivider: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderColor: '#FFFFFF66' },
  authorRank: { width: 34, fontSize: 22, color: '#FFFFFF' },
  authorName: { fontSize: 19, color: '#FFFFFF' },
  authorCount: { fontSize: 13, color: '#FFFFFFCC', marginTop: 2 },
  authorScore: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  row: { flexDirection: 'row' },
  lists: { marginTop: 28 },
  tileName: { color: '#FFFFFF', fontSize: 14, textAlign: 'center', marginTop: 10 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 },
  modalSheet: { maxHeight: '80%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 10 },
  modalHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  modalPortrait: { width: 56, height: 68, borderRadius: 8, overflow: 'hidden', backgroundColor: '#000000' },
  modalTitle: { fontSize: 19, fontWeight: '700' },
  modalList: { flexGrow: 0 },
  modalRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  modalRowTitle: { flex: 1, fontSize: 15 },
  modalTag: { fontSize: 13, fontWeight: '700' },
  modalClose: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingTop: 6 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  listRank: { width: 30, fontSize: 16, fontWeight: '700' },
  listCover: { width: 44, height: 44, borderRadius: 6, backgroundColor: '#18181A' },
  listPortrait: { width: 40, height: 48, borderRadius: 6, overflow: 'hidden', backgroundColor: '#000000' },
  listTitle: { flex: 1, fontSize: 15 },
  listScore: { fontSize: 15, fontWeight: '700' },
  emptyDark: { color: '#555555', fontSize: 14, paddingVertical: 6 },
  emptyLight: { color: '#FFFFFFCC', fontSize: 14, paddingVertical: 6 },
});
