// Bingo zu einer Folge, allein oder gegen einen Freund (Funktionen in supabase/migrations/20261215120000_bingo_games.sql).
// Regeln und Sieger bestimmt der Server; bei gleichzeitigem Spielen gewinnt, wer dort zuerst vier in einer Reihe hat.

import { isNetworkError } from '@/lib/offline';
import { supabase } from '@/lib/supabase';

export const BINGO_FIELDS = 16;
export const FIELD_MAX_LENGTH = 60;

export type BingoStatus = 'invited' | 'declined' | 'filling' | 'playing' | 'finished';

export type BingoGame = {
  id: string;
  episodeTitle: string;
  coverPath: string | null;
  status: BingoStatus;
  solo: boolean;
  friend: string; // Name des Mitspielers, '' bei einem Bingo allein
  fields: string[] | null; // eigenes Feld, null = noch nicht ausgefüllt
  marks: number; // Bitmaske: Bit 0 = oben links, Bit 15 = unten rechts
  won: boolean | null; // null = noch kein Sieger
};

// Vier Zeilen, vier Spalten, zwei Diagonalen.
const LINES = [
  ...[0, 4, 8, 12].map((i) => [i, i + 1, i + 2, i + 3]),
  ...[0, 1, 2, 3].map((i) => [i, i + 4, i + 8, i + 12]),
  [0, 5, 10, 15],
  [3, 6, 9, 12],
];

export const isMarked = (marks: number, field: number) => (marks & (1 << field)) !== 0;

// Alle Felder, die zu einer vollen Reihe, Spalte oder Diagonale gehören (leer = noch kein Bingo).
export function winningFields(marks: number): number[] {
  return [...new Set(LINES.filter((line) => line.every((i) => isMarked(marks, i))).flat())];
}

// Wartet das Spiel darauf, dass ich mein Feld ausfülle?
export const needsMyBoard = (g: BingoGame) => g.status === 'filling' && !g.fields;

export function bingoStatusText(g: BingoGame): string {
  switch (g.status) {
    case 'invited':
      return `${g.friend} hat noch nicht geantwortet`;
    case 'declined':
      return `${g.friend} hat abgelehnt`;
    case 'filling':
      return g.fields ? `${g.friend} füllt noch das Feld aus` : `Gegen ${g.friend}: Fülle dein Feld aus`;
    case 'finished':
      return g.won ? `Du hast gegen ${g.friend} gewonnen` : `${g.friend} hat gewonnen`;
    default:
      if (!g.solo) return `Läuft gegen ${g.friend}`;
      return winningFields(g.marks).length > 0 ? 'Du hast gewonnen' : 'Allein';
  }
}

function explain(message: string): string {
  if (isNetworkError(message)) return 'Dafür brauchst du eine Internetverbindung.';
  if (/schema cache|does not exist/i.test(message)) return 'Das Bingo ist auf dem Server noch nicht eingerichtet.';
  return message;
}

const REASONS: Record<string, string> = {
  fields: `Belege alle ${BINGO_FIELDS} Felder (je höchstens ${FIELD_MAX_LENGTH} Zeichen).`,
  no_episode: 'Diese Folge gibt es nicht mehr.',
  not_friend: 'Ihr seid nicht mehr befreundet. Einladen kannst du nur Freunde.',
  gone: 'Das geht bei diesem Bingo nicht mehr. Vielleicht ist es schon entschieden oder gelöscht.',
  not_signed_in: 'Du bist nicht angemeldet.',
};

export async function fetchBingos(): Promise<{ data: BingoGame[] | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('my_bingos');
    if (error) return { data: null, error: explain(error.message) };
    const rows = (data ?? []) as {
      id: string;
      title: string | null;
      cover_path: string | null;
      status: BingoStatus;
      solo: boolean;
      friend_name: string | null;
      fields: string[] | null;
      marks: number;
      won: boolean | null;
    }[];
    return {
      data: rows.map((r) => ({
        id: r.id,
        episodeTitle: r.title ?? '',
        coverPath: r.cover_path,
        status: r.status,
        solo: r.solo,
        friend: r.solo ? '' : r.friend_name || 'Unbekannt',
        fields: r.fields,
        marks: r.marks,
        won: r.won,
      })),
      error: '',
    };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

// error: '' = hat geklappt
export type BingoResult = { id: string; error: string };

async function call(name: string, args: Record<string, unknown>): Promise<BingoResult> {
  try {
    const { data, error } = await supabase.rpc(name, args);
    if (error) return { id: '', error: explain(error.message) };
    const res = data as { status: string; id?: string };
    if (res.status !== 'ok') return { id: '', error: REASONS[res.status] ?? 'Das hat nicht geklappt.' };
    return { id: res.id ?? '', error: '' };
  } catch (e) {
    return { id: '', error: explain(String(e)) };
  }
}

export const createBingo = (episodeId: string, fields: string[]) => call('create_bingo', { p_episode_id: episodeId, p_fields: fields });
export const inviteToBingo = (friendId: string, episodeId: string) => call('invite_bingo', { p_friend: friendId, p_episode_id: episodeId });
export const answerBingo = (id: string, accept: boolean) => call('answer_bingo', { p_id: id, p_accept: accept });
export const startBingo = (id: string, fields: string[]) => call('start_bingo', { p_id: id, p_fields: fields });
export const markBingo = (id: string, field: number, on: boolean) => call('mark_bingo', { p_id: id, p_field: field, p_on: on });

// Gibt eine Fehlermeldung zurück ('' = gelöscht).
export async function deleteBingo(id: string): Promise<string> {
  try {
    const { error } = await supabase.rpc('delete_bingo', { p_id: id });
    return error ? explain(error.message) : '';
  } catch (e) {
    return explain(String(e));
  }
}
