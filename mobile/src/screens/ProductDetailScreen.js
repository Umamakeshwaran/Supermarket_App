import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { useCart } from '../context/CartContext';
import { useStock } from '../context/StockContext';
import { Button, FadeIn, PriceRow, ProductImage, Stepper, StockNote } from '../components/ui';
import { colors, font, inr, radius } from '../theme';

export default function ProductDetailScreen({ navigation, route }) {
  const [product, setProduct] = useState(route.params.product);
  const cart = useCart();
  const { stockVersion } = useStock();
  const qty = cart.quantityOf(product.id);

  useEffect(() => {
    navigation.setOptions({ title: product.categoryName || 'Product' });
  }, [navigation, product.categoryName]);

  // Latest price and stock when the screen opens, comes back into view or the branch's stock changes.
  useFocusEffect(
    useCallback(() => {
      let current = true;
      api(`/products/${product.id}`)
        .then((d) => current && setProduct(d.product))
        .catch((e) => {
          // No longer sold at this branch: show it as out of stock.
          if (current && e.status === 404) setProduct((p) => ({ ...p, stock: 0, stockStatus: 'OUT_OF_STOCK' }));
        });
      return () => { current = false; };
    }, [product.id, stockVersion]) // eslint-disable-line react-hooks/exhaustive-deps
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#fff' }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 140 }}>
        <View style={s.hero}>
          <FadeIn><ProductImage product={product} size={220} style={{ backgroundColor: 'transparent' }} /></FadeIn>
          {product.discountPercent > 0 && <View style={s.off}><Text style={s.offText}>{product.discountPercent}% OFF</Text></View>}
        </View>
        <FadeIn delay={100} style={s.body}>
          <Text style={s.name}>{product.name}</Text>
          <Text style={s.unit}>{product.unit}</Text>
          <View style={{ marginTop: 12 }}><PriceRow product={product} large /></View>
          {product.mrp > product.price && <Text style={s.save}>You save {inr(product.mrp - product.price)} (MRP incl. of all taxes)</Text>}
          <View style={{ marginTop: 8 }}><StockNote product={product} /></View>
          {product.description ? (
            <>
              <Text style={s.h}>About this product</Text>
              <Text style={s.desc}>{product.description}</Text>
            </>
          ) : null}
          <View style={s.info}>
            <Text style={s.infoItem}>🚚 Immediate or scheduled delivery</Text>
            <Text style={s.infoItem}>💵 Pay on delivery · Cash or UPI</Text>
            <Text style={s.infoItem}>↩️ Freshness guaranteed — return at doorstep</Text>
          </View>
        </FadeIn>
      </ScrollView>
      <SafeAreaView edges={['bottom']} style={s.footer}>
        <View style={{ flex: 1 }}>
          <Stepper product={product} compact />
        </View>
        {qty > 0 && (
          <Button title={`Go to cart · ${inr(cart.subtotal)}`} onPress={() => navigation.navigate('Tabs', { screen: 'Cart' })} style={{ flex: 1.4 }} />
        )}
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  hero: { backgroundColor: '#f1f8f4', alignItems: 'center', justifyContent: 'center', paddingVertical: 30, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  off: { position: 'absolute', top: 16, left: 16, backgroundColor: colors.accent, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5 },
  offText: { color: colors.onAccent, fontWeight: '900' },
  body: { padding: 20 },
  name: { fontSize: font.xxl, fontWeight: '900', color: colors.ink },
  unit: { fontSize: font.md, color: colors.muted, marginTop: 4 },
  save: { color: colors.primaryDark, fontWeight: '700', marginTop: 4 },
  h: { fontSize: font.lg, fontWeight: '800', color: colors.ink, marginTop: 22, marginBottom: 6 },
  desc: { fontSize: font.md, color: colors.ink2, lineHeight: 24 },
  info: { marginTop: 22, backgroundColor: colors.bg, borderRadius: radius.lg, padding: 16, gap: 10 },
  infoItem: { fontSize: font.md, color: colors.ink2 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#fff', flexDirection: 'row', gap: 12, padding: 16, borderTopWidth: 1, borderTopColor: colors.line, alignItems: 'center' },
});
