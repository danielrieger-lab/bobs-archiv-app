const pad = (n: number) => String(n).padStart(2, '0');

// Datum als "JJJJ-MM-TT" in LOKALER Zeit (toISOString würde in UTC umrechnen und den Tag verschieben).
export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function todayIso(): string {
  return toIsoDate(new Date());
}
export function nowHHMM(): string {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
