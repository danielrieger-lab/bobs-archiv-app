import { Image } from 'expo-image';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CharacterPortrait } from '@/components/CharacterCarousel';
import { LineIcon } from '@/components/PlaylistLibrary';
import { ProfileCard } from '@/components/ProfileCard';
import { Text } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import type { Row } from '@/lib/offline';
import type { Profile, Summaries } from '@/lib/profile';
import { buildWrapped, WRAPPED_YEAR, type Named, type Wrapped } from '@/lib/wrapped';
import { loadWrappedExtras, type WrappedExtras } from '@/lib/wrappedData';

// Die Farben der App: Schwarz, Blau, Weiß, Rot im Wechsel.
const THEMES = [
  { background: '#000000', text: '#FFFFFF', soft: '#FFFFFFB3', bar: '#00A3E0', track: '#FFFFFF26' },
  { background: '#00A3E0', text: '#000000', soft: '#000000B3', bar: '#000000', track: '#00000026' },
  { background: '#FFFFFF', text: '#000000', soft: '#000000A6', bar: '#E31B23', track: '#0000001A' },
  { background: '#E31B23', text: '#FFFFFF', soft: '#FFFFFFD9', bar: '#FFFFFF', track: '#FFFFFF33' },
] as const;
type Theme = (typeof THEMES)[number];

const score = (n: number) => n.toFixed(1).replace('.', ',');
const episodes = (n: number) => (n === 1 ? '1 Folge' : `${n} Folgen`);
const times = (n: number) => (n === 1 ? '1×' : `${n}×`);
const day = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;

function duration(ms: number): { value: string; hint: string } {
  const hours = Math.round(ms / 3600000);
  const days = (ms / 86400000).toFixed(1).replace('.', ',');
  return { value: `${hours.toLocaleString('de-DE')} Std.`, hint: hours >= 24 ? `Das sind ${days} Tage Rocky Beach am Stück.` : '' };
}

function Cover({ path, size }: { path: string | null; size: number }) {
  return <Image source={{ uri: coverUrl(path) }} style={{ width: size, height: size, borderRadius: size * 0.06, backgroundColor: '#18181A' }} contentFit="cover" />;
}

function Bars({ items, theme, unit }: { items: Named[]; theme: Theme; unit: (n: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <View style={styles.bars}>
      {items.map((item) => (
        <View key={item.name} style={styles.barRow}>
          <View style={styles.barHead}>
            <Text style={[styles.barName, { color: theme.text }]} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={[styles.barValue, { color: theme.text }]}>{unit(item.count)}</Text>
          </View>
          <View style={[styles.track, { backgroundColor: theme.track }]}>
            <View style={[styles.fill, { backgroundColor: theme.bar, width: `${(item.count / max) * 100}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

// Blendet den Inhalt ein, sobald er da ist. Mit neuem "key" je Karte beginnt das jedes Mal von vorn.
function FadeIn({ children }: { children: ReactNode }) {
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(opacity, { toValue: 1, duration: 250, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [opacity]);
  return <Animated.View style={[styles.card, { opacity }]}>{children}</Animated.View>;
}

type Card = { key: string; heading: string; body: (theme: Theme) => ReactNode };

// Karten ohne Daten fallen weg.
function buildCards(w: Wrapped, extras: WrappedExtras, profile: Profile | null, width: number, big: number): Card[] {
  const cards: Card[] = [];
  const add = (show: unknown, key: string, heading: string, body: Card['body']) => {
    if (show) cards.push({ key, heading, body });
  };
  const time = duration(w.timeMs);
  const huge = (theme: Theme, value: string) => (
    <Text style={[styles.huge, { color: theme.text }]} numberOfLines={1} adjustsFontSizeToFit>
      {value}
    </Text>
  );
  const large = (theme: Theme, value: string) => (
    <Text style={[styles.large, { color: theme.text }]} numberOfLines={3} adjustsFontSizeToFit>
      {value}
    </Text>
  );
  const note = (theme: Theme, value: string) => <Text style={[styles.note, { color: theme.soft }]}>{value}</Text>;
  const cover = (theme: Theme, path: string | null, title: string, text: string) => (
    <>
      <Cover path={path} size={big} />
      {large(theme, title)}
      {note(theme, text)}
    </>
  );

  add(true, 'count', `Dein Jahr ${WRAPPED_YEAR} in Zahlen`, (t) => (
    <>
      {huge(t, String(w.count))}
      {note(t, w.count === 1 ? 'Folge gehört' : 'Folgen gehört')}
      {w.timeMs > 0 ? (
        <>
          <View style={styles.space} />
          {huge(t, time.value)}
          {note(t, `Hörzeit, mindestens. ${time.hint}`)}
        </>
      ) : null}
    </>
  ));
  add(true, 'repeat', w.repeated > w.once ? 'Du bist Wiederholungstäter' : 'Immer ein neuer Fall', (t) => (
    <>
      {huge(t, String(w.once))}
      {note(t, w.once === 1 ? 'Folge einmal gehört' : 'Folgen einmal gehört')}
      <View style={styles.space} />
      {huge(t, String(w.repeated))}
      {note(t, w.repeated === 1 ? 'Folge mehrmals gehört' : 'Folgen mehrmals gehört')}
    </>
  ));
  add(true, 'mix', 'Dein Serien-Mix', (t) => <Bars items={w.mix} theme={t} unit={episodes} />);
  add(w.decades.length > 0 && w.oldest && w.newest, 'decades', 'Deine Zeitreise', (t) => (
    <>
      {large(t, `Die ${w.decades[0].name} waren dein Jahrzehnt`)}
      <Bars items={w.decades.slice(0, 5)} theme={t} unit={episodes} />
      <View style={styles.pair}>
        {[
          { label: 'Älteste', item: w.oldest! },
          { label: 'Neueste', item: w.newest! },
        ].map(({ label, item }) => (
          <View key={label} style={styles.pairItem}>
            <Cover path={item.play.coverPath} size={big * 0.36} />
            <Text style={[styles.small, { color: t.text }]} numberOfLines={2}>
              {label}: {item.play.title} ({item.year})
            </Text>
          </View>
        ))}
      </View>
    </>
  ));
  add(w.vibes.length > 0, 'vibe', 'Dein Vibe', (t) => (
    <>
      {huge(t, w.vibes[0].name)}
      <Bars items={w.vibes.slice(0, 5)} theme={t} unit={episodes} />
    </>
  ));
  add(w.authors.length > 0, 'author', 'Autor*in des Jahres', (t) => (
    <>
      {large(t, w.authors[0].name)}
      <Bars items={w.authors.slice(0, 5)} theme={t} unit={episodes} />
    </>
  ));
  add(w.top.length > 0, 'top', 'Deine Folge des Jahres', (t) => (
    <>
      <Cover path={w.top[0].play.coverPath} size={big * 0.8} />
      {large(t, w.top[0].play.title)}
      {note(t, `${score(w.top[0].rating)} von 5`)}
      <View style={styles.list}>
        {w.top.slice(1).map(({ play, rating }, i) => (
          <View key={play.id} style={styles.listRow}>
            <Text style={[styles.rank, { color: t.text }]}>{i + 2}</Text>
            <Cover path={play.coverPath} size={36} />
            <Text style={[styles.listTitle, { color: t.text }]} numberOfLines={1}>
              {play.title}
            </Text>
            <Text style={[styles.barValue, { color: t.text }]}>{score(rating)}</Text>
          </View>
        ))}
      </View>
    </>
  ));
  add(w.flop, 'flop', 'Dein Reinfall des Jahres', (t) => cover(t, w.flop!.play.coverPath, w.flop!.play.title, `Nur ${score(w.flop!.rating)} von 5`));
  add(w.scariest, 'scary', 'Deine gruseligste Folge', (t) =>
    cover(t, w.scariest!.coverPath, w.scariest!.title, `Gruselfaktor ${score(w.scariest!.scariness)} von 5`),
  );
  add(w.loved.length > 0 || w.hated.length > 0, 'characters', 'Held und Hassfigur', (t) => (
    <View style={styles.pair}>
      {[
        { label: 'Most loved', entry: w.loved[0] },
        { label: 'Most hated', entry: w.hated[0] },
      ].map(({ label, entry }) =>
        entry ? (
          <View key={label} style={styles.pairItem}>
            <View style={styles.portrait}>
              <CharacterPortrait name={entry.name} speaker="" width={(width - 64) / 2} />
            </View>
            <Text style={[styles.small, { color: t.soft }]}>{label}</Text>
            <Text style={[styles.pairName, { color: t.text }]} numberOfLines={2}>
              {entry.name}
            </Text>
            <Text style={[styles.small, { color: t.soft }]}>{times(entry.count)} gewählt</Text>
          </View>
        ) : null,
      )}
    </View>
  ));
  add(w.against, 'against', 'Gegen den Strom', (t) =>
    cover(
      t,
      w.against!.play.coverPath,
      w.against!.play.title,
      `Du: ${score(w.against!.mine)} · Alle: ${score(w.against!.average)}\n${w.against!.mine > w.against!.average ? 'Du mochtest sie deutlich lieber als die anderen.' : 'Die anderen mochten sie deutlich lieber als du.'}`,
    ),
  );
  add(w.streak && w.streak.length > 1, 'streak', 'Deine längste Serie', (t) => (
    <>
      {huge(t, `${w.streak!.length} Tage`)}
      {note(t, `So lange hast du ohne Pause ermittelt, vom ${day(w.streak!.from)} bis zum ${day(w.streak!.to)}`)}
    </>
  ));
  const ranking = [{ name: 'Du', count: w.count }, ...extras.friends].sort((a, b) => b.count - a.count);
  const place = ranking.findIndex((r) => r.name === 'Du') + 1;
  add(extras.friends.length > 0, 'friends', 'Du und deine Freunde', (t) => (
    <>
      {large(t, place === 1 ? 'Niemand hat mehr gehört als du' : `Platz ${place} von ${ranking.length}`)}
      <Bars items={ranking.slice(0, 5)} theme={t} unit={episodes} />
      {extras.dispute ? (
        <View style={styles.dispute}>
          <Cover path={extras.dispute.coverPath} size={big * 0.36} />
          <View style={styles.disputeText}>
            <Text style={[styles.small, { color: t.soft }]}>Euer Streitfall</Text>
            <Text style={[styles.pairName, { color: t.text }]} numberOfLines={2}>
              {extras.dispute.title}
            </Text>
            <Text style={[styles.small, { color: t.text }]}>
              Du: {score(extras.dispute.mine)} · {extras.dispute.friend}: {score(extras.dispute.theirs)}
            </Text>
          </View>
        </View>
      ) : null}
    </>
  ));
  add(true, 'detective', 'Dein Detektivtyp', (t) => (
    <>
      <Text style={[styles.marks, { color: t.bar }]}>???</Text>
      {large(t, w.detective.title)}
      {note(t, w.detective.reason)}
    </>
  ));
  const facts = [
    { label: 'Gehört', value: episodes(w.count) },
    { label: 'Hörzeit', value: w.timeMs > 0 ? time.value : '' },
    { label: 'Folge des Jahres', value: w.top[0]?.play.title ?? '' },
    { label: 'Vibe', value: w.vibes[0]?.name ?? '' },
    { label: 'Lieblingscharakter', value: w.loved[0]?.name ?? '' },
    { label: 'Detektivtyp', value: w.detective.title },
  ].filter((f) => f.value);
  add(true, 'summary', `Dein Bobs Archiv ${WRAPPED_YEAR}`, (t) => (
    <>
      {profile ? <ProfileCard profile={profile} width={Math.min(width - 48, 420)} /> : null}
      <View style={styles.list}>
        {facts.map((f) => (
          <View key={f.label} style={styles.fact}>
            <Text style={[styles.small, { color: t.soft }]}>{f.label}</Text>
            <Text style={[styles.factValue, { color: t.text }]} numberOfLines={2}>
              {f.value}
            </Text>
          </View>
        ))}
      </View>
    </>
  ));
  return cards;
}

type Props = { episodes: Row[]; ratings: Record<string, Row>; summaries: Summaries; profile: Profile | null; onClose: () => void };

// Jahresrückblick als bildschirmfüllende Karten: rechts tippen = weiter, links tippen = zurück.
export function WrappedWindow({ episodes: catalog, ratings, summaries, profile, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [extras, setExtras] = useState<WrappedExtras | null>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let active = true;
    loadWrappedExtras().then((res) => {
      if (active) setExtras(res);
    });
    return () => {
      active = false;
    };
  }, []);

  const wrapped = useMemo(
    () => (extras ? buildWrapped({ episodes: catalog, ratings, summaries, vibes: extras.vibes, days: extras.days, later: extras.later }) : null),
    [catalog, ratings, summaries, extras],
  );
  const big = Math.min(width - 96, height * 0.36);
  const cards = wrapped && extras ? buildCards(wrapped, extras, profile, width, big) : [];
  const card = cards[Math.min(index, cards.length - 1)];
  // Der Abschluss ist immer schwarz, damit sich die weiße Visitenkarte abhebt.
  const theme = THEMES[card?.key === 'summary' ? 0 : index % THEMES.length];

  const go = (step: 1 | -1) => {
    const next = index + step;
    if (next < 0) return;
    if (next >= cards.length) {
      onClose();
      return;
    }
    setIndex(next);
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={[styles.screen, { backgroundColor: theme.background, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 16 }]}>
        {card ? (
          <>
            <View style={styles.progress}>
              {cards.map((c, i) => (
                <View key={c.key} style={[styles.step, { backgroundColor: i <= index ? theme.text : theme.track }]} />
              ))}
            </View>
            <FadeIn key={card.key}>
              <Text style={[styles.heading, { color: theme.text }]}>{card.heading}</Text>
              <View style={styles.body}>{card.body(theme)}</View>
              {index === 0 && extras && !extras.complete ? (
                <Text style={[styles.small, { color: theme.soft }]}>Deine Freunde und deine Serie fehlen, weil sie gerade nicht geladen werden konnten.</Text>
              ) : null}
            </FadeIn>
            <View style={styles.touch}>
              <Pressable style={styles.touchBack} onPress={() => go(-1)} accessibilityRole="button" accessibilityLabel="Vorherige Karte" />
              <Pressable
                style={styles.touchNext}
                onPress={() => go(1)}
                accessibilityRole="button"
                accessibilityLabel={index === cards.length - 1 ? 'Wrapped beenden' : 'Nächste Karte'}
              />
            </View>
          </>
        ) : extras ? (
          <View style={styles.center}>
            <Text style={[styles.note, { color: theme.text }]}>Du hast noch keine gehörten Folgen eingetragen.</Text>
          </View>
        ) : (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={theme.text} />
            <Text style={[styles.note, { color: theme.text }]}>Dein Jahr wird ausgewertet …</Text>
          </View>
        )}
        <Pressable style={[styles.close, { top: insets.top + 20 }]} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Schließen">
          <LineIcon name="close" color={theme.text} />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  progress: { flexDirection: 'row', gap: 4, paddingHorizontal: 16 },
  step: { flex: 1, height: 3, borderRadius: 2 },
  card: { flex: 1, paddingHorizontal: 24, paddingTop: 22 },
  heading: { fontSize: 26, lineHeight: 32, fontWeight: '800', marginRight: 44 },
  body: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 24 },
  touch: { ...StyleSheet.absoluteFill, flexDirection: 'row' },
  touchBack: { flex: 1 },
  touchNext: { flex: 2 },
  close: { position: 'absolute', right: 14, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  huge: { fontSize: 76, lineHeight: 88, fontWeight: '800', textAlign: 'center' },
  large: { fontSize: 28, lineHeight: 34, fontWeight: '800', textAlign: 'center' },
  marks: { fontSize: 110, lineHeight: 124, fontWeight: '800', textAlign: 'center' },
  note: { fontSize: 18, lineHeight: 25, textAlign: 'center' },
  small: { fontSize: 14, lineHeight: 19 },
  space: { height: 14 },
  bars: { alignSelf: 'stretch', gap: 14 },
  barRow: { gap: 6 },
  barHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  barName: { flex: 1, fontSize: 17, fontWeight: '700' },
  barValue: { fontSize: 15, fontWeight: '700' },
  track: { height: 10, borderRadius: 5, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 5 },
  pair: { flexDirection: 'row', justifyContent: 'center', alignSelf: 'stretch', gap: 16 },
  pairItem: { flex: 1, alignItems: 'flex-start', gap: 6 },
  pairName: { fontSize: 18, lineHeight: 23, fontWeight: '800' },
  portrait: { borderRadius: 12, overflow: 'hidden' },
  list: { alignSelf: 'stretch', gap: 10 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rank: { width: 16, fontSize: 17, fontWeight: '800' },
  listTitle: { flex: 1, fontSize: 15, fontWeight: '600' },
  dispute: { flexDirection: 'row', alignSelf: 'stretch', alignItems: 'center', gap: 14, marginTop: 10 },
  disputeText: { flex: 1, gap: 3 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16 },
  factValue: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '800', textAlign: 'right' },
});
