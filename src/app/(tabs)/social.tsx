import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { BingoTile } from '@/components/BingoTile';
import { CommunityTile } from '@/components/CommunityTile';
import { EpisodeOfMonthTile } from '@/components/EpisodeOfMonthTile';
import { FriendCard } from '@/components/FriendCard';
import { PhoneAvalanche } from '@/components/PhoneAvalanche';
import { PlaylistTile } from '@/components/PlaylistTile';
import { Text, TextInput } from '@/components/Themed';
import {
  addFriend,
  fetchFriends,
  fetchMyFriendCode,
  formatFriendCode,
  FRIEND_CODE_LENGTH,
  normalizeFriendCode,
  regenerateFriendCode,
  removeFriend,
  type Friend,
} from '@/lib/friends';
import { getCurrentUserId } from '@/lib/offline';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';

type Loaded = { code: string; friends: Friend[] | null; error: string };

async function loadFriendsData(): Promise<Loaded> {
  const uid = await getCurrentUserId();
  if (!uid) return { code: '', friends: null, error: 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.' };
  const [code, list] = await Promise.all([fetchMyFriendCode(), fetchFriends()]);
  return { code: code.code, friends: list.data, error: code.error || list.error };
}

// Abstand zwischen den Visitenkarten und wie weit die nächste Karte am Rand hervorschaut.
const CARD_GAP = 12;
const CARD_PEEK = 24;

// Social: Visitenkarten der Freunde, eigener Freundecode zum Weitergeben, Code eines anderen eingeben, Freundesliste.
// (Das Bingo hier nutzt src/lib/bingoGames.ts. Die Karten der früheren Bingo-Seite liegen weiter in src/lib/bingo.ts und der Tabelle bingo_cards.)
export default function SocialScreen() {
  const { width: screenWidth } = useWindowDimensions();
  const [myCode, setMyCode] = useState('');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [input, setInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState('');
  const [addSuccess, setAddSuccess] = useState('');

  const apply = useCallback((res: Loaded) => {
    setMyCode(res.code);
    if (res.friends) setFriends(res.friends);
    setLoadError(res.error);
    setLoading(false);
  }, []);

  const load = useCallback(() => loadFriendsData().then(apply), [apply]);

  // Beim Öffnen des Reiters neu laden (z. B. wenn dich inzwischen jemand per Code hinzugefügt hat).
  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadFriendsData().then((res) => {
        if (active) apply(res);
      });
      return () => {
        active = false;
      };
    }, [apply]),
  );

  const shareCode = () => {
    if (!myCode) return;
    void Share.share({ message: `Mein Freundecode für Bobs Archiv: ${formatFriendCode(myCode)}` });
  };

  const submit = async () => {
    setAddError('');
    setAddSuccess('');
    setAdding(true);
    const res = await addFriend(input);
    setAdding(false);
    if (!res.ok) {
      setAddError(res.message);
      return;
    }
    setInput('');
    setAddSuccess(`${res.friend.name} ist jetzt dein Freund. Ihr seht gegenseitig eure Bewertungen.`);
    const list = await fetchFriends();
    if (list.data) setFriends(list.data);
  };

  const confirmRemove = (friend: Friend) => {
    Alert.alert(
      `${friend.name} entfernen?`,
      'Ihr seht danach gegenseitig eure Bewertungen nicht mehr. Mit dem Freundecode könnt ihr euch jederzeit wieder verbinden.',
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Entfernen',
          style: 'destructive',
          onPress: async () => {
            const error = await removeFriend(friend.id);
            if (error) {
              Alert.alert('Entfernen nicht möglich', error);
              return;
            }
            setFriends((cur) => cur.filter((f) => f.id !== friend.id));
          },
        },
      ],
    );
  };

  const confirmRegenerate = () => {
    Alert.alert(
      'Neuen Freundecode erzeugen?',
      'Der alte Code funktioniert danach nicht mehr. Deine bestehenden Freunde bleiben erhalten.',
      [
        { text: 'Abbrechen', style: 'cancel' },
        {
          text: 'Neuer Code',
          onPress: async () => {
            const res = await regenerateFriendCode();
            if (res.error) {
              Alert.alert('Kein neuer Code', res.error);
              return;
            }
            setMyCode(res.code);
          },
        },
      ],
    );
  };

  const canSubmit = normalizeFriendCode(input).length === FRIEND_CODE_LENGTH && !adding;

  const cards = friends.flatMap((f) => (f.card ? [{ id: f.id, card: f.card }] : []));
  const cardWidth = Math.min(screenWidth - 32 - (cards.length > 1 ? CARD_PEEK : 0), 520);

  const tileWidth = Math.floor((screenWidth - 32 - CARD_GAP) / 2);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      {loadError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{loadError}</Text>
          <Pressable
            onPress={() => {
              setLoading(true);
              void load();
            }}
            hitSlop={8}
          >
            <Text style={styles.link}>Erneut versuchen</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Visitenkarten der Freunde: eine Karte steht fest, mehrere lassen sich seitlich wischen. */}
      {cards.length > 0 ? (
        <ScrollView
          horizontal
          style={styles.cards}
          contentContainerStyle={styles.cardsContent}
          showsHorizontalScrollIndicator={false}
          scrollEnabled={cards.length > 1}
          snapToInterval={cardWidth + CARD_GAP}
          decelerationRate="fast"
        >
          {cards.map(({ id, card }) => (
            <FriendCard key={id} friendId={id} card={card} width={cardWidth} />
          ))}
        </ScrollView>
      ) : null}

      {/* Je zwei Kacheln nebeneinander, jede über die halbe Breite */}
      <View style={styles.tiles}>
        <PhoneAvalanche width={tileWidth} friends={friends} />
        <EpisodeOfMonthTile width={tileWidth} />
      </View>
      <View style={styles.tiles}>
        <BingoTile width={tileWidth} friends={friends} />
        <CommunityTile width={tileWidth} />
      </View>
      <PlaylistTile friends={friends} />

      <View style={styles.card}>
        <Text style={styles.h2}>Dein Freundecode</Text>
        <Text style={styles.text}>
          Gib diesen Code an Leute weiter, mit denen du deine Bewertungen teilen möchtest. Deine Notizen zu den Kategorien bleiben privat.
        </Text>
        {loading ? (
          <ActivityIndicator color={colors.accent} style={styles.codeLoading} />
        ) : (
          <Text style={styles.code} selectable accessibilityLabel={`Freundecode ${myCode.split('').join(' ')}`}>
            {myCode ? formatFriendCode(myCode) : '–'}
          </Text>
        )}
        <Pressable style={[styles.primaryButton, !myCode && styles.disabled]} onPress={shareCode} disabled={!myCode}>
          <Text style={styles.primaryText}>Code teilen</Text>
        </Pressable>
        <Pressable onPress={confirmRegenerate} disabled={!myCode} hitSlop={8} style={styles.centerLink}>
          <Text style={styles.link}>Neuen Code erzeugen</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.h2}>Freund hinzufügen</Text>
        <Text style={styles.text}>Gib den Freundecode eines anderen Accounts ein. Ihr seht dann gegenseitig eure Bewertungen.</Text>
        <TextInput
          style={styles.input}
          value={input}
          onChangeText={(t) => {
            setInput(normalizeFriendCode(t));
            setAddError('');
            setAddSuccess('');
          }}
          placeholder="z. B. K7Q2MX"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          maxLength={FRIEND_CODE_LENGTH}
          returnKeyType="done"
          onSubmitEditing={() => {
            if (canSubmit) void submit();
          }}
          accessibilityLabel="Freundecode eingeben"
        />
        {addError ? <Text style={styles.error}>{addError}</Text> : null}
        {addSuccess ? <Text style={styles.success}>{addSuccess}</Text> : null}
        <Pressable style={[styles.primaryButton, !canSubmit && styles.disabled]} onPress={submit} disabled={!canSubmit}>
          {adding ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Hinzufügen</Text>}
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.h2}>Deine Freunde{friends.length > 0 ? ` (${friends.length})` : ''}</Text>
        {!loading && friends.length === 0 ? (
          <Text style={styles.muted}>Noch keine Freunde. Bewertungen anderer siehst du erst, wenn ihr befreundet seid.</Text>
        ) : null}
        {friends.map((f) => (
          <View key={f.id} style={styles.friendRow}>
            <Text style={styles.friendName} numberOfLines={1}>
              {f.name}
            </Text>
            <Pressable onPress={() => confirmRemove(f)} hitSlop={8} accessibilityLabel={`${f.name} entfernen`}>
              <Text style={styles.remove}>Entfernen</Text>
            </Pressable>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 12, paddingBottom: FLOATING_BAR_CLEARANCE + 16 },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, gap: 8, backgroundColor: colors.surface },
  cards: { marginHorizontal: -16, flexGrow: 0 },
  cardsContent: { paddingHorizontal: 16, gap: CARD_GAP, flexGrow: 1, justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: CARD_GAP },
  h2: { fontSize: 20, fontWeight: '700' },
  text: { fontSize: 15, color: colors.textSoft },
  muted: { color: colors.muted, fontSize: 14 },
  code: { fontSize: 40, fontWeight: '800', letterSpacing: 6, textAlign: 'center', color: colors.accentText, marginVertical: 8, fontVariant: ['tabular-nums'] },
  codeLoading: { marginVertical: 22 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 22,
    letterSpacing: 4,
    textAlign: 'center',
    backgroundColor: colors.surfaceAlt,
  },
  error: { backgroundColor: colors.dangerBg, color: colors.danger, padding: 10, borderRadius: 8, fontSize: 14, overflow: 'hidden' },
  success: { backgroundColor: colors.successBg, color: colors.successText, padding: 10, borderRadius: 8, fontSize: 15, overflow: 'hidden' },
  errorBox: { padding: 12, borderRadius: 8, backgroundColor: colors.dangerBg, gap: 6 },
  errorText: { color: colors.danger, fontSize: 15 },
  primaryButton: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  primaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  link: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  centerLink: { alignSelf: 'center', paddingVertical: 4 },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  friendName: { flex: 1, fontSize: 16 },
  remove: { color: colors.danger, fontSize: 15 },
});
