import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStock } from '../context/StockContext';
import { colors, font, radius, shadow } from '../theme';

/** Tells the customer which cart items changed because of new stock. Floats over any screen, or sits `inline` in a sheet. */
export default function StockNotice({ inline, onViewCart }) {
  const { notices, dismiss } = useStock();
  const insets = useSafeAreaInsets();
  if (!notices.length) return null;
  const shown = notices.slice(0, 3);
  return (
    <View style={[s.box, inline ? s.inline : [s.floating, { top: insets.top + 8 }]]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <View style={{ flex: 1, paddingVertical: 12 }}>
        <Text style={s.title}>Your cart was updated</Text>
        {shown.map((n) => <Text key={n.id} style={s.text}>{n.text}</Text>)}
        {notices.length > shown.length ? <Text style={s.text}>and {notices.length - shown.length} more</Text> : null}
        {onViewCart ? (
          <Pressable onPress={() => { dismiss(); onViewCart(); }} style={s.link} accessibilityRole="button"><Text style={s.linkText}>View cart ›</Text></Pressable>
        ) : null}
      </View>
      <Pressable onPress={dismiss} style={s.close} accessibilityRole="button" accessibilityLabel="Close message"><Text style={s.closeText}>✕</Text></Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: 'row', backgroundColor: '#fff8e6', borderWidth: 1, borderColor: colors.accent, borderRadius: radius.md, paddingLeft: 14 },
  floating: { position: 'absolute', left: 12, right: 12, zIndex: 50, ...shadow, shadowOpacity: 0.2, elevation: 8 },
  inline: { marginTop: 8 },
  title: { fontSize: font.md, fontWeight: '800', color: colors.ink, marginBottom: 2 },
  text: { fontSize: font.sm, color: colors.ink, marginTop: 2 },
  link: { minHeight: 36, justifyContent: 'flex-end' },
  linkText: { color: colors.primaryDark, fontWeight: '800', fontSize: font.sm },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 18, color: colors.ink2, fontWeight: '800' },
});
