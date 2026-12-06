import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Themed';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { DonutChart } from '@/components/DonutChart';
import { coverUrl } from '@/lib/covers';
import {
  fetchEpisodes,
  fetchMyRatings,
  flushOutbox,
  getCurrentUserId,
  isNetworkError,
  readEpisodesCache,
  readMyRatings,
  subscribeOffline,
  type Row,
} from '@/lib/offline';
import { buildPlays, computeStats, formatDurationLong, type Play } from '@/lib/stats';

const NO_CONNECTION = 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.';

export default function StatistikScreen() {
  const router = useRouter();
  const [episodes, setEpisodes] = useState<Row[]>([]);
  const [ratings, setRatings] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [allOpen, setAllOpen] = useState(false);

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
        const [cachedEpisodes, cachedRatings] = await Promise.all([readEpisodesCache(), readMyRatings(uid)]);
        if (!active) return;
        if (cachedEpisodes) {
          setEpisodes(cachedEpisodes);
          setRatings(cachedRatings);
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
          setRatings(mine.data);
        }
        setLoading(false);
      })();

      // Ändert sich der Zwischenspeicher im Hintergrund (z. B. Übertragung fertig), Zahlen auffrischen.
      const unsubscribe = subscribeOffline(async () => {
        const uid = await getCurrentUserId();
        if (!uid) return;
        const fresh = await readMyRatings(uid);
        if (active) setRatings(fresh);
      });
      return () => {
        active = false;
        unsubscribe();
      };
    }, []),
  );

  const stats = useMemo(() => computeStats(buildPlays(episodes, ratings)), [episodes, ratings]);

  const openEpisode = (id: string) => router.push(`/episode/${id}`);

  if (loading) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <ActivityIndicator style={{ marginTop: 40 }} size="large" color={colors.text} />
      </View>
    );
  }

  const best = stats.ranked[0];
  const worst = stats.ranked.length > 0 ? stats.ranked[stats.ranked.length - 1] : undefined;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {offline ? (
        <Text style={styles.banner}>Offline – es wird der zuletzt gespeicherte Stand angezeigt.</Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {/* Bereits gehört + gehörte Zeit */}
      <View style={styles.card}>
        <DonutChart share={stats.heardShare} centerValue={String(stats.heardCount)} centerLabel="gehört" />
        <View style={styles.cardCopy}>
          <Text style={styles.h3}>Bereits gehört</Text>
          <Text style={styles.text}>
            {stats.total > 0
              ? `${stats.heardCount} von ${stats.total} Folgen (${stats.heardShare.toFixed(0)}%)`
              : 'Noch keine Folgen vorhanden'}
          </Text>
          <Text style={styles.text}>{stats.remaining} Folgen noch offen</Text>
        </View>
      </View>

      <View style={styles.card}>
        <View style={styles.cardCopy}>
          <Text style={styles.h3}>Insgesamt gehörte Zeit</Text>
          <Text style={styles.bigValue}>{formatDurationLong(stats.totalHeardTimeMs)}</Text>
          <Text style={styles.muted}>(Tage:Stunden:Minuten)</Text>
        </View>
      </View>

      {/* Podium */}
      <Text style={styles.h2}>Spezialgelagerte Sonderfälle</Text>
      <View style={styles.podium}>
        {[1, 0, 2].map((index) => {
          const item = stats.top3[index];
          const rank = index + 1;
          const stepHeight = rank === 1 ? 110 : rank === 2 ? 80 : 60;
          return (
            <View key={rank} style={styles.podiumItem}>
              <Text style={styles.podiumRating}>{item ? `${item.rating.toFixed(1)}/5` : '-'}</Text>
              {item ? (
                <Pressable onPress={() => openEpisode(item.play.id)} accessibilityLabel={`${item.play.title} öffnen`}>
                  <Image source={{ uri: coverUrl(item.play.coverPath) }} style={styles.podiumCover} contentFit="cover" />
                </Pressable>
              ) : (
                <View style={[styles.podiumCover, styles.placeholder]} />
              )}
              <View style={[styles.podiumStep, { height: stepHeight }]}>
                <Text style={styles.podiumRank}>{rank}</Text>
              </View>
            </View>
          );
        })}
      </View>

      {/* Alle Bewertungen (einklappbar) */}
      <Pressable style={styles.toggle} onPress={() => setAllOpen((open) => !open)} accessibilityRole="button">
        <Text style={styles.toggleText}>Alle Bewertungen</Text>
        <Text style={styles.toggleText}>{allOpen ? '−' : '+'}</Text>
      </Pressable>
      {allOpen ? (
        stats.ranked.length === 0 ? (
          <Text style={styles.empty}>Noch keine Bewertungen</Text>
        ) : (
          stats.ranked.map((item, index) => (
            <RankRow
              key={item.play.id}
              rank={index + 1}
              play={item.play}
              score={`${item.rating.toFixed(1)}/5`}
              onPress={() => openEpisode(item.play.id)}
            />
          ))
        )
      ) : null}

      {/* Top / Durchschnitt / Flop */}
      <View style={styles.topFlop}>
        <View style={styles.topFlopCard}>
          <Text style={styles.topFlopLabel}>Top-Folge</Text>
          {best ? (
            <>
              <Pressable onPress={() => openEpisode(best.play.id)}>
                <Image source={{ uri: coverUrl(best.play.coverPath) }} style={styles.topFlopCover} contentFit="cover" />
              </Pressable>
              <Text style={styles.topFlopScore}>{best.rating.toFixed(1)}/5</Text>
            </>
          ) : (
            <Text style={styles.muted}>Noch keine Bewertung</Text>
          )}
        </View>
        <View style={[styles.topFlopCard, styles.averageCard]}>
          <Text style={styles.mean}>Ø</Text>
          <Text style={styles.topFlopScore}>{stats.ranked.length > 0 ? `${stats.averageRating.toFixed(1)}/5` : '-'}</Text>
        </View>
        <View style={styles.topFlopCard}>
          <Text style={styles.topFlopLabel}>Flop-Folge</Text>
          {worst ? (
            <>
              <Pressable onPress={() => openEpisode(worst.play.id)}>
                <Image source={{ uri: coverUrl(worst.play.coverPath) }} style={styles.topFlopCover} contentFit="cover" />
              </Pressable>
              <Text style={styles.topFlopScore}>{worst.rating.toFixed(1)}/5</Text>
            </>
          ) : (
            <Text style={styles.muted}>Noch keine Bewertung</Text>
          )}
        </View>
      </View>

      {/* Charaktere */}
      <Text style={styles.h2}>Lieblingscharaktere</Text>
      {stats.topCharacters.length === 0 ? (
        <Text style={styles.empty}>Keine Nennungen</Text>
      ) : (
        stats.topCharacters.map(([name, score], index) => (
          <CharacterRow key={`top-${name}`} rank={index + 1} name={name} score={score} />
        ))
      )}

      <Text style={styles.h2}>Most hated Charaktere</Text>
      {stats.hatedCharacters.length === 0 ? (
        <Text style={styles.empty}>Keine Nennungen</Text>
      ) : (
        stats.hatedCharacters.map(([name, score], index) => (
          <CharacterRow key={`hate-${name}`} rank={index + 1} name={name} score={score} />
        ))
      )}

      {/* Top-5-Listen */}
      <Text style={styles.h2}>gruseligste Folgen</Text>
      {stats.scary.length === 0 ? <Text style={styles.empty}>Noch keine Bewertung</Text> : null}
      {stats.scary.slice(0, 5).map((item, index) => (
        <RankRow
          key={`scary-${item.play.id}`}
          rank={index + 1}
          play={item.play}
          score={`${item.score}/5`}
          onPress={() => openEpisode(item.play.id)}
        />
      ))}

      <Text style={styles.h2}>Kassetten Crush</Text>
      {stats.nostalgia.length === 0 ? <Text style={styles.empty}>Noch keine Bewertung</Text> : null}
      {stats.nostalgia.slice(0, 5).map((item, index) => (
        <RankRow
          key={`nost-${item.play.id}`}
          rank={index + 1}
          play={item.play}
          score={`${item.score}/5`}
          onPress={() => openEpisode(item.play.id)}
        />
      ))}

      <Text style={styles.h2}>On Repeat</Text>
      {stats.repeat.length === 0 ? <Text style={styles.empty}>Noch keine gehörten Folgen</Text> : null}
      {stats.repeat.slice(0, 5).map((item, index) => (
        <RankRow
          key={`repeat-${item.play.id}`}
          rank={index + 1}
          play={item.play}
          score={String(item.score)}
          onPress={() => openEpisode(item.play.id)}
        />
      ))}

      <Text style={styles.h2}>Autoren-Rating</Text>
      {stats.authors.length === 0 ? (
        <Text style={styles.empty}>Keine Nennungen</Text>
      ) : (
        stats.authors.map((item, index) => (
          <View key={`autor-${item.author}`} style={styles.row}>
            <Text style={styles.pos}>{index + 1}</Text>
            <Text style={styles.rowTitle}>{item.author}</Text>
            <Text style={styles.score}>{item.mean.toFixed(2)}</Text>
          </View>
        ))
      )}
    </ScrollView>
  );
}

function RankRow({ rank, play, score, onPress }: { rank: number; play: Play; score: string; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress} accessibilityLabel={`${play.title} öffnen`}>
      <Text style={styles.pos}>{rank}</Text>
      <Image source={{ uri: coverUrl(play.coverPath) }} style={styles.rowCover} contentFit="cover" />
      <Text style={styles.rowTitle} numberOfLines={2}>
        {play.title}
      </Text>
      <Text style={styles.score}>{score}</Text>
    </Pressable>
  );
}

function CharacterRow({ rank, name, score }: { rank: number; name: string; score: number }) {
  return (
    <View style={styles.row}>
      <Text style={styles.pos}>{rank}</Text>
      <Text style={styles.rowTitle}>{name}</Text>
      <Text style={styles.score}>{score > 0 ? `+${score}` : score}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 10, paddingBottom: FLOATING_BAR_CLEARANCE + 16 },
  banner: { backgroundColor: colors.warnBg, color: colors.warnText, padding: 10, borderRadius: 8, fontSize: 14, overflow: 'hidden' },
  error: { color: colors.danger, fontSize: 15 },
  h2: { fontSize: 20, fontWeight: '700', marginTop: 18 },
  h3: { fontSize: 17, fontWeight: '700' },
  text: { fontSize: 15, color: colors.textSoft },
  muted: { color: colors.muted, fontSize: 14 },
  empty: { color: colors.muted, fontSize: 15 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, backgroundColor: colors.surface },
  cardCopy: { flex: 1, gap: 4 },
  bigValue: { fontSize: 32, fontWeight: '800', color: colors.accentText },
  podium: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 4 },
  podiumItem: { flex: 1, alignItems: 'center', gap: 6 },
  podiumRating: { fontWeight: '700', fontSize: 15 },
  podiumCover: { width: 80, height: 80, borderRadius: 10, backgroundColor: colors.surfaceAlt },
  placeholder: { borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed', backgroundColor: 'transparent' },
  podiumStep: { width: '100%', borderTopLeftRadius: 16, borderTopRightRadius: 16, borderBottomLeftRadius: 8, borderBottomRightRadius: 8, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 8 },
  podiumRank: { color: '#fff', fontSize: 24, fontWeight: '800' },
  toggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderColor: colors.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, marginTop: 8 },
  toggleText: { color: colors.accentText, fontSize: 16, fontWeight: '700' },
  topFlop: { flexDirection: 'row', gap: 8, marginTop: 12, alignItems: 'stretch' },
  topFlopCard: { flex: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 8, alignItems: 'center', gap: 6, backgroundColor: colors.surface },
  averageCard: { justifyContent: 'center' },
  topFlopLabel: { fontSize: 13, fontWeight: '700' },
  topFlopCover: { width: 64, height: 64, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  topFlopScore: { fontSize: 15, fontWeight: '700' },
  mean: { fontSize: 30, fontWeight: '800', color: colors.accentText },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  pos: { width: 22, textAlign: 'center', fontWeight: '700', color: colors.accentText },
  rowCover: { width: 40, height: 40, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  rowTitle: { flex: 1, fontSize: 15 },
  score: { fontWeight: '700', fontSize: 15 },
});
