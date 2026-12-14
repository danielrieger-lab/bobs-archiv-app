import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path } from 'react-native-svg';
import { Text } from '@/components/Themed';
import { colors } from '@/lib/theme';

const INK = '#14121F';
const YELLOW = '#FBC02D';
const RED = '#D8161B';
const GREEN = '#6E8F2E';
const BLUE = '#7DB8EA';
const VIOLET = '#5B3FB0';
const VIOLET_DARK = '#43309A';
const RED_DARK = '#7E0B10';
const WHITE = '#FFFFFF';

// Blacky, gezeichnet nach dem Cover von Folge 1 (und der Super-Papagei): rote Kappe, gelbes Gesicht, großer schwarzer
// Schnabel, violetter Kragen, roter Hals und blaues Gefieder vor grünem Grund.
function Blacky({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120">
      <Defs>
        <ClipPath id="blacky-kreis">
          <Circle cx={60} cy={60} r={57} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#blacky-kreis)">
        <Path d="M0 0 H120 V120 H0 Z" fill={GREEN} />
        {/* Gefieder */}
        <Path d="M18 122 C17 100 24 84 37 75 C52 82 72 78 84 68 C95 74 100 92 97 122 Z" fill={BLUE} stroke={INK} strokeWidth={1.6} />
        {/* Hals */}
        <Path d="M36 78 C39 62 43 50 47 38 L86 54 C86 62 86 66 85 70 C74 79 52 85 36 78 Z" fill={RED} stroke={INK} strokeWidth={1.6} />
        {/* Kragen */}
        <Path d="M45 42 C44 60 55 71 70 71 C80 71 86 64 87 52 Z" fill={VIOLET} stroke={INK} strokeWidth={1.6} />
        {/* Gesicht */}
        <Path d="M46 36 C46 20 58 9 74 10 C90 11 100 23 98 38 C96 52 84 62 71 61 C56 60 46 50 46 36 Z" fill={YELLOW} stroke={INK} strokeWidth={1.6} />
        {/* Rote Kappe */}
        <Path d="M46 33 C46 18 58 8 74 9 C91 10 101 22 98 37 C96 27 91 21 84 19 C77 18 71 25 65 28 C60 22 52 24 46 33 Z" fill={RED} stroke={INK} strokeWidth={1.6} />
        {/* Schnabel mit Glanzlichtern */}
        <Path d="M68 31 C74 22 88 19 93 28 C98 41 89 56 68 59 C70 54 70 51 67 47 C63 42 64 36 68 31 Z" fill={INK} />
        <Path d="M79 53 C83 52 86 49 88 46 M67 39 C67 42 68 43 69 45" stroke={WHITE} strokeWidth={1.4} strokeLinecap="round" fill="none" />
        {/* Augen */}
        <Ellipse cx={56.5} cy={27} rx={4.2} ry={5.2} fill={WHITE} stroke={INK} strokeWidth={1.8} />
        <Circle cx={57} cy={27} r={1.9} fill={INK} />
        <Ellipse cx={96.5} cy={35} rx={2.4} ry={4} fill={WHITE} stroke={INK} strokeWidth={1.6} />
        <Circle cx={96.7} cy={35} r={1.2} fill={INK} />
        {/* Falten unter dem Auge */}
        <Path d="M50 35 C53 38 55 33 58 36 C60 37 61 34 63 34 M50 40 C53 43 55 38 58 41 C60 42 61 39 62 39 M52 45 C54 47 56 43 59 46" stroke={INK} strokeWidth={1.5} strokeLinecap="round" fill="none" />
        {/* Federn am Hals */}
        <Path d="M43 63 q3 3 5 -1 M41 70 q3 3 5 -1 M50 73 q3 3 5 -1" stroke={RED_DARK} strokeWidth={1.6} strokeLinecap="round" fill="none" />
        {/* Federn auf dem Körper */}
        <Path d="M33 88 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z M49 89 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z M66 85 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z M82 81 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z M41 103 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z M58 102 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z M75 99 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z M25 101 q4 7 8 0 q-1 12 -5 11 q-4 -1 -3 -11 Z" fill={VIOLET_DARK} />
      </G>
    </Svg>
  );
}

// Schaltfläche "Rocky Beach Community" mit Blacky. Die Funktion folgt später, bis dahin erscheint nur ein Hinweis.
export function CommunityTile({ width }: { width: number }) {
  const [visible, setVisible] = useState(false);
  const close = () => setVisible(false);
  return (
    <>
      <Pressable
        onPress={() => setVisible(true)}
        style={({ pressed }) => [styles.tile, { width }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Rocky Beach Community"
      >
        <Text style={styles.title}>Rocky Beach</Text>
        <Blacky size={Math.min(width * 0.56, 130)} />
        <Text style={styles.title}>Community</Text>
      </Pressable>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>Rocky Beach Community</Text>
            <Text style={styles.text}>Noch nicht verfügbar, wird mit einem späteren Build hinzugefügt.</Text>
            <Pressable style={styles.button} onPress={close} accessibilityRole="button">
              <Text style={styles.buttonText}>Schließen</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.6 },
  title: { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: 0.5, textAlign: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 420, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 18, gap: 14 },
  sheetTitle: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  text: { fontSize: 16, lineHeight: 22, color: colors.textSoft, textAlign: 'center' },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
