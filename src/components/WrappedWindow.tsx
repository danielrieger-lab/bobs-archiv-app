import { Image } from 'expo-image';
import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FLAP, FolderBack, FolderFront, INK, Photo, Sheet, Stamp, STAMP_RED } from '@/components/CaseFile';
import { CharacterPortrait } from '@/components/CharacterCarousel';
import { LineIcon } from '@/components/PlaylistLibrary';
import { FOLDER_FRONT } from '@/components/PlaylistParts';
import { cardSize, ProfileCard } from '@/components/ProfileCard';
import { EXPORT_HEIGHT, EXPORT_WIDTH, ImageGateContext, SheetExport } from '@/components/SheetExport';
import { Text } from '@/components/Themed';
import { coverUrl } from '@/lib/covers';
import type { Row } from '@/lib/offline';
import type { Profile, Summaries } from '@/lib/profile';
import { askToSaveImages } from '@/lib/saveImages';
import { colors } from '@/lib/theme';
import { buildWrapped, WRAPPED_YEAR, type Named, type Wrapped } from '@/lib/wrapped';
import { loadWrappedExtras, type WrappedExtras } from '@/lib/wrappedData';

// Tinte auf Papier, die Balken abwechselnd in den Farben der App.
const SOFT = '#1B1826B3';
const TRACK = '#1B18261F';
const THEMES = [
  { text: INK, soft: SOFT, bar: '#0089BF', track: TRACK },
  { text: INK, soft: SOFT, bar: STAMP_RED, track: TRACK },
  { text: INK, soft: SOFT, bar: INK, track: TRACK },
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
  const uri = coverUrl(path);
  const gate = useContext(ImageGateContext); // nur beim Export
  useEffect(() => {
    if (uri) gate?.add();
  }, [gate, uri]);
  return (
    <Image
      source={{ uri }}
      style={{ width: size, height: size, borderRadius: size * 0.06, backgroundColor: '#18181A' }}
      contentFit="cover"
      onLoadEnd={() => gate?.done()}
    />
  );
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

type Card = { key: string; heading: string; body: (theme: Theme) => ReactNode };

// Karten ohne Daten fallen weg.
function buildCards(w: Wrapped, extras: WrappedExtras, profile: Profile | null, width: number, big: number): Card[] {
  const cards: Card[] = [];
  const add = (show: unknown, key: string, heading: string, body: Card['body']) => {
    if (show) cards.push({ key, heading, body });
  };
  const time = duration(w.timeMs);
  const cardWidth = Math.min(width - 72, 420);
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
  const cover = (theme: Theme, path: string | null, title: string, text: string, stamp?: string) => (
    <>
      <Photo stamp={stamp}>
        <Cover path={path} size={big} />
      </Photo>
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
      <Photo stamp="GELÖST">
        <Cover path={w.top[0].play.coverPath} size={big * 0.72} />
      </Photo>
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
  add(w.flop, 'flop', 'Dein Reinfall des Jahres', (t) => cover(t, w.flop!.play.coverPath, w.flop!.play.title, `Nur ${score(w.flop!.rating)} von 5`, 'REINFALL'));
  add(w.scariest, 'scary', 'Deine gruseligste Folge', (t) =>
    cover(t, w.scariest!.coverPath, w.scariest!.title, `Gruselfaktor ${score(w.scariest!.scariness)} von 5`, 'GRUSELIG'),
  );
  add(w.loved.length > 0 || w.hated.length > 0, 'characters', 'Held und Hassfigur', (t) => (
    <View style={styles.pair}>
      {[
        { label: 'Most loved', entry: w.loved[0] },
        { label: 'Most hated', entry: w.hated[0] },
      ].map(({ label, entry }) =>
        entry ? (
          <View key={label} style={styles.pairItem}>
            <Photo tilt={label === 'Most loved' ? '-2deg' : '1.5deg'}>
              <CharacterPortrait name={entry.name} speaker="" width={(width - 122) / 2} />
            </Photo>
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
      <Text style={[styles.marks, { color: t.text }]}>???</Text>
      <Stamp text={w.detective.title} size={22} />
      <View style={styles.space} />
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
      {profile ? (
        <View style={[styles.profile, { borderRadius: cardSize(cardWidth).radius }]}>
          <ProfileCard profile={profile} width={cardWidth} />
        </View>
      ) : null}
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

function SheetContent({ card, number, bottom, hint }: { card: Card; number: number; bottom: number; hint?: string }) {
  const theme = THEMES[number % THEMES.length];
  return (
    <View style={[styles.card, { paddingBottom: bottom }]}>
      <Text style={styles.heading}>{card.heading}</Text>
      <View style={styles.rule} />
      <View style={styles.body}>{card.body(theme)}</View>
      {hint ? <Text style={[styles.small, { color: theme.soft }]}>{hint}</Text> : null}
    </View>
  );
}

type Props = { episodes: Row[]; ratings: Record<string, Row>; summaries: Summaries; profile: Profile | null; onClose: () => void };

// Jahresrückblick als Fallakte: Jede Karte ist ein Blatt, das aus der Mappe am unteren Rand gezogen wird.
// Rechts tippen = nächstes Blatt, links tippen = Blatt zurück in die Mappe.
export function WrappedWindow({ episodes: catalog, ratings, summaries, profile, onClose }: Props) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [extras, setExtras] = useState<WrappedExtras | null>(null);
  const [index, setIndex] = useState(0);
  const [exporting, setExporting] = useState(false);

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
  const big = Math.min(width - 130, height * 0.32);
  const cards = wrapped && extras ? buildCards(wrapped, extras, profile, width, big) : [];
  const flap = FLAP + insets.bottom;
  const status = !extras ? 'Akte wird geöffnet …' : cards.length === 0 ? 'Akte leer' : `Blatt ${index + 1} von ${cards.length}`;

  const startExport = async () => {
    const allowed = await askToSaveImages().catch(() => false);
    if (allowed) {
      setExporting(true);
      return;
    }
    Alert.alert('Kein Zugriff auf Fotos', 'Erlaube der App in den Einstellungen, Fotos hinzuzufügen. Dann kannst du deine Fallakte speichern.', [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Einstellungen', onPress: () => void Linking.openSettings() },
    ]);
  };
  const finishExport = useCallback((saved: number, total: number) => {
    setExporting(false);
    if (saved === total) Alert.alert('Gespeichert', `Alle ${total} Blätter liegen als Bilder in deiner Fotos-App.`);
    else if (saved > 0) Alert.alert('Nicht alles gespeichert', `Nur ${saved} von ${total} Bildern liegen in deiner Fotos-App. Vielleicht ist der Speicher voll.`);
    else Alert.alert('Nicht gespeichert', 'Die Bilder konnten nicht gespeichert werden. Versuche es noch einmal.');
  }, []);
  const label = `Fallakte ${WRAPPED_YEAR}`;
  const last = cards.length > 0 && index === cards.length - 1;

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
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => (exporting ? setExporting(false) : onClose())}>
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.top}>
          <View style={styles.progress}>
            {cards.map((c, i) => (
              <View key={c.key} style={[styles.step, i <= index && styles.stepDone]} />
            ))}
          </View>
          <Pressable style={styles.close} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Schließen">
            <LineIcon name="close" />
          </Pressable>
        </View>
        <View style={styles.desk}>
          <FolderBack height={flap + 34} />
          {/* Nur das aktuelle Blatt und seine Nachbarn: darunter das vorige, in der Mappe wartet das nächste. */}
          <View style={styles.stack}>
            {cards.map((card, i) => {
              if (Math.abs(i - index) > 1) return null;
              return (
                <Sheet key={card.key} number={i} out={i <= index} enter={i === 0} current={i === index} travel={height}>
                  <SheetContent
                    card={card}
                    number={i}
                    bottom={flap - 8}
                    hint={
                      i === 0 && extras && !extras.complete
                        ? 'Deine Freunde und deine Serie fehlen, weil sie gerade nicht geladen werden konnten.'
                        : undefined
                    }
                  />
                </Sheet>
              );
            })}
          </View>
          {cards.length === 0 ? (
            <View style={styles.center}>
              {extras ? null : <ActivityIndicator size="large" color={colors.text} />}
              <Text style={[styles.note, { color: colors.text }]}>
                {extras ? 'Du hast noch keine gehörten Folgen eingetragen.' : 'Dein Jahr wird ausgewertet …'}
              </Text>
            </View>
          ) : null}
          <FolderFront width={width} bottom={insets.bottom} label={label} detail={last ? '' : status} />
          {cards.length > 0 ? (
            <View style={styles.touch}>
              <Pressable style={styles.touchBack} onPress={() => go(-1)} accessibilityRole="button" accessibilityLabel="Vorheriges Blatt" />
              <Pressable
                style={styles.touchNext}
                onPress={() => go(1)}
                accessibilityRole="button"
                accessibilityLabel={last ? 'Akte schließen' : 'Nächstes Blatt'}
              />
            </View>
          ) : null}
          {last ? (
            <Pressable
              style={({ pressed }) => [styles.save, { bottom: insets.bottom + 8 }, pressed && styles.pressed]}
              onPress={() => void startExport()}
              accessibilityRole="button"
              accessibilityLabel="Alle Blätter als Bilder speichern"
            >
              <Text style={styles.saveText}>Als Bilder speichern</Text>
            </Pressable>
          ) : null}
        </View>
        {exporting && wrapped && extras ? (
          <SheetExport
            sheets={buildCards(wrapped, extras, profile, EXPORT_WIDTH, EXPORT_HEIGHT * 0.32).map((card, i) => ({
              key: card.key,
              content: <SheetContent card={card} number={i} bottom={FLAP - 8} />,
            }))}
            label={label}
            onDone={finishExport}
            onCancel={() => setExporting(false)}
          />
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingLeft: 16, paddingRight: 8 },
  progress: { flex: 1, flexDirection: 'row', gap: 4 },
  step: { flex: 1, height: 3, borderRadius: 2, backgroundColor: '#FFFFFF33' },
  stepDone: { backgroundColor: FOLDER_FRONT },
  desk: { flex: 1, overflow: 'hidden' },
  stack: { position: 'absolute', top: 6, bottom: 0, left: 12, right: 12 },
  card: { flex: 1, paddingHorizontal: 20, paddingTop: 16 },
  heading: { color: INK, fontSize: 25, lineHeight: 31, fontWeight: '800' },
  rule: { height: 2, backgroundColor: INK, marginTop: 8 },
  body: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, padding: 24 },
  touch: { ...StyleSheet.absoluteFill, flexDirection: 'row', elevation: 20 },
  touchBack: { flex: 1 },
  touchNext: { flex: 2 },
  save: { position: 'absolute', right: 14, elevation: 21, backgroundColor: INK, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 9 },
  saveText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.6 },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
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
  profile: { backgroundColor: '#FFFFFF', shadowColor: '#000000', shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  list: { alignSelf: 'stretch', gap: 10 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rank: { width: 16, fontSize: 17, fontWeight: '800' },
  listTitle: { flex: 1, fontSize: 15, fontWeight: '600' },
  dispute: { flexDirection: 'row', alignSelf: 'stretch', alignItems: 'center', gap: 14, marginTop: 10 },
  disputeText: { flex: 1, gap: 3 },
  fact: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 16 },
  factValue: { flex: 1, fontSize: 17, lineHeight: 22, fontWeight: '800', textAlign: 'right' },
});
