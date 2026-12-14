import { useCallback, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { useFocusEffect } from 'expo-router';
import { BingoWindow } from '@/components/BingoWindow';
import { Text } from '@/components/Themed';
import { BINGO_FIELDS, fetchBingos, needsMyBoard } from '@/lib/bingoGames';
import type { Friend } from '@/lib/friends';
import { colors } from '@/lib/theme';

const MARKED = [0, 5, 10, 15, 2, 8]; // Diagonale und zwei einzelne Felder

function BingoBoard({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {Array.from({ length: BINGO_FIELDS }, (_, i) => (
        <Rect
          key={i}
          x={2 + (i % 4) * 24.5}
          y={2 + Math.floor(i / 4) * 24.5}
          width={22.5}
          height={22.5}
          rx={4}
          fill={MARKED.includes(i) ? colors.accent : colors.text}
        />
      ))}
    </Svg>
  );
}

// Schaltfläche "Bingo" mit Bingofeld. Der Hinweis erscheint, wenn ein Freund die Einladung angenommen hat und dein Feld noch fehlt.
export function BingoTile({ width, friends }: { width: number; friends: Friend[] }) {
  const [waiting, setWaiting] = useState(false);
  const [visible, setVisible] = useState(false);

  const load = useCallback(async () => {
    const { data } = await fetchBingos();
    if (data) setWaiting(data.some(needsMyBoard));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') void load();
      }, 60000);
      return () => clearInterval(timer);
    }, [load]),
  );

  return (
    <>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.tile, { width }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={waiting ? 'Bingo, dein Feld fehlt noch' : 'Bingo'}
      >
        <Text style={styles.title}>Bingo</Text>
        <BingoBoard size={Math.min(width * 0.56, 130)} />
        {waiting ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Dein Feld fehlt</Text>
          </View>
        ) : null}
      </Pressable>
      {visible ? (
        <BingoWindow
          friends={friends}
          onClose={() => {
            setVisible(false);
            void load();
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface },
  pressed: { opacity: 0.6 },
  title: { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: 1 },
  badge: { backgroundColor: colors.warnBg, borderRadius: 10, paddingVertical: 4, paddingHorizontal: 10 },
  badgeText: { color: colors.warnText, fontSize: 13, fontWeight: '700' },
});
