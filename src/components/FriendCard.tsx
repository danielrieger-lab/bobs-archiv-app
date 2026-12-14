import { useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { CARD_BLUE, cardSize, ProfileCard } from '@/components/ProfileCard';
import { Text } from '@/components/Themed';
import type { Comparison, SharedRating } from '@/lib/comparison';
import { coverUrl } from '@/lib/covers';
import { fetchComparison } from '@/lib/friends';
import type { Profile } from '@/lib/profile';

// Eine Zeile der Rückseite: Cover (öffnet die Folge), Titel und beide Gesamtratings.
function ResultRow({ label, entry, empty, friendName, k }: { label: string; entry: SharedRating | null; empty: string; friendName: string; k: number }) {
  const router = useRouter();
  const size = 188 * k;
  return (
    <View style={[styles.row, { gap: 28 * k }]}>
      {entry ? (
        <Pressable
          onPress={() => router.push(`/episode/${entry.episodeId}`)}
          accessibilityRole="button"
          accessibilityLabel={`${entry.title} öffnen`}
        >
          <Image source={{ uri: coverUrl(entry.coverPath) }} style={[styles.cover, { width: size, height: size, borderRadius: 18 * k }]} contentFit="cover" />
        </Pressable>
      ) : (
        <View style={[styles.cover, { width: size, height: size, borderRadius: 18 * k }]} />
      )}
      <View style={styles.rowText}>
        <Text style={[styles.label, { fontSize: 32 * k, lineHeight: 40 * k }]} numberOfLines={1} adjustsFontSizeToFit>
          {label}
        </Text>
        <Text style={[styles.title, { fontSize: 36 * k, lineHeight: 43 * k }]} numberOfLines={2}>
          {entry ? entry.title : empty}
        </Text>
        {entry ? (
          <Text style={[styles.ratings, { fontSize: 32 * k, lineHeight: 42 * k }]} numberOfLines={1}>
            Du {entry.mine.toFixed(1)} · {friendName} {entry.theirs.toFixed(1)}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

// Visitenkarte eines Freundes. Tippen dreht sie um: Auf der Rückseite stehen die Folgen mit der größten
// Übereinstimmung und der größten Abweichung. Der Vergleich wird bei jedem Umdrehen frisch geladen.
export function FriendCard({ friendId, card, width }: { friendId: string; card: Profile; width: number }) {
  const [turn] = useState(() => new Animated.Value(0));
  const [flipped, setFlipped] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState('');
  const { height, radius, k } = cardSize(width);
  const name = card.displayName || 'Unbekannt';

  const flip = () => {
    const next = !flipped;
    setFlipped(next);
    Animated.timing(turn, { toValue: next ? 1 : 0, duration: 450, useNativeDriver: true }).start();
    if (!next) return;
    setError('');
    fetchComparison(friendId).then((res) => {
      if (res.data) setComparison(res.data);
      else setError(res.error);
    });
  };

  // Beide Seiten drehen sich gemeinsam, auf halbem Weg wird von der einen auf die andere gewechselt.
  const face = (from: string, to: string, visible: [number, number]) => ({
    opacity: turn.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [visible[0], visible[0], visible[1], visible[1]] }),
    transform: [{ perspective: 1200 }, { rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }],
  });

  return (
    <Pressable
      onPress={flip}
      style={{ width, height }}
      accessible={!flipped}
      accessibilityRole="button"
      accessibilityLabel={`Visitenkarte von ${name}`}
      accessibilityHint="Dreht die Karte um und zeigt euren Vergleich"
    >
      <Animated.View style={[styles.face, face('0deg', '180deg', [1, 0])]} pointerEvents="none">
        <ProfileCard profile={card} width={width} />
      </Animated.View>
      <Animated.View
        style={[styles.face, styles.back, { borderRadius: radius, paddingHorizontal: 42 * k }, face('-180deg', '0deg', [0, 1])]}
        pointerEvents={flipped ? 'box-none' : 'none'}
        accessibilityElementsHidden={!flipped}
        importantForAccessibility={flipped ? 'auto' : 'no-hide-descendants'}
      >
        {comparison && comparison.count > 0 ? (
          <View style={{ gap: 22 * k }} pointerEvents="box-none">
            <ResultRow label="Größte Übereinstimmung" entry={comparison.agreement} empty="" friendName={name} k={k} />
            <ResultRow
              label="Größte Abweichung"
              entry={comparison.deviation}
              empty={comparison.count === 1 ? 'Dafür braucht ihr mindestens zwei gemeinsame Folgen.' : 'Ihr seid euch bei allen Folgen einig.'}
              friendName={name}
              k={k}
            />
          </View>
        ) : comparison || error ? (
          <Text style={[styles.message, { fontSize: 38 * k, lineHeight: 48 * k }]}>
            {error || `${name} und du habt noch keine Folge gemeinsam bewertet.`}
          </Text>
        ) : (
          <ActivityIndicator color={CARD_BLUE} />
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  face: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  back: { backgroundColor: '#FFFFFF', overflow: 'hidden', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowText: { flex: 1 },
  cover: { backgroundColor: '#C8D1DB' },
  label: { color: CARD_BLUE, fontWeight: '800' },
  title: { color: '#000000', fontWeight: '600' },
  ratings: { color: '#444444' },
  message: { color: '#000000', textAlign: 'center' },
});
