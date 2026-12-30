import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { INK } from '@/components/CaseFile';
import { FOLDER_BACK, FOLDER_FRONT } from '@/components/PlaylistParts';
import { Text } from '@/components/Themed';
import { WrappedWindow } from '@/components/WrappedWindow';
import type { Row } from '@/lib/offline';
import type { Profile, Summaries } from '@/lib/profile';
import { WRAPPED_YEAR } from '@/lib/wrapped';

type Props = { episodes: Row[]; ratings: Record<string, Row>; summaries: Summaries; profile: Profile | null };

// Fallakte im Profil, die den Jahresrückblick öffnet.
export function WrappedTile(props: Props) {
  const [visible, setVisible] = useState(false);
  return (
    <>
      <Pressable style={({ pressed }) => [styles.tile, pressed && styles.pressed]} onPress={() => setVisible(true)} accessibilityRole="button">
        <View style={styles.tab} />
        <View style={styles.paper} />
        <View style={styles.front}>
          <Text style={styles.title}>Wrapped {WRAPPED_YEAR}</Text>
          <Text style={styles.sub}>Die Akte über dein Detektivjahr</Text>
        </View>
      </Pressable>
      {visible ? <WrappedWindow {...props} onClose={() => setVisible(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  tile: { marginTop: 8 },
  pressed: { opacity: 0.7 },
  tab: { width: '42%', height: 16, backgroundColor: FOLDER_BACK, borderTopLeftRadius: 10, borderTopRightRadius: 10 },
  paper: { height: 10, marginHorizontal: 10, backgroundColor: '#F7F1E1', borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  front: { backgroundColor: FOLDER_FRONT, borderRadius: 10, borderTopLeftRadius: 4, paddingVertical: 14, paddingHorizontal: 18, gap: 2 },
  title: { color: INK, fontSize: 24, lineHeight: 30, fontWeight: '800' },
  sub: { color: '#1B1826CC', fontSize: 15 },
});
