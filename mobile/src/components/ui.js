import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { colors, font, inr, radius, shadow, STATUS } from '../theme';
import { useCart } from '../context/CartContext';

/** Pressable that gently scales down on press. */
const OUTER_KEYS = ['width', 'minWidth', 'maxWidth', 'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf',
  'margin', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHorizontal', 'marginVertical'];

export function Tap({ style, children, onPress, disabled, accessibilityLabel, hitSlop, dimWhenDisabled = true }) {
  const scale = useRef(new Animated.Value(1)).current;
  // Layout keys (width: '48%', flex, margins) must sit on the outer Pressable, otherwise the item
  // shrinks to its content inside rows and grids. Everything else styles the animated inner view.
  const flat = StyleSheet.flatten(style) || {};
  const outer = {};
  const inner = {};
  for (const [k, v] of Object.entries(flat)) (OUTER_KEYS.includes(k) ? outer : inner)[k] = v;
  if (outer.width !== undefined || outer.flex !== undefined || outer.flexGrow !== undefined) inner.flexGrow = 1;
  const to = (v) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => to(0.96)}
      onPressOut={() => to(1)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={hitSlop}
      style={outer}
    >
      <Animated.View style={[inner, { transform: [{ scale }] }, disabled && dimWhenDisabled && { opacity: 0.5 }]}>{children}</Animated.View>
    </Pressable>
  );
}

export function FadeIn({ children, delay = 0, style }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 350, delay, useNativeDriver: true }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

export function Button({ title, onPress, variant = 'primary', loading, disabled, style, icon, small }) {
  const v = styles[`btn_${variant}`];
  return (
    <Tap onPress={onPress} disabled={disabled || loading} style={[styles.btn, small && styles.btnSmall, v, style]} accessibilityLabel={title}>
      {loading ? (
        <ActivityIndicator color={variant === 'primary' || variant === 'danger' ? '#fff' : colors.primary} />
      ) : (
        <Text style={[styles.btnText, small && { fontSize: font.sm }, styles[`btnText_${variant}`]]}>
          {icon ? `${icon}  ` : ''}{title}
        </Text>
      )}
    </Tap>
  );
}

export function Input({ label, error, style, right, ...props }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ marginBottom: 14 }, style]}>
      {label && <Text style={styles.label}>{label}</Text>}
      <View style={[styles.inputWrap, focus && styles.inputFocus, error && { borderColor: colors.red }]}>
        <TextInput
          placeholderTextColor={colors.muted}
          style={styles.input}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          {...props}
        />
        {right}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

/**
 * Product photo. expo-image keeps photos in memory and on disk (no re-download when you come back),
 * decodes them at the size shown instead of full resolution, and fades them in.
 * Images are only fetched once the card is rendered: lists render on demand, and Home's lower
 * sections wait for LazyView (below), so photos below the fold load as you scroll to them.
 */
export function ProductImage({ product, size = 90, style }) {
  const [failed, setFailed] = useState(false);
  return (
    <View style={[styles.imgBox, { width: size, height: size, borderRadius: size * 0.22 }, style]}>
      {product.imageUrl && !failed ? (
        <Image
          source={{ uri: product.imageUrl }}
          style={{ width: '100%', height: '100%' }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={150}
          recyclingKey={String(product.id ?? product.imageUrl)}
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text style={{ fontSize: size * 0.55 }}>{product.emoji || '🛒'}</Text>
      )}
    </View>
  );
}

export function Stepper({ product, compact }) {
  const cart = useCart();
  const qty = cart.quantityOf(product.id);
  const out = product.stock <= 0;
  if (out) {
    return (
      <View style={[styles.addBtn, styles.addBtnDisabled, compact && styles.addCompact]}>
        <Text style={[styles.addText, { color: colors.muted }]}>Sold out</Text>
      </View>
    );
  }
  if (!qty) {
    return (
      <Tap onPress={() => cart.add(product)} style={[styles.addBtn, compact && styles.addCompact]} accessibilityLabel={`Add ${product.name} to cart`}>
        <Text style={styles.addText}>ADD</Text>
      </Tap>
    );
  }
  const atMax = qty >= cart.maxFor(product);
  return (
    <View style={[styles.stepper, compact && styles.addCompact]}>
      <Pressable onPress={() => cart.decrement(product.id)} hitSlop={8} style={styles.stepBtn} accessibilityLabel="Decrease quantity">
        <Text style={styles.stepText}>{qty === 1 ? '🗑' : '−'}</Text>
      </Pressable>
      <Text style={styles.stepQty}>{qty}</Text>
      <Pressable onPress={() => cart.add(product)} hitSlop={8} style={styles.stepBtn} disabled={atMax} accessibilityLabel="Increase quantity">
        <Text style={[styles.stepText, atMax && { opacity: 0.4 }]}>+</Text>
      </Pressable>
    </View>
  );
}

export function PriceRow({ product, large }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
      <Text style={[styles.price, large && { fontSize: font.xxl }]}>{inr(product.price)}</Text>
      {product.mrp > product.price && <Text style={styles.mrp}>{inr(product.mrp)}</Text>}
    </View>
  );
}

export function StockNote({ product }) {
  if (product.stock <= 0) return <Text style={[styles.stockNote, { color: colors.red }]}>Out of stock</Text>;
  if (product.stockStatus === 'LOW_STOCK') return <Text style={[styles.stockNote, { color: colors.amber }]}>Only {product.stock} left</Text>;
  return <Text style={[styles.stockNote, { color: colors.primaryDark }]}>In stock · {product.stock} available</Text>;
}

export function ProductCard({ product, onPress, width }) {
  return (
    <Tap onPress={onPress} style={[styles.card, width && { width }]} accessibilityLabel={product.name}>
      {product.discountPercent > 0 && (
        <View style={styles.discount}><Text style={styles.discountText}>{product.discountPercent}% OFF</Text></View>
      )}
      <View style={{ alignItems: 'center', paddingVertical: 6 }}>
        <ProductImage product={product} size={96} />
      </View>
      <Text style={styles.cardName} numberOfLines={2}>{product.name}</Text>
      <Text style={styles.unit}>{product.unit}</Text>
      <StockNote product={product} />
      <View style={styles.cardFoot}>
        <View style={{ flex: 1 }}><PriceRow product={product} /></View>
      </View>
      <Stepper product={product} />
    </Tap>
  );
}

export function StatusPill({ status }) {
  const s = STATUS[status] || { label: status, color: colors.ink2, bg: colors.line, icon: '' };
  return (
    <View style={[styles.pill, { backgroundColor: s.bg }]}>
      <Text style={[styles.pillText, { color: s.color }]}>{s.icon} {s.label}</Text>
    </View>
  );
}

export function Empty({ icon = '🛒', title, subtitle, action }) {
  return (
    <FadeIn style={styles.empty}>
      <Text style={{ fontSize: 64 }}>{icon}</Text>
      <Text style={styles.emptyTitle}>{title}</Text>
      {subtitle ? <Text style={styles.emptySub}>{subtitle}</Text> : null}
      {action}
    </FadeIn>
  );
}

export function Loading() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export function ErrorNote({ message, onRetry }) {
  if (!message) return null;
  return (
    <View style={styles.errorBox}>
      <Text style={{ color: colors.red, flex: 1, fontSize: font.sm }}>{message}</Text>
      {onRetry && <Text onPress={onRetry} style={{ color: colors.primary, fontWeight: '700' }}>Retry</Text>}
    </View>
  );
}

export function Section({ title, action, onAction, children, style }) {
  return (
    <View style={[{ marginTop: 22 }, style]}>
      <View style={styles.sectionHead}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {action && <Text onPress={onAction} style={styles.sectionAction}>{action} ›</Text>}
      </View>
      {children}
    </View>
  );
}

export function CartBar({ onPress }) {
  const cart = useCart();
  const y = useRef(new Animated.Value(100)).current;
  useEffect(() => {
    Animated.spring(y, { toValue: cart.count ? 0 : 100, useNativeDriver: true, bounciness: 8 }).start();
  }, [cart.count, y]);
  return (
    <Animated.View pointerEvents={cart.count ? 'auto' : 'none'} style={[styles.cartBar, { transform: [{ translateY: y }] }]}>
      <Tap onPress={onPress} style={styles.cartBarInner} accessibilityLabel="View cart">
        <View>
          <Text style={styles.cartBarCount}>{cart.count} item{cart.count === 1 ? '' : 's'}</Text>
          <Text style={styles.cartBarTotal}>{inr(cart.subtotal)}</Text>
        </View>
        <Text style={styles.cartBarCta}>View cart  ›</Text>
      </Tap>
    </Animated.View>
  );
}

export const styles = StyleSheet.create({
  btn: { borderRadius: radius.md, paddingVertical: 15, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: radius.sm },
  btn_primary: { backgroundColor: colors.primary, ...shadow, shadowColor: colors.primary, shadowOpacity: 0.3 },
  btn_secondary: { backgroundColor: colors.primarySoft },
  btn_outline: { borderWidth: 1.5, borderColor: colors.line, backgroundColor: '#fff' },
  btn_danger: { backgroundColor: colors.red },
  btnText: { fontSize: font.md, fontWeight: '700' },
  btnText_primary: { color: '#fff' },
  btnText_secondary: { color: colors.primaryDark },
  btnText_outline: { color: colors.ink },
  btnText_danger: { color: '#fff' },
  label: { fontSize: font.sm, fontWeight: '600', color: colors.ink2, marginBottom: 6 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.md, backgroundColor: '#fff', paddingHorizontal: 14 },
  inputFocus: { borderColor: colors.primary },
  input: { flex: 1, fontSize: font.md, paddingVertical: 13, color: colors.ink },
  error: { color: colors.red, fontSize: font.xs, marginTop: 4 },
  imgBox: { backgroundColor: '#f1f8f4', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  addBtn: { marginTop: 10, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.primarySoft, borderRadius: radius.sm, paddingVertical: 9, alignItems: 'center' },
  addBtnDisabled: { borderColor: colors.line, backgroundColor: '#f3f4f6' },
  addCompact: { marginTop: 0, minWidth: 96 },
  addText: { color: colors.primaryDark, fontWeight: '800', fontSize: font.sm, letterSpacing: 0.5 },
  stepper: { marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: 4 },
  stepBtn: { paddingVertical: 8, paddingHorizontal: 12 },
  stepText: { color: '#fff', fontSize: font.lg, fontWeight: '800' },
  stepQty: { color: '#fff', fontSize: font.md, fontWeight: '800' },
  price: { fontSize: font.lg, fontWeight: '800', color: colors.ink },
  mrp: { fontSize: font.sm, color: colors.muted, textDecorationLine: 'line-through' },
  stockNote: { fontSize: font.xs, fontWeight: '600', marginTop: 2 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 12, ...shadow },
  cardName: { fontSize: font.md, fontWeight: '700', color: colors.ink, marginTop: 4, minHeight: 40 },
  unit: { fontSize: font.xs, color: colors.muted, marginTop: 2 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  discount: { position: 'absolute', top: 10, left: 10, zIndex: 2, backgroundColor: colors.accent, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 3 },
  discountText: { color: colors.onAccent, fontSize: 11, fontWeight: '800' },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  pillText: { fontSize: font.xs, fontWeight: '700' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: 40, gap: 8, flex: 1 },
  emptyTitle: { fontSize: font.xl, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  emptySub: { fontSize: font.md, color: colors.muted, textAlign: 'center', marginBottom: 12 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40 },
  errorBox: { flexDirection: 'row', gap: 10, backgroundColor: colors.redSoft, padding: 12, borderRadius: radius.md, margin: 16, alignItems: 'center' },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, marginBottom: 12 },
  sectionTitle: { fontSize: font.xl, fontWeight: '800', color: colors.ink },
  sectionAction: { fontSize: font.sm, fontWeight: '700', color: colors.primary },
  cartBar: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  cartBarInner: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', ...shadow, shadowOpacity: 0.25 },
  cartBarCount: { color: '#d1fae5', fontSize: font.sm, fontWeight: '600' },
  cartBarTotal: { color: '#fff', fontSize: font.lg, fontWeight: '800' },
  cartBarCta: { color: '#fff', fontSize: font.md, fontWeight: '800' },
});

// ---------- Lazy rendering below the fold ----------
// A ScrollView reports how far down the user can see; each LazyView renders its children (and so
// starts loading their images) only when it comes within one screen of the visible area.
const LazyContext = createContext(null);

/** Use in a screen: spread `scrollProps` on the ScrollView and wrap it in <LazyProvider value={lazy}>. */
export function useLazyScroll() {
  const { height } = useWindowDimensions();
  const [visibleBottom, setVisibleBottom] = useState(height * 2); // first two screens render at once
  const onScroll = useCallback(
    (e) => {
      const { contentOffset, layoutMeasurement } = e.nativeEvent;
      const bottom = contentOffset.y + layoutMeasurement.height + height; // look one screen ahead
      setVisibleBottom((prev) => (bottom > prev + 50 ? bottom : prev)); // only ever grows
    },
    [height]
  );
  return { visibleBottom, scrollProps: { onScroll, scrollEventThrottle: 100 } };
}

export const LazyProvider = LazyContext.Provider;

export function LazyView({ children, placeholderHeight = 260, style }) {
  const lazy = useContext(LazyContext);
  const [y, setY] = useState(null);
  const [shown, setShown] = useState(!lazy);
  useEffect(() => {
    if (!shown && lazy && y !== null && y < lazy.visibleBottom) setShown(true);
  }, [shown, lazy, y]);
  return (
    <View style={[!shown && { minHeight: placeholderHeight }, style]} onLayout={(e) => y === null && setY(e.nativeEvent.layout.y)}>
      {shown ? children : null}
    </View>
  );
}
