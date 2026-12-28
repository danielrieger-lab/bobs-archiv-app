// Gesamtbewertung einer Folge. Einzige Stelle in der App mit dieser Formel; in der Datenbank rechnet
// public.overall_rating() genauso. Wer hier etwas ändert, muss dort mitziehen.
//
// M = Durchschnitt aus Atmosphäre, Story, Charakterdynamik und Wiederhörenswert (leere Kategorien zählen als 0).
//  - mit Nostalgie:  90 % M + 10 % Nostalgie
//  - ohne Nostalgie: M (eine leere Nostalgie schadet der Folge nicht)
// Der Gruselfaktor zählt nicht mit. Ganz ohne Punkte gibt es keine Bewertung (null).

export type RatingScores = {
  atmosphere: number;
  story: number;
  character_dynamics: number;
  replay_value: number;
  nostalgia: number;
};

const NOSTALGIA_WEIGHT = 0.1;

export const mainAverage = (s: RatingScores): number =>
  (s.atmosphere + s.story + s.character_dynamics + s.replay_value) / 4;

export function overallScore(s: RatingScores): number | null {
  const rated = s.atmosphere > 0 || s.story > 0 || s.character_dynamics > 0 || s.replay_value > 0 || s.nostalgia !== 0;
  if (!rated) return null;
  const main = mainAverage(s);
  return s.nostalgia !== 0 ? (1 - NOSTALGIA_WEIGHT) * main + NOSTALGIA_WEIGHT * s.nostalgia : main;
}
