// Coverbild aus der Fotomediathek: quadratisch zugeschnitten, verkleinert und als JPEG in Base64.

import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { launchImageLibraryAsync } from 'expo-image-picker';

const SIZE = 480;
const MAX_LENGTH = 300000; // Grenze der Datenbank

// '' = nichts ausgewählt. Wirft einen Fehler, wenn sich das Bild nicht verarbeiten lässt.
export async function pickCover(): Promise<string> {
  const picked = await launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
  if (picked.canceled || !picked.assets[0]) return '';
  const { uri, width, height } = picked.assets[0];
  const context = ImageManipulator.manipulate(uri);
  const side = Math.min(width, height);
  if (side > 0 && width !== height) {
    context.crop({ originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side });
  }
  const image = await context.resize({ width: SIZE, height: SIZE }).renderAsync();
  for (const compress of [0.7, 0.4]) {
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
    const base64 = (saved.base64 ?? '').replace(/^data:[^,]*,/, '');
    if (base64 && base64.length <= MAX_LENGTH) return base64;
  }
  throw new Error('Dieses Bild lässt sich nicht als Cover verwenden.');
}
