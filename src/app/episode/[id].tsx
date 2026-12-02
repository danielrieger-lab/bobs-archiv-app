import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';

// Skala 0-5 (0 = noch nicht bewertet). Die Skalen für Nostalgie und Gruselfaktor
// aus der PWA sind noch nicht geklärt, hier vorerst ebenfalls 0-5.
const SCORES = [
  { key: 'atmosphere', label: 'Atmosphäre' },
  { key: 'story', label: 'Story' },
  { key: 'character_dynamics', label: 'Charakterdynamik' },
  { key: 'replay_value', label: 'Wiederhörenswert' },
  { key: 'nostalgia', label: 'Nostalgie' },
  { key: 'scariness', label: 'Gruselfaktor' },
] as const;

type ScoreKey = (typeof SCORES)[number]['key'];
type Scores = Record<ScoreKey, number>;

const EMPTY_SCORES: Scores = {
  atmosphere: 0,
  story: 0,
  character_dynamics: 0,
  replay_value: 0,
  nostalgia: 0,
  scariness: 0,
};

export default function EpisodeDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  const [title, setTitle] = useState('');
  const [scores, setScores] = useState<Scores>(EMPTY_SCORES);
  const [favorite, setFavorite] = useState('');
  const [description, setDescription] = useState('');
  const [isClassic, setIsClassic] = useState(false);
  const [userId, setUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user.id;
      if (!uid || !id) return;
      setUserId(uid);

      const [ep, rating] = await Promise.all([
        supabase.from('episodes').select('title').eq('id', id).maybeSingle(),
        supabase.from('ratings').select('*').eq('user_id', uid).eq('episode_id', id).maybeSingle(),
      ]);

      if (ep.data) setTitle(ep.data.title);
      if (rating.data) {
        const r = rating.data;
        setScores({
          atmosphere: Number(r.atmosphere),
          story: Number(r.story),
          character_dynamics: Number(r.character_dynamics),
          replay_value: Number(r.replay_value),
          nostalgia: Number(r.nostalgia),
          scariness: Number(r.scariness),
        });
        setFavorite(r.favorite_character ?? '');
        setDescription(r.description ?? '');
        setIsClassic(r.is_classic === true);
      }
      setLoading(false);
    })();
  }, [id]);

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.from('ratings').upsert(
      {
        user_id: userId,
        episode_id: id,
        ...scores,
        favorite_character: favorite.trim(),
        description: description.trim(),
        is_classic: isClassic,
      },
      { onConflict: 'user_id,episode_id' },
    );
    setSaving(false);
    if (error) {
      Alert.alert('Speichern fehlgeschlagen', error.message);
    } else {
      router.back();
    }
  };

  if (loading) {
    return <ActivityIndicator style={{ marginTop: 40 }} size="large" />;
  }

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Bewertung' }} />
      <Text style={styles.title}>{title}</Text>

      {SCORES.map(({ key, label }) => (
        <View key={key} style={styles.scoreBlock}>
          <Text style={styles.label}>{label}</Text>
          <View style={styles.scoreRow}>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                style={[styles.dot, scores[key] === n && styles.dotActive]}
                onPress={() => setScores((s) => ({ ...s, [key]: n }))}
              >
                <Text style={[styles.dotText, scores[key] === n && styles.dotTextActive]}>{n}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      <Text style={styles.label}>Lieblingscharakter</Text>
      <TextInput style={styles.input} value={favorite} onChangeText={setFavorite} />

      <Text style={styles.label}>Beschreibung / Notizen</Text>
      <TextInput
        style={[styles.input, { minHeight: 100, textAlignVertical: 'top' }]}
        value={description}
        onChangeText={setDescription}
        multiline
      />

      <View style={styles.switchRow}>
        <Text style={styles.label}>Klassiker</Text>
        <Switch value={isClassic} onValueChange={setIsClassic} />
      </View>

      <Pressable style={styles.button} onPress={save} disabled={saving}>
        {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Speichern</Text>}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 8, paddingBottom: 48 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
  label: { fontSize: 15, fontWeight: '600', marginTop: 8 },
  scoreBlock: { gap: 6 },
  scoreRow: { flexDirection: 'row', gap: 8 },
  dot: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, borderColor: '#999', alignItems: 'center', justifyContent: 'center' },
  dotActive: { backgroundColor: '#1f4e8c', borderColor: '#1f4e8c' },
  dotText: { fontSize: 16, color: '#333' },
  dotTextActive: { color: '#fff', fontWeight: '700' },
  input: { borderWidth: 1, borderColor: '#bbb', borderRadius: 8, padding: 10, fontSize: 16 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 },
  button: { backgroundColor: '#1f4e8c', borderRadius: 8, padding: 14, alignItems: 'center', marginTop: 16 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
