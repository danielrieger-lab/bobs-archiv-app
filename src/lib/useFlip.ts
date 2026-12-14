import { useState } from 'react';
import { Animated } from 'react-native';

// Umdrehen einer Karte: Beide Seiten drehen sich gemeinsam, auf halbem Weg wird von der einen auf die andere gewechselt.
// front und back gehören auf zwei deckungsgleiche Animated.View.
export function useFlip() {
  const [turn] = useState(() => new Animated.Value(0));
  const [flipped, setFlipped] = useState(false);

  const face = (from: string, to: string, visible: [number, number]) => ({
    opacity: turn.interpolate({ inputRange: [0, 0.499, 0.5, 1], outputRange: [visible[0], visible[0], visible[1], visible[1]] }),
    transform: [{ perspective: 1200 }, { rotateY: turn.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }],
  });

  // Dreht um und gibt zurück, ob danach die Rückseite zu sehen ist.
  const flip = (): boolean => {
    const next = !flipped;
    setFlipped(next);
    Animated.timing(turn, { toValue: next ? 1 : 0, duration: 450, useNativeDriver: true }).start();
    return next;
  };

  return { flipped, flip, front: face('0deg', '180deg', [1, 0]), back: face('-180deg', '0deg', [0, 1]) };
}
