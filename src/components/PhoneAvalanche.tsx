import { useCallback, useState } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { BingoWindow } from '@/components/BingoWindow';
import { NewPhoneMessage } from '@/components/NewPhoneMessage';
import { PhoneAvalancheButton } from '@/components/PhoneAvalancheButton';
import { CaseFileIcon } from '@/components/PlaylistParts';
import { ReceivedPlaylist } from '@/components/ReceivedPlaylist';
import { Text } from '@/components/Themed';
import { answerBingo } from '@/lib/bingoGames';
import { coverUrl } from '@/lib/covers';
import type { Friend } from '@/lib/friends';
import { fetchPhoneMessages, markPhoneMessageRead, messageTime, newMessagesText, type PhoneMessage } from '@/lib/phoneMessages';
import { episodeCountText } from '@/lib/playlists';
import { colors } from '@/lib/theme';

// Ein Beitrag auf dem Anrufbeantworter: Datum, Uhrzeit, Absender. Geöffnet zeigt er Nachricht und Folge.
function MessageEntry({
  message,
  open,
  busy,
  onToggle,
  onEpisode,
  onAnswer,
  onBingo,
  onPlaylist,
}: {
  message: PhoneMessage;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onEpisode: () => void;
  onAnswer: (accept: boolean) => void;
  onBingo: () => void;
  onPlaylist: () => void;
}) {
  const { date, time } = messageTime(message.createdAt);
  return (
    <View style={[styles.entry, message.isNew && styles.entryNew]}>
      <Pressable
        style={styles.entryHead}
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={`${message.isNew ? 'Neue Nachricht' : 'Nachricht'} von ${message.sender}, ${date}, ${time}`}
        accessibilityState={{ expanded: open }}
      >
        <View style={[styles.play, message.isNew && styles.playNew]}>
          <Svg width={14} height={14} viewBox="0 0 14 14">
            <Path d={open ? 'M2 1 H5.5 V13 H2 Z M8.5 1 H12 V13 H8.5 Z' : 'M3 1 L13 7 L3 13 Z'} fill="#FFFFFF" />
          </Svg>
        </View>
        <View style={styles.entryText}>
          <Text style={styles.entryTime}>
            {date} · {time}
          </Text>
          <Text style={[styles.entrySender, message.isNew && styles.entrySenderNew]} numberOfLines={1}>
            {message.sender}
          </Text>
        </View>
        {message.isNew ? <Text style={styles.newTag}>NEU</Text> : null}
      </Pressable>
      {open ? (
        <View style={styles.entryBody}>
          {message.body ? <Text style={styles.body} selectable>{message.body}</Text> : null}
          {message.playlist ? (
            <Pressable style={styles.episode} onPress={onPlaylist} accessibilityRole="button" accessibilityLabel={`Playlist ${message.playlist.title} öffnen`}>
              <View style={[styles.cover, styles.playlistCover]}>
                <CaseFileIcon size={52} />
              </View>
              <View style={styles.entryText}>
                <Text style={styles.episodeTitle} numberOfLines={3}>
                  {message.playlist.title}
                </Text>
                <Text style={styles.declined}>Playlist mit {episodeCountText(message.playlist.count)}</Text>
                <Text style={styles.link}>{message.playlist.saved ? 'Übernommen, ansehen' : 'Playlist ansehen'}</Text>
              </View>
            </Pressable>
          ) : (
            <Pressable style={styles.episode} onPress={onEpisode} accessibilityRole="button" accessibilityLabel={`${message.episodeTitle} öffnen`}>
              <Image source={{ uri: coverUrl(message.coverPath) }} style={styles.cover} contentFit="cover" />
              <View style={styles.entryText}>
                <Text style={styles.episodeTitle} numberOfLines={3}>
                  {message.episodeTitle}
                </Text>
                <Text style={styles.link}>Folge ansehen</Text>
              </View>
            </Pressable>
          )}
          {message.bingo?.status === 'invited' ? (
            <View style={styles.answers}>
              <Pressable style={[styles.button, styles.answer, busy && styles.disabled]} onPress={() => onAnswer(true)} disabled={busy} accessibilityRole="button">
                <Text style={styles.buttonText}>Annehmen</Text>
              </Pressable>
              <Pressable style={[styles.button, styles.answer, styles.decline, busy && styles.disabled]} onPress={() => onAnswer(false)} disabled={busy} accessibilityRole="button">
                <Text style={styles.buttonText}>Ablehnen</Text>
              </Pressable>
            </View>
          ) : message.bingo?.status === 'declined' ? (
            <Text style={styles.declined}>Du hast die Einladung abgelehnt.</Text>
          ) : message.bingo ? (
            <Pressable style={styles.button} onPress={onBingo} accessibilityRole="button">
              <Text style={styles.buttonText}>Zum Bingo</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

// Telefonlawine: Schaltfläche mit Leuchte (rot = neue Nachricht) und das Anrufbeantworter-Fenster dahinter.
export function PhoneAvalanche({ width, friends }: { width: number; friends: Friend[] }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<PhoneMessage[]>([]);
  const [heardIds, setHeardIds] = useState<string[]>([]); // hier geöffnet, auch wenn der Server es noch nicht weiß
  const [error, setError] = useState('');
  const [visible, setVisible] = useState(false);
  const [composing, setComposing] = useState(false);
  const [openId, setOpenId] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [bingoId, setBingoId] = useState(''); // geöffnetes Bingo aus einer Einladung
  const [answering, setAnswering] = useState(false);
  const [playlistFrom, setPlaylistFrom] = useState(''); // Nachricht, deren Playlist geöffnet ist

  const load = useCallback(async () => {
    const res = await fetchPhoneMessages();
    if (res.data) setLoaded(res.data);
    setError(res.error);
  }, []);

  // Beim Öffnen des Reiters und bei der Rückkehr in die App nach neuen Nachrichten sehen, sonst jede Minute.
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') void load();
      }, 60000);
      const sub = AppState.addEventListener('change', (s) => {
        if (s === 'active') void load();
      });
      return () => {
        clearInterval(timer);
        sub.remove();
      };
    }, [load]),
  );

  const messages = loaded.map((m) => (heardIds.includes(m.id) ? { ...m, isNew: false } : m));
  const hasNew = messages.some((m) => m.isNew);
  const playlistMessage = messages.find((m) => m.id === playlistFrom);

  const toggle = (m: PhoneMessage) => {
    setOpenId(openId === m.id ? '' : m.id);
    if (!m.isNew) return;
    setHeardIds((ids) => [...ids, m.id]);
    void markPhoneMessageRead(m.id);
  };

  // Angenommen: Das Bingo öffnet sich sofort zum Ausfüllen.
  const answer = async (id: string, accept: boolean) => {
    setAnswering(true);
    const res = await answerBingo(id, accept);
    await load();
    setAnswering(false);
    if (res.error) setError(res.error);
    else if (accept) setBingoId(id);
  };

  const close = () => {
    setVisible(false);
    setOpenId('');
    setSentTo('');
  };

  return (
    <>
      <PhoneAvalancheButton
        width={width}
        lamp={hasNew ? 'red' : 'green'}
        onPress={() => {
          setVisible(true);
          void load();
        }}
      />
      <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>Telefonlawine</Text>
            <Pressable
              style={styles.button}
              onPress={() => {
                setSentTo('');
                setComposing(true);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.buttonText}>Neue Nachricht</Text>
            </Pressable>
            {sentTo ? <Text style={styles.success}>Deine Nachricht an {sentTo} ist raus.</Text> : null}
            <Text style={[styles.status, hasNew && styles.statusNew]}>{newMessagesText(messages)}</Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {messages.map((m) => (
                <MessageEntry
                  key={m.id}
                  message={m}
                  open={openId === m.id}
                  busy={answering}
                  onToggle={() => toggle(m)}
                  onAnswer={(accept) => void answer(m.bingo?.id ?? '', accept)}
                  onBingo={() => setBingoId(m.bingo?.id ?? '')}
                  onPlaylist={() => setPlaylistFrom(m.id)}
                  onEpisode={() => {
                    close();
                    router.push(`/episode/${m.episodeId}`);
                  }}
                />
              ))}
            </ScrollView>
            <Pressable onPress={close} accessibilityRole="button">
              <Text style={styles.close}>Schließen</Text>
            </Pressable>
          </View>
        </View>
        {/* Liegt innerhalb des ersten Fensters, weil iOS zwei Fenster nur verschachtelt gleichzeitig zeigt. */}
        {composing ? (
          <NewPhoneMessage
            friends={friends}
            onClose={() => setComposing(false)}
            onSent={(name) => {
              setComposing(false);
              setSentTo(name);
            }}
          />
        ) : null}
        {playlistMessage?.playlist ? (
          <ReceivedPlaylist
            id={playlistMessage.playlist.id}
            sender={playlistMessage.sender}
            saved={playlistMessage.playlist.saved}
            onSaved={() => void load()}
            onEpisode={(id) => {
              setPlaylistFrom('');
              close();
              router.push(`/episode/${id}`);
            }}
            onClose={() => setPlaylistFrom('')}
          />
        ) : null}
        {bingoId ? (
          <BingoWindow
            friends={friends}
            gameId={bingoId}
            onClose={() => {
              setBingoId('');
              void load();
            }}
          />
        ) : null}
      </Modal>
    </>
  );
}

const LED_RED = '#ef4444';

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 16 },
  sheet: { maxHeight: '85%', backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 18, gap: 12 },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  button: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  success: { backgroundColor: colors.successBg, color: colors.successText, padding: 10, borderRadius: 8, fontSize: 15, overflow: 'hidden' },
  status: { fontSize: 16, color: colors.muted, textAlign: 'center' },
  statusNew: { color: colors.text, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14, textAlign: 'center' },
  list: { flexGrow: 0 },
  listContent: { gap: 8 },
  entry: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.background },
  entryNew: { borderColor: LED_RED },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  play: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  playNew: { backgroundColor: LED_RED },
  entryText: { flex: 1, gap: 2 },
  entryTime: { fontSize: 14, color: colors.muted, fontVariant: ['tabular-nums'] },
  entrySender: { fontSize: 17, color: colors.textSoft },
  entrySenderNew: { color: colors.text, fontWeight: '800' },
  newTag: { color: LED_RED, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  entryBody: { paddingHorizontal: 12, paddingBottom: 12, gap: 12 },
  body: { fontSize: 16, lineHeight: 22 },
  episode: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cover: { width: 72, height: 72, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  playlistCover: { alignItems: 'center', justifyContent: 'center' },
  episodeTitle: { fontSize: 15, fontWeight: '600' },
  answers: { flexDirection: 'row', gap: 8 },
  answer: { flex: 1 },
  decline: { backgroundColor: colors.surfaceAlt, borderWidth: 1, borderColor: colors.borderStrong },
  declined: { fontSize: 14, color: colors.muted },
  disabled: { opacity: 0.45 },
  link: { color: colors.accentText, fontSize: 14, fontWeight: '600' },
  close: { color: colors.accentText, fontSize: 15, fontWeight: '600', textAlign: 'center', paddingVertical: 4 },
});
