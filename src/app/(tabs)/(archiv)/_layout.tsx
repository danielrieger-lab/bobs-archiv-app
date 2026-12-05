import { Stack } from 'expo-router';
import { colors, headerOptions } from '@/lib/theme';

// Auch wenn eine Folge direkt aus der Statistik geöffnet wird, liegt die Liste darunter.
export const unstable_settings = { initialRouteName: 'index' };

export default function ArchivLayout() {
  return (
    <Stack screenOptions={{ ...headerOptions, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="index" options={{ title: 'Bobs Archiv' }} />
      <Stack.Screen name="episode/[id]" options={{ title: 'Bewertung' }} />
      <Stack.Screen name="import" options={{ title: 'Bewertungen importieren' }} />
    </Stack>
  );
}
