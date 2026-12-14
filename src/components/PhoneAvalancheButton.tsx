import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text } from '@/components/Themed';
import { colors } from '@/lib/theme';

// Stilisiertes Telefon mit Wählscheibe: Hörer auf der Gabel, Gehäuse, zehn Fingerlöcher.
function RotaryPhone({ size }: { size: number }) {
  const holes = Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 10 - Math.PI / 2;
    return { x: 60 + 15.5 * Math.cos(angle), y: 64 + 15.5 * Math.sin(angle) };
  });
  return (
    <Svg width={size} height={size * 0.85} viewBox="0 0 120 102">
      {/* Gehäuse mit Gabel */}
      <Path
        d="M44 30 V24 H50 V30 H70 V24 H76 V30 C84 32 88 38 92 48 L104 82 C107 91 103 97 94 97 H26 C17 97 13 91 16 82 L28 48 C32 38 36 32 44 30 Z"
        fill={colors.accent}
      />
      {/* Hörer */}
      <Path
        d="M60 4 C88 4 110 11 113 25 C114 31 112 37 107 38 L93 40 C88 41 85 38 84 33 L83 26 C76 23 44 23 37 26 L36 33 C35 38 32 41 27 40 L13 38 C8 37 6 31 7 25 C10 11 32 4 60 4 Z"
        fill={colors.text}
      />
      {/* Wählscheibe */}
      <Circle cx={60} cy={64} r={23} fill={colors.text} />
      {holes.map(({ x, y }, i) => (
        <Circle key={i} cx={x} cy={y} r={3.4} fill={colors.surface} />
      ))}
      <Circle cx={60} cy={64} r={7.5} fill={colors.accent} />
    </Svg>
  );
}

export type LampColor = 'green' | 'red';
const LAMP = {
  green: { color: colors.success, glow: 'rgba(34, 197, 94, 0.28)', label: 'Leuchte grün' },
  red: { color: '#ef4444', glow: 'rgba(239, 68, 68, 0.28)', label: 'Leuchte rot' },
} as const;

// Kleine Leuchte mit Lichthof und Glanzpunkt.
function Lamp({ lamp }: { lamp: LampColor }) {
  const { color, glow } = LAMP[lamp];
  return (
    <View style={[styles.glow, { backgroundColor: glow, shadowColor: color }]}>
      <View style={[styles.bulb, { backgroundColor: color }]}>
        <View style={styles.shine} />
      </View>
    </View>
  );
}

// Schaltfläche "Telefonlawine": "Telefon" über und "Lawine" unter dem Telefon, oben rechts eine Leuchte (normal grün).
export function PhoneAvalancheButton({ width, lamp = 'green', onPress }: { width: number; lamp?: LampColor; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.button, { width }, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel="Telefonlawine"
      accessibilityValue={{ text: LAMP[lamp].label }}
    >
      <Lamp lamp={lamp} />
      <Text style={styles.text}>Telefon</Text>
      <RotaryPhone size={Math.min(width * 0.56, 130)} />
      <Text style={styles.text}>Lawine</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 14,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.6 },
  glow: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOpacity: 0.9,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  bulb: { width: 14, height: 14, borderRadius: 7 },
  shine: { position: 'absolute', top: 2.5, left: 3, width: 4, height: 4, borderRadius: 2, backgroundColor: 'rgba(255, 255, 255, 0.75)' },
  text: { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: 1 },
});
