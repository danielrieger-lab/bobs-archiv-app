import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

// Graue Sanduhr, die mittig über ein Cover gelegt wird: "Änderung noch nicht hochgeladen".
export function HourglassBadge({ size = 36 }: { size?: number }) {
  return (
    <View style={styles.wrap} pointerEvents="none">
      <View style={[styles.badge, { width: size, height: size, borderRadius: size / 2 }]}>
        <Svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24">
          <Path
            d="M7 3H17V6.5L13 12L17 17.5V21H7V17.5L11 12L7 6.5Z"
            fill="#6b7280"
            stroke="#d1d5db"
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Path d="M9.2 19.5H14.8L12 15.6Z" fill="#e5e7eb" />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  badge: { backgroundColor: 'rgba(0, 0, 0, 0.6)', alignItems: 'center', justifyContent: 'center' },
});
