import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/Themed';
import { colors } from '@/lib/theme';
import Svg, { Circle } from 'react-native-svg';

type Props = {
  share: number; // 0-100
  centerValue: string;
  centerLabel: string;
  size?: number;
  color?: string;
  trackColor?: string;
};

// Ringdiagramm wie "Bereits gehört" in der PWA.
export function DonutChart({
  share,
  centerValue,
  centerLabel,
  size = 120,
  color = colors.accent,
  trackColor = colors.surfaceAlt,
}: Props) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, share));
  const filled = (clamped / 100) * circumference;

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Circle cx="50" cy="50" r={radius} stroke={trackColor} strokeWidth={12} fill="none" />
        {clamped > 0 ? (
          <Circle
            cx="50"
            cy="50"
            r={radius}
            stroke={color}
            strokeWidth={12}
            fill="none"
            strokeDasharray={`${filled} ${circumference}`}
            rotation={-90}
            origin="50, 50"
          />
        ) : null}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <Text style={styles.value}>{centerValue}</Text>
        <Text style={styles.label}>{centerLabel}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  value: { fontSize: 26, fontWeight: '800', color: colors.text },
  label: { fontSize: 12, color: colors.muted },
});
