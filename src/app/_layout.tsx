import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Themed';
import { colors, headerOptions } from '@/lib/theme';
import { Stack } from 'expo-router';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { getCurrentUserId, isNetworkError, readCachedUserId, startSync, subscribeSignOut } from '@/lib/offline';

export default function RootLayout() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  // Ohne Internet und ohne gemerkten Nutzer: Hinweisbildschirm statt Login.
  const [offline, setOffline] = useState(false);
  // Ohne Internet, aber mit gemerktem Nutzer: die App öffnet sich mit dem Zwischenspeicher.
  const [offlineAccess, setOfflineAccess] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const signedIn = !!session || offlineAccess;

  useEffect(() => {
    let active = true;

    const enterOffline = async () => {
      const cachedUser = await readCachedUserId();
      if (!active) return;
      if (cachedUser) {
        setOffline(false);
        setOfflineAccess(true);
      } else {
        setOffline(true);
      }
    };

    (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (!active) return;
        if (error && isNetworkError(`${error.name} ${error.message}`)) {
          await enterOffline();
        } else {
          setOffline(false);
          setOfflineAccess(false);
          setSession(data.session);
        }
      } catch {
        await enterOffline();
      } finally {
        if (active) setReady(true);
      }
    })();

    const { data } = supabase.auth.onAuthStateChange((event, newSession) => {
      // Den Start-Zustand liefert getSession() oben; hier nur spätere Änderungen beachten.
      if (event === 'INITIAL_SESSION') return;
      setSession(newSession);
      if (newSession) setOffline(false);
      if (event === 'SIGNED_OUT') setOfflineAccess(false);
    });

    // "Abmelden" ohne Internet: Supabase meldet dann kein Ereignis, daher ein eigener Weg.
    const unsubscribeSignOut = subscribeSignOut(() => {
      setSession(null);
      setOfflineAccess(false);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
      unsubscribeSignOut();
    };
  }, [attempt]);

  // Wartende Bewertungen automatisch hochladen, sobald Internet da ist.
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    let stop: (() => void) | null = null;
    getCurrentUserId().then((uid) => {
      if (uid && !cancelled) stop = startSync(uid);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [signedIn]);

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.text} />
      </View>
    );
  }

  if (offline && !signedIn) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>Keine Verbindung</Text>
        <Text style={styles.text}>
          Für die erste Anmeldung braucht die App Internet. Danach funktioniert sie auch offline.
        </Text>
        <Pressable
          style={styles.button}
          onPress={() => {
            setReady(false);
            setAttempt((n) => n + 1);
          }}
        >
          <Text style={styles.buttonText}>Erneut versuchen</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <Stack screenOptions={{ ...headerOptions, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" options={{ title: 'Anmelden' }} />
      </Stack.Protected>
    </Stack>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 12, backgroundColor: colors.background },
  title: { fontSize: 22, fontWeight: '700' },
  text: { fontSize: 16, textAlign: 'center', color: colors.muted },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 20, marginTop: 8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
