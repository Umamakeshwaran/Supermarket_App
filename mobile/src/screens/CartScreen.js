import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { useBranch } from '../context/BranchContext';
import { useStock } from '../context/StockContext';
import StockNotice from '../components/StockNotice';
import { Button, Empty, ProductImage, Stepper, Tap } from '../components/ui';
import { colors, dateLabel, font, inr, radius, shadow } from '../theme';

function CheckoutSheet({ visible, onClose, navigation }) {
  const { user } = useAuth();
  const cart = useCart();
  const { branch, version } = useBranch();
  const { refreshCart } = useStock();
  const [options, setOptions] = useState(null);
  const [type, setType] = useState(null); // IMMEDIATE | REGULAR
  const [date, setDate] = useState(null);
  const [slotId, setSlotId] = useState(null);
  const [payment, setPayment] = useState('COD');
  const [notes, setNotes] = useState('');
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState('');
  const [placing, setPlacing] = useState(false);
  const lines = cart.items.filter((i) => i.quantity > 0); // sold-out items stay in the cart but are not ordered
  const items = lines.map((i) => ({ productId: i.product.id, quantity: i.quantity }));
  const contents = lines.map((i) => `${i.product.id}:${i.quantity}:${i.product.price}`).join(); // re-price when any of these change

  useEffect(() => {
    if (!visible) return;
    setError('');
    setOptions(null);
    api('/delivery/options')
      .then((o) => {
        setOptions(o);
        const firstDay = o.regular.days.find((d) => d.available);
        if (firstDay) setDate(firstDay.date);
        setType(o.immediate.available || o.regular.enabled === false ? 'IMMEDIATE' : 'REGULAR');
      })
      .catch((e) => setError(e.message));
  }, [visible, version]);

  useEffect(() => {
    if (!visible || !type) return undefined;
    setQuote(null);
    if (!items.length) {
      setError('Everything in your cart is out of stock right now.');
      return undefined;
    }
    setError('');
    let current = true;
    api('/orders/quote', { method: 'POST', body: { items, deliveryType: type } })
      .then((d) => {
        if (!current) return; // the cart changed meanwhile: a newer quote is on its way
        setQuote(d.quote);
        cart.syncFromQuote(d.quote.items);
        if (d.quote.problems.length) refreshCart().catch(() => {}); // lower the quantities to what is left
      })
      .catch((e) => current && setError(e.message));
    return () => { current = false; };
  }, [visible, type, contents, version]); // eslint-disable-line react-hooks/exhaustive-deps

  const day = options?.regular.days.find((d) => d.date === date);
  useEffect(() => {
    if (day && !day.slots.find((s) => s.id === slotId && s.available)) setSlotId(day.slots.find((s) => s.available)?.id || null);
  }, [date, options]); // eslint-disable-line react-hooks/exhaustive-deps

  const canConfirm =
    quote && quote.problems.length === 0 && quote.subtotal >= quote.minOrderAmount &&
    (type === 'IMMEDIATE' ? options?.immediate.available : date && slotId);

  const confirm = async () => {
    setPlacing(true);
    setError('');
    try {
      const body = { items, deliveryType: type, paymentPreference: payment, notes: notes.trim() || undefined, expectedTotal: quote.total, branchId: branch?.id };
      if (type === 'REGULAR') Object.assign(body, { deliveryDate: date, slotId });
      const { order } = await api('/orders', { method: 'POST', body });
      cart.clear();
      onClose();
      navigation.navigate('OrderSuccess', { order });
    } catch (e) {
      setError(e.message);
      if (e.status === 409) {
        // stock/price/slot changed: refresh what the customer sees (a changed cart is priced again above)
        api('/delivery/options').then(setOptions).catch(() => {});
        api('/orders/quote', { method: 'POST', body: { items, deliveryType: type } }).then((d) => { setQuote(d.quote); cart.syncFromQuote(d.quote.items); }).catch(() => {});
        refreshCart().catch(() => {});
      }
    } finally {
      setPlacing(false);
    }
  };

  const a = user.address;
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}>
        <View style={s.handle} />
        <View style={s.sheetHead}>
          <Text style={s.sheetTitle}>Checkout</Text>
          <Pressable onPress={onClose} hitSlop={10}><Text style={{ fontSize: 22, color: colors.muted }}>✕</Text></Pressable>
        </View>
        <StockNotice inline />
        {!options && !error ? (
          <ActivityIndicator color={colors.primary} style={{ margin: 40 }} />
        ) : (
          <ScrollView contentContainerStyle={{ paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
            {options?.branch && (
              <View style={[s.box, { marginTop: 6 }]}>
                <Text style={s.boxTitle}>🏬 From {options.branch.name}</Text>
                {options.branch.distanceKm != null ? <Text style={s.boxText}>📍 {options.branch.distanceKm} km from you</Text> : null}
                <Text style={s.boxText}>{options.branch.address}{options.branch.area ? `, ${options.branch.area}` : ''}, {options.branch.city}</Text>
                <Text style={s.boxText}>Open {options.branch.openTime}–{options.branch.closeTime}{options.branch.phone ? ` · 📞 ${options.branch.phone}` : ''}</Text>
                <Text style={s.link} onPress={() => { onClose(); navigation.navigate('BranchPicker'); }}>Change branch</Text>
              </View>
            )}
            <Text style={s.group}>1 · Choose delivery</Text>
            {options && (
              <View style={{ gap: 10 }}>
                <Tap
                  onPress={() => options.immediate.available && setType('IMMEDIATE')}
                  disabled={!options.immediate.available}
                  style={[s.option, type === 'IMMEDIATE' && s.optionOn]}
                  accessibilityLabel="Immediate delivery"
                >
                  <Text style={s.optionIcon}>⚡</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.optionTitle}>Immediate Delivery</Text>
                    <Text style={s.optionSub}>
                      {options.immediate.available
                        ? `As soon as possible · about ${options.immediate.etaMinutes} min`
                        : `Not available now — ${options.immediate.reason}`}
                    </Text>
                  </View>
                  <Text style={s.optionPrice}>{inr(options.immediate.charge)}</Text>
                </Tap>
                <Tap onPress={() => options.regular.enabled !== false && setType('REGULAR')} disabled={options.regular.enabled === false}
                  style={[s.option, type === 'REGULAR' && s.optionOn, options.regular.enabled === false && { opacity: 0.5 }]} accessibilityLabel="Regular delivery">
                  <Text style={s.optionIcon}>📅</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.optionTitle}>Regular Delivery</Text>
                    <Text style={s.optionSub}>{options.regular.enabled === false ? 'Not offered by this branch right now' : `Pick a date & time slot${options.regular.freeAbove ? ` · FREE above ${inr(options.regular.freeAbove)}` : ''}`}</Text>
                  </View>
                  <Text style={s.optionPrice}>{quote && type === 'REGULAR' ? (quote.deliveryCharge ? inr(quote.deliveryCharge) : 'FREE') : inr(options.regular.charge)}</Text>
                </Tap>
              </View>
            )}

            {type === 'REGULAR' && options && (
              <>
                <Text style={s.label}>Delivery date</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {options.regular.days.map((d) => (
                    <Pressable key={d.date} disabled={!d.available} onPress={() => setDate(d.date)}
                      style={[s.dateChip, date === d.date && s.chipOn, !d.available && s.chipOff]}>
                      <Text style={[s.dateDay, date === d.date && { color: '#fff' }]}>{dateLabel(d.date).split(',')[0]}</Text>
                      <Text style={[s.dateNum, date === d.date && { color: '#fff' }]}>{dateLabel(d.date).replace(/^\w+,?\s*/, '')}</Text>
                      {!d.available && <Text style={s.dateClosed}>{d.closed ? 'Closed' : 'Full'}</Text>}
                    </Pressable>
                  ))}
                </ScrollView>
                <Text style={s.label}>Time slot</Text>
                <View style={s.slotGrid}>
                  {day?.slots.map((sl) => (
                    <Pressable key={sl.id} disabled={!sl.available} onPress={() => setSlotId(sl.id)}
                      style={[s.slot, slotId === sl.id && s.chipOn, !sl.available && s.chipOff]}>
                      <Text style={[s.slotLabel, slotId === sl.id && { color: '#fff' }]}>{sl.label}</Text>
                      <Text style={[s.slotTime, slotId === sl.id && { color: '#e7ffef' }]}>{sl.startTime} – {sl.endTime}</Text>
                      {!sl.available && <Text style={s.dateClosed}>{sl.remaining === 0 ? 'Full' : 'Closed'}</Text>}
                    </Pressable>
                  ))}
                  {day && !day.slots.length && <Text style={s.muted}>No slots configured.</Text>}
                </View>
              </>
            )}

            <Text style={s.group}>2 · Deliver to</Text>
            <View style={s.box}>
              <Text style={s.boxTitle}>🏠 {user.name} · {user.mobile}</Text>
              <Text style={s.boxText}>{[a.line1, a.line2, a.landmark && `Near ${a.landmark}`].filter(Boolean).join(', ')}</Text>
              <Text style={s.boxText}>{a.city}, {a.state} – {a.pincode}</Text>
              <Text style={s.link} onPress={() => { onClose(); navigation.navigate('EditProfile'); }}>Change address</Text>
              <Text style={s.link} onPress={() => { onClose(); navigation.navigate('PinPicker'); }}>📍 {user.pin ? 'Door marked on the map · change' : 'Mark your door on the map (for live tracking)'}</Text>
            </View>

            <Text style={s.group}>3 · Order summary</Text>
            <View style={s.box}>
              {!quote ? <ActivityIndicator color={colors.primary} /> : (
                <>
                  {quote.items.map((i) => (
                    <View key={i.productId} style={s.sumRow}>
                      <Text style={s.sumName} numberOfLines={1}>{i.emoji} {i.name} <Text style={s.muted}>({i.unit})</Text></Text>
                      <Text style={s.sumQty}>× {i.quantity}</Text>
                      <Text style={s.sumAmt}>{inr(i.lineTotal)}</Text>
                    </View>
                  ))}
                  {quote.problems.map((p) => (
                    <Text key={p.productId} style={s.problem}>
                      ⚠️ {p.message}{' '}
                      {p.unavailable ? <Text style={s.link} onPress={() => cart.remove(p.productId)}>Remove</Text>
                        : p.available > 0 ? <Text style={s.link} onPress={() => cart.setQuantity(p.productId, p.available)}>Use {p.available}</Text>
                        : p.available === 0 ? <Text style={s.link} onPress={() => cart.remove(p.productId)}>Remove</Text> : null}
                    </Text>
                  ))}
                  <View style={s.divider} />
                  <View style={s.totRow}><Text style={s.totLabel}>Items total ({quote.itemCount})</Text><Text style={s.totVal}>{inr(quote.subtotal)}</Text></View>
                  {quote.savings > 0 && <View style={s.totRow}><Text style={[s.totLabel, { color: colors.primaryDark }]}>You save</Text><Text style={[s.totVal, { color: colors.primaryDark }]}>{inr(quote.savings)}</Text></View>}
                  <View style={s.totRow}><Text style={s.totLabel}>Delivery charge</Text><Text style={s.totVal}>{quote.deliveryCharge ? inr(quote.deliveryCharge) : 'FREE'}</Text></View>
                  <View style={[s.totRow, { marginTop: 6 }]}><Text style={s.grandLabel}>Amount payable</Text><Text style={s.grandVal}>{inr(quote.total)}</Text></View>
                  {quote.subtotal < quote.minOrderAmount && <Text style={s.problem}>Minimum order is {inr(quote.minOrderAmount)}</Text>}
                </>
              )}
            </View>

            <Text style={s.group}>4 · Pay on delivery</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[['COD', '💵', 'Cash'], ['UPI', '📱', 'UPI']].map(([k, icon, label]) => (
                <Tap key={k} onPress={() => setPayment(k)} style={[s.pay, payment === k && s.optionOn]} accessibilityLabel={`Pay by ${label} on delivery`}>
                  <Text style={{ fontSize: 26 }}>{icon}</Text>
                  <Text style={s.optionTitle}>{label}</Text>
                  <Text style={s.optionSub}>at your door</Text>
                </Tap>
              ))}
            </View>
            <Text style={s.payNote}>No online payment needed. Pay {quote ? inr(quote.total) : 'the amount'} when your order arrives.</Text>

            <TextInput value={notes} onChangeText={setNotes} placeholder="Delivery instructions (optional)" placeholderTextColor={colors.muted}
              style={s.notes} maxLength={300} multiline />

            {error ? <Text style={s.problem}>{error}</Text> : null}
            {options?.branch && options.branch.orderable === false && (
              <Text style={s.problem}>
                ⏸ {options.branch.name} is temporarily closed{options.branch.statusNote ? ` (${options.branch.statusNote})` : ''}.{' '}
                <Text style={s.link} onPress={() => { onClose(); navigation.navigate('BranchPicker'); }}>Choose another branch</Text>
              </Text>
            )}
          </ScrollView>
        )}
        <SafeAreaView edges={['bottom']}>
          <Button
            title={quote ? `Confirm order · ${inr(quote.total)}` : 'Confirm order'}
            onPress={confirm}
            loading={placing}
            disabled={!canConfirm || options?.branch?.orderable === false}
          />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

export default function CartScreen({ navigation }) {
  const cart = useCart();
  const { branch } = useBranch();
  const [checkout, setCheckout] = useState(false);

  const confirmRemove = (item) =>
    Alert.alert('Remove item?', `Remove ${item.product.name} from your cart?`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => cart.remove(item.product.id) },
    ]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <View style={s.head}>
        <Text style={s.title}>My Cart</Text>
        {cart.count > 0 && <Text style={s.clear} onPress={() => Alert.alert('Clear cart?', '', [{ text: 'No' }, { text: 'Clear', style: 'destructive', onPress: cart.clear }])}>Clear all</Text>}
      </View>
      {cart.items.length === 0 ? (
        <Empty icon="🧺" title="Your cart is empty" subtitle="Add fresh groceries and they'll show up here"
          action={<Button title="Start shopping" onPress={() => navigation.navigate('Home')} style={{ alignSelf: 'stretch' }} />} />
      ) : (
        <>
          <FlatList
            data={cart.items}
            keyExtractor={(i) => String(i.product.id)}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 30 }}
            renderItem={({ item }) => (
              <View style={s.item}>
                <ProductImage product={item.product} size={72} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={s.itemName} numberOfLines={2}>{item.product.name}</Text>
                  <Text style={s.muted}>{item.product.unit} · {inr(item.product.price)} each</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                    <Stepper product={item.product} compact />
                    <Text style={s.itemTotal}>{inr(item.product.price * item.quantity)}</Text>
                  </View>
                  {item.note ? <Text style={[s.note, item.product.stock > 0 && !item.quantity && { color: colors.primaryDark }]}>{item.note}</Text> : null}
                  <Text style={s.remove} onPress={() => confirmRemove(item)}>Remove</Text>
                </View>
              </View>
            )}
            ListFooterComponent={
              <View style={s.bill}>
                <Text style={s.billTitle}>Bill details</Text>
                {branch && <Text style={s.muted}>Prices and stock at {branch.name}</Text>}
                <View style={s.totRow}><Text style={s.totLabel}>Items ({cart.count})</Text><Text style={s.totVal}>{inr(cart.subtotal)}</Text></View>
                {cart.savings > 0 && <View style={s.totRow}><Text style={[s.totLabel, { color: colors.primaryDark }]}>Total savings</Text><Text style={[s.totVal, { color: colors.primaryDark }]}>− {inr(cart.savings)}</Text></View>}
                <View style={s.totRow}><Text style={s.totLabel}>Delivery</Text><Text style={s.muted}>Calculated at checkout</Text></View>
              </View>
            }
          />
          <SafeAreaView edges={['bottom']} style={s.footer}>
            <View>
              <Text style={s.muted}>Cart total</Text>
              <Text style={s.footerTotal}>{inr(cart.subtotal)}</Text>
            </View>
            <Button title="Checkout  ›" disabled={cart.count === 0} onPress={() => setCheckout(true)} style={{ flex: 1, marginLeft: 16 }} />
          </SafeAreaView>
          <CheckoutSheet visible={checkout} onClose={() => setCheckout(false)} navigation={navigation} />
        </>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8 },
  title: { fontSize: font.xxl, fontWeight: '900', color: colors.ink },
  clear: { color: colors.red, fontWeight: '700', fontSize: font.sm },
  item: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', borderRadius: radius.lg, padding: 12, ...shadow, shadowOpacity: 0.05 },
  itemName: { fontSize: font.md, fontWeight: '700', color: colors.ink },
  itemTotal: { fontSize: font.lg, fontWeight: '800', color: colors.ink },
  remove: { color: colors.red, fontWeight: '700', fontSize: font.sm, marginTop: 6 },
  note: { color: colors.red, fontSize: font.sm, fontWeight: '600', marginTop: 6 },
  muted: { color: colors.muted, fontSize: font.sm },
  bill: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, gap: 8 },
  billTitle: { fontSize: font.lg, fontWeight: '800', color: colors.ink, marginBottom: 4 },
  totRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 },
  totLabel: { fontSize: font.md, color: colors.ink2 },
  totVal: { fontSize: font.md, fontWeight: '700', color: colors.ink },
  footer: { flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.line },
  footerTotal: { fontSize: font.xl, fontWeight: '900', color: colors.ink },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { maxHeight: '92%', backgroundColor: '#fff', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 14 },
  handle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: 8 },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  sheetTitle: { fontSize: font.xl, fontWeight: '900', color: colors.ink },
  group: { fontSize: font.sm, fontWeight: '800', color: colors.primaryDark, textTransform: 'uppercase', letterSpacing: 1, marginTop: 18, marginBottom: 10 },
  label: { fontSize: font.sm, fontWeight: '700', color: colors.ink2, marginTop: 14, marginBottom: 8 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderColor: colors.line, borderRadius: radius.lg, padding: 14, backgroundColor: '#fff' },
  optionOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionIcon: { fontSize: 28 },
  optionTitle: { fontSize: font.md, fontWeight: '800', color: colors.ink },
  optionSub: { fontSize: font.sm, color: colors.ink2, marginTop: 2 },
  optionPrice: { fontSize: font.md, fontWeight: '800', color: colors.ink },
  dateChip: { borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14, alignItems: 'center', minWidth: 76 },
  dateDay: { fontSize: font.xs, color: colors.muted, fontWeight: '700' },
  dateNum: { fontSize: font.md, color: colors.ink, fontWeight: '800' },
  dateClosed: { fontSize: 10, color: colors.red, fontWeight: '700' },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipOff: { opacity: 0.45 },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slot: { width: '48.5%', borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.md, padding: 12 },
  slotLabel: { fontSize: font.md, fontWeight: '800', color: colors.ink },
  slotTime: { fontSize: font.sm, color: colors.ink2 },
  box: { backgroundColor: colors.bg, borderRadius: radius.lg, padding: 14, gap: 4 },
  boxTitle: { fontSize: font.md, fontWeight: '800', color: colors.ink },
  boxText: { fontSize: font.sm, color: colors.ink2 },
  link: { color: colors.primary, fontWeight: '800', marginTop: 6 },
  sumRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  sumName: { flex: 1, fontSize: font.sm, color: colors.ink },
  sumQty: { fontSize: font.sm, color: colors.ink2, fontWeight: '700' },
  sumAmt: { fontSize: font.sm, fontWeight: '700', color: colors.ink, minWidth: 64, textAlign: 'right' },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 8 },
  grandLabel: { fontSize: font.lg, fontWeight: '900', color: colors.ink },
  grandVal: { fontSize: font.xl, fontWeight: '900', color: colors.primaryDark },
  problem: { color: colors.red, fontSize: font.sm, marginTop: 6, fontWeight: '600' },
  pay: { flex: 1, alignItems: 'center', borderWidth: 2, borderColor: colors.line, borderRadius: radius.lg, padding: 14 },
  payNote: { fontSize: font.sm, color: colors.ink2, marginTop: 10 },
  notes: { borderWidth: 1.5, borderColor: colors.line, borderRadius: radius.md, padding: 12, fontSize: font.md, marginTop: 14, minHeight: 60, color: colors.ink, textAlignVertical: 'top' },
});
