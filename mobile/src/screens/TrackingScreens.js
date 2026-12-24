// Customer: follow a delivery on the map, and mark the door on the map.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { api } from '../api';
import useLive from '../useLive';
import { useAuth } from '../context/AuthContext';
import { useBranch } from '../context/BranchContext';
import LiveMap, { PinMap } from '../components/LiveMap';
import { Button, ErrorNote, Loading, StatusPill, Tap } from '../components/ui';
import { clock, colors, font, inr, radius, shadow, STATUS_FLOW, STATUS } from '../theme';

const LIVE_SECONDS = 120; // same as the server

/** "just now", "40 sec ago", "12 min ago" */
const agoText = (sec) => (sec < 15 ? 'just now' : sec < 60 ? `${Math.floor(sec / 5) * 5} sec ago` : sec < 3600 ? `${Math.floor(sec / 60)} min ago` : `${Math.floor(sec / 3600)} h ago`);

export function TrackDeliveryScreen({ route, navigation }) {
  const { id } = route.params;
  const insets = useSafeAreaInsets();
  const [t, setT] = useState(null);
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [, tick] = useState(0);
  const got = useRef(0); // when `t` arrived, to keep counting its age without trusting the phone's clock

  const show = useCallback((tracking) => { got.current = Date.now(); setT(tracking); }, []);
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api(`/orders/${id}/tracking`), api(`/orders/${id}`)]);
      show(a.tracking);
      setOrder(b.order);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [id, show]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => navigation.addListener('focus', load), [navigation, load]); // back from marking the door

  const closed = t && ['DELIVERED', 'CANCELLED'].includes(t.status);
  useLive(!closed, {
    'delivery:location': ({ tracking }) => { if (tracking?.orderId === id) show(tracking); },
    'order:updated': ({ order: o }) => { if (o?.id === id) load(); },
  }, load);
  useEffect(() => {
    if (closed) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(timer);
  }, [closed]);

  if (!t || !order) return error ? <ErrorNote message={error} onRetry={load} /> : <Loading />;

  const age = t.ageSeconds === null ? null : t.ageSeconds + Math.round((Date.now() - got.current) / 1000);
  const live = t.active && age !== null && age <= LIVE_SECONDS;
  const eta = live ? t.etaMinutes : null;
  const arriveAt = eta ? new Date(got.current + eta * 60000) : null;

  let title;
  let sub;
  if (t.status === 'DELIVERED') {
    title = 'Delivered';
    sub = `Order ${t.orderNo} is complete. Thank you for shopping with us.`;
  } else if (t.status === 'CANCELLED') {
    title = 'Order cancelled';
    sub = order.cancelReason || '';
  } else if (!t.active) {
    title = STATUS[t.status].step;
    sub = 'Live tracking starts when your order is out for delivery.';
  } else if (eta) {
    title = t.nearby ? 'Almost there' : `Arriving in about ${eta} min`;
    sub = `About ${t.distanceKm < 1 ? `${Math.max(50, Math.round(t.distanceKm * 20) * 50)} m` : `${t.distanceKm} km`} away · around ${clock(arriveAt)}`;
  } else if (live) {
    title = 'On the way';
    sub = 'Mark your door on the map to see the distance and arrival time.';
  } else if (age !== null) {
    title = 'Out for delivery';
    sub = `Location not available right now. Last updated ${agoText(age)}.`;
  } else {
    title = 'Out for delivery';
    sub = t.partner ? 'Waiting for the delivery partner’s location.' : 'The live location is not available for this delivery.';
  }

  const step = STATUS_FLOW.indexOf(t.status);
  const mapOn = t.active && (t.location || t.destination);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {mapOn ? <LiveMap partner={t.location} destination={t.destination} branch={t.branch} live={live} /> : (
        <View style={s.hero}><Text style={{ fontSize: 72 }}>{STATUS[t.status].icon}</Text></View>
      )}
      <View style={[s.sheet, { flex: mapOn ? 1.15 : 1.6 }]}>
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 18 + insets.bottom, gap: 14 }}>
          <View accessibilityLiveRegion="polite">
            <Text style={s.eta}>{title}</Text>
            {sub ? <Text style={s.sub}>{sub}</Text> : null}
            {live ? <Text style={s.live}>● Live · updated {agoText(age)}</Text> : null}
            {live && t.otherStops > 0 ? <Text style={s.small}>{t.partner?.name} has {t.otherStops} other {t.otherStops === 1 ? 'delivery' : 'deliveries'} on this trip, so it may take longer.</Text> : null}
            {error ? <Text style={s.small}>{error}</Text> : null}
          </View>

          {t.status !== 'CANCELLED' ? (
            <View style={s.steps} accessible accessibilityLabel={`Step ${step + 1} of 5: ${STATUS[t.status].step}`}>
              {STATUS_FLOW.map((x, i) => (
                <View key={x} style={{ flex: 1, alignItems: 'center' }}>
                  <View style={s.barRow}>
                    <View style={[s.bar, i === 0 && { opacity: 0 }, i <= step && s.barOn]} />
                    <View style={[s.dot, i <= step && s.dotOn]}>{i <= step ? <Text style={s.check}>✓</Text> : null}</View>
                    <View style={[s.bar, i === STATUS_FLOW.length - 1 && { opacity: 0 }, i < step && s.barOn]} />
                  </View>
                  <Text style={[s.stepText, i === step && s.stepNow]}>{STATUS[x].step}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View style={s.card}>
            <View style={s.row}>
              <View style={s.avatar}><Text style={{ fontSize: 22 }}>🛵</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.name}>{t.partner?.name || 'Delivery partner'}</Text>
                <Text style={s.small}>{t.partner ? 'Your delivery partner' : 'Not assigned yet'}</Text>
              </View>
              {t.partner?.phone ? <Button small variant="secondary" icon="📞" title="Call" onPress={() => Linking.openURL(`tel:+91${t.partner.phone}`)} /> : null}
            </View>
            <View style={s.rule} />
            <View style={[s.row, { justifyContent: 'space-between' }]}>
              <Text style={s.no} selectable>{t.orderNo}</Text>
              <StatusPill status={t.status} />
            </View>
            <Text style={s.small}>
              {order.paymentStatus === 'PAID' ? `✅ Paid ${inr(order.total)} by ${order.paymentMethod === 'UPI' ? 'UPI' : 'cash'}`
                : t.status === 'CANCELLED' ? '' : `💵 Pay ${inr(order.total)} on delivery by ${order.paymentPreference === 'UPI' ? 'UPI' : 'cash'}`}
            </Text>
            <View style={s.rule} />
            <Text style={s.small}>🏠 {[order.address.line1, order.address.line2, order.address.city].filter(Boolean).join(', ')} – {order.address.pincode}</Text>
            {!closed ? (
              <Tap onPress={() => navigation.navigate('PinPicker', { orderId: id })} style={s.pinLink} accessibilityLabel="Mark your door on the map">
                <Text style={s.link}>📍 {t.destination ? 'Change your door on the map' : 'Mark your door on the map'}</Text>
              </Tap>
            ) : null}
          </View>
          <Button title="View order details" variant="outline" onPress={() => navigation.navigate('OrderDetail', { id })} />
        </ScrollView>
      </View>
    </View>
  );
}

/** Mark the door on the map: for one order (orderId) and future ones, or just for future ones. */
export function PinPickerScreen({ route, navigation }) {
  const { orderId } = route.params || {};
  const { user, setUser } = useAuth();
  const { branch, coords } = useBranch();
  const insets = useSafeAreaInsets();
  const near = user.pin || coords || user.location;
  const [target, setTarget] = useState(near ? { ...near, zoom: user.pin ? 18 : 16 } : branch?.lat ? { lat: branch.lat, lng: branch.lng, zoom: 14 } : null);
  const [point, setPoint] = useState(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');

  const locate = async () => {
    setBusy('me');
    setNote('');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') throw new Error('Location is not allowed for this app. Drag the map to your door instead.');
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setTarget({ lat: p.coords.latitude, lng: p.coords.longitude, zoom: 18, at: Date.now() });
    } catch (e) {
      setNote(/not allowed/.test(e.message) ? e.message : 'Your location is not available. Drag the map to your door instead.');
    } finally {
      setBusy('');
    }
  };

  const save = async () => {
    // From far out the pin could be streets away.
    if (point.zoom < 16) {
      setTarget({ lat: point.lat, lng: point.lng, zoom: 17, at: Date.now() });
      setNote('Now move the map until the pin is exactly on your door.');
      return;
    }
    const pin = { lat: Number(point.lat.toFixed(6)), lng: Number(point.lng.toFixed(6)) };
    setBusy('save');
    setNote('');
    try {
      if (orderId) {
        await api(`/orders/${orderId}/pin`, { method: 'PUT', body: pin });
        setUser({ ...user, pin });
      } else {
        setUser((await api('/auth/me/pin', { method: 'PUT', body: { pin } })).user);
      }
      navigation.goBack();
    } catch (e) {
      setNote(e.message);
      setBusy('');
    }
  };

  const a = user.address;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <PinMap target={target} onChange={setPoint} />
      <View style={[s.sheet, { padding: 18, paddingBottom: 18 + insets.bottom, gap: 10 }]}>
        <Text style={s.name}>Move the map so the pin is on your door</Text>
        <Text style={s.small}>🏠 {[a.line1, a.line2, a.city].filter(Boolean).join(', ')} – {a.pincode}</Text>
        {note ? <Text style={[s.small, { color: colors.red }]}>{note}</Text> : null}
        <Button title="I’m at home: use my location" icon="🎯" variant="secondary" onPress={locate} loading={busy === 'me'} disabled={!!busy} />
        <Button title={point && point.zoom < 16 ? 'Zoom in to my street' : 'Save my door'} onPress={save} loading={busy === 'save'} disabled={!!busy || !point} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, marginTop: -20, ...shadow, shadowOffset: { width: 0, height: -4 }, elevation: 12 },
  eta: { fontSize: font.xxl, fontWeight: '900', color: colors.primaryDark },
  sub: { fontSize: font.md, color: colors.ink2, marginTop: 2 },
  live: { fontSize: font.sm, fontWeight: '800', color: colors.primary, marginTop: 6 },
  small: { fontSize: font.sm, color: colors.ink2, marginTop: 2 },
  steps: { flexDirection: 'row' },
  barRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  bar: { flex: 1, height: 3, backgroundColor: colors.line },
  barOn: { backgroundColor: colors.primary },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.line, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  check: { color: '#fff', fontSize: 11, fontWeight: '900' },
  stepText: { fontSize: font.xs, color: colors.muted, textAlign: 'center', marginTop: 4, paddingHorizontal: 1 },
  stepNow: { color: colors.primaryDark, fontWeight: '800' },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: font.lg, fontWeight: '800', color: colors.ink },
  no: { fontSize: font.md, fontWeight: '900', color: colors.ink, flexShrink: 1 },
  rule: { height: 1, backgroundColor: colors.line, marginVertical: 10 },
  pinLink: { minHeight: 44, justifyContent: 'center' },
  link: { color: colors.primary, fontWeight: '800', fontSize: font.md },
});
