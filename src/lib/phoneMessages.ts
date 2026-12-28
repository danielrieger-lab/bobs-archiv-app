// Telefonlawine: Hinweise auf eine Folge an Freunde schicken und empfangene Hinweise lesen.
// Wer wem schreiben darf und wer was sieht, regelt die Datenbank (siehe supabase/migrations/).

import type { BingoStatus } from '@/lib/bingoGames';
import { isNetworkError } from '@/lib/offline';
import { supabase } from '@/lib/supabase';

export type PhoneMessage = {
  id: string;
  sender: string;
  body: string;
  createdAt: string;
  isNew: boolean; // noch nicht geöffnet
  episodeId: string;
  episodeTitle: string;
  coverPath: string | null;
  bingo: { id: string; status: BingoStatus } | null; // gesetzt, wenn die Nachricht eine Einladung zum Bingo ist
  playlist: { id: string; title: string; count: number; saved: boolean } | null; // gesetzt, wenn eine Playlist dabei ist
};

export const MESSAGE_MAX_LENGTH = 1000;

function explain(message: string): string {
  if (isNetworkError(message)) return 'Dafür brauchst du eine Internetverbindung.';
  if (/phone_message|schema cache|does not exist/i.test(message)) return 'Die Telefonlawine ist auf dem Server noch nicht eingerichtet.';
  return message;
}

export async function fetchPhoneMessages(): Promise<{ data: PhoneMessage[] | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('my_phone_messages');
    if (error) return { data: null, error: explain(error.message) };
    const rows = (data ?? []) as {
      id: string;
      sender_name: string | null;
      body: string | null;
      created_at: string;
      read_at: string | null;
      episode_id: string;
      episode_title: string | null;
      cover_path: string | null;
      bingo_id?: string | null;
      bingo_status?: BingoStatus | null;
      playlist_id?: string | null;
      playlist_title?: string | null;
      playlist_count?: number | null;
      playlist_saved?: boolean | null;
    }[];
    return {
      data: rows.map((r) => ({
        id: r.id,
        sender: r.sender_name || 'Unbekannt',
        body: r.body ?? '',
        createdAt: r.created_at,
        isNew: !r.read_at,
        episodeId: r.episode_id,
        episodeTitle: r.episode_title ?? '',
        coverPath: r.cover_path,
        bingo: r.bingo_id && r.bingo_status ? { id: r.bingo_id, status: r.bingo_status } : null,
        playlist: r.playlist_id
          ? { id: r.playlist_id, title: r.playlist_title ?? '', count: Number(r.playlist_count) || 0, saved: r.playlist_saved === true }
          : null,
      })),
      error: '',
    };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

// Gibt eine Fehlermeldung zurück ('' = gesendet).
export async function sendPhoneMessage(friendId: string, episodeId: string, body: string): Promise<string> {
  try {
    const { data, error } = await supabase.rpc('send_phone_message', { p_to: friendId, p_episode_id: episodeId, p_body: body.trim() });
    if (error) return explain(error.message);
    switch (data) {
      case 'ok':
        return '';
      case 'not_friend':
        return 'Ihr seid nicht mehr befreundet. Nachrichten gehen nur an Freunde.';
      case 'no_episode':
        return 'Diese Folge gibt es nicht mehr.';
      case 'too_long':
        return `Die Nachricht darf höchstens ${MESSAGE_MAX_LENGTH} Zeichen haben.`;
      default:
        return 'Du bist nicht angemeldet.';
    }
  } catch (e) {
    return explain(String(e));
  }
}

// Als gehört markieren. Klappt das nicht (z. B. offline), gilt die Nachricht beim nächsten Laden wieder als neu.
export async function markPhoneMessageRead(id: string): Promise<void> {
  try {
    await supabase.rpc('read_phone_message', { p_id: id });
  } catch {
    /* siehe oben */
  }
}

// Zeile unter "Neue Nachricht": wer hat neue Hinweise geschickt?
export function newMessagesText(messages: PhoneMessage[]): string {
  const fresh = messages.filter((m) => m.isNew);
  if (fresh.length === 0) return 'Du hast keine neuen Hinweise';
  const names = [...new Set(fresh.map((m) => m.sender))];
  const from = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} und ${names[names.length - 1]}`;
  return fresh.length === 1 ? `Du hast einen Hinweis von ${from} erhalten` : `Du hast ${fresh.length} Hinweise von ${from} erhalten`;
}

// Zeitansage wie beim Anrufbeantworter, in der Zeitzone des Geräts: "Mo, 14.12.2026" und "18:42 Uhr".
export function messageTime(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: '', time: '' };
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()];
  return {
    date: `${day}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())} Uhr`,
  };
}
