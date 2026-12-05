// Import von Bewertungen aus einem Backup der PWA ("Bobs Archiv", Archiv -> Backup exportieren).
// Reine Rechenlogik ohne Netzwerk, nachgebaut nach der PWA (hydrateRadioplay, mergeDuplicateRadioplays,
// Merge-Vorschau), damit Werte und Zusammenführung zum bisherigen Verhalten passen.

import type { Row } from '@/lib/offline';

export const NOTE_KEYS = ['atmosphaere', 'wiederhoerenswert', 'story', 'charakterdynamik', 'nostalgie', 'gruselfaktor'] as const;

// Eine Zeile für die Tabelle "ratings" (ohne user_id).
export type ImportRow = {
  episode_id: string;
  first_heard_on: string | null;
  play_count: number;
  atmosphere: number;
  replay_value: number;
  story: number;
  character_dynamics: number;
  nostalgia: number;
  scariness: number;
  favorite_character: string;
  most_hated_character: string;
  is_classic: boolean;
  heard_in_bobcast: boolean;
  description: string;
  notes: Record<string, string>;
};

export type ParsedBackup = {
  rows: ImportRow[]; // Folgen mit eigenen Daten, die zum Katalog passen
  entries: number; // Einträge in der Datei
  withoutData: number; // Einträge ohne eigene Daten (leere Standardwerte)
  unknownIds: string[]; // IDs, die der Katalog nicht kennt
  duplicatesMerged: number;
};

export type ImportMode = 'keep' | 'overwrite';

export type ImportPlan = {
  toAdd: ImportRow[];
  toUpdate: ImportRow[];
  unchanged: number;
  skippedExisting: number; // vorhanden und abweichend, bleiben im Modus "behalten" unangetastet
};

type Raw = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Werte aus dem Backup lesen
// ---------------------------------------------------------------------------

// Wie in der PWA: 0-5 bleibt, alte Skala -2..2 wird auf 0-5 umgerechnet, alles andere wird 0.
export function hydrateStarValue(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  if (raw >= 0 && raw <= 5) return raw;
  if (raw >= -2 && raw <= 2) return Math.max(0, Math.min(5, Math.round(((raw + 2) / 4) * 5)));
  return 0;
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function normalizeEpisodeLabel(value: string): string {
  return value
    .replace(/^(Folge\s*\d+|K\d+|S-\d+)\s*::\s*/i, '$1: ')
    .replace(/^K\d+\s*:\s*/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function episodeNameFromLabel(value: string): string {
  const normalized = normalizeEpisodeLabel(value);
  const match = normalized.match(/^(?:Folge\s*\d+|K\d+|S-\d+)\s*:\s*(.+)$/i);
  return match?.[1]?.trim() ?? normalized;
}

function notesOf(raw: Raw): Record<string, unknown> {
  const n = raw.ratingNotizen;
  return typeof n === 'object' && n !== null ? (n as Record<string, unknown>) : {};
}

// ---------------------------------------------------------------------------
// Doppelte Einträge zusammenführen (wie mergeDuplicateRadioplays der PWA)
// ---------------------------------------------------------------------------
function mergeDuplicates(items: Raw[]): { merged: Raw[]; duplicates: number } {
  const byId = new Map<string, Raw>();
  let duplicates = 0;

  for (const play of items) {
    if (typeof play !== 'object' || play === null) continue;
    let id = typeof play.id === 'string' ? play.id : '';
    const title = typeof play.episode === 'string' ? episodeNameFromLabel(play.episode).trim().toLowerCase() : '';
    // Alte Sonderfälle der PWA: diese beiden Specials hatten früher andere IDs.
    if (title === 'o geisterbaum') id = 'S-013';
    if (title === 'das grab der inka-mumie') id = 'S-014';
    if (!id) continue;

    const normalized: Raw = { ...play, id };
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, normalized);
      continue;
    }
    duplicates += 1;

    const exNotes = notesOf(existing);
    const nextNotes = notesOf(play);
    const mergeNote = (key: string): string =>
      typeof nextNotes[key] === 'string' && (nextNotes[key] as string).trim()
        ? (nextNotes[key] as string)
        : typeof exNotes[key] === 'string'
          ? (exNotes[key] as string)
          : '';
    const mergeText = (key: string): unknown =>
      typeof play[key] === 'string' && (play[key] as string).trim() ? play[key] : existing[key];
    const mergeMax = (key: string): number =>
      Math.max(typeof existing[key] === 'number' ? (existing[key] as number) : 0, typeof play[key] === 'number' ? (play[key] as number) : 0);

    byId.set(id, {
      ...existing,
      zuerstGehoertAm: mergeText('zuerstGehoertAm'),
      wiedergaben: mergeMax('wiedergaben'),
      nostalgie: mergeMax('nostalgie'),
      lieblingscharakter: mergeText('lieblingscharakter'),
      mostHatedCharacter: mergeText('mostHatedCharacter'),
      atmosphaere: mergeMax('atmosphaere'),
      wiederhoerenswert: mergeMax('wiederhoerenswert'),
      story: mergeMax('story'),
      charakterdynamik: mergeMax('charakterdynamik'),
      fallquality: mergeMax('fallquality'),
      gruselfaktor: mergeMax('gruselfaktor'),
      klassiker: existing.klassiker === true || play.klassiker === true,
      bobcastGehoert: existing.bobcastGehoert === true || play.bobcastGehoert === true,
      beschreibungDerFolge: mergeText('beschreibungDerFolge'),
      ratingNotizen: Object.fromEntries(NOTE_KEYS.map((k) => [k, mergeNote(k)])),
    });
  }
  return { merged: Array.from(byId.values()), duplicates };
}

// ---------------------------------------------------------------------------
// Ein Eintrag der PWA -> eine Zeile für "ratings"
// ---------------------------------------------------------------------------
function toRow(raw: Raw): ImportRow {
  const notes: Record<string, string> = {};
  const rawNotes = notesOf(raw);
  for (const key of NOTE_KEYS) {
    const text = str(rawNotes[key]);
    if (text) notes[key] = text;
  }
  const firstHeard = typeof raw.zuerstGehoertAm === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.zuerstGehoertAm) ? raw.zuerstGehoertAm : null;

  return {
    episode_id: raw.id as string,
    first_heard_on: firstHeard,
    play_count: typeof raw.wiedergaben === 'number' && Number.isFinite(raw.wiedergaben) ? Math.max(0, Math.trunc(raw.wiedergaben)) : 0,
    atmosphere: hydrateStarValue(raw.atmosphaere),
    replay_value: hydrateStarValue(raw.wiederhoerenswert),
    // Wie in der PWA: ist "story" eine Zahl, gilt sie, sonst das Altfeld "fallquality".
    story: typeof raw.story === 'number' ? hydrateStarValue(raw.story) : hydrateStarValue(raw.fallquality),
    character_dynamics: hydrateStarValue(raw.charakterdynamik),
    nostalgia: hydrateStarValue(raw.nostalgie),
    scariness: hydrateStarValue(raw.gruselfaktor),
    favorite_character: str(raw.lieblingscharakter),
    most_hated_character: str(raw.mostHatedCharacter),
    is_classic: raw.klassiker === true,
    heard_in_bobcast: raw.bobcastGehoert === true,
    description: str(raw.beschreibungDerFolge),
    notes,
  };
}

// Nur Folgen übernehmen, an denen wirklich etwas eingetragen wurde.
function hasData(r: ImportRow): boolean {
  return (
    r.first_heard_on !== null ||
    r.play_count > 0 ||
    r.atmosphere > 0 ||
    r.replay_value > 0 ||
    r.story > 0 ||
    r.character_dynamics > 0 ||
    r.nostalgia > 0 ||
    r.scariness > 0 ||
    r.favorite_character !== '' ||
    r.most_hated_character !== '' ||
    r.is_classic ||
    r.heard_in_bobcast ||
    r.description !== '' ||
    Object.keys(r.notes).length > 0
  );
}

// Akzeptiert wie die PWA beide Formen: { radioplays: [...] } oder direkt eine Liste.
// Wirft einen Fehler mit der Meldung "invalid-backup", wenn die Datei kein Backup ist.
export function parseBackup(text: string, knownIds: Set<string>): ParsedBackup {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error('invalid-backup');
  }
  const list = Array.isArray(payload)
    ? payload
    : typeof payload === 'object' && payload !== null && Array.isArray((payload as { radioplays?: unknown }).radioplays)
      ? (payload as { radioplays: unknown[] }).radioplays
      : null;
  if (!list || list.length === 0) throw new Error('invalid-backup');

  const { merged, duplicates } = mergeDuplicates(list as Raw[]);

  const rows: ImportRow[] = [];
  const unknownIds: string[] = [];
  let withoutData = 0;
  for (const item of merged) {
    const id = item.id as string;
    if (!knownIds.has(id)) {
      unknownIds.push(id);
      continue;
    }
    const row = toRow(item);
    if (hasData(row)) rows.push(row);
    else withoutData += 1;
  }

  return { rows, entries: list.length, withoutData, unknownIds, duplicatesMerged: duplicates };
}

// ---------------------------------------------------------------------------
// Abgleich mit den vorhandenen Bewertungen
// ---------------------------------------------------------------------------
function sameRating(existing: Row, row: ImportRow): boolean {
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const notesKey = (n: unknown) => {
    const o = (typeof n === 'object' && n !== null ? n : {}) as Record<string, unknown>;
    return JSON.stringify(
      Object.keys(o)
        .filter((k) => typeof o[k] === 'string' && (o[k] as string).trim() !== '')
        .sort()
        .map((k) => [k, (o[k] as string).trim()]),
    );
  };
  return (
    (existing.first_heard_on ?? null) === row.first_heard_on &&
    num(existing.play_count) === row.play_count &&
    num(existing.atmosphere) === row.atmosphere &&
    num(existing.replay_value) === row.replay_value &&
    num(existing.story) === row.story &&
    num(existing.character_dynamics) === row.character_dynamics &&
    num(existing.nostalgia) === row.nostalgia &&
    num(existing.scariness) === row.scariness &&
    str(existing.favorite_character) === row.favorite_character &&
    str(existing.most_hated_character) === row.most_hated_character &&
    (existing.is_classic === true) === row.is_classic &&
    (existing.heard_in_bobcast === true) === row.heard_in_bobcast &&
    str(existing.description) === row.description &&
    notesKey(existing.notes) === notesKey(row.notes)
  );
}

// existing: die bereits vorhandenen eigenen Bewertungen (Folgen-ID -> Zeile).
export function planImport(rows: ImportRow[], existing: Record<string, Row>, mode: ImportMode): ImportPlan {
  const plan: ImportPlan = { toAdd: [], toUpdate: [], unchanged: 0, skippedExisting: 0 };
  for (const row of rows) {
    const current = existing[row.episode_id];
    if (!current) plan.toAdd.push(row);
    else if (sameRating(current, row)) plan.unchanged += 1;
    else if (mode === 'overwrite') plan.toUpdate.push(row);
    else plan.skippedExisting += 1;
  }
  return plan;
}

// Zeile für den Upload. Bei neuen Bewertungen wird als Vergabe-Datum "zuerst gehört am" gesetzt (falls vorhanden),
// die Uhrzeit bleibt leer, weil sie unbekannt ist. Bei vorhandenen Bewertungen bleibt der ursprüngliche Zeitpunkt erhalten.
export function toPayload(userId: string, row: ImportRow, isNew: boolean): Row {
  const payload: Row = { user_id: userId, ...row };
  if (isNew && row.first_heard_on) payload.rated_on = row.first_heard_on;
  return payload;
}
