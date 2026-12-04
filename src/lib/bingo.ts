// Bingo-Karten: laden, speichern, löschen (Tabelle "bingo_cards" in Supabase) mit Zwischenspeicher zum Anzeigen ohne Internet.
// Anlegen, Ändern und Löschen brauchen eine Verbindung.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { isNetworkError, type Row } from '@/lib/offline';

export const BINGO_SIZE = 16;

export type BingoCard = {
  id: string;
  title: string;
  fields: string[]; // immer genau 16 Einträge
  createdAt: string;
  updatedAt: string;
};

export type BingoDraft = { id: string | null; title: string; fields: string[] };

const keyCards = (uid: string) => `cache:bingo:${uid}`;

export const emptyFields = (): string[] => Array.from({ length: BINGO_SIZE }, () => '');
export const emptyDraft = (): BingoDraft => ({ id: null, title: '', fields: emptyFields() });

export function sanitizeFields(raw: unknown): string[] {
  if (!Array.isArray(raw)) return emptyFields();
  const fields = raw.slice(0, BINGO_SIZE).map((f) => (typeof f === 'string' ? f : ''));
  while (fields.length < BINGO_SIZE) fields.push('');
  return fields;
}

function toCard(row: Row): BingoCard {
  return {
    id: row.id as string,
    title: (row.title as string) || 'Bingo',
    fields: sanitizeFields(row.fields),
    createdAt: (row.created_at as string) ?? '',
    updatedAt: (row.updated_at as string) ?? (row.created_at as string) ?? '',
  };
}

async function writeCache(uid: string, cards: BingoCard[]): Promise<void> {
  try {
    await AsyncStorage.setItem(keyCards(uid), JSON.stringify(cards));
  } catch {
    /* Zwischenspeicher ist nur ein Zusatz */
  }
}

export async function readBingoCache(uid: string): Promise<BingoCard[] | null> {
  try {
    const raw = await AsyncStorage.getItem(keyCards(uid));
    return raw ? (JSON.parse(raw) as BingoCard[]) : null;
  } catch {
    return null;
  }
}

// Neueste Karte zuerst (wie in der PWA).
export async function fetchBingoCards(uid: string): Promise<{ data: BingoCard[] | null; error: string }> {
  try {
    const { data, error } = await supabase
      .from('bingo_cards')
      .select('id, title, fields, created_at, updated_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: false });
    if (error) return { data: null, error: error.message };
    const cards = (data ?? []).map(toCard);
    await writeCache(uid, cards);
    return { data: cards, error: '' };
  } catch (e) {
    return { data: null, error: String(e) };
  }
}

// Legt eine Karte an (draft.id === null) oder ändert sie. Gibt die Liste danach zurück.
export async function saveBingoCard(
  uid: string,
  draft: BingoDraft,
  current: BingoCard[],
): Promise<{ data: BingoCard[] | null; error: string; offline: boolean }> {
  const title = draft.title.trim();
  const fields = sanitizeFields(draft.fields).map((f) => f.trim());
  try {
    let saved: BingoCard;
    if (draft.id) {
      const { data, error } = await supabase
        .from('bingo_cards')
        .update({ title, fields })
        .eq('id', draft.id)
        .select('id, title, fields, created_at, updated_at')
        .single();
      if (error) return { data: null, error: error.message, offline: isNetworkError(error.message) };
      saved = toCard(data);
    } else {
      const { data, error } = await supabase
        .from('bingo_cards')
        .insert({ user_id: uid, title, fields })
        .select('id, title, fields, created_at, updated_at')
        .single();
      if (error) return { data: null, error: error.message, offline: isNetworkError(error.message) };
      saved = toCard(data);
    }
    const next = current.some((c) => c.id === saved.id)
      ? current.map((c) => (c.id === saved.id ? saved : c))
      : [saved, ...current];
    await writeCache(uid, next);
    return { data: next, error: '', offline: false };
  } catch (e) {
    return { data: null, error: String(e), offline: isNetworkError(String(e)) };
  }
}

export async function deleteBingoCard(
  uid: string,
  id: string,
  current: BingoCard[],
): Promise<{ data: BingoCard[] | null; error: string; offline: boolean }> {
  try {
    const { error } = await supabase.from('bingo_cards').delete().eq('id', id);
    if (error) return { data: null, error: error.message, offline: isNetworkError(error.message) };
    const next = current.filter((c) => c.id !== id);
    await writeCache(uid, next);
    return { data: next, error: '', offline: false };
  } catch (e) {
    return { data: null, error: String(e), offline: isNetworkError(String(e)) };
  }
}
