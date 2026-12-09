import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '@/components/Themed';
import { AvatarPhoto } from '@/components/ProfileCard';
import { AVATARS } from '@/lib/portraits';
import { RANKS, type Profile } from '@/lib/profile';
import { colors } from '@/lib/theme';

type Props = {
  profile: Profile;
  onClose: () => void;
  onSave: (changes: { cardName: string; rank: string; avatar: string }) => Promise<string>; // gibt eine Fehlermeldung zurück ('' = ok)
};

// Visitenkarte bearbeiten: Name auf der Karte, Rang und Profilbild.
// Der Dialog wird bei jedem Öffnen neu eingehängt und startet daher mit den aktuellen Werten.
export function ProfileEditModal({ profile, onClose, onSave }: Props) {
  const [cardName, setCardName] = useState(profile.cardName);
  const [rank, setRank] = useState(profile.rank);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setSaving(true);
    setError('');
    const message = await onSave({ cardName: cardName.trim(), rank, avatar });
    setSaving(false);
    if (message) setError(message);
    else onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Visitenkarte bearbeiten</Text>

            <Text style={styles.label}>Name</Text>
            <TextInput
              style={styles.input}
              value={cardName}
              onChangeText={setCardName}
              placeholder={profile.displayName}
              maxLength={40}
              autoCapitalize="words"
            />
            <Text style={styles.hint}>Leer lassen, um deinen Nutzernamen @{profile.displayName} zu verwenden.</Text>

            <Text style={styles.label}>Rang</Text>
            <View style={styles.chips}>
              {RANKS.map((r) => (
                <Pressable
                  key={r}
                  style={[styles.chip, rank === r && styles.chipActive]}
                  onPress={() => setRank(r)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: rank === r }}
                >
                  <Text style={[styles.chipText, rank === r && styles.chipTextActive]}>{r}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.label}>Profilbild</Text>
            <View style={styles.avatarGrid}>
              {AVATARS.map((a) => (
                <Pressable
                  key={a.key}
                  onPress={() => setAvatar(a.key)}
                  style={[styles.avatar, avatar === a.key && styles.avatarActive]}
                  accessibilityRole="button"
                  accessibilityLabel={a.label}
                  accessibilityState={{ selected: avatar === a.key }}
                >
                  <AvatarPhoto avatar={a.key} width={64} />
                </Pressable>
              ))}
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable style={styles.button} onPress={save} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Speichern</Text>}
            </Pressable>
            <Pressable onPress={onClose} disabled={saving}>
              <Text style={styles.cancel}>Abbrechen</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 16 },
  sheet: { maxHeight: '90%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  content: { padding: 18, gap: 8 },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  label: { fontSize: 14, fontWeight: '600', color: colors.textSoft, marginTop: 8 },
  hint: { fontSize: 12, color: colors.muted },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, borderRadius: 10, padding: 10, fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingVertical: 6, paddingHorizontal: 12 },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  chipText: { fontSize: 14, color: colors.muted },
  chipTextActive: { color: colors.text, fontWeight: '700' },
  avatarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  avatar: { borderWidth: 2, borderColor: 'transparent', borderRadius: 6, overflow: 'hidden' },
  avatarActive: { borderColor: colors.accent },
  error: { color: colors.danger, fontSize: 14 },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 8 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  cancel: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 8 },
});
