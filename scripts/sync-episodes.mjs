// Synchronisiert Folgen automatisch aus den öffentlichen Daten von dreimetadaten.de nach Supabase:
//  - Originalserie, Specials, Kurzgeschichten, DiE DR3i und Die drei ??? Kids,
//  - legt neue Einträge in der Tabelle "episodes" an (mit Sprecherliste),
//  - aktualisiert geänderte Angaben (zum Beispiel nachgetragene Sprecher),
//  - erzeugt für neue Einträge das Cover (farbig) und die Graustufen-Fassung und lädt beides in den Bucket "media",
//  - ergänzt die Titel aus extra-episodes.json (Hörspiele und Hörbücher, die dreimetadaten.de nicht führt),
//  - sucht bei iTunes und Deezer nach weiteren Neuerscheinungen (siehe discover.mjs).
//
// Bewertungen bleiben unberührt (eigene Tabelle). Es wird nie etwas gelöscht.
// Aufruf:  node scripts/sync-episodes.mjs --dry     (nur anzeigen, was passieren würde)
//          node scripts/sync-episodes.mjs           (wirklich schreiben)
// Benötigt die Umgebungsvariablen SUPABASE_URL und SUPABASE_SECRET_KEY.
// Datenquelle: dreimetadaten.de (CC BY 4.0).

import { pathToFileURL } from 'node:url';
import { appendFile, readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { buildKnown, discover, titleCore } from './discover.mjs';

const BUCKET = 'media';
const BASE = 'https://dreimetadaten.de/data/';
// Dateinamen von Serie, Spezial, Kurzgeschichten und Kids sind auf der Seite dreimetadaten.de belegt.
// Für DiE DR3i konnte der Name nicht bestätigt werden, deshalb werden mehrere Schreibweisen probiert.
export const SOURCES = {
  serie: { files: ['Serie.json'], keys: ['serie'] },
  spezial: { files: ['Spezial.json'], keys: ['spezial', 'serie'] },
  kurzgeschichten: { files: ['Kurzgeschichten.json'], keys: ['kurzgeschichten', 'serie'] },
  kids: { files: ['Kids.json'], keys: ['kids', 'serie'] },
  dr3i: { files: ['DiE_DR3i.json', 'Die_DR3i.json', 'die_dr3i.json', 'DiE-DR3i.json'], keys: ['die_dr3i', 'dr3i', 'serie'] },
};
const COMPARED_FIELDS = ['title', 'release_year', 'release_date', 'author', 'duration_ms', 'cast_list', 'dmd_id', 'is_advent'];
const TYPE_NAMES = { episode: 'Originalserie', special: 'Specials', kurz: 'Kurzgeschichten', dr3i: 'DiE DR3i', kids: 'Kids' };

// ---------------------------------------------------------------------------
// Reine Hilfsfunktionen (ohne Netzwerk, einzeln testbar)
// ---------------------------------------------------------------------------
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const pad = (n, w) => String(n).padStart(w, '0');
const norm = (s) => str(s).toLowerCase().replace(/\s+/g, ' ');
// Für den Titelvergleich: Satzzeichen zählen nicht ("… voller Spannung!" = "… voller Spannung").
const titleKey = (type, title) => `${type}|${norm(title).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;
export const slug = (s) =>
  str(s)
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'x';

export function parseDate(value) {
  const m = typeof value === 'string' ? value.match(/^(\d{4}-\d{2}-\d{2})/) : null;
  return m ? m[1] : null;
}

function mapCast(list) {
  if (!Array.isArray(list)) return [];
  return list.map((role) => ({
    rolle: str(role?.rolle),
    sprecher: str(role?.sprecher),
    ...(str(role?.pseudonym) ? { pseudonym: str(role.pseudonym) } : {}),
  }));
}

// Bei mehrteiligen Einträgen steht die Besetzung teils nur in den Teilen: dann zusammenführen.
function castOf(entry) {
  const own = mapCast(entry?.sprechrollen);
  if (own.length > 0 || !Array.isArray(entry?.teile)) return own;
  const seen = new Set();
  const merged = [];
  for (const part of entry.teile) {
    for (const r of mapCast(part?.sprechrollen)) {
      const k = canon(r);
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(r);
      }
    }
  }
  return merged;
}

function dmdIdOf(entry) {
  const n = Number(entry?.ids?.dreimetadaten);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function baseFields(entry, title) {
  const releaseDate = parseDate(entry.veröffentlichungsdatum);
  const duration = Number(entry.gesamtdauer);
  return {
    title,
    release_year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
    release_date: releaseDate,
    author: str(entry.autor) || null,
    duration_ms: Number.isFinite(duration) && duration > 0 ? duration : null,
    cast_list: castOf(entry),
    dmd_id: dmdIdOf(entry),
  };
}

// dreimetadaten.de verweist teils auf alte Apple-Adressen (a1.mzstatic.com/r40/…), die den Zugriff verweigern.
// Dasselbe Bild liegt unter der aktuellen Adresse. null = keine alte Apple-Adresse.
export function currentAppleCover(url) {
  const m = url.match(/^https?:\/\/a\d+\.mzstatic\.com\/[^/]+\/(Music\d*\/.+\.(?:jpe?g|png))$/i);
  return m ? `https://is1-ssl.mzstatic.com/image/thumb/${m[1]}/600x600bb.jpg` : null;
}

const coverSources = (...entries) => {
  const out = [];
  for (const e of entries) {
    for (const key of ['cover', 'cover_dreifragezeichen', 'cover_kosmos', 'cover_itunes', 'artwork']) {
      const u = e?.links?.[key];
      if (typeof u !== 'string' || u === '') continue;
      for (const s of [currentAppleCover(u), u]) if (s && !out.includes(s)) out.push(s);
    }
  }
  return out;
};

// Eintrag der Originalserie. Unvollständige Einträge (angekündigt, noch ohne Daten) werden übersprungen
// und erscheinen automatisch, sobald die Quelle sie vollständig liefert.
export function mapSerieEntry(entry) {
  if (!entry || entry.unvollständig || !entry.nummer) return null;
  const nummer = Number(entry.nummer);
  const title = str(entry.titel);
  if (!Number.isFinite(nummer) || !title) return null;
  return {
    row: {
      id: String(nummer),
      type: 'episode',
      ...baseFields(entry, `Folge ${nummer}: ${title}`),
      cover_path: `covers/folge-${pad(nummer, 3)}.webp`,
    },
    sources: coverSources(entry),
  };
}

// Alle übrigen Einträge werden als "Item" beschrieben. Die endgültige ID vergibt erst planSync.
//  - special:  ein Eintrag je Special
//  - dr3i/kids: nummeriert ("DiE DR3i 12: Titel") oder ohne Nummer (z. B. Adventskalender)
export function mapItem(type, entry) {
  const raw = str(entry?.titel);
  if (!raw) return null;
  if (type === 'special') {
    const fields = baseFields(entry, raw);
    // Die Weihnachts-Specials sind Adventskalender mit genau 24 Kapiteln. Auch hier wird nur "true" gesetzt.
    if (Array.isArray(entry.kapitel) && entry.kapitel.length === 24) fields.is_advent = true;
    return { type, number: null, title: raw, fields, sources: coverSources(entry) };
  }

  if (entry.unvollständig && !parseDate(entry.veröffentlichungsdatum)) return null;
  const number = Number.isFinite(Number(entry.nummer)) && Number(entry.nummer) > 0 ? Number(entry.nummer) : null;
  const prefix = type === 'dr3i' ? 'DiE DR3i' : 'Kids';
  const title = number ? `${prefix} ${number}: ${raw}` : raw;
  const fields = baseFields(entry, title);
  // Kids-Adventskalender erkennen: "Adventskalender" im Titel oder im Datenpfad der Quelle. Nur "true" wird gesetzt,
  // ein von Hand gesetztes Kennzeichen wird nie zurückgenommen.
  if (type === 'kids' && (/adventskalender/i.test(raw) || /adventskalender/i.test(str(entry?.links?.json)))) fields.is_advent = true;
  return { type, number, title, fields, sources: coverSources(entry) };
}

// Eintrag aus extra-episodes.json: feste ID, damit Bewertungen dauerhaft zugeordnet bleiben.
export function mapExtra(entry) {
  if (entry?.typ !== 'special' && entry?.typ !== 'kids') return null;
  const item = mapItem(entry.typ, { ...entry, links: { cover: entry.cover } });
  return item && { ...item, id: str(entry.id) || null };
}

// Titel, die dreimetadaten.de inzwischen selbst führt, kommen von dort und werden hier ausgelassen.
export function withExtras(items, extras) {
  const keys = new Set(items.map((it) => titleKey(it.type, it.title)));
  const numbers = new Set(items.filter((it) => it.number).map((it) => `${it.type}|${it.number}`));
  return [...items, ...extras.filter((x) => !keys.has(titleKey(x.type, x.title)) && !numbers.has(`${x.type}|${x.number}`))];
}

// Kurzgeschichten-Sammlung: jeder Teil ist eine eigene Geschichte, alle Teile teilen sich das Cover der Sammlung.
export function mapKurzCollection(entry) {
  const group = str(entry?.titel);
  const parts = Array.isArray(entry?.teile) ? entry.teile : [];
  const items = [];
  for (const part of parts) {
    const title = str(part?.titel);
    if (!title) continue;
    const merged = {
      ...part,
      veröffentlichungsdatum: part.veröffentlichungsdatum ?? entry.veröffentlichungsdatum,
      autor: part.autor ?? entry.autor,
    };
    items.push({
      type: 'kurz',
      number: null,
      group: group || title,
      title,
      fields: baseFields(merged, title),
      sources: coverSources(entry, part),
    });
  }
  return items;
}

const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

// Canonical JSON (Schlüssel sortiert), damit die Reihenfolge der Felder keinen Unterschied macht.
export function canon(value) {
  if (Array.isArray(value)) return `[${value.map(canon).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

// Übernimmt Werte aus der Quelle, überschreibt vorhandene Angaben aber nie mit leeren Werten.
export function mergeRow(existing, incoming) {
  const merged = { ...existing };
  for (const field of COMPARED_FIELDS) {
    merged[field] = isEmpty(incoming[field]) ? existing[field] ?? null : incoming[field];
  }
  return merged;
}

function changedFields(existing, merged) {
  return COMPARED_FIELDS.filter((f) => canon(existing[f]) !== canon(merged[f]));
}

const maxNumber = (existing, re) => {
  const nums = existing.map((r) => re.exec(r.id)).filter(Boolean).map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
};

// Plan: was ist neu, was hat sich geändert, welche Cover werden gebraucht?
// Zuordnung bestehender Einträge (damit IDs und damit deine Bewertungen stabil bleiben, auch wenn die Quelle
// umsortiert wird): 1. dreimetadaten-ID, 2. Nummern-ID (D-012, KD-012), 3. Typ + Titel. Nie über die Reihenfolge.
export function planSync({ episodes, items, existing }) {
  const byId = new Map(existing.map((r) => [r.id, r]));
  const byDmd = new Map(existing.filter((r) => r.dmd_id).map((r) => [`${r.type}|${r.dmd_id}`, r]));
  const byTitle = new Map(existing.map((r) => [titleKey(r.type, r.title), r]));

  const counters = {
    special: maxNumber(existing, /^S-(\d+)$/),
    kurz: maxNumber(existing, /^K(\d+)$/),
  };

  const inserts = [];
  const updates = [];
  const coverJobs = new Map(); // Dateiname -> Job (jede Datei nur einmal)
  const claimed = new Set();

  const addCover = (id, coverPath, sources) => {
    if (!coverPath || sources.length === 0) return;
    const file = coverPath.replace(/^covers\//, '');
    if (!coverJobs.has(file)) coverJobs.set(file, { id, file, sources });
    else for (const s of sources) if (!coverJobs.get(file).sources.includes(s)) coverJobs.get(file).sources.push(s);
  };

  const handle = (row, sources, ex) => {
    if (claimed.has(row.id)) return; // dieselbe Folge zweimal in der Quelle
    claimed.add(row.id);
    if (!ex) {
      inserts.push({ ...row, is_advent: row.is_advent ?? false }); // immer gesetzt, sonst schreibt der Sammel-Upsert NULL
    } else {
      const merged = mergeRow(ex, row);
      const changes = changedFields(ex, merged);
      if (changes.length > 0) updates.push({ row: merged, changes });
    }
    addCover(row.id, ex?.cover_path || row.cover_path, sources);
  };

  for (const { row, sources } of episodes) handle(row, sources, byId.get(row.id));

  // 1. Zuordnung bestehender Zeilen
  const resolved = items.map((it) => {
    const dmd = it.fields.dmd_id;
    let ex = dmd ? byDmd.get(`${it.type}|${dmd}`) : undefined;
    if (!ex && it.number && (it.type === 'dr3i' || it.type === 'kids')) {
      const candidate = byId.get(`${it.type === 'dr3i' ? 'D' : 'KD'}-${pad(it.number, 3)}`);
      if (candidate?.type === it.type) ex = candidate;
    }
    if (!ex && it.id && byId.get(it.id)?.type === it.type) ex = byId.get(it.id);
    if (!ex) ex = byTitle.get(titleKey(it.type, it.title));
    if (ex && claimed.has(ex.id)) ex = undefined;
    return { it, ex };
  });

  // Cover je Kurzgeschichten-Sammlung: das bereits vorhandene Cover eines Teils gilt für die ganze Sammlung.
  const groupCover = new Map();
  for (const { it, ex } of resolved) {
    if (it.type === 'kurz' && ex?.cover_path && !groupCover.has(it.group)) groupCover.set(it.group, ex.cover_path);
  }

  // 2. Neue ID und Coverpfad nur für wirklich neue Einträge
  for (const { it, ex } of resolved) {
    if (ex) {
      handle({ ...it.fields, title: ex.title, id: ex.id, type: it.type, cover_path: ex.cover_path }, it.sources, ex);
      continue;
    }
    let id;
    let cover;
    if (it.id) {
      id = it.id;
      cover = `covers/extra-${slug(it.id)}.webp`;
    } else if (it.type === 'special') {
      const n = ++counters.special;
      id = `S-${pad(n, 3)}`;
      cover = `covers/special-${pad(n, 3)}.webp`;
    } else if (it.type === 'kurz') {
      const n = ++counters.kurz;
      id = `K${pad(n, 2)}`;
      cover = groupCover.get(it.group) ?? `covers/kurzgeschichten-${slug(it.group)}.webp`;
      groupCover.set(it.group, cover);
    } else {
      const p = it.type === 'dr3i' ? 'D' : 'KD';
      const stem = it.type === 'dr3i' ? 'dr3i' : 'kids';
      if (it.number) {
        id = `${p}-${pad(it.number, 3)}`;
        cover = `covers/${stem}-${pad(it.number, 3)}.webp`;
      } else {
        const tag = it.fields.dmd_id ? String(it.fields.dmd_id) : slug(it.title);
        id = `${p}-U${tag}`;
        cover = `covers/${stem}-u${tag}.webp`;
      }
    }
    handle({ ...it.fields, id, type: it.type, cover_path: cover }, it.sources, byId.get(id));
  }
  return { inserts, updates, coverJobs: [...coverJobs.values()] };
}

// ---------------------------------------------------------------------------
// Bilder
// ---------------------------------------------------------------------------
export function makeCover(buffer) {
  return sharp(buffer)
    .resize(400, 400, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .webp({ quality: 80 })
    .toBuffer();
}

export function makeGray(coverBuffer) {
  return sharp(coverBuffer).grayscale().webp({ quality: 82 }).toBuffer();
}

// ---------------------------------------------------------------------------
// Netzwerk
// ---------------------------------------------------------------------------
async function fetchWithRetry(url, asBuffer = false, tries = 3) {
  let lastError;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      return asBuffer ? Buffer.from(await response.arrayBuffer()) : await response.json();
    } catch (e) {
      lastError = e;
      if (attempt < tries) await new Promise((r) => setTimeout(r, attempt * 2000));
    }
  }
  throw new Error(`${url}: ${lastError?.message ?? lastError}`);
}

// Liste aus dem Wurzelobjekt holen (bekannte Schlüssel, sonst die erste nicht leere Liste).
export function listFrom(root, keys) {
  if (Array.isArray(root)) return root;
  for (const k of keys) if (Array.isArray(root?.[k])) return root[k];
  for (const v of Object.values(root ?? {})) if (Array.isArray(v) && v.length > 0) return v;
  return [];
}

async function loadSource(name) {
  const { files, keys } = SOURCES[name];
  let lastError;
  for (const file of files) {
    try {
      return listFrom(await fetchWithRetry(BASE + file, false, files.length > 1 ? 2 : 3), keys);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

async function listFiles(supabase, folder) {
  const names = new Set();
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000, offset });
    if (error) throw new Error(`Storage-Liste "${folder}": ${error.message}`);
    for (const item of data ?? []) names.add(item.name);
    if (!data || data.length < 1000) break;
  }
  return names;
}

async function downloadStored(supabase, path) {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(`Download ${path}: ${error?.message ?? 'leer'}`);
  return Buffer.from(await data.arrayBuffer());
}

async function upload(supabase, path, buffer) {
  const { error } = await supabase.storage.from(BUCKET).upload(path, buffer, {
    contentType: 'image/webp',
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) throw new Error(`Upload ${path}: ${error.message}`);
}

async function loadExisting(supabase) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('episodes')
      .select('id,type,title,release_year,release_date,author,duration_ms,cover_path,cast_list,dmd_id,is_advent')
      .range(from, from + 999);
    if (error) {
      const hint = /dmd_id|is_advent/.test(error.message) ? ' – Bitte zuerst migration-dmd-id.sql und migration-advent.sql im Supabase SQL Editor ausführen.' : '';
      throw new Error(`Folgen laden: ${error.message}${hint}`);
    }
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Ablauf
// ---------------------------------------------------------------------------
async function main() {
  const dryRun = process.argv.includes('--dry');
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL und SUPABASE_SECRET_KEY müssen gesetzt sein.');
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const existing = await loadExisting(supabase);
  const existingEpisodes = existing.filter((r) => r.type === 'episode').length;
  console.log(`Datenbank: ${existing.length} Einträge (${existingEpisodes} Folgen der Originalserie).`);

  const warnings = [];

  // 1) Originalserie: Pflichtquelle
  const serieList = await loadSource('serie');
  const episodes = serieList.map(mapSerieEntry).filter(Boolean);
  // Schutz: liefert die Quelle auffällig wenig, ist sie vermutlich gerade defekt. Dann nichts tun.
  const minimum = Math.max(100, Math.floor(existingEpisodes * 0.9));
  if (episodes.length < minimum) {
    throw new Error(`Quelle liefert nur ${episodes.length} Folgen (erwartet mindestens ${minimum}). Abbruch ohne Änderung.`);
  }

  // 2) Weitere Quellen: ein Ausfall überspringt nur diesen Bereich, vorhandene Daten bleiben unverändert.
  const items = [];
  const optional = async (name, build) => {
    try {
      const list = await loadSource(name);
      const built = build(list);
      if (built.length === 0) warnings.push(`${TYPE_NAMES[SOURCE_TYPE[name]]}: Quelle enthält keine verwertbaren Einträge – übersprungen.`);
      items.push(...built);
    } catch (e) {
      warnings.push(`${TYPE_NAMES[SOURCE_TYPE[name]]}: übersprungen (Quelle nicht lesbar): ${e.message}`);
    }
  };
  const dedupe = (list) => {
    const seen = new Set();
    return list.filter((it) => {
      const k = it.fields.dmd_id ? `d${it.fields.dmd_id}` : `t${norm(it.title)}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  await optional('spezial', (l) => dedupe(l.map((e) => mapItem('special', e)).filter(Boolean)));
  await optional('kurzgeschichten', (l) => dedupe(l.flatMap(mapKurzCollection)));
  await optional('dr3i', (l) => dedupe(l.map((e) => mapItem('dr3i', e)).filter(Boolean)));
  await optional('kids', (l) => dedupe(l.map((e) => mapItem('kids', e)).filter(Boolean)));
  const extraFile = JSON.parse(await readFile(new URL('./extra-episodes.json', import.meta.url), 'utf8'));
  const listedItems = withExtras(items, extraFile.extras.map(mapExtra).filter(Boolean));
  const [colorFiles, grayFiles] = await Promise.all([listFiles(supabase, 'covers'), listFiles(supabase, 'covers-gray')]);

  // 3) Neuerscheinungen suchen. Früher gefundene Titel ohne Cover gelten als unbekannt, damit das Cover nachgeholt wird.
  const complete = existing.filter((r) => !/-X-/.test(r.id) || !r.cover_path || colorFiles.has(r.cover_path.replace(/^covers\//, '')));
  const found = await discover({
    known: buildKnown([...complete, ...episodes.map((e) => e.row), ...listedItems]),
    authors: new Map(serieList.map((e) => [titleCore(str(e.titel)), str(e.autor)])),
    ignore: extraFile.ignorieren,
    today: new Date().toISOString().slice(0, 10),
    getJson: fetchWithRetry,
    slug,
  });
  warnings.push(...found.warnings);
  const allItems = [...listedItems, ...found.entries.map(mapExtra).filter(Boolean)];
  for (const w of warnings) console.warn(`WARNUNG: ${w}`);

  // 4) Plan
  const { inserts, updates, coverJobs } = planSync({ episodes, items: allItems, existing });
  const coverTodo = coverJobs.filter((j) => !colorFiles.has(j.file) || !grayFiles.has(j.file));

  const lines = [];
  for (const w of warnings) lines.push(`! ${w}`);
  lines.push(`Neue Einträge: ${inserts.length}`);
  for (const r of inserts) lines.push(`  + ${r.id}  [${TYPE_NAMES[r.type]}]  ${r.title}`);
  lines.push(`Geänderte Einträge: ${updates.length}`);
  for (const u of updates.slice(0, 80)) lines.push(`  ~ ${u.row.id}  ${u.row.title}  (${u.changes.join(', ')})`);
  if (updates.length > 80) lines.push(`  … und ${updates.length - 80} weitere`);
  lines.push(`Fehlende Cover: ${coverTodo.length}`);
  for (const j of coverTodo) lines.push(`  # ${j.file}`);
  if (found.upcoming.length > 0) lines.push('', 'Angekündigt (iTunes/Deezer):', ...found.upcoming.map((l) => `  > ${l}`));
  if (found.suggestions.length > 0) lines.push('', 'Vorschläge, nicht im Katalog (übernehmen: scripts/extra-episodes.json):', ...found.suggestions.map((l) => `  ? ${l}`));
  console.log(lines.join('\n'));

  if (dryRun) {
    console.log('\nTestlauf (--dry): es wurde nichts geschrieben.');
    await writeSummary(lines, true);
    return;
  }

  // 5) Cover (zuerst, damit neue Einträge sofort mit Bild erscheinen). Ein Fehler hier bricht nichts ab,
  //    der nächste Lauf versucht es erneut, weil fehlende Dateien im Bucket erkannt werden.
  let coverFailures = 0;
  for (const job of coverTodo) {
    try {
      let colorBuffer;
      if (!colorFiles.has(job.file)) {
        let source;
        for (const u of job.sources) {
          try {
            source = await fetchWithRetry(u, true, 2);
            break;
          } catch {
            /* nächste Bildquelle */
          }
        }
        if (!source) throw new Error('keine Bildquelle erreichbar');
        colorBuffer = await makeCover(source);
        await upload(supabase, `covers/${job.file}`, colorBuffer);
      } else {
        colorBuffer = await downloadStored(supabase, `covers/${job.file}`);
      }
      if (!grayFiles.has(job.file)) await upload(supabase, `covers-gray/${job.file}`, await makeGray(colorBuffer));
      console.log(`Cover ok: ${job.file}`);
    } catch (e) {
      coverFailures++;
      console.warn(`Cover fehlgeschlagen (${job.file}): ${e.message}`);
    }
  }

  // 6) Einträge schreiben
  const rows = [...inserts, ...updates.map((u) => u.row)];
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const { error } = await supabase.from('episodes').upsert(chunk, { onConflict: 'id' });
    if (error) throw new Error(`Folgen schreiben: ${error.message}`);
  }

  const done = `Fertig: ${inserts.length} neu, ${updates.length} aktualisiert, ${coverTodo.length - coverFailures} Cover erzeugt${coverFailures ? `, ${coverFailures} Cover fehlgeschlagen (nächster Lauf versucht es erneut)` : ''}.`;
  console.log(`\n${done}`);
  lines.push('', done);
  await writeSummary(lines, false);
}

const SOURCE_TYPE = { serie: 'episode', spezial: 'special', kurzgeschichten: 'kurz', kids: 'kids', dr3i: 'dr3i' };

// Zusammenfassung auf der Seite des GitHub-Laufs
async function writeSummary(lines, dry) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  const text = `### Folgen-Sync${dry ? ' (Testlauf)' : ''}\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n\nDaten: dreimetadaten.de (CC BY 4.0)\n`;
  await appendFile(process.env.GITHUB_STEP_SUMMARY, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`FEHLER: ${e.message}`);
    process.exit(1);
  });
}
