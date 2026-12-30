// Nimmt alle Blätter der Fallakte nacheinander auf und speichert sie als Bilder. Die Blätter werden dafür in fester
// Größe gezeichnet (360 × 640 Punkte, auf dem iPhone meist 1080 × 1920 Pixel) und liegen dabei unsichtbar hinter der Anzeige.
import { createContext, useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { FLAP, FolderBack, FolderFront, Sheet } from '@/components/CaseFile';
import { Text } from '@/components/Themed';
import { captureView, saveImages } from '@/lib/saveImages';
import { colors } from '@/lib/theme';

export const EXPORT_WIDTH = 360;
export const EXPORT_HEIGHT = 640;
const MAX_WAIT = 6000; // länger wird auf ein Titelbild nicht gewartet
const SETTLE = 250; // Zeit zum Zeichnen, nachdem alles geladen ist

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Zählt die Titelbilder eines Blatts, die noch laden.
export class ImageGate {
  private pending = 0;
  add() {
    this.pending += 1;
  }
  done() {
    this.pending -= 1;
  }
  async ready() {
    for (let waited = 0; this.pending > 0 && waited < MAX_WAIT; waited += 50) await pause(50);
    await pause(SETTLE);
  }
}
// Nur beim Export gesetzt: Bilder melden sich hier an und ab.
export const ImageGateContext = createContext<ImageGate | null>(null);

export type ExportSheet = { key: string; content: ReactNode };
type PageProps = { sheet: ExportSheet; number: number; total: number; label: string; onCaptured: (uri: string) => void; onFailed: () => void };

function ExportPage({ sheet, number, total, label, onCaptured, onFailed }: PageProps) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [gate] = useState(() => new ImageGate());
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await gate.ready();
        if (!active) return;
        const uri = await captureView(ref);
        if (active) onCaptured(uri);
      } catch {
        if (active) onFailed();
      }
    })();
    return () => {
      active = false;
    };
  }, [gate, onCaptured, onFailed]);
  return (
    <View ref={ref} collapsable={false} style={styles.page}>
      <FolderBack height={FLAP + 34} />
      <View style={styles.stack}>
        <Sheet number={number} out enter={false} current travel={0}>
          <ImageGateContext.Provider value={gate}>{sheet.content}</ImageGateContext.Provider>
        </Sheet>
      </View>
      <FolderFront width={EXPORT_WIDTH} bottom={0} label={label} detail={`Blatt ${number + 1} von ${total}`} />
    </View>
  );
}

// onDone(saved, total): wie viele Bilder in der Fotos-App liegen. onDone muss über Zeichnungen hinweg gleich bleiben (useCallback).
type Props = { sheets: ExportSheet[]; label: string; onDone: (saved: number, total: number) => void; onCancel: () => void };

export function SheetExport({ sheets, label, onDone, onCancel }: Props) {
  const total = sheets.length;
  const [uris, setUris] = useState<string[]>([]);
  const captured = useCallback((uri: string) => setUris((list) => [...list, uri]), []);
  const failed = useCallback(() => onDone(0, total), [onDone, total]);
  const current = sheets[uris.length];

  // Erst speichern, wenn alle aufgenommen sind: sonst läge bei einem Fehler nur ein Teil in den Fotos.
  useEffect(() => {
    if (uris.length === total) saveImages(uris).then((saved) => onDone(saved, total));
  }, [uris, total, onDone]);

  return (
    <View style={StyleSheet.absoluteFill}>
      {current ? (
        <ExportPage key={current.key} sheet={current} number={uris.length} total={total} label={label} onCaptured={captured} onFailed={failed} />
      ) : null}
      <View style={styles.cover}>
        <ActivityIndicator size="large" color={colors.text} />
        <Text style={styles.text}>{current ? `Blatt ${uris.length + 1} von ${total} wird aufgenommen …` : 'Bilder werden gespeichert …'}</Text>
        {current ? (
          <Pressable onPress={onCancel} hitSlop={10} accessibilityRole="button">
            <Text style={styles.cancel}>Abbrechen</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { position: 'absolute', top: 0, left: 0, width: EXPORT_WIDTH, height: EXPORT_HEIGHT, backgroundColor: '#000000', overflow: 'hidden' },
  stack: { position: 'absolute', top: 14, bottom: 0, left: 12, right: 12 },
  cover: { ...StyleSheet.absoluteFill, elevation: 30, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24 },
  text: { fontSize: 17, textAlign: 'center' },
  cancel: { color: colors.accentText, fontSize: 16, fontWeight: '600' },
});
