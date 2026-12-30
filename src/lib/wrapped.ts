// Wrapped 2026: Jahresrückblick über alle eingetragenen Folgen. Reine Rechenfunktionen ohne Netzwerk, damit sie sich
// einzeln prüfen lassen (Laden: wrappedData.ts, Anzeige: WrappedWindow.tsx).
//
// Zum Jahr zählen ALLE eingetragenen Folgen, auch ohne Datum oder mit einem älteren. Vorher hat die App nicht
// festgehalten, wann etwas gehört wurde. Nur was erst ab 2027 dazugekommen ist, fehlt.

import { activeMode } from '@/lib/advent';
import type { Row } from '@/lib/offline';
import { buildPlays, hasGeneralRating, isHeard, overallRating, type Play } from '@/lib/stats';

export const WRAPPED_YEAR = 2026;
const NEXT_YEAR = `${WRAPPED_YEAR + 1}-01-01`;

// Die Kachel ist von Anfang Dezember bis Ende Januar zu sehen. today = "JJJJ-MM-TT".
export const wrappedVisible = (today: string): boolean => today >= `${WRAPPED_YEAR}-12-01` && today <= `${WRAPPED_YEAR + 1}-01-31`;

type Average = { sum: number; count: number };
export type WrappedInput = {
  episodes: Row[];
  ratings: Record<string, Row>;
  vibes: Record<string, string[]>; // Folge -> Vibes
  summaries: Record<string, Average>; // Ratings aller anderen
  days: string[]; // Hörtage im Jahr
  later: Record<string, number>; // Hörtage je Folge nach dem Jahr
};

export type Named = { name: string; count: number };
export type Rated = { play: Play; rating: number };
export type DetectiveType = { title: string; reason: string };
export type Streak = { length: number; from: string; to: string };

export type Wrapped = {
  count: number;
  timeMs: number;
  once: number;
  repeated: number;
  mix: Named[];
  decades: Named[];
  oldest: { play: Play; year: number } | null;
  newest: { play: Play; year: number } | null;
  vibes: Named[];
  authors: Named[];
  top: Rated[];
  flop: Rated | null;
  scariest: Play | null;
  loved: Named[];
  hated: Named[];
  against: { play: Play; mine: number; average: number } | null;
  streak: Streak | null;
  detective: DetectiveType;
};

const SERIES: Record<string, string> = {
  episode: 'Die drei ???',
  kids: '??? Kids',
  dr3i: 'DiE DR3i',
  special: 'Specials',
  kurz: 'Kurzgeschichten',
};

const byTitle = (a: Play, b: Play) => a.title.localeCompare(b.title, 'de', { numeric: true });

// Häufigste zuerst, bei Gleichstand alphabetisch.
function tally(names: string[]): Named[] {
  const counts = new Map<string, number>();
  for (const name of names) if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'de'));
}

// Längste Folge direkt aufeinanderfolgender Tage.
export function longestStreak(days: string[]): Streak | null {
  const sorted = [...new Set(days)].sort();
  let best: Streak | null = null;
  let from = 0;
  sorted.forEach((day, i) => {
    if (i > 0 && Date.parse(day) - Date.parse(sorted[i - 1]) !== 24 * 60 * 60 * 1000) from = i;
    const length = i - from + 1;
    if (!best || length > best.length) best = { length, from: sorted[from], to: day };
  });
  return best;
}

type Facts = { count: number; repeated: number; share: (name: string) => number; old: number; catalog: number; scary: number; average: number; rated: number };

// Der erste zutreffende Typ gilt. Der letzte passt immer.
function detectiveType(f: Facts): DetectiveType {
  const percent = (n: number) => `${Math.round(n * 100)} %`;
  const score = (n: number) => n.toFixed(1).replace('.', ',');
  if (f.count >= 20 && f.catalog >= 0.75) return { title: 'Das wandelnde Archiv', reason: `Du kennst ${percent(f.catalog)} aller Folgen.` };
  if (f.repeated / f.count >= 0.4) return { title: 'Der Marathon-Ermittler', reason: `${percent(f.repeated / f.count)} deiner Folgen hast du mehrmals gehört.` };
  if (f.share('kids') >= 0.4) return { title: 'Der Junior-Detektiv', reason: `${percent(f.share('kids'))} deiner Folgen waren ??? Kids.` };
  if (f.scary >= 3) return { title: 'Der Gruselfan', reason: `Deine Folgen haben im Schnitt ${score(f.scary)} von 5 beim Gruselfaktor.` };
  if (f.old >= 0.5) return { title: 'Der Nostalgiker', reason: `${percent(f.old)} deiner Folgen erschienen vor 1990.` };
  if (f.rated >= 5 && f.average < 2.5) return { title: 'Der strenge Ermittler', reason: `Du vergibst im Schnitt nur ${score(f.average)} von 5.` };
  if (f.rated >= 5 && f.average >= 4) return { title: 'Der Menschenfreund', reason: `Du vergibst im Schnitt ${score(f.average)} von 5.` };
  return { title: 'Der Spurensucher', reason: 'Du legst dich nicht fest und ermittelst in alle Richtungen.' };
}

// Bewertungen auf den Stand am Jahresende bringen: ohne neue Folgen und ohne Wiedergaben danach.
function untilYearEnd(ratings: Record<string, Row>, later: Record<string, number>): Record<string, Row> {
  const out: Record<string, Row> = {};
  for (const [id, row] of Object.entries(ratings)) {
    if (String(row.first_heard_on || row.rated_on || '') >= NEXT_YEAR) continue;
    out[id] = later[id] ? { ...row, play_count: Math.max(0, (Number(row.play_count) || 0) - later[id]) } : row;
  }
  return out;
}

export function buildWrapped(input: WrappedInput): Wrapped | null {
  const { episodes, summaries } = input;
  const ratings = untilYearEnd(input.ratings, input.later);
  const info = new Map(episodes.map((e) => [e.id as string, { type: String(e.type ?? ''), year: Number(e.release_year) || 0 }]));
  const heard = buildPlays(episodes, ratings).filter(isHeard);
  if (heard.length === 0) return null;

  // Eingetragen, aber ohne Wiedergabe: zählt als einmal gehört.
  const runs = (p: Play) => (p.heardRuns > 0 || activeMode(ratings[p.id]) === 'days' ? p.heardRuns : 1);
  const repeated = heard.filter((p) => p.playCount > 1).length;

  const dated = heard
    .map((play) => ({ play, year: info.get(play.id)?.year ?? 0 }))
    .filter((d) => d.year > 0)
    .sort((a, b) => a.year - b.year || byTitle(a.play, b.play));

  const rated = heard
    .filter(hasGeneralRating)
    .map((play) => ({ play, rating: overallRating(play) }))
    .sort((a, b) => b.rating - a.rating || byTitle(a.play, b.play));

  const scary = heard.filter((p) => p.scariness > 0).sort((a, b) => b.scariness - a.scariness || overallRating(b) - overallRating(a) || byTitle(a, b));

  // Wie im Profil: Durchschnitt aller Nutzer einschließlich der eigenen Bewertung.
  let against: Wrapped['against'] = null;
  for (const { play, rating } of rated) {
    const other = summaries[play.id];
    if (!other || other.count <= 0) continue;
    const average = (other.sum + rating) / (other.count + 1);
    const gap = Math.abs(rating - average);
    if (gap >= 0.05 && (!against || gap > Math.abs(against.mine - against.average))) against = { play, mine: rating, average };
  }

  const types = heard.map((p) => info.get(p.id)?.type ?? '');
  const mean = (values: number[]) => (values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0);

  return {
    count: heard.length,
    timeMs: heard.reduce((total, p) => total + p.durationMs * runs(p), 0),
    once: heard.length - repeated,
    repeated,
    mix: tally(types.map((t) => SERIES[t] ?? 'Sonstige')),
    decades: tally(dated.map((d) => `${Math.floor(d.year / 10) * 10}er`)),
    oldest: dated[0] ?? null,
    newest: dated[dated.length - 1] ?? null,
    vibes: tally(heard.flatMap((p) => input.vibes[p.id] ?? [])),
    authors: tally(heard.map((p) => p.author)),
    top: rated.slice(0, 5),
    flop: rated.length > 5 ? rated[rated.length - 1] : null,
    scariest: scary[0] ?? null,
    loved: tally(heard.map((p) => p.favorite)),
    hated: tally(heard.map((p) => p.hated)),
    against,
    streak: longestStreak(input.days),
    detective: detectiveType({
      count: heard.length,
      repeated,
      share: (type) => types.filter((t) => t === type).length / heard.length,
      old: dated.length > 0 ? dated.filter((d) => d.year < 1990).length / dated.length : 0,
      catalog: heard.length / episodes.length,
      scary: scary.length >= 5 ? mean(scary.map((p) => p.scariness)) : 0,
      average: mean(rated.map((r) => r.rating)),
      rated: rated.length,
    }),
  };
}
