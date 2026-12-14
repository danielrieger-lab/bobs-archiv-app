// Eigenes Profil für die Visitenkarte (Name auf der Karte, Rang, Profilbild, Mitgliedsnummer, Kontoalter).
// Erst aus dem Zwischenspeicher, dann vom Server; Änderungen brauchen eine Internetverbindung.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { isNetworkError } from '@/lib/offline';
import { DEFAULT_AVATAR } from '@/lib/portraits';
import { supabase } from '@/lib/supabase';

export type Profile = {
  displayName: string; // Nutzername (wird auch Freunden auf "Social" angezeigt)
  cardName: string; // Name auf der Visitenkarte (Standard: Nutzername)
  rank: string;
  avatar: string;
  memberNumber: number | null;
  createdAt: string | null; // ISO-Zeitpunkt der Kontoerstellung
};

export const DEFAULT_RANK = 'Recherchen und Archiv';
// Wählbare Ränge (die Liste kann später wachsen).
export const RANKS = ['Erster Detektiv', 'Zweiter Detektiv', 'Recherchen und Archiv'];

const key = (uid: string) => `cache:profile:${uid}`;

export function mapProfile(raw: unknown): Profile {
  const r = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const displayName = str(r.display_name);
  const n = Number(r.member_number);
  return {
    displayName,
    cardName: str(r.card_name) || displayName,
    rank: str(r.rank) || DEFAULT_RANK,
    avatar: str(r.avatar) || DEFAULT_AVATAR,
    memberNumber: Number.isFinite(n) && n > 0 ? n : null,
    createdAt: str(r.created_at) || null,
  };
}

function explain(message: string): string {
  if (isNetworkError(message)) return 'Keine Verbindung zum Server. Profiländerungen brauchen eine Internetverbindung.';
  if (/my_profile|update_my_profile|schema cache|does not exist/i.test(message)) {
    return 'Die Profil-Funktionen fehlen noch in der Datenbank (Migration 20261209120000_profile_card.sql ausführen).';
  }
  return message;
}

export async function readProfileCache(uid: string): Promise<Profile | null> {
  try {
    const raw = await AsyncStorage.getItem(key(uid));
    return raw ? (JSON.parse(raw) as Profile) : null;
  } catch {
    return null;
  }
}

export async function fetchProfile(uid: string): Promise<{ data: Profile | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('my_profile');
    if (error) return { data: null, error: explain(error.message) };
    const profile = mapProfile(data);
    AsyncStorage.setItem(key(uid), JSON.stringify(profile)).catch(() => {});
    return { data: profile, error: '' };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

export async function updateProfile(
  uid: string,
  changes: { cardName: string; rank: string; avatar: string },
): Promise<{ data: Profile | null; error: string }> {
  try {
    const { data, error } = await supabase.rpc('update_my_profile', {
      p_card_name: changes.cardName,
      p_rank: changes.rank,
      p_avatar: changes.avatar,
    });
    if (error) return { data: null, error: explain(error.message) };
    const profile = mapProfile(data);
    AsyncStorage.setItem(key(uid), JSON.stringify(profile)).catch(() => {});
    return { data: profile, error: '' };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}

// Mitgliedsnummer immer fünfstellig, vorne mit Nullen aufgefüllt (z. B. 00003).
export const formatMemberNumber = (n: number | null): string => (n ? String(n).padStart(5, '0') : '-----');

// Genaues Datum der Kontoerstellung, z. B. "09.12.2026" (in der Zeitzone des Geräts).
export function formatIssued(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

// Summe und Anzahl der Gesamtratings ANDERER Nutzer je Folge (für "größte Abweichung zum Durchschnitt").
export type Summaries = Record<string, { sum: number; count: number }>;

const keySummaries = (uid: string) => `cache:summaries:${uid}`;

export async function readSummariesCache(uid: string): Promise<Summaries | null> {
  try {
    const raw = await AsyncStorage.getItem(keySummaries(uid));
    return raw ? (JSON.parse(raw) as Summaries) : null;
  } catch {
    return null;
  }
}

export async function fetchSummaries(uid: string, episodeIds: string[]): Promise<Summaries | null> {
  if (episodeIds.length === 0) return {};
  try {
    const { data, error } = await supabase.rpc('rating_summaries', { p_episode_ids: episodeIds });
    if (error) return null;
    const out: Summaries = {};
    for (const [id, v] of Object.entries((data ?? {}) as Record<string, { sum?: unknown; count?: unknown }>)) {
      out[id] = { sum: Number(v.sum) || 0, count: Number(v.count) || 0 };
    }
    AsyncStorage.setItem(keySummaries(uid), JSON.stringify(out)).catch(() => {});
    return out;
  } catch {
    return null;
  }
}
