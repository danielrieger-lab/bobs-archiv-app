// Synchronisiert neue Folgen automatisch aus den öffentlichen Daten von dreimetadaten.de nach Supabase:
//  - legt neue Folgen und Specials in der Tabelle "episodes" an (mit Sprecherliste),
//  - aktualisiert geänderte Angaben (zum Beispiel nachgetragene Sprecher),
//  - erzeugt für neue Folgen das Cover (farbig) und die Graustufen-Fassung und lädt beides in den Bucket "media".
//
// Bewertungen bleiben unberührt (eigene Tabelle). Es wird nie etwas gelöscht.
// Aufruf:  node scripts/sync-episodes.mjs --dry     (nur anzeigen, was passieren würde)
//          node scripts/sync-episodes.mjs           (wirklich schreiben)
// Benötigt die Umgebungsvariablen SUPABASE_URL und SUPABASE_SECRET_KEY.

import { pathToFileURL } from 'node:url';
import { appendFile } from 'node:fs/promises';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';

const BUCKET = 'media';
const SOURCES = {
  serie: 'https://dreimetadaten.de/data/Serie.json',
  spezial: 'https://dreimetadaten.de/data/Spezial.json',
};
const COMPARED_FIELDS = ['title', 'release_year', 'release_date', 'author', 'duration_ms', 'cast_list'];

// ---------------------------------------------------------------------------
// Reine Hilfsfunktionen (ohne Netzwerk, einzeln testbar)
// ---------------------------------------------------------------------------
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const pad3 = (n) => String(n).padStart(3, '0');
const norm = (s) => str(s).toLowerCase().replace(/\s+/g, ' ');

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

function baseFields(entry, title) {
  const releaseDate = parseDate(entry.veröffentlichungsdatum);
  const duration = Number(entry.gesamtdauer);
  return {
    title,
    release_year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
    release_date: releaseDate,
    author: str(entry.autor) || null,
    duration_ms: Number.isFinite(duration) && duration > 0 ? duration : null,
    cast_list: mapCast(entry.sprechrollen),
  };
}

const coverSources = (entry) =>
  [entry?.links?.cover, entry?.links?.artwork].filter((u) => typeof u === 'string' && u !== '');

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
      cover_path: `covers/folge-${pad3(nummer)}.webp`,
    },
    sources: coverSources(entry),
  };
}

// Special: hat in der Quelle keine Nummer. Die ID ("S-001" ...) wird erst im Plan vergeben.
export function mapSpecialEntry(entry) {
  const title = str(entry?.titel);
  if (!title) return null;
  return { title, fields: baseFields(entry, title), sources: coverSources(entry) };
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
    merged[field] = isEmpty(incoming[field]) ? existing[field] : incoming[field];
  }
  return merged;
}

function changedFields(existing, merged) {
  return COMPARED_FIELDS.filter((f) => canon(existing[f]) !== canon(merged[f]));
}

// Plan: was ist neu, was hat sich geändert, welche Cover werden gebraucht?
export function planSync({ episodes, specials, existing }) {
  const byId = new Map(existing.map((r) => [r.id, r]));
  const specialByTitle = new Map(existing.filter((r) => r.type === 'special').map((r) => [norm(r.title), r]));
  const usedSpecialNumbers = existing
    .map((r) => /^S-(\d+)$/.exec(r.id))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  let nextSpecial = (usedSpecialNumbers.length ? Math.max(...usedSpecialNumbers) : 0) + 1;

  const inserts = [];
  const updates = [];
  const coverJobs = [];

  const handle = (incomingRow, sources) => {
    const ex = byId.get(incomingRow.id);
    if (!ex) {
      inserts.push(incomingRow);
    } else {
      const merged = mergeRow(ex, incomingRow);
      const changes = changedFields(ex, merged);
      if (changes.length > 0) updates.push({ row: merged, changes });
    }
    const coverPath = ex?.cover_path || incomingRow.cover_path;
    if (coverPath && sources.length > 0) coverJobs.push({ id: incomingRow.id, file: coverPath.replace(/^covers\//, ''), sources });
  };

  for (const { row, sources } of episodes) handle(row, sources);

  // Specials werden über den TITEL zugeordnet, nicht über die Reihenfolge in der Quelle. So bleibt eine
  // vorhandene ID (und damit deine Bewertung) bestehen, auch wenn die Quelle neu sortiert wird.
  for (const { title, fields, sources } of specials) {
    const ex = specialByTitle.get(norm(title));
    if (ex) {
      handle({ ...fields, id: ex.id, type: 'special', cover_path: ex.cover_path }, sources);
    } else {
      const number = nextSpecial++;
      handle({ ...fields, id: `S-${pad3(number)}`, type: 'special', cover_path: `covers/special-${pad3(number)}.webp` }, sources);
    }
  }
  return { inserts, updates, coverJobs };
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
      .select('id,type,title,release_year,release_date,author,duration_ms,cover_path,cast_list')
      .range(from, from + 999);
    if (error) throw new Error(`Folgen laden: ${error.message}`);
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

  // 1) Quelle lesen
  const serieRoot = await fetchWithRetry(SOURCES.serie);
  const episodes = (Array.isArray(serieRoot?.serie) ? serieRoot.serie : []).map(mapSerieEntry).filter(Boolean);

  // Schutz: liefert die Quelle auffällig wenig, ist sie vermutlich gerade defekt. Dann nichts tun.
  const minimum = Math.max(100, Math.floor(existingEpisodes * 0.9));
  if (episodes.length < minimum) {
    throw new Error(`Quelle liefert nur ${episodes.length} Folgen (erwartet mindestens ${minimum}). Abbruch ohne Änderung.`);
  }

  let specials = [];
  try {
    const specialRoot = await fetchWithRetry(SOURCES.spezial);
    const list = Array.isArray(specialRoot?.spezial) ? specialRoot.spezial : Array.isArray(specialRoot?.serie) ? specialRoot.serie : [];
    const seen = new Set();
    for (const entry of list) {
      const mapped = mapSpecialEntry(entry);
      if (!mapped || seen.has(norm(mapped.title))) continue;
      seen.add(norm(mapped.title));
      specials.push(mapped);
    }
  } catch (e) {
    console.warn(`Specials übersprungen (Quelle nicht lesbar): ${e.message}`);
  }

  // 2) Plan
  const { inserts, updates, coverJobs } = planSync({ episodes, specials, existing });
  const [colorFiles, grayFiles] = await Promise.all([listFiles(supabase, 'covers'), listFiles(supabase, 'covers-gray')]);
  const coverTodo = coverJobs.filter((j) => !colorFiles.has(j.file) || !grayFiles.has(j.file));

  const lines = [];
  lines.push(`Neue Einträge: ${inserts.length}`);
  for (const r of inserts) lines.push(`  + ${r.id}  ${r.title}`);
  lines.push(`Geänderte Einträge: ${updates.length}`);
  for (const u of updates) lines.push(`  ~ ${u.row.id}  ${u.row.title}  (${u.changes.join(', ')})`);
  lines.push(`Fehlende Cover: ${coverTodo.length}`);
  for (const j of coverTodo) lines.push(`  # ${j.file}`);
  console.log(lines.join('\n'));

  if (dryRun) {
    console.log('\nTestlauf (--dry): es wurde nichts geschrieben.');
    await writeSummary(lines, true);
    return;
  }

  // 3) Cover (zuerst, damit neue Folgen sofort mit Bild erscheinen). Ein Fehler hier bricht nichts ab,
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

  // 4) Einträge schreiben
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

// Zusammenfassung auf der Seite des GitHub-Laufs
async function writeSummary(lines, dry) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  const text = `### Folgen-Sync${dry ? ' (Testlauf)' : ''}\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`;
  await appendFile(process.env.GITHUB_STEP_SUMMARY, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`FEHLER: ${e.message}`);
    process.exit(1);
  });
}
