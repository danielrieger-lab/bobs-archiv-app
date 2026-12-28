// Automatisches Speichern der Bewertung: sammelt Änderungen und speichert sie kurz nach der letzten Eingabe,
// nacheinander und in der richtigen Reihenfolge. Was sich nicht speichern ließ, bleibt liegen und wird erneut versucht.

import { applyPatch, mergePatch, saveDay, saveRating, type DaysResult, type Patch } from '@/lib/ratingSave';
import type { Row } from '@/lib/offline';

export type Target = { uid: string; id: string; day: number }; // day 0 = Bewertung der ganzen Folge
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
export type Saved = { target: Target; row: Row | null; days: DaysResult['days'] | null };

const DELAY = 1000;
const keyOf = (t: Target) => `${t.uid}:${t.id}:${t.day}`;

export class Autosaver {
  private open = new Map<string, { target: Target; patch: Patch }>(); // noch nicht gespeichert
  private made = new Map<string, Patch>(); // alle Änderungen auf dieser Seite
  private created = new Set<string>(); // hier neu angelegte Bewertungen
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private onState: (state: SaveState, message: string) => void,
    private onSaved: (saved: Saved) => void,
  ) {}

  edit(target: Target, patch: Patch): void {
    const key = keyOf(target);
    this.made.set(key, mergePatch(this.made.get(key) ?? {}, patch));
    this.open.set(key, { target, patch: mergePatch(this.open.get(key)?.patch ?? {}, patch) });
    this.onState('saving', '');
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), DELAY);
  }

  // Änderungen, die auf dieser Seite gemacht wurden (damit spät geladene Daten sie nicht verdecken).
  edits(target: Target): Patch | null {
    return this.made.get(keyOf(target)) ?? null;
  }

  // Sofort speichern, was offen ist. Ergebnis: true = alles gespeichert.
  async flush(): Promise<boolean> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queue = this.queue.then(() => this.run());
    await this.queue;
    return this.open.size === 0;
  }

  // Vor dem Löschen: Eingaben zu dieser Bewertung verwerfen und ein laufendes Speichern abwarten.
  async discard(target: Target): Promise<void> {
    const key = keyOf(target);
    this.open.delete(key);
    await this.flush();
    this.open.delete(key); // falls das laufende Speichern fehlgeschlagen ist
    this.made.delete(key);
    this.created.delete(key);
    if (this.open.size === 0) this.onState('idle', '');
  }

  // Noch nicht gespeicherte Eingaben anderer Tage bleiben sichtbar.
  private withOpenDays(saved: Target, days: DaysResult['days']): DaysResult['days'] {
    const out = { ...days };
    for (const { target, patch } of this.open.values()) {
      if (target.day > 0 && target.id === saved.id) out[target.day] = applyPatch(out[target.day], patch);
    }
    return out;
  }

  private async run(): Promise<void> {
    if (this.open.size === 0) return;
    this.onState('saving', '');
    let message = '';
    for (const [key, { target, patch }] of [...this.open]) {
      this.open.delete(key);
      try {
        const { uid, id, day } = target;
        const fresh = this.created.has(key);
        if (day > 0) {
          const res = await saveDay(uid, id, day, patch, fresh);
          if (res.created) this.created.add(key);
          if (res.result) this.onSaved({ target, row: res.result.row, days: this.withOpenDays(target, res.result.days) });
        } else {
          const res = await saveRating(uid, id, patch, fresh);
          if (res.created) this.created.add(key);
          if (res.row) this.onSaved({ target, row: res.row, days: null });
        }
      } catch (e) {
        message = String(e instanceof Error ? e.message : e);
        // Inzwischen gemachte Eingaben sind neuer und gehen vor.
        this.open.set(key, { target, patch: mergePatch(patch, this.open.get(key)?.patch ?? {}) });
      }
    }
    if (message) this.onState('error', message);
    else if (this.open.size === 0) this.onState('saved', '');
  }
}
