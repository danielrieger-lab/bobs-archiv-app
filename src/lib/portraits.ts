// Porträts der Rollen für die Auswahl "Lieblingscharakter" / "Meistgehasster Charakter".
// Gibt es für eine Rolle kein Porträt, zeigt die App eine graue Silhouette. Das Geschlecht dafür wird
// aus dem Rollennamen (z. B. "Tante", "Mrs.") oder sonst aus dem Vornamen des Sprechers geschätzt.

export type Gender = 'female' | 'male' | 'unknown';

// tint: dunkler Hintergrund im Farbton der Figur. Er ersetzt das Schwarz der Zeichnung, damit sich die Linien
// abheben und jede Figur schon an der Farbe erkennbar ist.
type Portrait = { source: number; gender: Gender; tint: string };

const bob = { source: require('../../assets/images/portraits/bob-andrews.jpg'), gender: 'male', tint: '#4A0C12' } as const;
const clarissa = { source: require('../../assets/images/portraits/clarissa-franklin.jpg'), gender: 'female', tint: '#4A2408' } as const;
const elizabeth = { source: require('../../assets/images/portraits/elizabeth.jpg'), gender: 'female', tint: '#3F3306' } as const;
const justus = { source: require('../../assets/images/portraits/justus-jonas.jpg'), gender: 'male', tint: '#2B3139' } as const;
const kelly = { source: require('../../assets/images/portraits/kelly-madigan.jpg'), gender: 'female', tint: '#1E3317' } as const;
const lys = { source: require('../../assets/images/portraits/lys-de-kerk.jpg'), gender: 'female', tint: '#2A1545' } as const;
const morton = { source: require('../../assets/images/portraits/morton.jpg'), gender: 'male', tint: '#2A2D33' } as const;
const titus = { source: require('../../assets/images/portraits/onkel-titus.jpg'), gender: 'male', tint: '#35261A' } as const;
const peter = { source: require('../../assets/images/portraits/peter-shaw.jpg'), gender: 'male', tint: '#06324A' } as const;
const mathilda = { source: require('../../assets/images/portraits/tante-mathilda.jpg'), gender: 'female', tint: '#45202F' } as const;
const cotta = { source: require('../../assets/images/portraits/inspektor-cotta.jpg'), gender: 'male', tint: '#1B2450' } as const;
const reynolds = { source: require('../../assets/images/portraits/kommissar-reynolds.jpg'), gender: 'male', tint: '#17333A' } as const;
const jeffrey = { source: require('../../assets/images/portraits/jeffrey.jpg'), gender: 'male', tint: '#06423F' } as const;
const hugenay = { source: require('../../assets/images/portraits/victor-hugenay.jpg'), gender: 'male', tint: '#3A0F1E' } as const;

// Rollenname (kleingeschrieben, Teil vor dem Komma) -> Porträt.
const PORTRAITS: Record<string, Portrait> = {
  'bob andrews': bob,
  bob: bob,
  'clarissa franklin': clarissa,
  clarissa: clarissa,
  elizabeth: elizabeth,
  'elizabeth zabaneh': elizabeth,
  'justus jonas': justus,
  justus: justus,
  'kelly madigan': kelly,
  kelly: kelly,
  'lys de kerk': lys,
  'liz de kerk': lys,
  lys: lys,
  morton: morton,
  'onkel titus': titus,
  'titus jonas': titus,
  'peter shaw': peter,
  peter: peter,
  'tante mathilda': mathilda,
  'mathilda jonas': mathilda,
  'victor hugenay': hugenay,
  hugenay: hugenay,
  'inspektor cotta': cotta,
  cotta: cotta,
  'kommissar reynolds': reynolds,
  reynolds: reynolds,
  jeffrey: jeffrey,
};

export function portraitFor(name: string): Portrait | null {
  return PORTRAITS[name.trim().toLowerCase()] ?? null;
}

// Hinweise im Rollennamen (ganze Wörter, kleingeschrieben).
const FEMALE_WORDS = new Set([
  'frau', 'mrs', 'mrs.', 'miss', 'ms', 'ms.', 'tante', 'mutter', 'mama', 'tochter', 'schwester', 'großmutter',
  'grossmutter', 'oma', 'lady', 'madame', 'mme', 'mademoiselle', 'señora', 'senora', 'signora', 'königin',
  'prinzessin', 'gräfin', 'baronin', 'witwe', 'nichte', 'cousine', 'freundin', 'mädchen', 'dame', 'nonne',
  'hexe', 'braut', 'girl', 'woman', 'queen', 'sister', 'mother', 'aunt',
]);
const MALE_WORDS = new Set([
  'herr', 'mr', 'mr.', 'mister', 'onkel', 'vater', 'papa', 'sohn', 'bruder', 'großvater', 'grossvater', 'opa',
  'sir', 'lord', 'graf', 'baron', 'könig', 'prinz', 'pater', 'mönch', 'monsieur', 'señor', 'senor', 'signor',
  'neffe', 'cousin', 'junge', 'mann', 'kommissar', 'inspektor', 'sheriff', 'professor', 'butler', 'kapitän',
  'captain', 'reverend', 'father', 'brother', 'uncle', 'boy', 'man', 'king',
]);

// Häufige Vornamen von Sprecherinnen und Sprechern (kleingeschrieben).
const FEMALE_NAMES = new Set([
  'andrea', 'angelika', 'anja', 'anke', 'anna', 'anne', 'annette', 'antje', 'astrid', 'barbara', 'beate', 'bettina',
  'birgit', 'brigitte', 'carmen', 'carola', 'caroline', 'christa', 'christiane', 'christine', 'claudia', 'cornelia',
  'dagmar', 'daniela', 'doris', 'dorothea', 'edith', 'elisabeth', 'elke', 'ellen', 'emily', 'erika', 'eva', 'franziska',
  'friederike', 'gabriele', 'gerda', 'gisela', 'gudrun', 'hanna', 'hannah', 'heidi', 'heike', 'helga', 'hildegard',
  'ilse', 'ina', 'inge', 'ingrid', 'irene', 'iris', 'isabel', 'jana', 'jasmin', 'jennifer', 'johanna', 'judith', 'julia',
  'jutta', 'karin', 'katharina', 'kathrin', 'katja', 'katrin', 'kerstin', 'kirsten', 'klara', 'lara', 'laura', 'lea',
  'lena', 'lisa', 'liselotte', 'luise', 'manuela', 'margit', 'maria', 'marianne', 'marie', 'marion', 'martina',
  'melanie', 'monika', 'nadine', 'natascha', 'nicole', 'nina', 'petra', 'renate', 'rita', 'ruth', 'sabine', 'sandra',
  'sarah', 'silke', 'simone', 'sonja', 'stefanie', 'stephanie', 'susanne', 'svenja', 'tanja', 'tina', 'ulrike', 'ursula',
  'ute', 'vera', 'veronika', 'viktoria', 'wiebke', 'yvonne',
]);
const MALE_NAMES = new Set([
  'achim', 'alexander', 'andreas', 'axel', 'benjamin', 'bernd', 'bernhard', 'björn', 'bodo', 'christian', 'christoph',
  'claus', 'daniel', 'david', 'dennis', 'detlef', 'dieter', 'dirk', 'eberhard', 'erich', 'ernst', 'florian', 'frank',
  'franz', 'friedrich', 'fritz', 'georg', 'gerd', 'gerhard', 'gert', 'günter', 'günther', 'hans', 'hans-jürgen',
  'hans-peter', 'harald', 'hartmut', 'heiko', 'heinz', 'helmut', 'herbert', 'hermann', 'holger', 'horst', 'hubert',
  'ingo', 'jan', 'jens', 'joachim', 'jochen', 'johannes', 'jonas', 'jörg', 'josef', 'jürgen', 'kai', 'karl', 'karl-heinz',
  'klaus', 'konrad', 'kurt', 'lars', 'lothar', 'lukas', 'manfred', 'marc', 'marco', 'marcus', 'mario', 'markus',
  'martin', 'matthias', 'max', 'michael', 'nils', 'norbert', 'oliver', 'otto', 'patrick', 'paul', 'peter', 'philipp',
  'rainer', 'ralf', 'ralph', 'reinhard', 'rené', 'richard', 'robert', 'roland', 'rolf', 'rüdiger', 'rudolf', 'sascha',
  'sebastian', 'siegfried', 'simon', 'stefan', 'stephan', 'sven', 'thomas', 'thorsten', 'tim', 'timo', 'tobias', 'tom',
  'torsten', 'udo', 'ulrich', 'uwe', 'volker', 'walter', 'werner', 'wilhelm', 'wolf', 'wolfgang',
]);

// Geschlecht für die Silhouette: erst der Rollenname, dann der Vorname des Sprechers, sonst unbekannt.
export function guessGender(role: string, speaker: string): Gender {
  const portrait = portraitFor(role);
  if (portrait) return portrait.gender;
  const words = role.toLowerCase().split(/[\s,()/-]+/).filter(Boolean);
  if (words.some((w) => FEMALE_WORDS.has(w))) return 'female';
  if (words.some((w) => MALE_WORDS.has(w))) return 'male';
  const first = speaker.trim().toLowerCase().split(/\s+/)[0] ?? '';
  if (FEMALE_NAMES.has(first)) return 'female';
  if (MALE_NAMES.has(first)) return 'male';
  return 'unknown';
}

// Auswahl für das Profilbild auf der Visitenkarte: alle Porträts und drei graue Silhouetten.
export type AvatarChoice = { key: string; label: string; source: number | null; gender: Gender; tint?: string };

export const AVATARS: AvatarChoice[] = [
  { key: 'silhouette-neutral', label: 'Silhouette', source: null, gender: 'unknown' },
  { key: 'silhouette-female', label: 'Silhouette (weiblich)', source: null, gender: 'female' },
  { key: 'silhouette-male', label: 'Silhouette (männlich)', source: null, gender: 'male' },
  { key: 'justus-jonas', label: 'Justus Jonas', ...justus },
  { key: 'peter-shaw', label: 'Peter Shaw', ...peter },
  { key: 'bob-andrews', label: 'Bob Andrews', ...bob },
  { key: 'tante-mathilda', label: 'Tante Mathilda', ...mathilda },
  { key: 'onkel-titus', label: 'Onkel Titus', ...titus },
  { key: 'morton', label: 'Morton', ...morton },
  { key: 'inspektor-cotta', label: 'Inspektor Cotta', ...cotta },
  { key: 'kommissar-reynolds', label: 'Kommissar Reynolds', ...reynolds },
  { key: 'jeffrey', label: 'Jeffrey', ...jeffrey },
  { key: 'kelly-madigan', label: 'Kelly Madigan', ...kelly },
  { key: 'elizabeth', label: 'Elizabeth', ...elizabeth },
  { key: 'lys-de-kerk', label: 'Lys de Kerk', ...lys },
  { key: 'clarissa-franklin', label: 'Clarissa Franklin', ...clarissa },
  { key: 'victor-hugenay', label: 'Victor Hugenay', ...hugenay },
];

export const DEFAULT_AVATAR = 'silhouette-neutral';

export function avatarFor(key: string | null | undefined): AvatarChoice {
  return AVATARS.find((a) => a.key === key) ?? AVATARS[0];
}
