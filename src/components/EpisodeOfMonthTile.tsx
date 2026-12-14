import { useCallback, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { Text } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import { fetchEpisodeOfMonth, type EpisodeOfMonth, type MonthWinner } from '@/lib/episodeOfMonth';
import { colors } from '@/lib/theme';
import { useFlip } from '@/lib/useFlip';

// Die Kachel ist so hoch wie die Telefonlawine daneben. Stark vergrößerte Systemschrift würde sie sprengen.
const MAX_FONT = 1.1;

// Eine Seite der Kachel: Überschrift, Cover mit Monat, Titel (öffnet die Folge) und Wert.
function Side({ label, month, entry, message, coverSize }: { label: string; month: string; entry: MonthWinner | null; message: string; coverSize: number }) {
  const router = useRouter();
  return (
    <>
      <Text style={styles.heading} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT}>
        Folge des Monats
      </Text>
      <Text style={styles.label} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT}>
        {label}
      </Text>
      {entry ? (
        <>
          <View style={[styles.cover, { width: coverSize, height: coverSize }]}>
            <Image source={{ uri: coverUrl(entry.coverPath) }} style={StyleSheet.absoluteFill} contentFit="cover" />
            {month ? (
              <Text style={styles.month} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT}>
                {month}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => router.push(`/episode/${entry.episodeId}`)}
            hitSlop={6}
            style={styles.titleWrap}
            accessibilityRole="button"
            accessibilityLabel={`${entry.title} öffnen`}
          >
            <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT}>
              {entry.title}
            </Text>
          </Pressable>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT}>
            {entry.value}
          </Text>
        </>
      ) : (
        <View style={styles.empty}>
          {message ? (
            <Text style={styles.value} maxFontSizeMultiplier={MAX_FONT}>
              {message}
            </Text>
          ) : (
            <ActivityIndicator color={colors.accent} />
          )}
        </View>
      )}
      <View style={styles.turnIcon}>
        <Svg width={14} height={14} viewBox="0 0 24 24">
          <Path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v5h-5" stroke={colors.muted} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </View>
    </>
  );
}

// Folge des Monats (vergangener Kalendermonat, alle Nutzer). Vorne die am besten bewertete, hinten die am häufigsten
// gehörte Folge. Tippen dreht die Kachel um. Die Höhe gibt die Reihe vor, in der sie steht.
export function EpisodeOfMonthTile({ width }: { width: number }) {
  const { flipped, flip, front, back } = useFlip();
  const [result, setResult] = useState<EpisodeOfMonth | null>(null);
  const [error, setError] = useState('');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      fetchEpisodeOfMonth().then((res) => {
        if (!active) return;
        if (res.data) setResult(res.data);
        setError(res.error);
      });
      return () => {
        active = false;
      };
    }, []),
  );

  const month = result?.month ?? '';
  const coverSize = Math.round(width * 0.4);
  const message = (nothing: string) => (result ? nothing : error);

  return (
    <Pressable
      onPress={flip}
      style={[styles.tile, { width }]}
      accessible={false}
      accessibilityLabel="Folge des Monats umdrehen"
    >
      <Animated.View
        style={[styles.face, front]}
        pointerEvents={flipped ? 'none' : 'box-none'}
        accessibilityElementsHidden={flipped}
        importantForAccessibility={flipped ? 'no-hide-descendants' : 'auto'}
      >
        <Side label="Am besten bewertet" month={month} entry={result?.best ?? null} message={message(`Im ${month} hat niemand eine Folge bewertet.`)} coverSize={coverSize} />
      </Animated.View>
      <Animated.View
        style={[styles.face, back]}
        pointerEvents={flipped ? 'box-none' : 'none'}
        accessibilityElementsHidden={!flipped}
        importantForAccessibility={flipped ? 'auto' : 'no-hide-descendants'}
      >
        <Side label="Am häufigsten gehört" month={month} entry={result?.most ?? null} message={message(`Im ${month} hat niemand eine Folge gehört.`)} coverSize={coverSize} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { minHeight: 178 },
  face: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  heading: { fontSize: 15, lineHeight: 19, fontWeight: '700' },
  label: { fontSize: 12, lineHeight: 15, color: colors.accentText, fontWeight: '600' },
  cover: { borderRadius: 8, marginVertical: 5, backgroundColor: colors.surfaceAlt, overflow: 'hidden', justifyContent: 'flex-end' },
  month: { backgroundColor: 'rgba(0, 0, 0, 0.7)', fontSize: 11, lineHeight: 15, fontWeight: '700', textAlign: 'center', paddingHorizontal: 3 },
  titleWrap: { alignSelf: 'stretch' },
  title: { fontSize: 13, lineHeight: 17, fontWeight: '600', textAlign: 'center' },
  value: { fontSize: 12, lineHeight: 15, color: colors.muted, textAlign: 'center' },
  empty: { flex: 1, justifyContent: 'center' },
  turnIcon: { position: 'absolute', top: '46%', right: 10 },
});
