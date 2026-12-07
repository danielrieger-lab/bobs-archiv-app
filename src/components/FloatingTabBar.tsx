import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';

// Schwebende Navigationsleiste im Apple-Glasdesign ("Liquid Glass", ab iOS 26).
// Auf älteren iOS-Versionen oder ohne verfügbares Liquid Glass: Milchglas-Unschärfe. Bei der Bedienungshilfe
// "Transparenz reduzieren": einfarbig dunkel.

const BAR_HEIGHT = 64;
const SIDE_MARGIN = 20;
const GLASS_TINT = 'rgba(0, 173, 236, 0.30)'; // leichter Cyan-Schimmer des Glases (Markenfarbe der PWA)
const ACTIVE_BACKGROUND = 'rgba(255, 255, 255, 0.24)';

function liquidGlassAvailable(): boolean {
  try {
    return isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

function useReduceTransparency(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then((value) => {
      if (active) setReduced(value);
    });
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduced);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

function Surface({ mode, children }: { mode: 'glass' | 'blur' | 'solid'; children: ReactNode }) {
  if (mode === 'glass') {
    return (
      <GlassView glassEffectStyle="regular" tintColor={GLASS_TINT} style={styles.bar}>
        {children}
      </GlassView>
    );
  }
  if (mode === 'blur') {
    return (
      <View style={[styles.bar, styles.fallbackBar]}>
        <BlurView intensity={70} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.fallbackTint]} />
        {children}
      </View>
    );
  }
  return <View style={[styles.bar, styles.fallbackBar, styles.solidBar]}>{children}</View>;
}

export function FloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const reduceTransparency = useReduceTransparency();
  const bottom = Math.max(insets.bottom - 8, 12);
  const mode = reduceTransparency ? 'solid' : liquidGlassAvailable() ? 'glass' : 'blur';

  return (
    <View style={[styles.wrap, { paddingBottom: bottom }]} pointerEvents="box-none">
      <Surface mode={mode}>
        <View style={styles.row}>
          {state.routes.map((route, index) => {
            const { options } = descriptors[route.key];
            const focused = state.index === index;
            const color = focused ? '#ffffff' : 'rgba(255, 255, 255, 0.72)';

            // Je Tab die eigene Navigation nutzen (steht in jeder Version zur Verfügung); "navigation" der Leiste nur als Ersatz.
            const nav = descriptors[route.key]?.navigation ?? navigation;
            const onPress = () => {
              const event = nav?.emit?.({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event?.defaultPrevented) nav?.navigate?.(route.name, route.params);
            };
            const onLongPress = () => nav?.emit?.({ type: 'tabLongPress', target: route.key });

            return (
              <Fragment key={route.key}>
                <Pressable
                  style={[styles.button, focused && styles.buttonActive]}
                  onPress={onPress}
                  onLongPress={onLongPress}
                  accessibilityRole="button"
                  accessibilityState={{ selected: focused }}
                  accessibilityLabel={options.tabBarAccessibilityLabel ?? options.title}
                >
                  {options.tabBarIcon?.({ focused, color, size: 26 })}
                </Pressable>
              </Fragment>
            );
          })}
        </View>
      </Surface>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: SIDE_MARGIN },
  bar: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2 },
  // Ersatz ohne Liquid Glass: Rundung muss die Unschärfe abschneiden, dazu ein feiner heller Rand.
  fallbackBar: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(255, 255, 255, 0.25)' },
  fallbackTint: { backgroundColor: 'rgba(0, 173, 236, 0.18)' },
  solidBar: { backgroundColor: '#0f172a' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'stretch', padding: 6, gap: 4 },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: (BAR_HEIGHT - 12) / 2 },
  buttonActive: { backgroundColor: ACTIVE_BACKGROUND },
});
