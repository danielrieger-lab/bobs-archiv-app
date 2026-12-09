import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Text } from '@/components/Themed';

type Segment = { value: number; color: string }; // value: Anteil 0–1 am ganzen Kreis

// Ring aus aufeinanderfolgenden Abschnitten (oben beginnend, im Uhrzeigersinn), Prozentzahl in der Mitte.
export function CategoryDonut({ segments, label, size = 150 }: { segments: Segment[]; label: string; size?: number }) {
  const radius = 40;
  const stroke = 12;
  const circumference = 2 * Math.PI * radius;
  // Länge und Startpunkt jedes Abschnitts vorab berechnen.
  const arcs = segments.map((s, i) => {
    const length = Math.max(0, Math.min(1, s.value)) * circumference;
    const offset = segments.slice(0, i).reduce((t, p) => t + Math.max(0, Math.min(1, p.value)) * circumference, 0);
    return { color: s.color, length, offset };
  });
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Circle cx="50" cy="50" r={radius} stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} fill="none" />
        {arcs.map(({ color, length, offset }, i) => {
          if (length <= 0) return null;
          return (
            <Circle
              key={i}
              cx="50"
              cy="50"
              r={radius}
              stroke={color}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={`${length} ${circumference}`}
              strokeDashoffset={-offset}
              rotation={-90}
              origin="50, 50"
            />
          );
        })}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <Text style={[styles.value, { fontSize: size * 0.2 }]}>{label}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  value: { color: '#FFFFFF', fontWeight: '400' },
});
