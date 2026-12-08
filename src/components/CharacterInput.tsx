import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewProps, type ViewStyle } from 'react-native';
import { Text, TextInput } from '@/components/Themed';
import { colors, FLOATING_BAR_CLEARANCE } from '@/lib/theme';
import type { TextInputInstance, ViewInstance } from 'react-native';

export type CharacterOption = { name: string; speaker: string };

type Rect = { x: number; y: number; width: number; height: number };

type MenuRequest = {
  id: string;
  anchor: Rect; // Position des Eingabefelds in Fensterkoordinaten
  options: CharacterOption[];
  browse: boolean; // true = per Pfeil geöffnet (dann schließt ein Tipp daneben das Menü)
  onPick: (name: string) => void;
  onClose: () => void;
};

type Host = {
  show: (request: MenuRequest) => void;
  hide: (id: string) => void;
};

const HostContext = createContext<Host | null>(null);

const MAX_MENU_HEIGHT = 240;
const ITEM_HEIGHT = 50;
const GAP = 4;
const BOTTOM_MARGIN = 24;

// ---------------------------------------------------------------------------
// DropdownScrollView: ersetzt den normalen ScrollView des Bildschirms. Er zeichnet das Menü
// als Ebene über dem Inhalt. Dadurch schwebt es über den Feldern, statt sie nach unten zu
// schieben, und Tipps auf die Einträge kommen zuverlässig an (auch außerhalb des Feldes).
// ---------------------------------------------------------------------------
export function DropdownScrollView({ children, onScrollBeginDrag, ...rest }: ScrollViewProps) {
  const hostRef = useRef<ViewInstance>(null);
  const requestRef = useRef<MenuRequest | null>(null);
  const [request, setRequestState] = useState<MenuRequest | null>(null);
  const [frame, setFrame] = useState({ x: 0, y: 0, height: 0 });
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const { height: windowHeight } = useWindowDimensions();

  const setRequest = useCallback((next: MenuRequest | null) => {
    requestRef.current = next;
    setRequestState(next);
  }, []);

  const measureHost = useCallback(() => {
    hostRef.current?.measureInWindow((x, y, _width, height) => setFrame({ x, y, height }));
  }, []);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) =>
      setKeyboardHeight(e.endCoordinates.height),
    );
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const host = useMemo<Host>(
    () => ({
      show: (next) => {
        setRequest(next);
        measureHost();
      },
      hide: (id) => {
        if (requestRef.current?.id === id) setRequest(null);
      },
    }),
    [setRequest, measureHost],
  );

  const close = () => {
    requestRef.current?.onClose();
    setRequest(null);
  };

  const pick = (name: string) => {
    const current = requestRef.current;
    setRequest(null);
    current?.onPick(name);
  };

  // Menü-Geometrie: bevorzugt unter dem Feld; ist dort (z. B. wegen der Tastatur) zu wenig Platz,
  // öffnet es sich nach oben.
  let menuStyle: ViewStyle | null = null;
  if (request && request.options.length > 0) {
    const { anchor } = request;
    const belowTop = anchor.y + anchor.height + GAP;
    const spaceBelow =
      windowHeight - keyboardHeight - belowTop - BOTTOM_MARGIN - (keyboardHeight > 0 ? 0 : FLOATING_BAR_CLEARANCE);
    const spaceAbove = anchor.y - GAP - Math.max(frame.y, 8);
    const wanted = Math.min(MAX_MENU_HEIGHT, request.options.length * ITEM_HEIGHT);
    const openUp = spaceBelow < Math.min(wanted, 140) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(80, Math.min(wanted, openUp ? spaceAbove : spaceBelow));
    const left = anchor.x - frame.x;
    menuStyle = openUp
      ? { left, width: anchor.width, maxHeight, bottom: frame.height - (anchor.y - frame.y) + GAP }
      : { left, width: anchor.width, maxHeight, top: belowTop - frame.y };
  }

  return (
    <HostContext.Provider value={host}>
      <View ref={hostRef} style={styles.host} onLayout={measureHost}>
        <ScrollView
          {...rest}
          onScrollBeginDrag={(e) => {
            // Beim Scrollen würde das Menü sonst an der alten Stelle hängen bleiben.
            if (requestRef.current) close();
            onScrollBeginDrag?.(e);
          }}
        >
          {children}
        </ScrollView>

        {request && menuStyle ? (
          <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            {request.browse ? <Pressable style={StyleSheet.absoluteFill} onPress={close} /> : null}
            <View style={[styles.menu, menuStyle]}>
              <ScrollView
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
                style={styles.menuScroll}
              >
                {request.options.map((o) => (
                  <Pressable key={o.name} style={styles.item} onPress={() => pick(o.name)}>
                    <Text style={styles.itemName}>{o.name}</Text>
                    {o.speaker ? <Text style={styles.itemSub}>{o.speaker}</Text> : null}
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </View>
        ) : null}
      </View>
    </HostContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// CharacterInput: Textfeld, das beim Tippen Charaktere der Folge vorschlägt. Über den Pfeil
// (▾) lässt sich die ganze Liste öffnen. Freie Eingaben bleiben möglich.
// Muss innerhalb eines DropdownScrollView stehen, sonst gibt es keine Vorschläge.
// ---------------------------------------------------------------------------
type Props = {
  value: string;
  onChangeText: (text: string) => void;
  options: CharacterOption[];
  placeholder?: string;
};

export function CharacterInput({ value, onChangeText, options, placeholder }: Props) {
  const host = useContext(HostContext);
  const id = useId();
  const wrapperRef = useRef<ViewInstance>(null);
  const inputRef = useRef<TextInputInstance>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChangeRef = useRef(onChangeText);
  useEffect(() => {
    onChangeRef.current = onChangeText;
  }, [onChangeText]);

  const [open, setOpen] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [anchor, setAnchor] = useState<Rect | null>(null);

  const visible = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (browse || !q) return options;
    return options.filter((o) => o.name.toLowerCase().includes(q));
  }, [options, value, browse]);

  // Steht schon genau ein passender Name im Feld, braucht es keine Liste mehr.
  const alreadyChosen =
    !browse && visible.length === 1 && visible[0].name.toLowerCase() === value.trim().toLowerCase();

  const measure = useCallback(() => {
    wrapperRef.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  }, []);

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  const close = useCallback(() => {
    setOpen(false);
    setBrowse(false);
  }, []);

  // Kurze Verzögerung beim Verlassen des Feldes, damit ein Tipp auf einen Eintrag noch ankommt.
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(close, 200);
  };

  const pick = useCallback(
    (name: string) => {
      cancelClose();
      onChangeRef.current(name);
      close();
      inputRef.current?.blur();
    },
    [close],
  );

  // Menü an die Ebene des Bildschirms melden oder wieder entfernen.
  const showMenu = open && !alreadyChosen && visible.length > 0 && anchor !== null;
  useEffect(() => {
    if (!host) return;
    if (showMenu && anchor) {
      host.show({ id, anchor, options: visible, browse, onPick: pick, onClose: close });
    } else {
      host.hide(id);
    }
  }, [host, id, showMenu, anchor, visible, browse, pick, close]);

  useEffect(() => {
    return () => host?.hide(id);
  }, [host, id]);

  // Die Tastatur verschiebt den Inhalt; danach die Position des Feldes neu messen.
  useEffect(() => {
    if (!open) return;
    const sub = Keyboard.addListener('keyboardDidShow', () => setTimeout(measure, 120));
    return () => sub.remove();
  }, [open, measure]);

  return (
    <View ref={wrapperRef} collapsable={false} style={styles.row}>
      <TextInput
        ref={inputRef}
        style={[styles.input, { flex: 1 }]}
        value={value}
        placeholder={placeholder}
        autoCorrect={false}
        onChangeText={(text) => {
          setBrowse(false);
          setOpen(true);
          measure();
          onChangeText(text);
        }}
        onFocus={() => {
          cancelClose();
          setBrowse(false);
          setOpen(true);
          measure();
          setTimeout(measure, 400);
        }}
        onBlur={scheduleClose}
      />
      {options.length > 0 ? (
        <Pressable
          style={styles.chevron}
          accessibilityLabel="Alle Charaktere anzeigen"
          onPress={() => {
            cancelClose();
            if (open && browse) {
              close();
            } else {
              setOpen(true);
              setBrowse(true);
              measure();
            }
          }}
        >
          <Text style={styles.chevronText}>{open && browse ? '▴' : '▾'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  host: { flex: 1, backgroundColor: colors.background },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, borderRadius: 10, padding: 10, fontSize: 16 },
  chevron: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronText: { fontSize: 16, color: colors.accentText },
  menu: {
    position: 'absolute',
    backgroundColor: colors.surfaceAlt,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  menuScroll: { borderRadius: 12 },
  item: {
    minHeight: ITEM_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  itemName: { fontSize: 16 },
  itemSub: { fontSize: 12, color: colors.muted, marginTop: 1 },
});
