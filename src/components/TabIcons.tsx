import Svg, { Path } from 'react-native-svg';
import type { ColorValue } from 'react-native';

// Symbole der Navigationsleiste (Archiv aus der PWA; Social und Profil neu).
type IconProps = { color: ColorValue; size?: number };

const common = { fill: 'none', strokeWidth: 1.8 } as const;

export function ArchiveIcon({ color, size = 26 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h13A1.5 1.5 0 0 1 20 8.5v8A1.5 1.5 0 0 1 18.5 18h-13A1.5 1.5 0 0 1 4 16.5z" stroke={color} {...common} />
      <Path d="M6.5 7V5.8A1.8 1.8 0 0 1 8.3 4h7.4A1.8 1.8 0 0 1 17.5 5.8V7" stroke={color} strokeLinecap="round" {...common} />
      <Path d="M8 12h8" stroke={color} strokeLinecap="round" {...common} />
    </Svg>
  );
}

// Zwei Personen: Reiter "Social" (Freunde).
export function SocialIcon({ color, size = 26 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" stroke={color} {...common} />
      <Path d="M3.5 19a5.5 5.5 0 0 1 11 0" stroke={color} strokeLinecap="round" {...common} />
      <Path d="M15.5 11a2.5 2.5 0 1 0 0-5" stroke={color} strokeLinecap="round" {...common} />
      <Path d="M16.5 14.2A4.8 4.8 0 0 1 20.5 19" stroke={color} strokeLinecap="round" {...common} />
    </Svg>
  );
}

export function ProfileIcon({ color, size = 26 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z" stroke={color} {...common} />
      <Path d="M5 20a7 7 0 0 1 14 0" stroke={color} strokeLinecap="round" {...common} />
    </Svg>
  );
}
