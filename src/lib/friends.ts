// Freundecodes: Jeder Account hat einen 6-stelligen Code. Wer den Code eines anderen eingibt, wird mit ihm befreundet
// (gilt für beide Seiten). Bewertungen anderer sieht man nur von Freunden, und zwar ohne deren Notizen zu den
// Kategorien. Kommentare sieht jeder von jedem. Das regelt die Datenbank (siehe supabase/migrations/), die App zeigt
// nur an, was sie bekommt.

import { compareRatings, type Comparison } from '@/lib/comparison';
import { isNetworkError, notifyDataChanged } from '@/lib/offline';
import { mapProfile, type Profile } from '@/lib/profile';
import { supabase } from '@/lib/supabase';

// card: Visitenkarte des Freundes. null, wenn sie (noch) nicht geladen werden konnte.
export type Friend = { id: string; name: string; since: string | null; card: Profile | null };

export type AddFriendResult =
  | { ok: true; friend: Friend }
  | { ok: false; message: string };

export const FRIEND_CODE_LENGTH = 6;

// Großbuchstaben und Ziffern ohne leicht verwechselbare Zeichen (0/O, 1/I), wie in der Datenbank.
export function normalizeFriendCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, FRIEND_CODE_LENGTH);
}

// Zur besseren Lesbarkeit in zwei Dreiergruppen: "K7Q 2MX".
export function formatFriendCode(code: string): string {
  return code.length === FRIEND_CODE_LENGTH ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

function friendly(message: string): string {
  if (/network|fetch|timeout|offline|connection|abort/i.test(message)) {
    return 'Dafür brauchst du eine Internetverbindung.';
  }
  if (/friend_code|my_friend_code|list_friends|add_friend|remove_friend|regenerate_friend_code|schema cache|does not exist/i.test(message)) {
    return 'Freundecodes sind auf dem Server noch nicht eingerichtet.';
  }
  return message;
}

export async function fetchMyFriendCode(): Promise<{ code: string; error: string }> {
  try {
    // Der Code ist in der Tabelle nicht direkt lesbar (sonst könnte jeder fremde Codes sehen), nur über diese Funktion.
    const { data, error } = await supabase.rpc('my_friend_code');
    if (error) return { code: '', error: friendly(error.message) };
    return { code: (data as string | null) ?? '', error: '' };
  } catch (e) {
    return { code: '', error: friendly(String(e)) };
  }
}

// Visitenkarten der Freunde (Freundes-ID -> Karte). Schlägt das fehl, bleibt die Freundesliste trotzdem nutzbar.
async function fetchFriendCards(): Promise<Map<string, Profile>> {
  try {
    const { data, error } = await supabase.rpc('friend_cards');
    if (error) return new Map();
    return new Map(((data ?? []) as { id: string }[]).map((r) => [r.id, mapProfile(r)]));
  } catch {
    return new Map();
  }
}

export async function fetchFriends(): Promise<{ data: Friend[] | null; error: string }> {
  try {
    const [{ data, error }, cards] = await Promise.all([supabase.rpc('list_friends'), fetchFriendCards()]);
    if (error) return { data: null, error: friendly(error.message) };
    const rows = (data ?? []) as { id: string; display_name: string | null; since: string | null }[];
    return { data: rows.map((r) => ({ id: r.id, name: r.display_name || 'Unbekannt', since: r.since, card: cards.get(r.id) ?? null })), error: '' };
  } catch (e) {
    return { data: null, error: friendly(String(e)) };
  }
}

// Vergleich der eigenen Gesamtratings mit denen eines Freundes (alle Folgen, die beide bewertet haben).
export async function fetchComparison(friendId: string): Promise<{ data: Comparison | null; error: string }> {
  const explain = (message: string) =>
    isNetworkError(message) ? 'Für den Vergleich brauchst du eine Internetverbindung.' : 'Der Vergleich konnte nicht geladen werden.';
  try {
    const { data, error } = await supabase.rpc('friend_comparison', { p_friend: friendId });
    if (error) return { data: null, error: explain(error.message) };
    const rows = (data ?? []) as { episode_id: string; title: string | null; cover_path: string | null; mine: unknown; theirs: unknown }[];
    return {
      data: compareRatings(
        rows.map((r) => ({
          episodeId: r.episode_id,
          title: r.title ?? '',
          coverPath: r.cover_path,
          mine: Number(r.mine),
          theirs: Number(r.theirs),
        })),
      ),
      error: '',
    };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

export async function addFriend(input: string): Promise<AddFriendResult> {
  const code = normalizeFriendCode(input);
  if (code.length !== FRIEND_CODE_LENGTH) {
    return { ok: false, message: `Ein Freundecode hat ${FRIEND_CODE_LENGTH} Zeichen.` };
  }
  try {
    const { data, error } = await supabase.rpc('add_friend', { code });
    if (error) return { ok: false, message: friendly(error.message) };
    const res = (data ?? {}) as { status?: string; id?: string; display_name?: string | null };
    switch (res.status) {
      case 'ok':
        notifyDataChanged();
        return { ok: true, friend: { id: res.id ?? '', name: res.display_name || 'Unbekannt', since: null, card: null } };
      case 'self':
        return { ok: false, message: 'Das ist dein eigener Freundecode.' };
      case 'not_found':
        return { ok: false, message: 'Zu diesem Code gibt es keinen Account. Prüfe die Schreibweise.' };
      case 'too_many':
        return { ok: false, message: 'Zu viele falsche Codes. Versuche es in einer Stunde noch einmal.' };
      default:
        return { ok: false, message: 'Du bist nicht angemeldet.' };
    }
  } catch (e) {
    return { ok: false, message: friendly(String(e)) };
  }
}

export async function removeFriend(friendId: string): Promise<string> {
  try {
    const { error } = await supabase.rpc('remove_friend', { friend: friendId });
    if (error) return friendly(error.message);
    notifyDataChanged();
    return '';
  } catch (e) {
    return friendly(String(e));
  }
}

export async function regenerateFriendCode(): Promise<{ code: string; error: string }> {
  try {
    const { data, error } = await supabase.rpc('regenerate_friend_code');
    if (error) return { code: '', error: friendly(error.message) };
    return { code: (data as string | null) ?? '', error: '' };
  } catch (e) {
    return { code: '', error: friendly(String(e)) };
  }
}
