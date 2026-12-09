import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { Image } from 'expo-image';
import { Text } from '@/components/Themed';
import { Silhouette } from '@/components/Silhouette';
import type { CharacterOption } from '@/components/CharacterInput';
import { guessGender, portraitFor } from '@/lib/portraits';
import { colors } from '@/lib/theme';

const CARD_W = 112;
const CARD_H = Math.round(CARD_W / 0.695); // Seitenverhältnis der Porträts
const SPACING = 12;
const ITEM = CARD_W + SPACING;

type Props = {
  value: string;
  onChange: (name: string) => void;
  options: CharacterOption[]; // Rollen der Folge
  accent: string; // Rahmenfarbe der gewählten Karte
};

// Bilderkarussell zur Wahl einer Rolle der Folge: Wischen wechselt die Rolle, die Karte in der Mitte ist gewählt.
// Die erste Karte steht für "keiner".
export function CharacterCarousel({ value, onChange, options, accent }: Props) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const offsetX = useRef(0);
  const [width, setWidth] = useState(0);
  const [liveIndex, setLiveIndex] = useState<number | null>(null); // während des Wischens

  // Ein gespeicherter Name, der nicht (mehr) in der Sprecherliste steht, bleibt als eigene Karte wählbar.
  const items = useMemo(() => {
    const list: CharacterOption[] = [{ name: '', speaker: '' }, ...options];
    const v = value.trim();
    if (v && !options.some((o) => o.name.toLowerCase() === v.toLowerCase())) list.splice(1, 0, { name: v, speaker: '' });
    return list;
  }, [options, value]);

  const selectedIndex = Math.max(0, items.findIndex((o) => o.name.toLowerCase() === value.trim().toLowerCase()));
  const shownIndex = liveIndex ?? selectedIndex;
  const shown = items[shownIndex] ?? items[0];
  const sidePadding = Math.max(0, (width - CARD_W) / 2 - SPACING / 2);

  // Wird der Wert von außen gesetzt (Laden, Zurücksetzen), das Karussell dorthin drehen.
  useEffect(() => {
    if (width <= 0 || liveIndex !== null) return;
    if (Math.round(offsetX.current / ITEM) === selectedIndex) return;
    scrollRef.current?.scrollTo({ x: selectedIndex * ITEM, animated: false });
    offsetX.current = selectedIndex * ITEM;
  }, [selectedIndex, width, liveIndex]);

  const indexAt = (x: number) => Math.min(items.length - 1, Math.max(0, Math.round(x / ITEM)));

  const settle = (x: number) => {
    const index = indexAt(x);
    setLiveIndex(null);
    if (items[index] && items[index].name !== value) onChange(items[index].name);
  };

  const pick = (index: number) => {
    scrollRef.current?.scrollTo({ x: index * ITEM, animated: true });
    onChange(items[index].name);
  };

  return (
    <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
      {width > 0 ? (
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={ITEM}
          decelerationRate="fast"
          contentOffset={{ x: selectedIndex * ITEM, y: 0 }}
          contentContainerStyle={{ paddingHorizontal: sidePadding }}
          scrollEventThrottle={16}
          onScroll={(e) => {
            offsetX.current = e.nativeEvent.contentOffset.x;
            if (liveIndex !== null) {
              const index = indexAt(offsetX.current);
              if (index !== liveIndex) setLiveIndex(index);
            }
          }}
          onScrollBeginDrag={() => setLiveIndex(indexAt(offsetX.current))}
          onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}
          accessibilityRole="adjustable"
          accessibilityLabel={shown.name || 'Kein Charakter gewählt'}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => {
            const next = shownIndex + (e.nativeEvent.actionName === 'increment' ? 1 : -1);
            if (next >= 0 && next < items.length) pick(next);
          }}
        >
          {items.map((item, index) => {
            const active = index === shownIndex;
            return (
              <Pressable
                key={`${index}-${item.name}`}
                onPress={() => pick(index)}
                style={[styles.card, active ? { borderColor: accent } : styles.cardInactive]}
              >
                {!item.name ? (
                  <View style={styles.none}>
                    <Text style={styles.noneText}>keiner</Text>
                  </View>
                ) : (
                  <CharacterPortrait name={item.name} speaker={item.speaker} width={CARD_W - 4} />
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <View style={{ height: CARD_H }} />
      )}
      <Text style={styles.name} numberOfLines={1}>
        {shown.name || 'kein Charakter'}
      </Text>
      <Text style={styles.speaker} numberOfLines={1}>
        {shown.speaker ? `gesprochen von ${shown.speaker}` : ' '}
      </Text>
    </View>
  );
}

// Porträt vergrößert und aufs Gesicht ausgerichtet. Mit der Mischung "screen" wird das Schwarz der Zeichnung
// durch den Hintergrund (Farbton der Figur) ersetzt, die Linien werden dabei zusätzlich aufgehellt.
export function TintedPortrait({ source, width, height }: { source: number; width: number; height: number }) {
  return (
    <View style={{ position: 'absolute', width: width * 1.5, height: height * 1.5, left: -width * 0.4, top: -height * 0.12, mixBlendMode: 'screen' }}>
      <Image source={source} style={{ width: '100%', height: '100%' }} contentFit="cover" />
    </View>
  );
}

// Bild einer Rolle im Seitenverhältnis der Porträts: Porträt vergrößert und aufs Gesicht ausgerichtet
// (die Zeichnungen haben viel Rand), sonst eine graue Silhouette.
export function CharacterPortrait({ name, speaker, width }: { name: string; speaker: string; width: number }) {
  const height = width / 0.695;
  const portrait = portraitFor(name);
  return (
    // Hier ohne Tönung: Zeichnung auf ihrem schwarzen Grund (die Tönung gibt es nur auf der Visitenkarte).
    <View style={{ width, height, overflow: 'hidden', backgroundColor: '#000000' }}>
      {portrait ? (
        <Image
          source={portrait.source}
          style={{ position: 'absolute', width: width * 1.5, height: height * 1.5, left: -width * 0.4, top: -height * 0.12 }}
          contentFit="cover"
        />
      ) : (
        <Silhouette gender={guessGender(name, speaker)} width={width} height={height} />
      )}
    </View>
  );
}

// Charakterkarte (z. B. im Reiter "Charaktere"): Bild, darunter Rollenname und Sprecher.
type CardProps = {
  role: string;
  name: string;
  speaker: string;
  width: number;
  mark?: 'loved' | 'hated' | null; // als Most loved / Most hated markiert
  onLongPress?: () => void;
};

export function CharacterCard({ role, name, speaker, width, mark = null, onLongPress }: CardProps) {
  const markColor = mark === 'loved' ? colors.success : mark === 'hated' ? colors.danger : null;
  return (
    <Pressable
      style={{ width }}
      onLongPress={onLongPress}
      delayLongPress={400}
      accessibilityLabel={[role, speaker, mark === 'loved' ? 'Most loved' : mark === 'hated' ? 'Most hated' : '']
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={onLongPress ? 'Lange drücken, um die Rolle als Most loved oder Most hated zu markieren' : undefined}
    >
      <View style={[styles.gridCard, markColor ? { borderColor: markColor, borderWidth: 3 } : null]}>
        <CharacterPortrait name={name} speaker={speaker} width={width - 4} />
      </View>
      <Text style={styles.gridRole} numberOfLines={2}>
        {role || '–'}
      </Text>
      <Text style={styles.gridSpeaker} numberOfLines={2}>
        {speaker || '–'}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: CARD_W,
    height: CARD_H,
    marginHorizontal: SPACING / 2,
    borderRadius: 12,
    borderWidth: 2,
    overflow: 'hidden',
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInactive: { borderColor: 'transparent', opacity: 0.45, transform: [{ scale: 0.9 }] },
  none: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  noneText: { color: colors.muted, fontSize: 15 },
  gridCard: { borderRadius: 12, borderWidth: 2, borderColor: colors.border, overflow: 'hidden' },
  gridRole: { color: colors.accentText, fontSize: 14, fontWeight: '600', marginTop: 6 },
  gridSpeaker: { color: colors.muted, fontSize: 13, marginTop: 2 },
  name: { textAlign: 'center', fontSize: 17, fontWeight: '700', marginTop: 8 },
  speaker: { textAlign: 'center', fontSize: 13, color: colors.muted, marginTop: 2 },
});
