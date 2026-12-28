// Vibe und Charaktere je Folge (Spalten "vibes" und "characters" in der Tabelle "episodes").
// Bewusst getrennt vom übrigen Folgenkatalog: fehlt die Datenbank-Spalte noch (Migration nicht ausgeführt)
// oder ist keine Verbindung da, bleibt der Filter einfach leer und die App läuft normal weiter.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { CATALOG_MAX_AGE } from '@/lib/offline';
import { supabase } from '@/lib/supabase';

export type EpisodeTags = { vibes: string[]; characters: string[] };
export type TagMap = Record<string, EpisodeTags>;

const KEY = 'cache:episode-tags';

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim()) : [];

// Wie der Folgenkatalog: nach dem Start der App nur alle paar Stunden neu laden.
let loaded: TagMap | null = null;
let loadedAt = 0;

// Beim nächsten fetchTags() auf jeden Fall den Server fragen.
export function expireTags(): void {
  loadedAt = 0;
}

export async function readTagsCache(): Promise<TagMap | null> {
  if (loaded) return loaded;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as TagMap) : null;
  } catch {
    return null;
  }
}

// Gibt null zurück, wenn nichts geladen werden konnte (dann bleibt der bisherige Stand bestehen).
export async function fetchTags(): Promise<TagMap | null> {
  if (loaded && loadedAt > 0 && Date.now() - loadedAt < CATALOG_MAX_AGE) return loaded;
  try {
    const map: TagMap = {};
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('episodes').select('id,vibes,characters').range(from, from + 999);
      if (error || !data) return null;
      for (const row of data) {
        const vibes = strings(row.vibes);
        const characters = strings(row.characters);
        if (vibes.length > 0 || characters.length > 0) map[row.id as string] = { vibes, characters };
      }
      if (data.length < 1000) break;
    }
    await AsyncStorage.setItem(KEY, JSON.stringify(map)).catch(() => {});
    // Leer kann auch heißen: keine gültige Anmeldung. Dann beim nächsten Mal wieder fragen.
    if (Object.keys(map).length > 0) {
      loaded = map;
      loadedAt = Date.now();
    }
    return map;
  } catch {
    return null;
  }
}

// Vibes, die in der Auswahl immer oben stehen (in dieser Reihenfolge), sobald sie bei einer Folge vorkommen.
const PINNED: Record<keyof EpisodeTags, string[]> = { vibes: ['Sportfolge'], characters: [] };

// Alle vorkommenden Werte für die Auswahllisten: angeheftete zuerst, dann alphabetisch.
export function optionsFrom(tags: TagMap, key: keyof EpisodeTags): string[] {
  const set = new Set<string>();
  for (const t of Object.values(tags)) for (const v of t[key]) set.add(v);
  const pinned = PINNED[key].filter((v) => set.has(v));
  const rest = [...set].filter((v) => !pinned.includes(v)).sort((x, y) => x.localeCompare(y, 'de'));
  return [...pinned, ...rest];
}

// Vibe: die Folge hat MINDESTENS EINEN der gewählten Vibes.
// Mit: ALLE gewählten Charaktere kommen in der Folge vor.
export function matchesTags(tags: EpisodeTags | undefined, vibes: string[], mit: string[]): boolean {
  if (vibes.length > 0 && !vibes.some((v) => tags?.vibes.includes(v))) return false;
  if (mit.length > 0 && !mit.every((c) => tags?.characters.includes(c))) return false;
  return true;
}

export const toggleValue = (list: string[], value: string): string[] =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
