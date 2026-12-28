// Berechnungen für die Statistik-Seite. Nachgebaut nach der PWA (App.tsx), damit die Zahlen übereinstimmen.
// Eingabe: der Folgenkatalog und die EIGENEN Bewertungen des angemeldeten Nutzers.

import { ADVENT_DAYS, activeMode } from '@/lib/advent';
import type { Row } from '@/lib/offline';
import { overallScore } from '@/lib/rating';

export type Play = {
  id: string;
  title: string;
  coverPath: string | null;
  durationMs: number;
  author: string;
  atmosphere: number;
  replay: number; // Wiederhörenswert
  story: number;
  characterDynamics: number;
  nostalgia: number;
  scariness: number; // Gruselfaktor
  playCount: number; // Wiedergaben (vollständige Durchläufe)
  heardRuns: number; // gehörter Umfang in Durchläufen, bei Adventskalendern auch Bruchteile (1 Tag = 1/24)
  firstHeard: string;
  lastHeard: string;
  favorite: string;
  hated: string;
  description: string;
  noteCount: number;
};

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

// Jede Folge des Katalogs bekommt ihre Bewertung zugeordnet (leere Werte, wenn nicht bewertet).
export function buildPlays(episodes: Row[], ratings: Record<string, Row>): Play[] {
  return episodes.map((e) => {
    const r = ratings[e.id as string] ?? {};
    const notes =
      r.notes && typeof r.notes === 'object'
        ? Object.values(r.notes as Record<string, unknown>).map(text).filter(Boolean)
        : [];
    // Adventskalender nach Tagen: play_count ist die Summe über alle Tage, ein Tag ist 1/24 der Folge.
    const plays = Math.max(0, Math.trunc(num(r.play_count)));
    const heardRuns = activeMode(r) === 'days' ? plays / ADVENT_DAYS.length : plays;
    return {
      id: e.id as string,
      title: (e.title as string) ?? '',
      coverPath: (e.cover_path as string | null) ?? null,
      durationMs: num(e.duration_ms),
      author: text(e.author),
      atmosphere: num(r.atmosphere),
      replay: num(r.replay_value),
      story: num(r.story),
      characterDynamics: num(r.character_dynamics),
      nostalgia: num(r.nostalgia),
      scariness: num(r.scariness),
      playCount: Math.floor(heardRuns),
      heardRuns,
      firstHeard: text(r.first_heard_on),
      lastHeard: text(r.last_heard_on),
      favorite: text(r.favorite_character),
      hated: text(r.most_hated_character),
      description: text(r.description),
      noteCount: notes.length,
    };
  });
}

// Gesamtwertung, Formel siehe rating.ts. Ohne Punkte 0.
export const overallRating = (p: Play): number =>
  overallScore({
    atmosphere: p.atmosphere,
    story: p.story,
    character_dynamics: p.characterDynamics,
    replay_value: p.replay,
    nostalgia: p.nostalgia,
  }) ?? 0;

// Autoren-Rating: ohne Nostalgie, geteilt durch 20.
export const authorsRating = (p: Play): number =>
  (p.atmosphere + p.replay + p.story + p.characterDynamics) / 20;

export const hasGeneralRating = (p: Play): boolean =>
  p.atmosphere > 0 || p.replay > 0 || p.story > 0 || p.characterDynamics > 0 || p.nostalgia !== 0;

// "Gehört" heißt: mindestens eine Wiedergabe oder irgendein Hinweis darauf (Punkte, Datum, Notizen, Charaktere ...).
const hasHeardEvidence = (p: Play): boolean =>
  p.atmosphere > 0 ||
  p.replay > 0 ||
  p.story > 0 ||
  p.characterDynamics > 0 ||
  p.nostalgia > 0 ||
  p.scariness > 0 ||
  p.firstHeard !== '' ||
  p.lastHeard !== '' ||
  p.favorite !== '' ||
  p.hated !== '' ||
  p.description !== '' ||
  p.noteCount > 0;

export const isHeard = (p: Play): boolean => p.heardRuns > 0 || hasHeardEvidence(p);

// Dieselbe Regel für eine einzelne Bewertungszeile aus der Datenbank (ohne Zeile = nicht gehört).
export function ratingIsHeard(row: Row | undefined): boolean {
  if (!row) return false;
  return isHeard(buildPlays([{ id: 'x' }], { x: row })[0]);
}

// Tage:Stunden:Minuten
export function formatDurationLong(durationMs: number): string {
  const totalMinutes = Math.max(0, Math.floor(durationMs / 60000));
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  return `${days}:${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export type Ranked = { play: Play; score: number };

export type Stats = {
  total: number;
  heardCount: number;
  heardShare: number; // 0-100
  remaining: number;
  totalHeardTimeMs: number;
  ranked: Array<{ play: Play; rating: number }>; // alle bewerteten Folgen, beste zuerst
  top3: Array<{ play: Play; rating: number }>;
  averageRating: number;
  scary: Ranked[];
  nostalgia: Ranked[];
  repeat: Ranked[];
  topCharacters: Array<[string, number]>;
  hatedCharacters: Array<[string, number]>;
  authors: Array<{ author: string; mean: number; count: number }>;
};

export function computeStats(plays: Play[]): Stats {
  const heard = plays.filter(isHeard);

  const ranked = plays
    .filter(hasGeneralRating)
    .map((play) => ({ play, rating: overallRating(play) }))
    .sort((a, b) => b.rating - a.rating);

  const averageRating = ranked.length > 0 ? ranked.reduce((t, i) => t + i.rating, 0) / ranked.length : 0;

  // Gehörte Zeit: Dauer der Folge mal Anzahl der Wiedergaben (wie in der PWA), bei Adventskalendern anteilig je Tag.
  const totalHeardTimeMs = heard.reduce((total, p) => total + p.durationMs * p.heardRuns, 0);

  const scary = plays
    .filter((p) => p.scariness > 0)
    .map((play) => ({ play, score: play.scariness }))
    .sort((a, b) => b.score - a.score);

  const nostalgia = plays
    .filter((p) => p.nostalgia > 0)
    .map((play) => ({ play, score: play.nostalgia, rating: overallRating(play) }))
    .sort((a, b) => b.score - a.score || b.rating - a.rating)
    .map(({ play, score }) => ({ play, score }));

  const repeat = heard
    .map((play) => ({ play, score: Math.max(play.playCount, 1) }))
    .sort((a, b) => b.score - a.score);

  // Charaktere: Lieblingscharakter zählt +1, meistgehasster Charakter zählt -1.
  const counts: Record<string, number> = {};
  for (const p of plays) {
    if (p.favorite) counts[p.favorite] = (counts[p.favorite] || 0) + 1;
    if (p.hated) counts[p.hated] = (counts[p.hated] || 0) - 1;
  }
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const topCharacters = entries.filter(([, s]) => s > 0).slice(0, 10);
  const hatedCharacters = entries
    .filter(([, s]) => s < 0)
    .sort((a, b) => a[1] - b[1])
    .slice(0, 10);

  // Autoren-Rating: Mittelwert des Autoren-Ratings je Autor (nur Folgen mit Wert > 0).
  const byAuthor = new Map<string, { sum: number; count: number }>();
  for (const p of plays) {
    if (!p.author) continue;
    const r = authorsRating(p);
    if (!Number.isFinite(r) || r <= 0) continue;
    const cur = byAuthor.get(p.author) ?? { sum: 0, count: 0 };
    cur.sum += r;
    cur.count += 1;
    byAuthor.set(p.author, cur);
  }
  const authors = Array.from(byAuthor.entries())
    .map(([author, { sum, count }]) => ({ author, mean: sum / count, count }))
    .sort((a, b) => b.mean - a.mean || b.count - a.count);

  return {
    total: plays.length,
    heardCount: heard.length,
    heardShare: plays.length > 0 ? (heard.length / plays.length) * 100 : 0,
    remaining: Math.max(0, plays.length - heard.length),
    totalHeardTimeMs,
    ranked,
    top3: ranked.slice(0, 3),
    averageRating,
    scary,
    nostalgia,
    repeat,
    topCharacters,
    hatedCharacters,
    authors,
  };
}
