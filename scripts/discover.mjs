// Sucht bei iTunes und Deezer (öffentliche Schnittstellen, ohne Zugang) nach neuen Veröffentlichungen,
// die dreimetadaten.de nicht führt. Wird vom Folgen-Sync aufgerufen.
//  - Neue Mini-Fälle und Lesungen ("… liest …") sind eindeutig: Sie werden ab dem Erscheinungstag übernommen.
//  - Alles andere erscheint nur als Vorschlag in der Zusammenfassung des Laufs.
//    Übernehmen: in extra-episodes.json unter "extras" eintragen. Ausblenden: Muster unter "ignorieren" ergänzen.

const ITUNES = 'https://itunes.apple.com/lookup';
const DEEZER = 'https://api.deezer.com';
const FEEDS = [
  { source: 'iTunes', type: 'special', id: 201306317 },
  { source: 'iTunes', type: 'kids', id: 305761269 },
  { source: 'Deezer', type: 'special', id: 71513, readings: true }, // Lesungen führt nur Deezer
];
const WINDOW_DAYS = 365; // ältere Veröffentlichungen gelten als bekannt
const MAX_AUTO = 10; // Schutz, falls eine Quelle plötzlich Unsinn liefert
const MIN_DURATION_MS = 10 * 60 * 1000;

const noBrackets = (s) => s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
const plain = (s) => s.toLowerCase().replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Vergleichsschlüssel: gleiche Titel in unterschiedlicher Schreibweise ergeben denselben Wert.
// Film-Hörspiele bleiben unterscheidbar, weil sie oft so heißen wie eine Folge.
export function titleCore(title) {
  const film = /\([^)]*film[^)]*\)/i.test(title) ? 'film ' : '';
  return film + plain(noBrackets(title).replace(/^die drei \?\?\?( kids)?\s*/i, '').replace(/^(adventskalender|rocky beach crimes)\s*[-:–]\s*/i, ''));
}

// Was ist das für eine Veröffentlichung?
export function classify(raw) {
  if (/mini-fall/i.test(raw)) {
    const number = Number((raw.match(/mini-fall\s+0*(\d+)/i) ?? raw.match(/^folge\s+0*(\d+)/i))?.[1]) || null;
    const name = noBrackets(raw).replace(/^folge\s+\d+:\s*/i, '').replace(/^mini-fall\s*[/:]\s*/i, '').replace(/\s*mini-fall\s+\d+$/i, '').trim();
    return { kind: 'mini', number, name, title: number ? `Mini-Fall ${number}: ${name}` : name };
  }
  const reading = noBrackets(raw).match(/^(.+?) liest\s*(?:\.{3}|…|:)\s*(.+)$/i);
  if (reading) return { kind: 'lesung', reader: reading[1].trim(), name: reading[2].trim(), title: `${reading[1].trim()} liest: ${reading[2].trim()}` };
  const numbered = raw.match(/^(?:folge\s+)?0*(\d+)\s*[:/]\s*(.+)$/i);
  if (numbered) return { kind: 'nummer', number: Number(numbered[1]), title: raw };
  return { kind: 'andere', title: raw.trim() };
}

// Bekannte Titel (Datenbank, dreimetadaten.de, extra-episodes.json) als [{ type, title }]; type "episode" zählt zur Hauptserie.
export function buildKnown(rows) {
  const cores = new Set();
  const numbers = new Set();
  const readings = new Set();
  for (const { type, title } of rows) {
    const kids = type === 'kids';
    const group = kids ? 'kids' : 'special';
    if (/ liest: /.test(title)) readings.add(titleCore(title));
    const numbered = title.match(/^(Folge|Kids) (\d+): (.+)$/);
    const mini = title.match(/^Mini-Fall (\d+): (.+)$/);
    if (numbered) numbers.add(`${group}|${numbered[2]}`);
    if (mini) numbers.add(`mini|${mini[1]}`);
    cores.add(`${group}|${titleCore(numbered?.[3] ?? mini?.[2] ?? title)}`);
  }
  return { cores, numbers, readings: readings.size };
}

export function isKnown(found, type, known) {
  if (found.kind === 'mini') return (found.number && known.numbers.has(`mini|${found.number}`)) || known.cores.has(`${type}|${titleCore(found.name)}`);
  if (found.kind === 'nummer') return known.numbers.has(`${type}|${found.number}`);
  return known.cores.has(`${type}|${titleCore(found.title)}`);
}

async function readFeed(feed, getJson) {
  if (feed.source === 'iTunes') {
    const data = await getJson(`${ITUNES}?id=${feed.id}&entity=album&country=DE&limit=200&sort=recent`);
    return (data.results ?? [])
      .filter((r) => r.wrapperType === 'collection')
      .map((r) => ({ id: r.collectionId, title: r.collectionName, date: String(r.releaseDate ?? '').slice(0, 10), cover: r.artworkUrl100?.replace('100x100bb', '600x600bb') }));
  }
  const out = [];
  let url = `${DEEZER}/artist/${feed.id}/albums?limit=100`;
  for (let page = 0; url && page < 10; page++) {
    const data = await getJson(url);
    if (data.error) throw new Error(data.error.message ?? 'Fehler');
    out.push(...(data.data ?? []).map((r) => ({ id: r.id, title: r.title, date: r.release_date, cover: r.cover_xl })));
    url = data.next;
  }
  return out;
}

// Laufzeit aus den einzelnen Titeln (Deezers Gesamtdauer ist bei langen Alben falsch). null = unvollständig.
async function readDuration(source, id, getJson) {
  let ms = 0;
  let count = 0;
  if (source === 'iTunes') {
    const { results = [] } = await getJson(`${ITUNES}?id=${id}&entity=song&country=DE&limit=200`);
    const expected = results.find((r) => r.wrapperType === 'collection')?.trackCount;
    for (const t of results) if (t.wrapperType === 'track' && t.trackTimeMillis) (ms += t.trackTimeMillis), count++;
    return count > 0 && count === expected && ms >= MIN_DURATION_MS ? ms : null;
  }
  let url = `${DEEZER}/album/${id}/tracks?limit=100`;
  let total = null;
  for (let page = 0; url && page < 10; page++) {
    const data = await getJson(url);
    if (data.error) return null;
    total ??= data.total;
    for (const t of data.data ?? []) (ms += t.duration * 1000), count++;
    url = data.next;
  }
  return count > 0 && count === total && ms >= MIN_DURATION_MS ? ms : null;
}

// known: bekannte Titel; authors: Map titleCore -> Autor der Originalfolge; ignore: Muster (Regex-Texte)
// Ergebnis: entries (Format wie "extras" in extra-episodes.json), upcoming und suggestions (Textzeilen), warnings
export async function discover({ known, authors, ignore = [], today, getJson, slug }) {
  const entries = [];
  const upcoming = [];
  const suggestions = [];
  const warnings = [];
  const ignored = ignore.map((p) => new RegExp(p, 'i'));
  const since = new Date(Date.parse(today) - WINDOW_DAYS * 86400000).toISOString().slice(0, 10);
  const seen = new Set();

  for (const feed of FEEDS) {
    let albums;
    try {
      albums = await readFeed(feed, getJson);
      if (albums.length === 0) throw new Error('keine Einträge');
    } catch (e) {
      warnings.push(`Suche ${feed.source} (${feed.type === 'kids' ? 'Kids' : 'Die drei ???'}): übersprungen: ${e.message}`);
      continue;
    }
    // Deezer zeigt je nach Land des Servers weniger Titel. Fehlen bekannte Lesungen, würden auch neue übersehen.
    if (feed.readings) {
      const listed = albums.filter((a) => a.title && classify(a.title).kind === 'lesung').length;
      if (listed < known.readings / 2) warnings.push(`Suche Deezer: Liste unvollständig (${listed} von ${known.readings} bekannten Lesungen). Neue Lesungen werden hier nicht erkannt.`);
    }
    for (const album of albums) {
      if (!album.title || !/^\d{4}-\d{2}-\d{2}$/.test(album.date ?? '') || album.date < since) continue;
      if (ignored.some((re) => re.test(album.title))) continue;
      const found = classify(album.title);
      if (isKnown(found, feed.type, known)) continue;
      const key = `${feed.type}|${found.kind === 'mini' ? `mini ${titleCore(found.name)}` : titleCore(found.title)}`;
      if (seen.has(key)) continue;

      const line = `${album.date}  ${found.title}  (${feed.source})`;
      const auto = (found.kind === 'mini' && found.number) || found.kind === 'lesung';
      if (album.date > today) {
        seen.add(key);
        upcoming.push(`${line}${auto ? ' – wird ab Erscheinen übernommen' : ''}`);
        continue;
      }
      if (!auto || entries.length >= MAX_AUTO) {
        seen.add(key);
        suggestions.push(line);
        continue;
      }
      let duration = null;
      try {
        duration = await readDuration(feed.source, album.id, getJson);
      } catch {
        /* andere Quelle oder nächster Lauf */
      }
      if (!duration || !album.cover) continue; // die zweite Quelle darf es noch versuchen
      seen.add(key);
      entries.push({
        typ: feed.type,
        titel: found.title,
        id: `${feed.type === 'kids' ? 'KD' : 'S'}-X-${slug(found.title)}`,
        ...(found.kind === 'lesung' ? { autor: authors.get(titleCore(found.name)), sprechrollen: [{ rolle: 'Lesung', sprecher: found.reader }] } : {}),
        veröffentlichungsdatum: album.date,
        gesamtdauer: duration,
        cover: album.cover,
      });
    }
  }
  return { entries, upcoming: upcoming.sort(), suggestions: suggestions.sort().reverse(), warnings };
}
