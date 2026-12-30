import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Text } from '@/components/Themed';
import { WrappedWindow } from '@/components/WrappedWindow';
import type { Row } from '@/lib/offline';
import type { Profile, Summaries } from '@/lib/profile';
import { WRAPPED_YEAR } from '@/lib/wrapped';

type Props = { episodes: Row[]; ratings: Record<string, Row>; summaries: Summaries; profile: Profile | null };

// Kachel im Profil, die den Jahresrückblick öffnet.
export function WrappedTile(props: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <>
      <Pressable style={({ pressed }) => [styles.tile, pressed && styles.pressed]} onPress={() => setVisible(true)} accessibilityRole="button">
        <Text style={styles.title}>Wrapped {WRAPPED_YEAR}</Text>
        <Text style={styles.sub}>Dein Detektivjahr im Rückblick</Text>
      </Pressable>
      {visible ? <WrappedWindow {...props} onClose={() => setVisible(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  tile: { backgroundColor: '#00A3E0', borderRadius: 14, paddingVertical: 16, paddingHorizontal: 18, gap: 2, marginTop: 8 },
  pressed: { opacity: 0.7 },
  title: { color: '#000000', fontSize: 24, lineHeight: 30, fontWeight: '800' },
  sub: { color: '#000000B3', fontSize: 15 },
});
