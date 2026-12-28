import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CaseFileIcon } from '@/components/PlaylistParts';
import { PlaylistWindow } from '@/components/PlaylistWindow';
import { Text } from '@/components/Themed';
import type { Friend } from '@/lib/friends';
import { colors } from '@/lib/theme';

// Schaltfläche "Playlists" über die ganze Breite.
export function PlaylistTile({ friends }: { friends: Friend[] }) {
  const [visible, setVisible] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Playlists"
      >
        <CaseFileIcon size={72} />
        <View style={styles.text}>
          <Text style={styles.title}>Playlists</Text>
          <Text style={styles.sub}>Folgen sammeln und verschicken</Text>
        </View>
      </Pressable>
      {visible ? <PlaylistWindow friends={friends} onClose={() => setVisible(false)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.6 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: 1 },
  sub: { fontSize: 14, color: colors.muted },
});
