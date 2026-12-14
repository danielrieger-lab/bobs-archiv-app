// Adventskalender-Folgen: je Tag (1-24) eine eigene Bewertung. Die Gesamtbewertung der Folge ist der Mittelwert
// der Gesamtbewertungen der einzelnen Tage. Wahlweise bewertet man die Folge stattdessen als Ganzes (wie jede
// andere Folge). Reine Rechenfunktionen ohne Netzwerk.

export type DayRow = Record<string, any>;
export const ADVENT_DAYS = Array.from({ length: 24 }, (_, i) => i + 1);

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

type Scores = { atmosphere: number; story: number; character_dynamics: number; replay_value: number; nostalgia: number };

// Gesamtbewertung eines Tages wie überall in der App: Atmosphäre + Story + Charakterdynamik + Wiederhörenswert
// + Nostalgie, geteilt durch 5. Ohne Punkte: null (Tag zählt nicht mit).
export function dayOverall(s: Scores): number | null {
  const rated = s.atmosphere > 0 || s.story > 0 || s.character_dynamics > 0 || s.replay_value > 0 || s.nostalgia !== 0;
  return rated ? (s.atmosphere + s.story + s.character_dynamics + s.replay_value + s.nostalgia) / 5 : null;
}

export function rowScores(r: DayRow): Scores {
  return {
    atmosphere: num(r.atmosphere),
    story: num(r.story),
    character_dynamics: num(r.character_dynamics),
    replay_value: num(r.replay_value),
    nostalgia: num(r.nostalgia),
  };
}

// Mittelwert der Tages-Gesamtbewertungen (Tage ohne Punkte zählen nicht). null, wenn kein Tag bewertet ist.
export function meanOverall(days: Scores[]): number | null {
  const values = days.map(dayOverall).filter((v): v is number => v !== null);
  return values.length > 0 ? values.reduce((t, v) => t + v, 0) / values.length : null;
}

const round4 = (v: number) => Math.round(v * 10000) / 10000;

function mostFrequent(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best = '';
  let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount) {
      best = v;
      bestCount = c;
    }
  }
  return best;
}

// Zeile für die normale Tabelle "ratings": jede Kategorie ist der Mittelwert über die bewerteten Tage.
// Dann ergibt die übliche Formel (Summe der fünf Kategorien / 5) genau den Mittelwert der Tages-Gesamtbewertungen,
// und Startseite, Statistik und die Ansicht der anderen funktionieren ohne Änderung.
// whole: die Bewertung als ganze Folge, falls vorhanden. Sie wird in den privaten Notizen mitgeführt (siehe wholeRating).
export function aggregateAdvent(rows: DayRow[], whole: DayRow | null = null): DayRow {
  const rated = rows.filter((r) => dayOverall(rowScores(r)) !== null);
  const mean = (key: string) => (rated.length > 0 ? round4(rated.reduce((t, r) => t + num(r[key]), 0) / rated.length) : 0);
  const dates = (key: string) => rows.map((r) => (typeof r[key] === 'string' ? (r[key] as string) : '')).filter(Boolean).sort();
  const first = dates('first_heard_on');
  const last = dates('last_heard_on');
  return {
    atmosphere: mean('atmosphere'),
    story: mean('story'),
    character_dynamics: mean('character_dynamics'),
    replay_value: mean('replay_value'),
    nostalgia: mean('nostalgia'),
    scariness: mean('scariness'),
    favorite_character: mostFrequent(rows.map((r) => String(r.favorite_character ?? '').trim())),
    most_hated_character: mostFrequent(rows.map((r) => String(r.most_hated_character ?? '').trim())),
    is_classic: rows.some((r) => r.is_classic === true),
    heard_in_bobcast: rows.some((r) => r.heard_in_bobcast === true),
    play_count: rows.reduce((t, r) => t + Math.max(0, Math.trunc(num(r.play_count))), 0),
    first_heard_on: first[0] ?? null,
    last_heard_on: last[last.length - 1] ?? null,
    description: `Adventskalender: ${rows.length} von 24 Tagen bewertet`,
    notes: whole ? { [WHOLE_KEY]: whole } : {},
  };
}

// ---------------------------------------------------------------------------
// Auswahl: einzelne Tage oder ganze Folge
// ---------------------------------------------------------------------------
// In der Tabelle "ratings" steht immer die Fassung, die gerade zählt. Die andere bleibt erhalten:
//  - Tagesbewertungen liegen ohnehin in "advent_ratings".
//  - Die Bewertung als ganze Folge liegt, solange die Tage zählen, in notes[WHOLE_KEY]. Notizen sind privat
//    (friend_ratings() gibt sie nicht weiter), und alle Auswertungen lesen dort nur Texte.
export type AdventMode = 'days' | 'whole';
const WHOLE_KEY = 'ganze_folge';

const WHOLE_FIELDS = [
  'atmosphere', 'story', 'character_dynamics', 'replay_value', 'nostalgia', 'scariness',
  'favorite_character', 'most_hated_character', 'is_classic', 'heard_in_bobcast', 'play_count',
  'first_heard_on', 'last_heard_on', 'description', 'notes', 'rated_on', 'rated_time',
];

// Ist die Zeile aus "ratings" der Mittelwert der Tage? Erkennbar an der Beschreibung, die aggregateAdvent schreibt
// (gilt auch für Bewertungen aus älteren App-Versionen).
const isAggregate = (row: DayRow): boolean => /^Adventskalender: \d+ von 24 Tagen bewertet$/.test(String(row.description ?? ''));

// Welche Fassung zählt gerade? null = noch keine Bewertung.
export function activeMode(row: DayRow | null | undefined): AdventMode | null {
  if (!row) return null;
  return isAggregate(row) ? 'days' : 'whole';
}

// Die Bewertung als ganze Folge, egal welche Fassung gerade zählt. null = keine vorhanden.
export function wholeRating(row: DayRow | null | undefined): DayRow | null {
  if (!row) return null;
  if (isAggregate(row)) {
    const kept = row.notes?.[WHOLE_KEY];
    return kept && typeof kept === 'object' ? (kept as DayRow) : null;
  }
  return Object.fromEntries(WHOLE_FIELDS.filter((k) => row[k] !== undefined).map((k) => [k, row[k]]));
}

export function byDay(rows: DayRow[]): Record<number, DayRow> {
  const out: Record<number, DayRow> = {};
  for (const r of rows) {
    const d = Number(r.day);
    if (Number.isInteger(d) && d >= 1 && d <= 24) out[d] = r;
  }
  return out;
}
