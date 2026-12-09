import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { Text } from '@/components/Themed';

// Bausteine der Profilseite nach dem Entwurf: Aktenreiter, Platz-/Symbol-Abzeichen und ausklappbare Listen.

export const MEDAL_COLORS = ['#FFBE55', '#B5B5B5', '#FF8A45'];
export const BADGE_BLUE = '#00A3E0';

// Aktenreiter (Trapez) mit Beschriftung. Die Zeile hat die Farbe des Bereichs darüber (background).
export function FolderTab({
  label,
  color,
  textColor,
  background,
  align = 'left',
}: {
  label: string;
  color: string;
  textColor: string;
  background: string;
  align?: 'left' | 'right';
}) {
  const [width, setWidth] = useState(0);
  const height = 44;
  const slant = 26;
  return (
    <View style={{ backgroundColor: background, flexDirection: 'row', justifyContent: align === 'left' ? 'flex-start' : 'flex-end' }}>
      <View
        style={{ height, justifyContent: 'center', paddingLeft: align === 'left' ? 32 : slant + 20, paddingRight: align === 'left' ? slant + 20 : 32 }}
        onLayout={(e) => setWidth(Math.ceil(e.nativeEvent.layout.width))}
      >
        {width > 0 ? (
          <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
            <Path
              d={`M0 ${height} L${slant} 0 L${width - slant} 0 L${width} ${height} Z`}
              fill={color}
            />
            {/* Der Reiter geht nahtlos in den Bereich darunter über */}
            <Path d={`M0 ${height - 1} H${width} V${height} H0 Z`} fill={color} />
          </Svg>
        ) : null}
        <Text style={[styles.tabText, { color: textColor }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </View>
  );
}

type IconKind = 'repeat' | 'thought' | 'bolt';

function BadgeIcon({ kind, size }: { kind: IconKind; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {kind === 'repeat' ? (
        <>
          <Path d="M5 11V9a3 3 0 0 1 3-3h10" stroke="#000" strokeWidth={2.6} fill="none" strokeLinecap="round" />
          <Path d="M15.5 3 L19 6 L15.5 9" stroke="#000" strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M19 13v2a3 3 0 0 1-3 3H6" stroke="#000" strokeWidth={2.6} fill="none" strokeLinecap="round" />
          <Path d="M8.5 21 L5 18 L8.5 15" stroke="#000" strokeWidth={2.6} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : null}
      {kind === 'thought' ? (
        <>
          <Path
            d="M7 15.5a3.2 3.2 0 0 1-.6-6.3 3.6 3.6 0 0 1 6.6-2.4 3.3 3.3 0 0 1 5.4 1.9 3 3 0 0 1-.4 6 3.4 3.4 0 0 1-5.2.9 3.6 3.6 0 0 1-5.8-.1z"
            fill="#000"
          />
          <Circle cx="6" cy="18.2" r="1.5" fill="#000" />
          <Circle cx="3.8" cy="20.8" r="1" fill="#000" />
        </>
      ) : null}
      {kind === 'bolt' ? <Path d="M14 2 L5 13.5 H11 L9.5 22 L19 9.5 H13 Z" fill="#000" /> : null}
    </Svg>
  );
}

// Rundes Abzeichen unten links an einer Kachel: Platz (1., 2., 3.) oder ein Symbol.
export function Badge({ size, place, icon }: { size: number; place?: number; icon?: IconKind }) {
  const color = place ? MEDAL_COLORS[place - 1] : BADGE_BLUE;
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size / 2, backgroundColor: color, left: -size * 0.45, bottom: -size * 0.3 }]}>
      {place ? (
        <Text style={{ color: '#000', fontSize: size * 0.5 }}>{place}.</Text>
      ) : icon ? (
        <BadgeIcon kind={icon} size={size * 0.62} />
      ) : null}
    </View>
  );
}

// Kachel (Cover oder Porträt) mit weichem Schatten und Abzeichen.
export function Tile({
  width,
  height,
  radius,
  shadowColor,
  children,
  badge,
  onPress,
  label,
}: {
  width: number;
  height: number;
  radius: number;
  shadowColor: string;
  children?: ReactNode;
  badge?: ReactNode;
  onPress?: () => void;
  label: string;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={label}>
      <View style={[styles.tileShadow, { width, height, borderRadius: radius, shadowColor }]}>
        <View style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: '#18181A' }}>{children}</View>
      </View>
      {badge}
    </Pressable>
  );
}

// Ausklappbare Liste mit Dreieck vor dem Titel.
export function Collapsible({
  title,
  color,
  lineColor,
  children,
  divider = false,
}: {
  title: string;
  color: string;
  lineColor: string;
  children: ReactNode;
  divider?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={divider ? { borderTopWidth: StyleSheet.hairlineWidth * 2, borderColor: lineColor } : null}>
      <Pressable
        style={styles.toggle}
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Svg width={22} height={18} viewBox="0 0 22 18" style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Path d="M0 0 H22 L11 18 Z" fill={color} />
        </Svg>
        <Text style={[styles.toggleText, { color }]}>{title}</Text>
      </Pressable>
      {open ? <View style={styles.list}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tabText: { fontSize: 17 },
  badge: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  tileShadow: { shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 2 }, elevation: 6, backgroundColor: '#18181A' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 },
  toggleText: { fontSize: 20 },
  list: { paddingBottom: 8 },
});
