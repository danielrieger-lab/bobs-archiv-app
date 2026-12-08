// Feste Liste für den Filter "mit". Eine Folge zählt als "mit" einem Charakter, wenn in ihrer Sprecherliste
// (episodes.cast_list) eine passende Rolle vorkommt. Zusätzlich gelten von Hand gepflegte Angaben (Spalte "characters").

// Anzeigename -> Rollennamen in der Sprecherliste, die zu diesem Charakter gehören (kleingeschrieben).
const ALIASES: Record<string, string[]> = {
  'Skinny Norris': ['skinny norris'],
  Morton: ['morton'],
  'Inspektor Cotta': ['inspektor cotta'],
  'Kommissar Reynolds': ['kommissar reynolds'],
  'Victor Hugenay': ['hugenay', 'victor hugenay'],
  'Clarissa Franklin': ['clarissa franklin', 'clarissa'],
  'Kelly Madigan': ['kelly madigan', 'kelly'],
  Elizabeth: ['elizabeth'],
  'Tante Mathilda': ['tante mathilda'],
  'Onkel Titus': ['onkel titus'],
};

// Alphabetisch sortiert (deutsche Sortierung).
export const MIT_CHARACTERS: string[] = Object.keys(ALIASES).sort((a, b) => a.localeCompare(b, 'de'));

// Rollen heißen teils "Justus Jonas, Erster Detektiv": als Name zählt der Teil vor dem Komma.
const roleName = (role: unknown): string => (typeof role === 'string' ? role.split(',')[0].trim().toLowerCase() : '');

// Welche der Listen-Charaktere kommen in dieser Sprecherliste vor?
export function charactersInCast(castList: unknown): string[] {
  if (!Array.isArray(castList)) return [];
  const roles = new Set(castList.map((c) => roleName((c as { rolle?: unknown } | null)?.rolle)).filter(Boolean));
  return MIT_CHARACTERS.filter((name) => ALIASES[name].some((alias) => roles.has(alias)));
}
