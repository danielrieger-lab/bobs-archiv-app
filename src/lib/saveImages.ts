// Ansichten als Bild aufnehmen und in der Fotos-App ablegen. Im Browser gibt es das nicht (saveImages.web.ts).
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import type { ComponentRef, RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';

// Nur "Fotos hinzufügen": Die App kann damit keine vorhandenen Fotos ansehen.
export async function askToSaveImages(): Promise<boolean> {
  return (await requestPermissionsAsync(true, ['photo'])).granted;
}

// Gibt den Pfad einer vorübergehenden Bilddatei zurück.
export const captureView = (view: RefObject<ComponentRef<typeof View> | null>): Promise<string> => captureRef(view, { format: 'png', result: 'tmpfile' });

// Nacheinander, damit die Bilder in der Fotos-App in der richtigen Reihenfolge stehen. Gibt zurück, wie viele es wurden.
export async function saveImages(uris: string[]): Promise<number> {
  let saved = 0;
  try {
    for (const uri of uris) {
      await Asset.create(uri);
      saved += 1;
    }
  } catch {
    /* Die Anzahl sagt, wie weit es ging. */
  }
  uris.forEach(releaseCapture);
  return saved;
}
