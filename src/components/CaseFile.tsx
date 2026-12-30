// Bausteine der Fallakte im Wrapped: Mappe, Blatt, eingeklebtes Foto und Stempel.
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FOLDER_BACK, FOLDER_FRONT } from '@/components/PlaylistParts';
import { Text } from '@/components/Themed';

export const INK = '#1B1826';
export const STAMP_RED = '#C4161C';
export const FLAP = 62; // so weit verdeckt die Vorderseite der Mappe das Blatt (dazu kommt der sichere Bereich unten)

// Die Blätter liegen leicht schief aufeinander, dadurch sieht man den Stapel.
const TILTS = ['-0.6deg', '0.7deg', '-0.2deg', '1deg', '-0.9deg'];

// Ein Blatt. out = herausgezogen, sonst steckt es unsichtbar in der Mappe. Der Wechsel wird animiert.
// Das erste Blatt (enter) gleitet gleich beim Öffnen heraus.
export function Sheet({ number, out, enter, current, travel, children }: {
  number: number;
  out: boolean;
  enter: boolean;
  current: boolean;
  travel: number;
  children: ReactNode;
}) {
  const [shift] = useState(() => new Animated.Value(out && !enter ? 0 : travel));
  useEffect(() => {
    const animation = Animated.timing(shift, {
      toValue: out ? 0 : travel,
      duration: out ? 520 : 380,
      easing: out ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [shift, out, travel]);
  return (
    <Animated.View
      style={[styles.sheet, { transform: [{ translateY: shift }, { rotate: TILTS[number % TILTS.length] }] }]}
      aria-hidden={!current}
      accessibilityElementsHidden={!current}
      importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}

// Rückseite der Mappe, hinter den Blättern.
export function FolderBack({ height }: { height: number }) {
  return <View style={[styles.back, { height }]} />;
}

// Vorderseite mit Reiter, vor den Blättern. bottom = sicherer Bereich unten.
export function FolderFront({ width, bottom, label, detail }: { width: number; bottom: number; label: string; detail: string }) {
  const height = FLAP + bottom;
  const tab = width * 0.52;
  return (
    <View style={[styles.front, { height }]}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Path
          d={`M0 12 Q0 0 12 0 H${tab - 12} Q${tab} 0 ${tab + 8} 9 L${tab + 14} 16 H${width - 10} Q${width} 16 ${width} 26 V${height} H0 Z`}
          fill={FOLDER_FRONT}
          stroke={FOLDER_BACK}
          strokeWidth={1.5}
        />
      </Svg>
      <View style={styles.frontText}>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.detail} numberOfLines={1}>
          {detail}
        </Text>
      </View>
    </View>
  );
}

// Eingeklebtes Foto mit weißem Rand, auf Wunsch mit Stempel darüber.
export function Photo({ tilt = '-1.5deg', stamp, children }: { tilt?: string; stamp?: string; children: ReactNode }) {
  return (
    <View style={{ transform: [{ rotate: tilt }] }}>
      <View style={styles.photo}>{children}</View>
      {stamp ? (
        <View style={styles.photoStamp}>
          <Stamp text={stamp} />
        </View>
      ) : null}
    </View>
  );
}

export function Stamp({ text, size = 20 }: { text: string; size?: number }) {
  return (
    <View style={styles.stamp}>
      <Text style={[styles.stampText, { fontSize: size, lineHeight: size * 1.25 }]} numberOfLines={1} adjustsFontSizeToFit>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#F7F1E1',
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#CFC3A3',
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  back: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: FOLDER_BACK, borderTopLeftRadius: 12, borderTopRightRadius: 12 },
  front: { position: 'absolute', left: 0, right: 0, bottom: 0, elevation: 12 },
  frontText: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, height: FLAP, paddingTop: 8, gap: 12 },
  label: { flex: 1, color: INK, fontSize: 18, fontWeight: '800' },
  detail: { color: INK, fontSize: 14, fontWeight: '600' },
  photo: {
    backgroundColor: '#FFFFFF',
    padding: 8,
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  photoStamp: { position: 'absolute', right: -14, bottom: 14 },
  stamp: {
    borderWidth: 3,
    borderColor: STAMP_RED,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 3,
    backgroundColor: '#F7F1E1E6',
    transform: [{ rotate: '-9deg' }],
  },
  stampText: { color: STAMP_RED, fontWeight: '800', letterSpacing: 1.5 },
});
