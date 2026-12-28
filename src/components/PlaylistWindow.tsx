import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { NewPhoneMessage } from '@/components/NewPhoneMessage';
import { PlaylistFill } from '@/components/PlaylistFill';
import { PlaylistForm } from '@/components/PlaylistForm';
import { PlaylistCover, PlaylistEpisodes } from '@/components/PlaylistParts';
import { Text } from '@/components/Themed';
import type { Friend } from '@/lib/friends';
import { deletePlaylist, episodeCountText, fetchPlaylists, followPlaylist, setPlaylistEpisode, type Playlist, type PlaylistEpisode } from '@/lib/playlists';
import { colors } from '@/lib/theme';

const COLUMNS = 3;
const GAP = 10;
const SIDE = 12;
const PADDING = 16;
const MAX_WIDTH = 560;

// Fenster "Playlists": Übersicht im Raster, neue Playlist anlegen, eine Playlist ansehen, befüllen, ändern, verschicken und löschen.
// Playlists von Freunden lassen sich nur ansehen und aus der Übersicht nehmen.
export function PlaylistWindow({ friends, onClose }: { friends: Friend[]; onClose: () => void }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [filling, setFilling] = useState(false);
  const [openId, setOpenId] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchPlaylists();
    if (res.data) setPlaylists(res.data);
    setError(res.error);
  }, []);

  useEffect(() => {
    let active = true;
    fetchPlaylists().then((res) => {
      if (!active) return;
      if (res.data) setPlaylists(res.data);
      setError(res.error);
    });
    return () => {
      active = false;
    };
  }, []);

  const open = playlists?.find((p) => p.id === openId) ?? null;
  // 2 = Rahmen links und rechts
  const tile = Math.floor((Math.min(width - 2 * SIDE, MAX_WIDTH) - 2 - 2 * PADDING - (COLUMNS - 1) * GAP) / COLUMNS);

  const toList = () => {
    setOpenId('');
    setSentTo('');
    setError('');
  };
  const doneFilling = () => {
    setFilling(false);
    void load();
  };
  const back = () => {
    if (creating) setCreating(false);
    else if (editing) setEditing(false);
    else if (filling) doneFilling();
    else if (open) toList();
    else onClose();
  };

  const removeEpisode = async (playlist: Playlist, episode: PlaylistEpisode) => {
    setBusy(true);
    const res = await setPlaylistEpisode(playlist.id, episode.id, false);
    await load();
    setBusy(false);
    if (res.error) setError(res.error);
  };

  const unfollow = async (playlist: Playlist) => {
    setBusy(true);
    const res = await followPlaylist(playlist.id, false);
    await load();
    setBusy(false);
    if (res.error) setError(res.error);
    else toList();
  };

  const confirmDelete = (playlist: Playlist) => {
    Alert.alert('Playlist löschen?', `„${playlist.title}“ wird endgültig gelöscht, auch bei Freunden, denen du sie geschickt hast. Die Folgen selbst bleiben im Archiv.`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Löschen',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          const message = await deletePlaylist(playlist.id);
          await load();
          setBusy(false);
          if (message) setError(message);
          else toList();
        },
      },
    ]);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={back}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, open && filling && styles.sheetFull]}>
          {open && filling ? (
            <PlaylistFill playlist={open} onDone={doneFilling} />
          ) : (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {creating ? (
              <>
                <Text style={styles.title}>Neue Playlist</Text>
                <PlaylistForm
                  onSaved={async (id) => {
                    // Gleich weiter zum Befüllen der neuen Playlist.
                    await load();
                    setOpenId(id);
                    setFilling(true);
                    setCreating(false);
                  }}
                  onCancel={() => setCreating(false)}
                />
              </>
            ) : open && editing ? (
              <>
                <Text style={styles.title}>Playlist bearbeiten</Text>
                <PlaylistForm
                  playlist={open}
                  onSaved={() => {
                    setEditing(false);
                    void load();
                  }}
                  onCancel={() => setEditing(false)}
                />
              </>
            ) : open ? (
              <>
                <View style={styles.head}>
                  <PlaylistCover playlist={open} size={110} />
                  <View style={styles.headText}>
                    <Text style={styles.headTitle}>{open.title}</Text>
                    <Text style={styles.muted}>{episodeCountText(open.episodes.length)}</Text>
                    {open.mine ? (
                      <Pressable
                        onPress={() => {
                          setSentTo('');
                          setEditing(true);
                        }}
                        hitSlop={8}
                        accessibilityRole="button"
                      >
                        <Text style={styles.link}>Bearbeiten</Text>
                      </Pressable>
                    ) : (
                      <Text style={styles.muted}>Von {open.owner}</Text>
                    )}
                  </View>
                </View>
                {sentTo ? <Text style={styles.success}>Deine Playlist an {sentTo} ist raus.</Text> : null}
                {error ? <Text style={styles.error}>{error}</Text> : null}
                {open.mine ? (
                  <Pressable
                    style={styles.button}
                    onPress={() => {
                      setSentTo('');
                      setError('');
                      setFilling(true);
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.buttonText}>Folgen hinzufügen</Text>
                  </Pressable>
                ) : null}
                {open.mine && open.episodes.length > 0 ? (
                  <Pressable
                    style={[styles.button, styles.secondary]}
                    onPress={() => {
                      setSentTo('');
                      setSending(true);
                    }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.buttonText}>Per Telefonlawine verschicken</Text>
                  </Pressable>
                ) : null}
                <PlaylistEpisodes
                  episodes={open.episodes}
                  onOpen={(id) => {
                    onClose();
                    router.push(`/episode/${id}`);
                  }}
                  onRemove={
                    open.mine
                      ? (e) => {
                          if (!busy) void removeEpisode(open, e);
                        }
                      : undefined
                  }
                />
                <Pressable onPress={() => (open.mine ? confirmDelete(open) : void unfollow(open))} disabled={busy} accessibilityRole="button">
                  <Text style={styles.delete}>{open.mine ? 'Playlist löschen' : 'Aus meinen Playlists entfernen'}</Text>
                </Pressable>
                <Pressable onPress={toList} accessibilityRole="button">
                  <Text style={styles.close}>Zurück</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.title}>Playlists</Text>
                <Pressable style={styles.button} onPress={() => setCreating(true)} accessibilityRole="button">
                  <Text style={styles.buttonText}>Neue Playlist</Text>
                </Pressable>
                {error ? <Text style={styles.error}>{error}</Text> : null}
                {!playlists && !error ? <ActivityIndicator color={colors.accent} /> : null}
                {playlists?.length === 0 ? <Text style={[styles.muted, styles.center]}>Du hast noch keine Playlist.</Text> : null}
                <View style={styles.grid}>
                  {(playlists ?? []).map((p) => (
                    <Pressable
                      key={p.id}
                      style={({ pressed }) => [{ width: tile }, pressed && styles.pressed]}
                      onPress={() => setOpenId(p.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`${p.title}, ${episodeCountText(p.episodes.length)}`}
                    >
                      <PlaylistCover playlist={p} size={tile} />
                      <Text style={styles.tileTitle} numberOfLines={2}>
                        {p.title}
                      </Text>
                      <Text style={styles.tileCount}>{episodeCountText(p.episodes.length)}</Text>
                      {p.mine ? null : (
                        <Text style={styles.tileCount} numberOfLines={1}>
                          Von {p.owner}
                        </Text>
                      )}
                    </Pressable>
                  ))}
                </View>
                <Pressable onPress={onClose} accessibilityRole="button">
                  <Text style={styles.close}>Schließen</Text>
                </Pressable>
              </>
            )}
          </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
      {/* Liegt innerhalb des ersten Fensters, weil iOS zwei Fenster nur verschachtelt gleichzeitig zeigt. */}
      {sending && open ? (
        <NewPhoneMessage
          friends={friends}
          playlist={open}
          onClose={() => setSending(false)}
          onSent={(name) => {
            setSending(false);
            setSentTo(name);
          }}
        />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: SIDE, paddingVertical: 16 },
  sheet: { width: '100%', maxWidth: MAX_WIDTH, maxHeight: '88%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  sheetFull: { height: '88%' },
  content: { padding: PADDING, gap: 12 },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  button: { backgroundColor: colors.accent, borderWidth: 1, borderColor: colors.accent, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  secondary: { backgroundColor: colors.surfaceAlt, borderColor: colors.borderStrong },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: GAP, rowGap: 14 },
  pressed: { opacity: 0.6 },
  tileTitle: { fontSize: 14, lineHeight: 18, fontWeight: '600', marginTop: 6 },
  tileCount: { fontSize: 12, color: colors.muted },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headText: { flex: 1, gap: 4 },
  headTitle: { fontSize: 20, fontWeight: '800' },
  muted: { fontSize: 14, color: colors.muted },
  center: { textAlign: 'center' },
  success: { backgroundColor: colors.successBg, color: colors.successText, padding: 10, borderRadius: 8, fontSize: 15, overflow: 'hidden' },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  delete: { color: colors.danger, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
  link: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  close: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
});
