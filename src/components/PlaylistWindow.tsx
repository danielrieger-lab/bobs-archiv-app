import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NewPhoneMessage } from '@/components/NewPhoneMessage';
import { PlaylistFill } from '@/components/PlaylistFill';
import { PlaylistForm } from '@/components/PlaylistForm';
import { IconButton, LineIcon, PlaylistLibrary } from '@/components/PlaylistLibrary';
import { PlaylistCover, PlaylistEpisodes } from '@/components/PlaylistParts';
import { Text } from '@/components/Themed';
import type { Friend } from '@/lib/friends';
import { deletePlaylist, episodeCountText, fetchPlaylists, followPlaylist, setPlaylistEpisode, type Playlist, type PlaylistEpisode } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Seite "Playlists" (füllt den ganzen Bildschirm): Übersicht mit Suche und Filtern, neue Playlist anlegen, eine Playlist ansehen, befüllen, ändern, verschicken und löschen.
// Playlists von Freunden lassen sich nur ansehen, speichern und wieder aus der Übersicht nehmen.
export function PlaylistWindow({ friends, onClose }: { friends: Friend[]; onClose: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [filling, setFilling] = useState(false);
  const [openId, setOpenId] = useState('');
  const [found, setFound] = useState<Playlist | null>(null); // geöffnete Playlist eines Freundes, die noch nicht gespeichert ist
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

  const listed = playlists?.find((p) => p.id === openId) ?? null;
  const open = listed ?? (found?.id === openId ? found : null);
  const inList = !creating && !open;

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

  const save = async (playlist: Playlist) => {
    if (busy) return;
    setBusy(true);
    const res = await followPlaylist(playlist.id, true);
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
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={back}>
      <KeyboardAvoidingView
        style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Die Übersicht bleibt im Hintergrund bestehen, damit Suche, Filter und Scrollposition erhalten bleiben. */}
        <View style={inList ? styles.fill : styles.hidden}>
          <PlaylistLibrary
            playlists={playlists}
            error={error}
            onOpen={(p) => {
              setFound(p.mine ? null : p);
              setOpenId(p.id);
            }}
            onSave={(p) => void save(p)}
            onCreate={() => setCreating(true)}
            onClose={onClose}
          />
        </View>
        {inList ? null : open && filling ? (
          <PlaylistFill playlist={open} onDone={doneFilling} />
        ) : (
          <>
            <View style={styles.bar}>
              <IconButton name="back" label="Zurück" onPress={back} />
              <Text style={styles.barTitle}>{creating ? 'Neue Playlist' : editing ? 'Playlist bearbeiten' : ''}</Text>
              <View style={styles.barEnd} />
            </View>
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              {creating ? (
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
              ) : open && editing ? (
                <PlaylistForm
                  playlist={open}
                  onSaved={() => {
                    setEditing(false);
                    void load();
                  }}
                  onCancel={() => setEditing(false)}
                />
              ) : open ? (
                <>
                  <View style={styles.cover}>
                    <PlaylistCover playlist={open} size={220} />
                  </View>
                  <Text style={styles.headTitle}>{open.title}</Text>
                  {open.description ? <Text style={styles.description}>{open.description}</Text> : null}
                  <View style={styles.actions}>
                    <Text style={styles.byline}>
                      {open.mine ? 'Von dir' : `Von ${open.owner}`} · {episodeCountText(open.episodes.length)}
                    </Text>
                    {open.mine ? (
                      <Pressable
                        style={({ pressed }) => [styles.add, pressed && styles.pressed]}
                        onPress={() => {
                          setSentTo('');
                          setError('');
                          setFilling(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Folgen hinzufügen"
                      >
                        <LineIcon name="plus" color="#000000" />
                      </Pressable>
                    ) : null}
                    {!open.mine && !listed ? (
                      <Pressable
                        style={({ pressed }) => [styles.save, (pressed || busy) && styles.pressed]}
                        onPress={() => void save(open)}
                        disabled={busy}
                        accessibilityRole="button"
                      >
                        <Text style={styles.saveText}>Speichern</Text>
                      </Pressable>
                    ) : null}
                    {!open.mine && listed ? <Text style={styles.saved}>✓ Gespeichert</Text> : null}
                  </View>
                  {open.mine ? (
                    <View style={styles.pills}>
                      <Pressable
                        style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
                        onPress={() => {
                          setSentTo('');
                          setEditing(true);
                        }}
                        accessibilityRole="button"
                      >
                        <Text style={styles.pillText}>Bearbeiten</Text>
                      </Pressable>
                      {open.episodes.length > 0 ? (
                        <Pressable
                          style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
                          onPress={() => {
                            setSentTo('');
                            setSending(true);
                          }}
                          accessibilityRole="button"
                        >
                          <Text style={styles.pillText}>Per Telefonlawine verschicken</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                  {sentTo ? <Text style={styles.success}>Deine Playlist an {sentTo} ist raus.</Text> : null}
                  {error ? <Text style={styles.error}>{error}</Text> : null}
                  {open.episodes.length === 0 ? (
                    <Text style={styles.empty}>{open.mine ? 'Noch leer. Tippe auf das Plus, um Folgen hinzuzufügen.' : 'Diese Playlist ist noch leer.'}</Text>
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
                  {listed ? (
                    <Pressable onPress={() => (open.mine ? confirmDelete(open) : void unfollow(open))} disabled={busy} accessibilityRole="button">
                      <Text style={styles.delete}>{open.mine ? 'Playlist löschen' : 'Aus meinen Playlists entfernen'}</Text>
                    </Pressable>
                  ) : null}
                </>
              ) : null}
            </ScrollView>
          </>
        )}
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
  screen: { flex: 1, backgroundColor: colors.background },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, minHeight: 52 },
  barTitle: { flex: 1, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  barEnd: { width: 44 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 12 },
  cover: { alignItems: 'center', paddingBottom: 6 },
  headTitle: { fontSize: 24, lineHeight: 30, fontWeight: '800' },
  description: { fontSize: 14, lineHeight: 20, color: colors.textSoft },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  byline: { flex: 1, fontSize: 14, color: colors.muted },
  add: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  save: { backgroundColor: colors.accent, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 11 },
  saveText: { color: '#000000', fontSize: 15, fontWeight: '700' },
  saved: { color: colors.success, fontSize: 15, fontWeight: '600' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  pillText: { fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  empty: { fontSize: 15, color: colors.muted, textAlign: 'center', paddingVertical: 16 },
  success: { backgroundColor: colors.successBg, color: colors.successText, padding: 10, borderRadius: 8, fontSize: 15, overflow: 'hidden' },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  delete: { color: colors.danger, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 12 },
});
