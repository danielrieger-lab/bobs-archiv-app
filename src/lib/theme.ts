// Zentrale Farben des dunklen Designs (angelehnt an die PWA: schwarzer Hintergrund, dunkles Schiefergrau, Cyan als Akzent).

export const colors = {
  background: '#000000',
  surface: '#0f172a', // Karten, Eingabefelder
  surfaceAlt: '#1e293b', // Menüs, Platzhalter für Bilder
  border: '#334155',
  borderStrong: '#475569',
  text: '#ffffff',
  textSoft: '#e2e8f0',
  muted: '#94a3b8',
  placeholder: '#64748b',
  accent: '#00ADEC', // Cyan der PWA
  accentText: '#38bdf8', // helleres Cyan für Text und Links auf dunklem Grund
  accentSoft: 'rgba(0, 173, 236, 0.18)',
  danger: '#f87171',
  dangerBg: '#3f1d1d',
  success: '#22c55e',
  successBg: '#052e16',
  successText: '#86efac',
  warnBg: '#3b2a00',
  warnText: '#fbbf24',
  infoBg: '#082f49',
  infoText: '#7dd3fc',
} as const;

// Schrift der ganzen App: Helvetica Neue ist auf jedem iPhone vorinstalliert (Fett/Kursiv wählt iOS selbst passend).
export const FONT_FAMILY = 'Helvetica Neue';

// Kopfleisten der Navigatoren
export const headerOptions = {
  headerStyle: { backgroundColor: colors.background },
  headerTintColor: colors.text,
  headerTitleStyle: { color: colors.text, fontFamily: FONT_FAMILY },
  headerShadowVisible: false,
} as const;

// Die Navigationsleiste schwebt über dem Inhalt. Scrollbare Seiten lassen unten diesen Platz frei,
// damit das letzte Element nicht hinter der Leiste verschwindet (Leiste 64 + Abstand + Reserve).
export const FLOATING_BAR_CLEARANCE = 108;
