import Svg, { Circle, Path } from 'react-native-svg';
import type { Gender } from '@/lib/portraits';

const GREY = '#6B6F75';
const GREY_DARK = '#4F5358';

// Graue Silhouette (Kopf und Schultern) für Rollen ohne Porträt, im Seitenverhältnis der Porträts.
type Props = { gender: Gender; width: number; height: number; color?: string; shade?: string };

export function Silhouette({ gender, width, height, color = GREY, shade = GREY_DARK }: Props) {
  return (
    <Svg width={width} height={height} viewBox="0 0 139 200">
      {gender === 'female' ? (
        // Lange Haare hinter dem Kopf, bis über die Schultern
        <Path d="M69.5 44 C40 44 33 70 35 98 C36 116 31 132 28 142 L111 142 C108 132 103 116 104 98 C106 70 99 44 69.5 44 Z" fill={shade} />
      ) : null}
      {gender === 'male' ? (
        // Kurze Haare oben am Kopf
        <Path d="M45 82 C43 58 55 47 69.5 47 C84 47 96 58 94 82 C90 70 82 64 69.5 64 C57 64 49 70 45 82 Z" fill={shade} />
      ) : null}
      <Circle cx={69.5} cy={86} r={gender === 'female' ? 23 : 25} fill={color} />
      <Path d="M58 108 L81 108 L83 124 L56 124 Z" fill={color} />
      {gender === 'female' ? (
        <Path d="M69.5 120 C46 120 24 130 18 150 L14 172 L125 172 L121 150 C115 130 93 120 69.5 120 Z" fill={color} />
      ) : (
        <Path d="M69.5 118 C42 118 18 128 12 150 L8 172 L131 172 L127 150 C121 128 97 118 69.5 118 Z" fill={color} />
      )}
      {gender === 'female' ? (
        <Path d="M38 104 C39 124 30 134 26 142 L46 132 C44 124 43 114 44 104 Z M101 104 C100 124 109 134 113 142 L93 132 C95 124 96 114 95 104 Z" fill={shade} />
      ) : null}
    </Svg>
  );
}
