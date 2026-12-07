import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Themed';
import { colors } from '@/lib/theme';

type Props = {
  label: string; // Titel des Menüs, z. B. "Vibe" oder "mit"
  triggerText?: string; // Beschriftung des Feldes (Standard: label + ▾)
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  onClear: () => void;
  emptyText: string;
};

// Auswahlfeld im Stil der Filter-Chips. Öffnet ein schwebendes Menü mit Mehrfachauswahl.
export function MultiSelectDropdown({ label, triggerText, options, selected, onToggle, onClear, emptyText }: Props) {
  const [open, setOpen] = useState(false);
  const active = selected.length > 0;

  return (
    <>
      <Pressable
        style={[styles.chip, active && styles.chipActive]}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}-Filter${active ? `, ${selected.length} ausgewählt` : ''}`}
      >
        <Text style={[styles.chipText, active && styles.chipTextActive]}>
          {triggerText ?? `${label} ▾`}
          {active ? ` (${selected.length})` : ''}
        </Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Menü schließen">
          {/* Der innere Pressable verhindert, dass ein Tipp im Menü es schließt. */}
          <Pressable style={styles.menu} onPress={() => {}}>
            <Text style={styles.title}>{label}</Text>
            {options.length === 0 ? (
              <Text style={styles.empty}>{emptyText}</Text>
            ) : (
              <FlatList
                data={options}
                keyExtractor={(item) => item}
                style={styles.list}
                renderItem={({ item }) => {
                  const on = selected.includes(item);
                  return (
                    <Pressable
                      style={styles.option}
                      onPress={() => onToggle(item)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                    >
                      <View style={[styles.box, on && styles.boxOn]}>{on ? <Text style={styles.tick}>✓</Text> : null}</View>
                      <Text style={styles.optionText}>{item}</Text>
                    </Pressable>
                  );
                }}
              />
            )}
            <View style={styles.actions}>
              <Pressable onPress={onClear} disabled={!active}>
                <Text style={[styles.clear, !active && { opacity: 0.4 }]}>Auswahl löschen</Text>
              </Pressable>
              <Pressable style={styles.done} onPress={() => setOpen(false)}>
                <Text style={styles.doneText}>Fertig</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chip: { backgroundColor: '#0A3C5A', borderRadius: 16, paddingVertical: 6, paddingHorizontal: 14, borderWidth: 1, borderColor: 'transparent' },
  chipActive: { borderColor: '#00A3E0', backgroundColor: 'rgba(0, 163, 224, 0.28)' },
  chipText: { fontSize: 14, color: '#8FB5CF' },
  chipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 24 },
  menu: { backgroundColor: colors.surfaceAlt, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 16, maxHeight: '70%', gap: 10 },
  title: { fontSize: 18, fontWeight: '700' },
  empty: { color: colors.muted, fontSize: 15, paddingVertical: 8 },
  list: { flexGrow: 0 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  tick: { color: '#fff', fontSize: 14, fontWeight: '800' },
  optionText: { flex: 1, fontSize: 16 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  clear: { color: colors.accentText, fontSize: 15, fontWeight: '600' },
  done: { backgroundColor: colors.accent, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 20 },
  doneText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
