import { supabase } from '@/lib/supabase';

// Die Cover liegen im öffentlichen Storage-Bucket "media" unter dem Pfad aus der Spalte
// episodes.cover_path (z. B. "covers/folge-001.webp"). Die Graustufen-Fassung liegt unter
// "covers-gray/folge-001.webp" (siehe upload-covers-gray.mjs).
export function coverUrl(path: string | null | undefined, gray = false): string {
  if (!path) return '';
  const objectPath = gray ? path.replace(/^covers\//, 'covers-gray/') : path;
  return supabase.storage.from('media').getPublicUrl(objectPath).data.publicUrl;
}
