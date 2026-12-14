import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text } from '@/components/Themed';
import { TintedPortrait } from '@/components/CharacterCarousel';
import { Silhouette } from '@/components/Silhouette';
import { avatarFor } from '@/lib/portraits';
import { formatIssued, formatMemberNumber, type Profile } from '@/lib/profile';

const BLUE = '#00A3E0';
const PHOTO_BG = '#C8D1DB';
// Maße nach dem Entwurf (Karte 864 × 474 Punkte), werden auf die tatsächliche Breite umgerechnet.
const DESIGN_W = 864;
const DESIGN_H = 474;

export const CARD_BLUE = BLUE;
// Höhe, Eckenradius und Maßstab der Karte bei gegebener Breite (auch für die Rückseite bei Freunden).
export function cardSize(width: number) {
  const k = width / DESIGN_W;
  return { height: DESIGN_H * k, radius: 64 * k, k };
}

// Profilbild als Foto: Porträt oder graue Silhouette auf hellgrauem Grund.
export function AvatarPhoto({ avatar, width }: { avatar: string; width: number }) {
  const choice = avatarFor(avatar);
  const height = width / 0.695;
  return (
    <View style={{ width, height, overflow: 'hidden', backgroundColor: choice.source ? (choice.tint ?? '#000000') : PHOTO_BG, isolation: 'isolate' }}>
      {choice.source ? (
        <TintedPortrait source={choice.source} width={width} height={height} />
      ) : (
        <View style={{ position: 'absolute', left: -width * 0.1, top: height * 0.02 }}>
          <Silhouette gender={choice.gender} width={width * 1.2} height={(width * 1.2) / 0.695} color="#444444" shade="#333333" />
        </View>
      )}
    </View>
  );
}

// Fingerabdruck aus versetzten, offenen Bögen.
function Fingerprint({ size }: { size: number }) {
  const paths: string[] = [];
  for (let i = 0; i < 11; i++) {
    const ry = 6 + i * 5.2;
    const rx = ry * 0.78;
    const gap = 0.5 + ((i * 37) % 5) * 0.18; // Lücke je Ring unterschiedlich groß
    const start = Math.PI * 0.6 + ((i * 53) % 7) * 0.12;
    const end = start + Math.PI * 2 - gap;
    const p = (a: number) => `${(60 + rx * Math.cos(a)).toFixed(1)} ${(64 + ry * Math.sin(a)).toFixed(1)}`;
    const large = end - start > Math.PI ? 1 : 0;
    paths.push(`M ${p(start)} A ${rx.toFixed(1)} ${ry.toFixed(1)} 0 ${large} 1 ${p(end)}`);
  }
  return (
    <Svg width={size} height={size * (128 / 120)} viewBox="0 0 120 128">
      {paths.map((d, i) => (
        <Path key={i} d={d} stroke={BLUE} strokeWidth={2.6} strokeLinecap="round" fill="none" />
      ))}
    </Svg>
  );
}

// onEdit fehlt bei den Karten der Freunde: dann ist der Fingerabdruck nur Verzierung.
type Props = { profile: Profile; width: number; onEdit?: () => void };

// Visitenkarte: Name, @Nutzername, Mitgliedsnummer, Rang, Profilbild, Fingerabdruck (öffnet "Bearbeiten"), Ausstellungsdatum.
export function ProfileCard({ profile, width, onEdit }: Props) {
  const { height, radius, k } = cardSize(width);
  const photoW = 196 * k;
  const issued = formatIssued(profile.createdAt);
  return (
    <View style={[styles.card, { width, height, borderRadius: radius }]}>
      <View style={{ position: 'absolute', left: 42 * k, top: 52 * k, right: 300 * k }}>
        <Text style={[styles.name, { fontSize: 62 * k, lineHeight: 72 * k }]} numberOfLines={1} adjustsFontSizeToFit>
          {profile.cardName || profile.displayName || 'Unbekannt'}
        </Text>
        <Text style={[styles.handle, { fontSize: 36 * k, lineHeight: 44 * k }]} numberOfLines={1}>
          @{profile.displayName || 'unbekannt'}
        </Text>
        <Text style={[styles.number, { fontSize: 34 * k, marginTop: 22 * k }]}>{formatMemberNumber(profile.memberNumber)}</Text>
      </View>
      <Text
        style={[styles.rank, { left: 42 * k, bottom: 58 * k, width: 420 * k, fontSize: 50 * k, lineHeight: 52 * k }]}
        numberOfLines={2}
      >
        {profile.rank}
      </Text>

      <View style={[styles.photo, { right: 56 * k, top: 46 * k, transform: [{ rotate: '4deg' }] }]}>
        <AvatarPhoto avatar={profile.avatar} width={photoW} />
      </View>

      <View style={{ position: 'absolute', left: 500 * k, top: 268 * k }}>
        {onEdit ? (
          <Pressable onPress={onEdit} hitSlop={12} accessibilityRole="button" accessibilityLabel="Profil bearbeiten">
            <Fingerprint size={124 * k} />
          </Pressable>
        ) : (
          <Fingerprint size={124 * k} />
        )}
      </View>

      {issued ? (
        <Text style={[styles.issued, { right: 88 * k, top: 374 * k, fontSize: 24 * k, lineHeight: 27 * k }]}>
          ausgestellt{'\n'}am {issued}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', alignSelf: 'center', overflow: 'hidden' },
  name: { color: BLUE, fontWeight: '800' },
  handle: { color: '#000000', fontStyle: 'italic' },
  number: { color: '#000000', letterSpacing: 1 },
  rank: { position: 'absolute', color: '#000000' },
  photo: {
    position: 'absolute',
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 4, height: 4 },
    elevation: 6,
    backgroundColor: PHOTO_BG,
  },
  issued: { position: 'absolute', color: '#000000', textAlign: 'center' },
});
