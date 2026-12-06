// Filter für die Startseite: kürzlich gehört, nicht gehört, Klassiker, Bobcast gehört.
// Mehrere aktive Filter gelten gleichzeitig (UND). "Kürzlich gehört" und "Nicht gehört" schließen sich aus.

import type { Row } from '@/lib/offline';
import { ratingIsHeard } from '@/lib/stats';

export type FilterKey = 'recent' | 'unheard' | 'classic' | 'bobcast';
export type Filters = Record<FilterKey, boolean>;

export const noFilters: Filters = { recent: false, unheard: false, classic: false, bobcast: false };
export const RECENT_DAYS = 30;

export const FILTER_LABELS: Array<{ key: FilterKey; label: string }> = [
  { key: 'recent', label: 'Kürzlich gehört' },
  { key: 'unheard', label: 'Nicht gehört' },
  { key: 'classic', label: 'Klassiker' },
  { key: 'bobcast', label: 'Bobcast gehört' },
];

const pad = (n: number) => String(n).padStart(2, '0');

// Frühester Tag, der noch als "kürzlich" gilt, als "JJJJ-MM-TT" in lokaler Zeit (30 Tage zurück, heute eingeschlossen).
export function recentCutoff(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - RECENT_DAYS);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toggleFilter(filters: Filters, key: FilterKey): Filters {
  const next = { ...filters, [key]: !filters[key] };
  if (key === 'recent' && next.recent) next.unheard = false;
  if (key === 'unheard' && next.unheard) next.recent = false;
  return next;
}

export const anyFilterActive = (filters: Filters): boolean => Object.values(filters).some(Boolean);

// "Kürzlich gehört": das späteste der Daten "zuletzt gehört am" und "zuerst gehört am" liegt in den letzten 30 Tagen.
// Ist keines von beiden eingetragen, zählt das Datum, an dem die Bewertung angelegt wurde.
export function matchesFilters(rating: Row | undefined, filters: Filters, cutoff: string): boolean {
  if (filters.recent) {
    const heardDates = [rating?.last_heard_on, rating?.first_heard_on].filter(
      (d): d is string => typeof d === 'string' && d !== '',
    );
    const latest = heardDates.length > 0 ? heardDates.reduce((a, b) => (a > b ? a : b)) : (rating?.rated_on as string | null | undefined);
    if (!latest || latest < cutoff) return false;
  }
  if (filters.unheard && ratingIsHeard(rating)) return false;
  if (filters.classic && rating?.is_classic !== true) return false;
  if (filters.bobcast && rating?.heard_in_bobcast !== true) return false;
  return true;
}
