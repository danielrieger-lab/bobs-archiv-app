import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { Text } from '@/components/Themed';
import {
  fetchEpisodes,
  fetchMyRatings,
  flushOutbox,
  getCurrentUserId,
  isNetworkError,
  notifyDataChanged,
  readEpisodesCache,
  type Row,
} from '@/lib/offline';
import { parseBackup, planImport, toPayload, type ImportMode, type ParsedBackup } from '@/lib/pwaImport';
import { supabase } from '@/lib/supabase';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';

const MAX_BYTES = 20 * 1024 * 1024;
const BATCH = 50;

type Phase = 'idle' | 'reading' | 'ready' | 'importing' | 'done';

// Datei lesen: erst mit der Datei-Schnittstelle von Expo, notfalls über fetch.
async function readTextFile(uri: string): Promise<string> {
  try {
    return new File(uri).textSync();
  } catch {
    const response = await fetch(uri);
    return response.text();
  }
}

function errorText(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  if (message === 'invalid-backup') {
    return 'Das ist keine gültige Backup-Datei aus der PWA. Wähle die .json-Datei, die du in der PWA mit „Backup exportieren“ gespeichert hast.';
  }
  if (message === 'offline' || isNetworkError(message)) {
    return 'Zum Importieren brauchst du eine Internetverbindung.';
  }
  return `Import nicht möglich: ${message}`;
}

export default function ImportScreen() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('idle');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
  const [existing, setExisting] = useState<Record<string, Row>>({});
  const [userId, setUserId] = useState('');
  const [mode, setMode] = useState<ImportMode>('keep');
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [progress, setProgress] = useState(0);

  const plan = useMemo(
    () => (parsed ? planImport(parsed.rows, existing, mode) : null),
    [parsed, existing, mode],
  );
  const total = plan ? plan.toAdd.length + plan.toUpdate.length : 0;

  const pickFile = async () => {
    setError('');
    setResult('');
    let picked: DocumentPicker.DocumentPickerResult;
    try {
      picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
    } catch {
      setError('Die Dateiauswahl konnte nicht geöffnet werden.');
      return;
    }
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    if (typeof asset.size === 'number' && asset.size > MAX_BYTES) {
      setError('Die Datei ist zu groß für ein Backup (über 20 MB).');
      return;
    }

    setPhase('reading');
    setFileName(asset.name);
    try {
      const uid = await getCurrentUserId();
      if (!uid) throw new Error('offline');
      const text = await readTextFile(asset.uri);

      // Folgenkatalog: nur Einträge mit passender Folgen-ID werden übernommen.
      let catalog = await readEpisodesCache();
      if (!catalog) catalog = (await fetchEpisodes()).data;
      if (!catalog) throw new Error('offline');
      const result = parseBackup(text, new Set(catalog.map((e) => e.id as string)));

      // Vorhandene Bewertungen frisch vom Server holen (wartende Änderungen vorher senden),
      // damit nichts versehentlich überschrieben wird.
      await flushOutbox(uid);
      const mine = await fetchMyRatings(uid);
      if (!mine.data) throw new Error(isNetworkError(mine.error) ? 'offline' : mine.error);

      setUserId(uid);
      setParsed(result);
      setExisting(mine.data);
      setMode('keep');
      setPhase('ready');
    } catch (e) {
      setParsed(null);
      setError(errorText(e));
      setPhase('idle');
    }
  };

  const runImport = async () => {
    if (!plan || !userId) return;
    setPhase('importing');
    setError('');
    setProgress(0);

    // Neue und vorhandene Bewertungen getrennt hochladen: Beim gemeinsamen Hochladen würden fehlende Felder
    // der vorhandenen Zeilen (z. B. der Vergabe-Zeitpunkt) auf leer gesetzt.
    const groups = [
      plan.toAdd.map((row) => toPayload(userId, row, true)),
      plan.toUpdate.map((row) => toPayload(userId, row, false)),
    ];

    let done = 0;
    for (const payloads of groups) {
      for (let i = 0; i < payloads.length; i += BATCH) {
        const chunk = payloads.slice(i, i + BATCH);
        let message = '';
        try {
          const res = await supabase.from('ratings').upsert(chunk, { onConflict: 'user_id,episode_id' });
          message = res.error ? res.error.message : '';
        } catch (e) {
          message = String(e);
        }
        if (message) {
          // Was bis hierher angekommen ist, bleibt gespeichert; die Anzeige wird aktualisiert.
          await fetchMyRatings(userId);
          notifyDataChanged();
          setError(
            `${errorText(message)} ${done} von ${total} Bewertungen sind schon gespeichert. Du kannst den Import danach erneut starten, bereits importierte Bewertungen bleiben unverändert.`,
          );
          setPhase('ready');
          return;
        }
        done += chunk.length;
        setProgress(done);
      }
    }

    const fresh = await fetchMyRatings(userId);
    if (fresh.data) setExisting(fresh.data);
    notifyDataChanged();

    const parts = [`${plan.toAdd.length} neue Bewertungen importiert`];
    if (plan.toUpdate.length > 0) parts.push(`${plan.toUpdate.length} aktualisiert`);
    setResult(`${parts.join(', ')}.`);
    setPhase('done');
  };

  const confirmImport = () => {
    if (!plan || total === 0) return;
    if (mode === 'overwrite' && plan.toUpdate.length > 0) {
      Alert.alert(
        'Vorhandene Bewertungen überschreiben?',
        `${plan.toUpdate.length} vorhandene Bewertungen werden durch die Werte aus dem Backup ersetzt.`,
        [
          { text: 'Abbrechen', style: 'cancel' },
          { text: 'Überschreiben', style: 'destructive', onPress: () => void runImport() },
        ],
      );
    } else {
      void runImport();
    }
  };

  const busy = phase === 'reading' || phase === 'importing';

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.h2}>Bewertungen aus der PWA übernehmen</Text>
        <Text style={styles.text}>1. Öffne die PWA und tippe unter „Daten-Backup“ auf „Backup exportieren“.</Text>
        <Text style={styles.text}>2. Lege sie in der Dateien-App ab (zum Beispiel in iCloud Drive).</Text>
        <Text style={styles.text}>3. Wähle sie hier aus. Vor dem Import siehst du eine Vorschau.</Text>
        <Pressable style={[styles.primaryButton, busy && styles.disabled]} onPress={pickFile} disabled={busy}>
          {phase === 'reading' ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.primaryText}>{parsed ? 'Andere Datei wählen' : 'Backup-Datei auswählen'}</Text>
          )}
        </Pressable>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {parsed && plan ? (
        <>
          <View style={styles.card}>
            <Text style={styles.h3} numberOfLines={1}>
              {fileName}
            </Text>
            <Stat label="Einträge in der Datei" value={parsed.entries} />
            <Stat label="Mit eigenen Bewertungen" value={parsed.rows.length} />
            {parsed.withoutData > 0 ? <Stat label="Ohne Bewertung (übersprungen)" value={parsed.withoutData} muted /> : null}
            {parsed.duplicatesMerged > 0 ? (
              <Stat label="Doppelte Einträge zusammengeführt" value={parsed.duplicatesMerged} muted />
            ) : null}
            {parsed.unknownIds.length > 0 ? (
              <>
                <Stat label="Nicht im Katalog (übersprungen)" value={parsed.unknownIds.length} muted />
                <Text style={styles.muted}>
                  IDs: {parsed.unknownIds.slice(0, 5).join(', ')}
                  {parsed.unknownIds.length > 5 ? ' …' : ''}
                </Text>
              </>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.h3}>Was soll mit vorhandenen Bewertungen passieren?</Text>
            <ModeOption
              selected={mode === 'keep'}
              title="Vorhandene behalten"
              hint="Es werden nur Folgen hinzugefügt, für die du noch keine Bewertung hast."
              onPress={() => setMode('keep')}
            />
            <ModeOption
              selected={mode === 'overwrite'}
              title="Vorhandene überschreiben"
              hint="Abweichende Bewertungen werden durch die Werte aus dem Backup ersetzt."
              onPress={() => setMode('overwrite')}
            />
          </View>

          <View style={styles.card}>
            <Text style={styles.h3}>Vorschau</Text>
            <Stat label="Wird hinzugefügt" value={plan.toAdd.length} />
            {mode === 'overwrite' ? <Stat label="Wird aktualisiert" value={plan.toUpdate.length} /> : null}
            {mode === 'keep' ? <Stat label="Bleibt unverändert (schon vorhanden)" value={plan.skippedExisting} muted /> : null}
            <Stat label="Identisch, nichts zu tun" value={plan.unchanged} muted />
          </View>

          {phase === 'done' ? (
            <>
              <Text style={styles.success}>{result}</Text>
              <Pressable style={styles.primaryButton} onPress={() => router.back()}>
                <Text style={styles.primaryText}>Fertig</Text>
              </Pressable>
            </>
          ) : (
            <Pressable
              style={[styles.primaryButton, (busy || total === 0) && styles.disabled]}
              onPress={confirmImport}
              disabled={busy || total === 0}
            >
              {phase === 'importing' ? (
                <View style={styles.progressRow}>
                  <ActivityIndicator color="#fff" />
                  <Text style={styles.primaryText}>
                    {progress} / {total}
                  </Text>
                </View>
              ) : (
                <Text style={styles.primaryText}>
                  {total === 0 ? 'Nichts zu importieren' : `${total} Bewertungen importieren`}
                </Text>
              )}
            </Pressable>
          )}
        </>
      ) : null}
    </ScrollView>
  );
}

function Stat({ label, value, muted }: { label: string; value: number; muted?: boolean }) {
  return (
    <View style={styles.statRow}>
      <Text style={[styles.statLabel, muted && styles.mutedText]}>{label}</Text>
      <Text style={[styles.statValue, muted && styles.mutedText]}>{value}</Text>
    </View>
  );
}

function ModeOption({
  selected,
  title,
  hint,
  onPress,
}: {
  selected: boolean;
  title: string;
  hint: string;
  onPress: () => void;
}) {
  return (
    <Pressable style={[styles.option, selected && styles.optionSelected]} onPress={onPress} accessibilityRole="radio">
      <View style={[styles.radio, selected && styles.radioSelected]}>{selected ? <View style={styles.radioDot} /> : null}</View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.muted}>{hint}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 12, paddingBottom: FLOATING_BAR_CLEARANCE + 16 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, gap: 8, backgroundColor: colors.surface },
  h2: { fontSize: 20, fontWeight: '700' },
  h3: { fontSize: 16, fontWeight: '700' },
  text: { fontSize: 15, color: colors.textSoft },
  muted: { color: colors.muted, fontSize: 14 },
  mutedText: { color: colors.muted },
  error: { backgroundColor: colors.dangerBg, color: colors.danger, padding: 10, borderRadius: 8, fontSize: 14, overflow: 'hidden' },
  success: { backgroundColor: colors.successBg, color: colors.successText, padding: 10, borderRadius: 8, fontSize: 15, fontWeight: '700', overflow: 'hidden' },
  primaryButton: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  statLabel: { flex: 1, fontSize: 15 },
  statValue: { fontSize: 15, fontWeight: '700' },
  option: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12 },
  optionSelected: { borderColor: colors.accent, backgroundColor: colors.infoBg },
  optionTitle: { fontSize: 16, fontWeight: '600' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  radioSelected: { borderColor: colors.accent },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
});
