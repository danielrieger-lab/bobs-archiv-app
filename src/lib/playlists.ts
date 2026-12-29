// Playlists: Folgen sammeln und per Telefonlawine verschicken (Funktionen in supabase/migrations/20261228220000_shared_playlists.sql,
// 20261229120000_playlist_description.sql und 20261229150000_friend_playlists.sql).
// Freunde sehen alle Playlists voneinander und können sie speichern. Das sind keine Kopien: Sie sehen immer den aktuellen Stand, ändern kann sie nur der Besitzer.

import { byEpisodeNumber } from '@/lib/episodeOrder';
import { isNetworkError } from '@/lib/offline';
import { supabase } from '@/lib/supabase';

export const PLAYLIST_TITLE_MAX_LENGTH = 60;
export const PLAYLIST_DESCRIPTION_MAX_LENGTH = 300;

export type PlaylistEpisode = { id: string; title: string; coverPath: string | null };

export type Playlist = {
  id: string;
  title: string;
  description: string; // '' = keine
  cover: string; // eigenes Coverbild als data-URI, '' = keins
  mine: boolean; // false = Playlist eines Freundes, nur ansehen
  owner: string; // Name des Besitzers
  episodes: PlaylistEpisode[]; // nach Folgennummer sortiert
};

export const episodeCountText = (count: number) => (count === 1 ? '1 Folge' : `${count} Folgen`);

function explain(message: string): string {
  if (isNetworkError(message)) return 'Dafür brauchst du eine Internetverbindung.';
  if (/schema cache|does not exist/i.test(message)) return 'Playlists sind auf dem Server noch nicht eingerichtet.';
  return message;
}

const REASONS: Record<string, string> = {
  title: `Gib einen Titel mit höchstens ${PLAYLIST_TITLE_MAX_LENGTH} Zeichen ein.`,
  description: `Die Beschreibung darf höchstens ${PLAYLIST_DESCRIPTION_MAX_LENGTH} Zeichen haben.`,
  cover: 'Das Coverbild ist zu groß. Wähle bitte ein anderes.',
  no_episode: 'Diese Folge gibt es nicht mehr.',
  too_many: 'Du hast schon 200 Playlists. Lösche zuerst eine.',
  gone: 'Diese Playlist ist nicht mehr verfügbar.',
  empty: 'Diese Playlist ist noch leer. Füge zuerst eine Folge hinzu.',
  not_friend: 'Ihr seid nicht mehr befreundet. Nachrichten gehen nur an Freunde.',
  too_long: 'Die Nachricht ist zu lang.',
  not_signed_in: 'Du bist nicht angemeldet.',
};

// Geladene Coverbilder bleiben bis zum Beenden der App im Speicher. Ein geändertes Bild hat einen neuen Schlüssel.
const coverCache = new Map<string, string>();

type PlaylistRow = {
  id: string;
  title: string;
  description?: string;
  cover_key: string | null;
  mine: boolean;
  owner_name: string | null;
  episodes: { id: string; title: string | null; cover_path: string | null }[];
};

async function toPlaylists(rows: PlaylistRow[]): Promise<Playlist[]> {
  const missing = rows.filter((r) => r.cover_key && !coverCache.has(r.cover_key)).map((r) => r.id);
  if (missing.length > 0) {
    // Klappt das nicht, erscheinen vorerst die Titelbilder der Folgen.
    const { data } = await supabase.rpc('playlist_covers', { p_ids: missing });
    for (const [key, base64] of Object.entries((data ?? {}) as Record<string, string>)) {
      coverCache.set(key, `data:image/jpeg;base64,${base64}`);
    }
  }
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description ?? '',
    cover: coverCache.get(r.cover_key ?? '') ?? '',
    mine: r.mine,
    owner: r.owner_name || 'Unbekannt',
    episodes: byEpisodeNumber(r.episodes).map((e) => ({ id: e.id, title: e.title ?? '', coverPath: e.cover_path })),
  }));
}

export async function fetchPlaylists(): Promise<{ data: Playlist[] | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('my_playlists');
    if (error) return { data: null, error: explain(error.message) };
    return { data: await toPlaylists((data ?? []) as PlaylistRow[]), error: '' };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

// Playlists der Freunde, die noch nicht gespeichert sind (höchstens 30). Ohne Suchbegriff die neuesten.
export async function searchFriendPlaylists(query: string): Promise<{ data: Playlist[] | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('search_friend_playlists', { p_query: query.trim() });
    if (error) return { data: null, error: explain(error.message) };
    return { data: await toPlaylists((data ?? []) as PlaylistRow[]), error: '' };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

// Eine Playlist, die mir ein Freund geschickt hat.
export async function fetchReceivedPlaylist(id: string): Promise<{ data: Playlist | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('received_playlist', { p_id: id });
    if (error) return { data: null, error: explain(error.message) };
    if (!data) return { data: null, error: REASONS.gone };
    return { data: (await toPlaylists([data as PlaylistRow]))[0], error: '' };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

// error: '' = hat geklappt
export type PlaylistResult = { id: string; error: string };

async function call(name: string, args: Record<string, unknown>): Promise<PlaylistResult> {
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

// cover: Base64 ohne Vorspann, '' = keins. episodeId: erste Folge, falls schon bekannt.
export const createPlaylist = (title: string, description: string, cover: string, episodeId?: string) =>
  call('create_playlist', { p_title: title.trim(), p_description: description.trim(), p_cover: cover || null, p_episode_id: episodeId ?? null });
// cover: null = Bild behalten, '' = Bild entfernen, sonst neues Bild (Base64).
export const updatePlaylist = (id: string, title: string, description: string, cover: string | null) =>
  call('update_playlist', { p_id: id, p_title: title.trim(), p_description: description.trim(), p_cover: cover });
export const setPlaylistEpisode = (id: string, episodeId: string, on: boolean) =>
  call('set_playlist_episode', { p_id: id, p_episode_id: episodeId, p_on: on });
export const sendPlaylist = (friendId: string, id: string, body: string) =>
  call('send_playlist', { p_to: friendId, p_id: id, p_body: body.trim() });
// Playlist eines Freundes in die eigene Übersicht aufnehmen oder wieder herausnehmen.
export const followPlaylist = (id: string, on: boolean) => call('follow_playlist', { p_id: id, p_on: on });

// Gibt eine Fehlermeldung zurück ('' = gelöscht).
export async function deletePlaylist(id: string): Promise<string> {
  try {
    const { error } = await supabase.rpc('delete_playlist', { p_id: id });
    return error ? explain(error.message) : '';
  } catch (e) {
    return explain(String(e));
  }
}
