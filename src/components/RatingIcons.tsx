import { Pressable, StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { Text } from '@/components/Themed';
import { ICON_XML } from '@/lib/ratingIconData';
import { colors } from '@/lib/theme';

// Icon-Paare (aus / an) je Kategorie, wie in der PWA.
const PAIRS = {
  story: { off: 'b', on: 'b2' },
  character_dynamics: { off: 'u', on: 'u2' },
  atmosphere: { off: 'q', on: 'q2' },
  replay_value: { off: 'v', on: 'v_2' },
  nostalgia: { off: 'c', on: 'c2' },
  scariness: { off: 'g', on: 'g2' },
} as const;

const TOGGLES = {
  classic: { off: 's', on: 's2' },
  bobcast: { off: 'p', on: 'p2' },
} as const;

export type IconCategory = keyof typeof PAIRS;

function Icon({ name, size }: { name: string; size: number }) {
  const xml = ICON_XML[name];
  if (!xml) return null;
  // Aussparungen im Icon (z. B. das Fragezeichen) bekommen die Farbe des Untergrunds.
  return <SvgXml xml={xml.replace(/__CUT__/g, colors.surface)} width={size} height={size} color="#FFFFFF" />;
}

// Fünf Icons wie in der PWA: Tippen auf das n-te Icon setzt die Bewertung auf n,
// erneutes Tippen auf dasselbe Icon setzt sie zurück auf 0 (noch nicht bewertet).
export function RatingStars({
  category,
  value,
  onChange,
  label,
}: {
  category: IconCategory;
  value: number;
  onChange: (next: number) => void;
  label: string;
}) {
  const pair = PAIRS[category];
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={`${label} Bewertung`}>
      {[1, 2, 3, 4, 5].map((n) => {
        const active = value >= n;
        return (
          <Pressable
            key={n}
            style={styles.button}
            onPress={() => onChange(value === n ? 0 : n)}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${n}`}
            accessibilityState={{ selected: active }}
          >
            <Icon name={active ? pair.on : pair.off} size={28} />
          </Pressable>
        );
      })}
    </View>
  );
}

// Klassiker / Bobcast gehört: Icon-Knopf mit Beschriftung (Icon wechselt im aktiven Zustand).
export function IconToggle({
  kind,
  value,
  onChange,
  label,
}: {
  kind: keyof typeof TOGGLES;
  value: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  const pair = TOGGLES[kind];
  return (
    <Pressable
      style={styles.toggleRow}
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
    >
      <View style={styles.button}>
        <Icon name={value ? pair.on : pair.off} size={28} />
      </View>
      <Text style={styles.toggleLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  button: { backgroundColor: colors.surface, borderRadius: 10, padding: 6, alignItems: 'center', justifyContent: 'center' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  toggleLabel: { fontSize: 15, fontWeight: '600' },
});
