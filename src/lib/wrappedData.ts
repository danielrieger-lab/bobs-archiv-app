// Lädt, was das Wrapped über die eigenen Bewertungen hinaus braucht (siehe supabase/migrations/20261230120000_wrapped.sql).

import type { SharedRating } from '@/lib/comparison';
import { fetchTags, readTagsCache } from '@/lib/episodeTags';
import { fetchComparison } from '@/lib/friends';
import { supabase } from '@/lib/supabase';
import type { Named } from '@/lib/wrapped';

export type Dispute = SharedRating & { friend: string };
export type WrappedExtras = {
  vibes: Record<string, string[]>;
  days: string[];
  later: Record<string, number>;
  friends: Named[];
  dispute: Dispute | null; // größte Meinungsverschiedenheit mit einem Freund
  complete: boolean; // false = Hörtage und Freunde konnten nicht geladen werden
};

type Raw = { days?: string[]; later?: Record<string, number>; friends?: { id: string; name: string | null; count: number }[] };

async function fetchRaw(): Promise<Raw | null> {
  try {
    const { data, error } = await supabase.rpc('wrapped_2026');
    return error ? null : ((data ?? {}) as Raw);
  } catch {
    return null;
  }
}

export async function loadWrappedExtras(): Promise<WrappedExtras> {
  const [tags, raw] = await Promise.all([fetchTags().then((t) => t ?? readTagsCache()), fetchRaw()]);
  const friends = (raw?.friends ?? []).map((f) => ({ id: f.id, name: f.name || 'Unbekannt', count: Number(f.count) || 0 }));

  let dispute: Dispute | null = null;
  const comparisons = await Promise.all(friends.map((f) => fetchComparison(f.id)));
  comparisons.forEach(({ data }, i) => {
    // Bei nur einer gemeinsamen Folge steht sie als "Übereinstimmung" da, auch wenn die Ratings auseinanderliegen.
    const pair = data?.deviation ?? data?.agreement;
    if (!pair) return;
    const gap = Math.abs(pair.mine - pair.theirs);
    if (gap >= 0.05 && (!dispute || gap > Math.abs(dispute.mine - dispute.theirs))) dispute = { ...pair, friend: friends[i].name };
  });

  return {
    vibes: Object.fromEntries(Object.entries(tags ?? {}).map(([id, t]) => [id, t.vibes])),
    days: raw?.days ?? [],
    later: raw?.later ?? {},
    friends: friends.map(({ name, count }) => ({ name, count })),
    dispute,
    complete: raw !== null,
  };
}
