// Folge des Monats: Ergebnis der Datenbankfunktion episode_of_month() für den vergangenen Kalendermonat, über alle Nutzer.

import { isNetworkError } from '@/lib/offline';
import { supabase } from '@/lib/supabase';

export type MonthWinner = { episodeId: string; title: string; coverPath: string | null; value: string };
export type EpisodeOfMonth = { month: string; best: MonthWinner | null; most: MonthWinner | null };

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

type Raw = { episode_id: string; title: string | null; cover_path: string | null; average?: unknown; count?: unknown; plays?: unknown };

function winner(raw: Raw | null | undefined, value: (r: Raw) => string): MonthWinner | null {
  return raw ? { episodeId: raw.episode_id, title: raw.title ?? '', coverPath: raw.cover_path, value: value(raw) } : null;
}

export async function fetchEpisodeOfMonth(): Promise<{ data: EpisodeOfMonth | null; error: string }> {
  const explain = (message: string) => (isNetworkError(message) ? 'Keine Internetverbindung' : 'Konnte nicht geladen werden');
  try {
    const { data, error } = await supabase.rpc('episode_of_month');
    if (error) return { data: null, error: explain(error.message) };
    const raw = (data ?? {}) as { month?: string; best?: Raw | null; most?: Raw | null };
    return {
      data: {
        month: MONTHS[Number(String(raw.month ?? '').slice(5, 7)) - 1] ?? '',
        best: winner(raw.best, (r) => `${Number(r.average).toFixed(1)}/5 · ${Number(r.count) === 1 ? '1 Bewertung' : `${Number(r.count)} Bewertungen`}`),
        most: winner(raw.most, (r) => `${Number(r.plays)}× gehört`),
      },
      error: '',
    };
  } catch (e) {
    return { data: null, error: explain(String(e)) };
  }
}
