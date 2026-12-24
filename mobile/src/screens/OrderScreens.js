import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Alert, Animated, FlatList, Linking, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { api } from '../api';
import useLive from '../useLive';
import { useCart } from '../context/CartContext';
import { useStock } from '../context/StockContext';
import { Button, Empty, ErrorNote, FadeIn, Loading, ProductImage, StatusPill, Tap } from '../components/ui';
import { colors, dateLabel, dateTime, font, inr, radius, shadow, STATUS, STATUS_FLOW } from '../theme';

function deliveryText(o) {
  return o.deliveryType === 'IMMEDIATE'
    ? `⚡ Immediate · about ${o.etaMinutes} min`
    : `📅 ${dateLabel(o.deliveryDate)} · ${o.slotLabel}`;
}

export function OrderSuccessScreen({ navigation, route }) {
  const { order } = route.params;
  const scale = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, bounciness: 14 }).start();
  }, [scale]);
  return (
    <SafeAreaView style={s.success}>
      <Animated.View style={[s.tick, { transform: [{ scale }] }]}><Text style={{ fontSize: 64 }}>✅</Text></Animated.View>
      <FadeIn delay={200} style={{ alignItems: 'center' }}>
        <Text style={s.successTitle}>Order placed!</Text>
        <Text style={s.successSub}>Thank you. The store has been notified.</Text>
        <View style={s.successCard}>
          <Text style={s.muted}>Order ID</Text>
          <Text style={s.orderNo} selectable>{order.orderNo}</Text>
          {order.branch && <Text style={s.successLine}>🏬 From {order.branch.name}</Text>}
          <Text style={s.successLine}>{deliveryText(order)}</Text>
          <Text style={s.successLine}>💵 Pay {inr(order.total)} on delivery ({order.paymentPreference === 'UPI' ? 'UPI' : 'Cash'})</Text>
        </View>
      </FadeIn>
      <View style={{ alignSelf: 'stretch', gap: 10, padding: 20 }}>
        <Button title="Track order" onPress={() => navigation.replace('OrderDetail', { id: order.id })} />
        <Button title="Continue shopping" variant="outline" onPress={() => navigation.navigate('Tabs', { screen: 'Home' })} />
      </View>
    </SafeAreaView>
  );
}

export function OrdersScreen({ navigation }) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = await api('/orders');
      setOrders(d.orders);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const focused = useIsFocused();
  const waiting = (orders || []).some((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
  useLive(focused && waiting, { 'order:updated': load }, load, 30000);

  const active = (orders || []).filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
  const past = (orders || []).filter((o) => ['DELIVERED', 'CANCELLED'].includes(o.status));
  const data = [
    ...(active.length ? [{ header: 'Current orders' }, ...active] : []),
    ...(past.length ? [{ header: 'Order history' }, ...past] : []),
  ];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <Text style={s.title}>My Orders</Text>
      <ErrorNote message={error} onRetry={load} />
      {!orders && !error ? <Loading /> : (
        <FlatList
          data={data}
          keyExtractor={(o, i) => (o.header ? `h${i}` : String(o.id))}
          contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={<Empty icon="🧾" title="No orders yet" subtitle="Your orders will appear here" action={<Button title="Shop now" onPress={() => navigation.navigate('Home')} />} />}
          renderItem={({ item: o }) =>
            o.header ? (
              <Text style={s.group}>{o.header}</Text>
            ) : (
              <Tap onPress={() => navigation.navigate('OrderDetail', { id: o.id })} style={s.orderCard} accessibilityLabel={`Order ${o.orderNo}`}>
                <View style={s.rowBetween}>
                  <Text style={s.cardNo}>{o.orderNo}</Text>
                  <StatusPill status={o.status} />
                </View>
                <Text style={s.cardMeta}>{dateTime(o.createdAt)} · {o.itemCount} item{o.itemCount === 1 ? '' : 's'}{o.branchName ? ` · 🏬 ${o.branchName}` : ''}</Text>
                <View style={s.emojiRow}>
                  {o.items.slice(0, 6).map((i) => <ProductImage key={i.id} product={i} size={36} />)}
                  {o.items.length > 6 && <Text style={s.muted}>+{o.items.length - 6}</Text>}
                </View>
                <View style={s.rowBetween}>
                  <Text style={s.cardMeta}>{deliveryText(o)}</Text>
                  <Text style={s.cardTotal}>{inr(o.total)}</Text>
                </View>
                {o.status === 'OUT_FOR_DELIVERY' ? <Button title="Track Delivery" icon="🛵" onPress={() => navigation.navigate('TrackDelivery', { id: o.id })} /> : null}
              </Tap>
            )
          }
        />
      )}
    </SafeAreaView>
  );
}

export function OrderDetailScreen({ navigation, route }) {
  const { id } = route.params;
  const [order, setOrder] = useState(null);
  const [store, setStore] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cart = useCart();
  const { refreshCart } = useStock();

  const load = useCallback(async () => {
    try {
      const d = await api(`/orders/${id}`);
      setOrder(d.order);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => { api('/store').then(setStore).catch(() => {}); }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Status changes appear at once while the order is in progress.
  useLive(!!order && !['DELIVERED', 'CANCELLED'].includes(order.status), { 'order:updated': ({ order: o }) => { if (o?.id === id) load(); } }, load, 20000);

  if (!order) return error ? <ErrorNote message={error} onRetry={load} /> : <Loading />;

  const cancel = () =>
    Alert.alert('Cancel order?', 'Are you sure you want to cancel this order?', [
      { text: 'No', style: 'cancel' },
      {
        text: 'Yes, cancel',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          const before = order;
          setOrder({ ...order, status: 'CANCELLED' }); // optimistic
          try {
            const d = await api(`/orders/${id}/cancel`, { method: 'POST', body: { reason: 'Cancelled by customer from app' } });
            setOrder({ ...before, ...d.order });
          } catch (e) {
            setOrder(before);
            Alert.alert('Could not cancel', e.message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);

  const reorder = () => {
    let added = 0;
    for (const i of order.items) {
      if (!i.productId) continue;
      for (let n = 0; n < i.quantity; n++) {
        cart.add({ id: i.productId, name: i.name, price: i.price, mrp: i.mrp, unit: i.unit, emoji: i.emoji, imageUrl: i.imageUrl, stock: 999, maxPerOrder: 100 });
      }
      added++;
    }
    if (!added) return;
    navigation.navigate('Tabs', { screen: 'Cart' });
    // Today's prices and stock instead of the old order's.
    setTimeout(() => refreshCart().catch(() => {}), 300);
  };

  const stepIndex = STATUS_FLOW.indexOf(order.status);
  const cancelled = order.status === 'CANCELLED';
  const a = order.address;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
      <View style={s.panel}>
        <View style={s.rowBetween}>
          <Text style={s.cardNo} selectable>{order.orderNo}</Text>
          <StatusPill status={order.status} />
        </View>
        <Text style={s.cardMeta}>Placed {dateTime(order.createdAt)}</Text>
        {order.status === 'OUT_FOR_DELIVERY' ? (
          <>
            <Button title="Track Delivery" icon="🛵" onPress={() => navigation.navigate('TrackDelivery', { id })} style={{ marginTop: 10 }} />
            {order.partnerName ? <Text style={[s.cardMeta, { marginTop: 6 }]}>{order.partnerName} is bringing your order</Text> : null}
          </>
        ) : null}
        {order.branch && <Text style={[s.cardMeta, { marginTop: 4 }]}>🏬 {order.branch.name} · {order.branch.area || order.branch.city}{order.branch.phone ? ` · 📞 ${order.branch.phone}` : ''}</Text>}
        <View style={{ flexDirection: 'row', gap: 18, marginTop: 6 }}>
          <Text style={s.inlineLink} onPress={() => navigation.navigate('Invoice', { order })}>🧾 View invoice</Text>
          {order.branch?.mapsUrl ? <Text style={s.inlineLink} onPress={() => Linking.openURL(order.branch.mapsUrl)}>🧭 Branch location</Text> : null}
        </View>
        <Text style={[s.cardMeta, { marginTop: 4 }]}>{deliveryText(order)}</Text>
        {cancelled ? (
          <View style={s.cancelBox}><Text style={{ color: colors.red, fontWeight: '700' }}>This order was cancelled{order.cancelReason ? `: ${order.cancelReason}` : ''}</Text></View>
        ) : (
          <View style={{ marginTop: 16 }}>
            {STATUS_FLOW.map((st, i) => {
              const done = i <= stepIndex;
              const time = order.history?.find((h) => h.status === st)?.at;
              return (
                <View key={st} style={s.step}>
                  <View style={{ alignItems: 'center' }}>
                    <View style={[s.dot, done && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                      {done && <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>✓</Text>}
                    </View>
                    {i < STATUS_FLOW.length - 1 && <View style={[s.line, i < stepIndex && { backgroundColor: colors.primary }]} />}
                  </View>
                  <View style={{ flex: 1, paddingBottom: 14 }}>
                    <Text style={[s.stepLabel, !done && { color: colors.muted }]}>{STATUS[st].icon} {STATUS[st].step}</Text>
                    {time && <Text style={s.muted}>{dateTime(time)}</Text>}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {!cancelled && (
        <View style={s.panel}>
          <Text style={s.panelTitle}>Payment</Text>
          {order.paymentStatus === 'PAID' ? (
            <Text style={s.payDone}>✅ Paid {inr(order.total)} via {order.paymentMethod}</Text>
          ) : (
            <>
              <Text style={s.body}>Pay <Text style={{ fontWeight: '900' }}>{inr(order.total)}</Text> on delivery by {order.paymentPreference === 'UPI' ? 'UPI' : 'cash'}.</Text>
              <Text style={s.muted}>Payment status: Pending</Text>
              {order.paymentPreference === 'UPI' && store?.upiId ? (
                <Tap onPress={() => Clipboard.setStringAsync(store.upiId).then(() => Alert.alert('Copied', `UPI ID ${store.upiId} copied`))} style={s.upi}>
                  <Text style={s.body}>Store UPI ID: <Text style={{ fontWeight: '800' }}>{store.upiId}</Text></Text>
                  <Text style={{ color: colors.primary, fontWeight: '800' }}>Copy</Text>
                </Tap>
              ) : null}
            </>
          )}
        </View>
      )}

      <View style={s.panel}>
        <Text style={s.panelTitle}>Items</Text>
        {order.items.map((i) => (
          <View key={i.id} style={s.itemRow}>
            <ProductImage product={i} size={44} />
            <View style={{ flex: 1 }}>
              <Text style={s.body} numberOfLines={1}>{i.name}</Text>
              <Text style={s.muted}>{i.unit} · {i.quantity} × {inr(i.price)}</Text>
            </View>
            <Text style={s.body}>{inr(i.lineTotal)}</Text>
          </View>
        ))}
        <View style={s.divider} />
        <View style={s.rowBetween}><Text style={s.body}>Items total</Text><Text style={s.body}>{inr(order.subtotal)}</Text></View>
        {order.savings > 0 && <View style={s.rowBetween}><Text style={[s.body, { color: colors.primaryDark }]}>You saved</Text><Text style={[s.body, { color: colors.primaryDark }]}>{inr(order.savings)}</Text></View>}
        <View style={s.rowBetween}><Text style={s.body}>Delivery charge</Text><Text style={s.body}>{order.deliveryCharge ? inr(order.deliveryCharge) : 'FREE'}</Text></View>
        <View style={[s.rowBetween, { marginTop: 6 }]}><Text style={s.grand}>Total</Text><Text style={s.grand}>{inr(order.total)}</Text></View>
      </View>

      <View style={s.panel}>
        <Text style={s.panelTitle}>Delivery address</Text>
        <Text style={s.body}>{order.contactName} · {order.contactMobile}</Text>
        <Text style={s.muted}>{[a.line1, a.line2, a.landmark && `Near ${a.landmark}`].filter(Boolean).join(', ')}</Text>
        <Text style={s.muted}>{a.city}, {a.state} – {a.pincode}</Text>
        {!['DELIVERED', 'CANCELLED'].includes(order.status) ? (
          <Tap onPress={() => navigation.navigate('PinPicker', { orderId: id })} style={{ minHeight: 44, justifyContent: 'center' }} accessibilityLabel="Mark your door on the map">
            <Text style={s.inlineLink}>📍 {order.pin ? 'Door marked on the map · change' : 'Mark your door on the map for live arrival times'}</Text>
          </Tap>
        ) : null}
      </View>

      {['PENDING', 'CONFIRMED'].includes(order.status) && <Button title="Cancel order" variant="outline" onPress={cancel} loading={busy} />}
      {['DELIVERED', 'CANCELLED'].includes(order.status) && <Button title="🔁 Order again" variant="secondary" onPress={reorder} />}
      {store?.phone && <Text style={[s.muted, { textAlign: 'center' }]}>Need help? Call the store: {store.phone}</Text>}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  inlineLink: { color: colors.primary, fontWeight: '800', fontSize: font.sm },
  invBrand: { fontSize: font.xl, fontWeight: '900', color: colors.primary },
  invBranch: { fontSize: font.md, fontWeight: '800', color: colors.ink, marginTop: 2 },
  invHead: { fontSize: font.xs, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', marginBottom: 4 },
  invText: { fontSize: font.md, color: colors.ink },
  invRule: { height: 1, backgroundColor: colors.line, marginVertical: 8 },
  invTotal: { fontSize: font.lg, fontWeight: '900', color: colors.ink },
  title: { fontSize: font.xxl, fontWeight: '900', color: colors.ink, paddingHorizontal: 16, paddingTop: 8 },
  group: { fontSize: font.sm, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', letterSpacing: 1, marginTop: 6 },
  orderCard: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, gap: 8, ...shadow, shadowOpacity: 0.05 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  cardNo: { fontSize: font.md, fontWeight: '900', color: colors.ink, letterSpacing: 0.3 },
  cardMeta: { fontSize: font.sm, color: colors.ink2, flexShrink: 1 },
  cardTotal: { fontSize: font.lg, fontWeight: '900', color: colors.ink },
  emojiRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  muted: { color: colors.muted, fontSize: font.sm },
  panel: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, gap: 4, ...shadow, shadowOpacity: 0.04 },
  panelTitle: { fontSize: font.lg, fontWeight: '800', color: colors.ink, marginBottom: 6 },
  body: { fontSize: font.md, color: colors.ink },
  step: { flexDirection: 'row', gap: 12 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  line: { width: 2, flex: 1, backgroundColor: colors.line, marginVertical: 2 },
  stepLabel: { fontSize: font.md, fontWeight: '700', color: colors.ink },
  cancelBox: { backgroundColor: colors.redSoft, padding: 12, borderRadius: radius.md, marginTop: 12 },
  payDone: { fontSize: font.md, color: colors.primaryDark, fontWeight: '800' },
  upi: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: colors.bg, borderRadius: radius.md, padding: 12, marginTop: 8 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 8 },
  grand: { fontSize: font.lg, fontWeight: '900', color: colors.ink },
  success: { flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  tick: { width: 120, height: 120, borderRadius: 60, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  successTitle: { fontSize: 30, fontWeight: '900', color: colors.ink, marginTop: 18 },
  successSub: { fontSize: font.md, color: colors.ink2, marginTop: 4 },
  successCard: { marginTop: 20, backgroundColor: colors.bg, borderRadius: radius.lg, padding: 18, alignItems: 'center', gap: 6, minWidth: 300 },
  orderNo: { fontSize: font.xl, fontWeight: '900', color: colors.primaryDark, letterSpacing: 1 },
  successLine: { fontSize: font.md, color: colors.ink },
});

/** Order invoice with the branch's details; can be shared (WhatsApp, email, …) as text. */
export function InvoiceScreen({ route }) {
  const o = route.params.order;
  const b = o.branch || {};
  const a = o.address || {};
  const paid = o.paymentStatus === 'PAID';
  const payText = paid
    ? `Paid by ${o.paymentMethod === 'UPI' ? 'UPI' : 'cash'}`
    : `To pay on delivery (${o.paymentPreference === 'UPI' ? 'UPI' : 'Cash'})`;
  const branchLines = [b.name && `${b.name}${b.code ? ` (Branch ${b.code})` : ''}`, [b.address, b.area && !String(b.address || '').includes(b.area) ? b.area : null, b.city].filter(Boolean).join(', ') + (b.pincode ? ` – ${b.pincode}` : ''), b.phone && `Phone ${b.phone}`].filter(Boolean);
  const share = () => {
    const lines = [
      `Mohana Mart · Order invoice ${o.orderNo}`,
      dateTime(o.createdAt),
      ...branchLines,
      '',
      ...o.items.map((i) => `${i.quantity} × ${i.name}${i.unit ? ` (${i.unit})` : ''} = ${inr(i.lineTotal)}`),
      '',
      `Items total: ${inr(o.subtotal)}`,
      `Delivery: ${o.deliveryCharge ? inr(o.deliveryCharge) : 'FREE'}`,
      `Total: ${inr(o.total)}`,
      payText,
      '',
      `Deliver to: ${o.contactName}, ${[a.line1, a.line2, a.city].filter(Boolean).join(', ')} – ${a.pincode}`,
    ];
    Share.share({ title: `Invoice ${o.orderNo}`, message: lines.join('\n') }).catch(() => {});
  };
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}>
      <View style={s.panel}>
        <Image source={require('../../assets/logo.png')} style={{ width: 130, height: 116, marginLeft: -4, marginBottom: 8 }} resizeMode="contain" accessibilityLabel="Mohana Mart" />
        {branchLines.map((l, i) => <Text key={i} style={i ? s.cardMeta : s.invBranch}>{l}</Text>)}
        <View style={[s.rowBetween, { marginTop: 12 }]}>
          <View>
            <Text style={s.muted}>Order invoice</Text>
            <Text style={s.cardNo} selectable>{o.orderNo}</Text>
          </View>
          <Text style={s.muted}>{dateTime(o.createdAt)}</Text>
        </View>
      </View>
      <View style={s.panel}>
        <Text style={s.invHead}>Deliver to</Text>
        <Text style={s.invText}>{o.contactName} · {o.contactMobile}</Text>
        <Text style={s.cardMeta}>{[a.line1, a.line2, a.landmark && `Near ${a.landmark}`].filter(Boolean).join(', ')}</Text>
        <Text style={s.cardMeta}>{a.city}, {a.state} – {a.pincode}</Text>
        <Text style={[s.cardMeta, { marginTop: 6 }]}>{deliveryText(o)}</Text>
      </View>
      <View style={s.panel}>
        {o.items.map((i) => (
          <View key={i.id} style={[s.rowBetween, { paddingVertical: 6 }]}>
            <Text style={[s.invText, { flex: 1 }]}>{i.quantity} × {i.name}{i.unit ? <Text style={s.muted}> · {i.unit}</Text> : null}</Text>
            <Text style={s.invText}>{inr(i.lineTotal)}</Text>
          </View>
        ))}
        <View style={s.invRule} />
        <View style={s.rowBetween}><Text style={s.cardMeta}>Items total</Text><Text style={s.invText}>{inr(o.subtotal)}</Text></View>
        {o.savings ? <View style={s.rowBetween}><Text style={s.cardMeta}>You saved</Text><Text style={[s.invText, { color: colors.primaryDark }]}>{inr(o.savings)}</Text></View> : null}
        <View style={s.rowBetween}><Text style={s.cardMeta}>Delivery</Text><Text style={s.invText}>{o.deliveryCharge ? inr(o.deliveryCharge) : 'FREE'}</Text></View>
        <View style={[s.rowBetween, { marginTop: 6 }]}><Text style={s.invTotal}>Total</Text><Text style={s.invTotal}>{inr(o.total)}</Text></View>
        <Text style={[s.cardMeta, { marginTop: 8, color: paid ? colors.primaryDark : colors.amber, fontWeight: '800' }]}>{paid ? '✅ ' : '💵 '}{payText}</Text>
      </View>
      <Button title="Share invoice" icon="📤" variant="secondary" onPress={share} />
    </ScrollView>
  );
}
