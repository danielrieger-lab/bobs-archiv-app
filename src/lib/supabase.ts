import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

// Diese beiden Werte sind öffentlich gedacht (die Zugriffsregeln in der Datenbank schützen die Daten).
// NIEMALS hier den geheimen Schlüssel (service_role / secret key) eintragen.
const SUPABASE_URL = 'https://hxlqthkpcuskcpjfwleh.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_EpdsMK3L3W2S_Xwi7RxWBw_btqbkEBQ';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Login-Token nur erneuern, solange die App im Vordergrund ist.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});
