import { forwardRef } from 'react';
import {
  Text as RNText,
  TextInput as RNTextInput,
  type TextInputInstance,
  type TextInputProps,
  type TextProps,
} from 'react-native';
import { colors, FONT_FAMILY } from '@/lib/theme';

// Text und Eingabefeld mit hellem Standard-Textton und der App-Schrift (Helvetica Neue). Ohne das wäre Text auf dem dunklen Hintergrund schwarz.
// Eigene Farben im style-Prop überschreiben den Standard.
export function Text({ style, ...rest }: TextProps) {
  return <RNText style={[{ color: colors.text, fontFamily: FONT_FAMILY }, style]} {...rest} />;
}

export const TextInput = forwardRef<TextInputInstance, TextInputProps>(function TextInput({ style, ...rest }, ref) {
  return (
    <RNTextInput
      ref={ref}
      placeholderTextColor={colors.placeholder}
      keyboardAppearance="dark"
      selectionColor={colors.accent}
      style={[{ color: colors.text, fontFamily: FONT_FAMILY }, style]}
      {...rest}
    />
  );
});
