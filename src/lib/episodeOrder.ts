// Folgennummer aus der ID: "12" = Originalserie, "KD-012" = Kids, "D-012" = DiE DR3i. Specials, Kurzgeschichten und
// andere Folgen ohne Nummer stehen dahinter und behalten untereinander ihre bisherige Reihenfolge.
function orderOf(id: string): [group: number, number: number] {
  const [, prefix, digits] = /^(KD-|D-|)(\d+)$/.exec(id) ?? [];
  if (digits === undefined) return [3, 0];
  return [prefix === '' ? 0 : prefix === 'KD-' ? 1 : 2, Number(digits)];
}

export function byEpisodeNumber<T extends { id: string }>(episodes: T[]): T[] {
  return [...episodes].sort((a, b) => {
    const [groupA, numberA] = orderOf(a.id);
    const [groupB, numberB] = orderOf(b.id);
    return groupA - groupB || numberA - numberB;
  });
}
