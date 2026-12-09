import Svg, { Path } from 'react-native-svg';
import type { ColorValue } from 'react-native';

// Symbole der Navigationsleiste (Archiv, Bingo und Statistik aus der PWA; Social neu).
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

export function BingoIcon({ color, size = 26 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 5h6v6H4z" stroke={color} {...common} />
      <Path d="M14 5h6v6h-6z" stroke={color} {...common} />
      <Path d="M4 15h6v4H4z" stroke={color} {...common} />
      <Path d="M14 15h6v4h-6z" stroke={color} {...common} />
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

export function TrophyIcon({ color, size = 26 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M8 5h8v3a4 4 0 0 1-8 0z" stroke={color} strokeLinejoin="round" {...common} />
      <Path d="M8 7H5.5A1.5 1.5 0 0 0 4 8.5v1A2.5 2.5 0 0 0 6.5 12H8" stroke={color} strokeLinecap="round" {...common} />
      <Path d="M16 7h2.5A1.5 1.5 0 0 1 20 8.5v1A2.5 2.5 0 0 1 17.5 12H16" stroke={color} strokeLinecap="round" {...common} />
      <Path d="M12 12v4" stroke={color} strokeLinecap="round" {...common} />
      <Path d="M9 19h6" stroke={color} strokeLinecap="round" {...common} />
      <Path d="M10.5 16h3" stroke={color} strokeLinecap="round" {...common} />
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
