// Vergleich der Gesamtratings mit einem Freund (Rückseite der Visitenkarte). Reine Rechenfunktionen ohne Netzwerk.

export type SharedRating = { episodeId: string; title: string; coverPath: string | null; mine: number; theirs: number };
export type Comparison = { count: number; agreement: SharedRating | null; deviation: SharedRating | null };

// Auf Hundertstel gerundet, damit Rechenungenauigkeiten keinen Gleichstand aufheben.
const gap = (r: SharedRating) => Math.round(Math.abs(r.mine - r.theirs) * 100);

// Größte Übereinstimmung = kleinster Abstand, größte Abweichung = größter Abstand der beiden Gesamtratings.
// Bei Gleichstand gewinnt die Folge, die beide zusammen besser bewertet haben, danach der Titel.
// Eine Abweichung gibt es nur, wenn sich die Ratings unterscheiden, und nie dieselbe Folge in beiden Feldern.
export function compareRatings(shared: SharedRating[]): Comparison {
  const tie = (a: SharedRating, b: SharedRating) =>
    b.mine + b.theirs - (a.mine + a.theirs) || a.title.localeCompare(b.title, 'de', { numeric: true });
  const agreement = [...shared].sort((a, b) => gap(a) - gap(b) || tie(a, b))[0] ?? null;
  const deviation =
    shared
      .filter((r) => r.episodeId !== agreement?.episodeId && gap(r) > 0)
      .sort((a, b) => gap(b) - gap(a) || tie(a, b))[0] ?? null;
  return { count: shared.length, agreement, deviation };
}
