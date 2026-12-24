// Delivery partner: today's deliveries, start (shares the phone's location), call, directions, delivered and payment.
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import useLive from '../useLive';
import { useAuth } from '../context/AuthContext';
import { onSharingChange, sharingPermission, sharingState, startSharing, stopSharing } from '../shareLocation';
import { Button, Empty, ErrorNote, Loading, StatusPill, Tap } from '../components/ui';
import { clock, colors, dateLabel, font, inr, radius, shadow } from '../theme';

const addressText = (a) => [a.line1, a.line2, a.landmark && `Near ${a.landmark}`, a.city, a.pincode].filter(Boolean).join(', ');
const methodText = (m) => (m === 'UPI' ? 'UPI' : 'cash');
const whenText = (o) => (o.deliveryType === 'IMMEDIATE' ? '⚡ Immediate' : `📅 ${dateLabel(o.deliveryDate)}${o.slotLabel ? ` · ${o.slotLabel}` : ''}`);
const onTheWay = (o) => o.status === 'OUT_FOR_DELIVERY';

/** The partner's list, kept current, and location sharing kept in step with it. */
function useDeliveries() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const d = await api('/admin/my-deliveries');
      setData(d);
      setError('');
      if (d.deliveries.some(onTheWay)) startSharing().catch(() => {});
      else stopSharing().catch(() => {});
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useLive(true, { 'deliveries:changed': load }, load, 30000);
  return { data, error, load };
}

/** Is the customer seeing this phone? With a button to fix it when not. */
function SharingBar({ active }) {
  const [perm, setPerm] = useState(null);
  const [, force] = useState(0);
  const check = useCallback(() => sharingPermission().then(setPerm).catch(() => {}), []);
  useEffect(() => {
    if (!active) return undefined;
    check();
    const off = onSharingChange(() => force((n) => n + 1));
    const t = setInterval(() => { check(); force((n) => n + 1); }, 10000);
    return () => { off(); clearInterval(t); };
  }, [active, check]);
  if (!active || !perm) return null;
  const { sentAt } = sharingState();
  if (perm === 'granted') {
    const late = !sentAt || Date.now() - sentAt > 60000;
    return (
      <View style={[s.bar, late && s.barWarn]} accessibilityLiveRegion="polite">
        <Text style={[s.barText, late && { color: colors.accentText }]}>
          {late ? `📡 Finding your location…${sentAt ? ` Last sent ${clock(new Date(sentAt))}` : ''}` : `● Sharing your location · sent ${clock(new Date(sentAt))}`}
        </Text>
        <Text style={s.barSmall}>Customers see it until you mark the order delivered.</Text>
      </View>
    );
  }
  const fix = async () => {
    if (perm === 'undetermined') setPerm(await startSharing({ ask: true }));
    else Linking.openSettings();
  };
  return (
    <View style={[s.bar, s.barWarn]}>
      <Text style={[s.barText, { color: colors.accentText }]}>{perm === 'off' ? '📍 Location is switched off on this phone' : '📍 Customers cannot see you'}</Text>
      <Text style={s.barSmall}>{perm === 'off' ? 'Switch it on in the phone’s settings.' : 'Allow location so they can follow the delivery. It is shared only while an order is on the way.'}</Text>
      <Button small title={perm === 'undetermined' ? 'Allow location' : 'Open settings'} onPress={fix} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
    </View>
  );
}

export function PartnerHomeScreen({ navigation }) {
  const { admin, logout } = useAuth();
  const { data, error, load } = useDeliveries();
  const [pulling, setPulling] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const list = data?.deliveries || [];
  const out = list.filter(onTheWay);
  const next = list.filter((o) => !onTheWay(o));
  const done = data?.delivered || [];
  const cash = done.filter((o) => o.paymentStatus === 'PAID' && o.paymentMethod !== 'UPI').reduce((n, o) => n + o.total, 0);
  const upi = done.filter((o) => o.paymentStatus === 'PAID' && o.paymentMethod === 'UPI').reduce((n, o) => n + o.total, 0);

  const row = (o) => (
    <Tap key={o.id} onPress={() => navigation.navigate('PartnerDelivery', { id: o.id })} style={s.card} accessibilityLabel={`Delivery ${o.orderNo} for ${o.contactName}`}>
      <View style={s.between}><Text style={s.name}>{o.contactName}</Text><StatusPill status={o.status} /></View>
      <Text style={s.body}>{addressText(o.address)}</Text>
      <View style={[s.between, { marginTop: 8 }]}>
        <Text style={s.muted}>{o.orderNo}{'\n'}{whenText(o)}</Text>
        <Text style={s.amount}>{o.paymentStatus === 'PAID' ? '✅ Paid' : inr(o.total)}</Text>
      </View>
    </Tap>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SafeAreaView edges={['top']} style={s.header}>
        <Text style={s.headerTitle}>My deliveries</Text>
        <Text style={s.headerSub}>🛵 {admin?.name}{admin?.branchName ? ` · ${admin.branchName}` : ''}</Text>
      </SafeAreaView>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 12 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await load(); setPulling(false); }} colors={[colors.primary]} tintColor={colors.primary} />}>
        <SharingBar active={out.length > 0} />
        {error ? <ErrorNote message={error} onRetry={load} /> : null}
        {!data ? (error ? null : <Loading />) : (
          <>
            {!list.length ? <Empty icon="🛵" title="No deliveries right now" subtitle="New ones appear here as soon as the store gives them to you." /> : null}
            {out.length ? <Text style={s.group}>On the way</Text> : null}
            {out.map(row)}
            {next.length ? <Text style={s.group}>To deliver</Text> : null}
            {next.map(row)}
            {done.length ? (
              <>
                <Text style={s.group}>Delivered today ({done.length})</Text>
                <View style={s.card}>
                  <Text style={s.body}>Collected: <Text style={s.strong}>{inr(cash)}</Text> cash · <Text style={s.strong}>{inr(upi)}</Text> UPI</Text>
                  {done.map((o) => (
                    <View key={o.id} style={[s.between, s.doneRow]}>
                      <Text style={s.muted}>{o.orderNo} · {clock(new Date(o.at))}</Text>
                      <Text style={s.muted}>{inr(o.total)} · {o.paymentStatus === 'PAID' ? methodText(o.paymentMethod) : 'not paid'}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
          <Button small style={{ flex: 1 }} variant="outline" title="Change password" onPress={() => navigation.navigate('AdminPassword')} />
          <Button small style={{ flex: 1 }} variant="outline" title="Log out" onPress={() => setLeaving(true)} />
        </View>
        {leaving ? (
          <View style={s.card}>
            <Text style={s.body}>{out.length ? 'You still have an order on the way. Customers can no longer follow it if you log out.' : 'You will stop getting new deliveries on this phone.'}</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Button small style={{ flex: 1 }} variant="outline" title="Stay" onPress={() => setLeaving(false)} />
              <Button small style={{ flex: 1 }} title="Log out" onPress={async () => { await stopSharing(); logout(); }} />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

export function PartnerDeliveryScreen({ route, navigation }) {
  const { id } = route.params;
  const { data, error, load } = useDeliveries();
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [finishing, setFinishing] = useState(false);
  const [done, setDone] = useState(null);
  const o = data?.deliveries.find((x) => x.id === id);

  const act = async (key, path, body, after) => {
    setBusy(key);
    setNote('');
    try {
      const r = await api(`/admin/my-deliveries/${id}/${path}`, { method: 'POST', body: body || {} });
      await after?.(r);
      await load();
    } catch (e) {
      setNote(e.message);
    } finally {
      setBusy('');
    }
  };
  // The delivery starts even when location is refused: the bar above then explains how to allow it.
  const start = () => act('start', 'start', null, () => startSharing({ ask: true }).catch(() => {}));
  const nearby = () => act('near', 'nearby', null, (r) => setNote(r.sent ? 'The customer has been told you are nearby.' : 'The customer was already told.'));
  const deliver = (paymentMethod) => act(paymentMethod || 'none', 'delivered', paymentMethod ? { paymentMethod } : {}, (r) => setDone(r.order));

  if (done) {
    return (
      <View style={s.done}>
        <Text style={{ fontSize: 64 }}>🎉</Text>
        <Text style={s.doneTitle}>Delivered</Text>
        <Text style={s.body}>{done.orderNo} · {done.paymentStatus === 'PAID' ? `${inr(done.total)} by ${methodText(done.paymentMethod)}` : 'payment not collected'}</Text>
        <Button title="Back to my deliveries" onPress={() => navigation.navigate('PartnerHome')} style={{ marginTop: 20, alignSelf: 'stretch' }} />
      </View>
    );
  }
  if (!data) return error ? <ErrorNote message={error} onRetry={load} /> : <Loading />;
  if (!o) return <Empty icon="🛵" title="Not on your list any more" subtitle="It was delivered, cancelled or given to someone else." action={<Button title="My deliveries" onPress={() => navigation.navigate('PartnerHome')} />} />;

  const paid = o.paymentStatus === 'PAID';
  const out = onTheWay(o);
  const to = o.pin ? `${o.pin.lat},${o.pin.lng}` : addressText(o.address);
  const methods = o.paymentPreference === 'UPI' ? ['UPI', 'COD'] : ['COD', 'UPI'];

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 12 }}>
      <SharingBar active={out} />
      <View style={s.card}>
        <View style={s.between}><Text style={s.muted}>{o.orderNo}</Text><StatusPill status={o.status} /></View>
        <Text style={s.big}>{o.contactName}</Text>
        <Text style={s.body}>{addressText(o.address)}</Text>
        <Text style={[s.muted, { marginTop: 4 }]}>{o.pin ? '📍 The customer marked their door on the map' : '📍 No exact spot marked: check the address or call'}</Text>
        {o.notes ? <Text style={s.noteBox}>📝 {o.notes}</Text> : null}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <Button small style={{ flex: 1 }} variant="secondary" icon="📞" title="Call" onPress={() => Linking.openURL(`tel:+91${o.contactMobile}`)} />
          <Button small style={{ flex: 1 }} variant="secondary" icon="🧭" title="Directions" onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&travelmode=two-wheeler&destination=${encodeURIComponent(to)}`)} />
        </View>
      </View>

      <View style={s.card}>
        <Text style={s.muted}>{paid ? 'Already paid' : `To collect · customer chose ${methodText(o.paymentPreference)}`}</Text>
        <Text style={[s.big, { color: paid ? colors.primary : colors.ink }]}>{inr(o.total)}</Text>
        <Text style={s.muted}>{whenText(o)}</Text>
      </View>

      {note ? <Text style={s.note} accessibilityLiveRegion="polite">{note}</Text> : null}
      {o.status === 'PENDING' ? <Text style={s.note}>The store has not confirmed this order yet.</Text> : null}
      {!out && o.status !== 'PENDING' ? (
        <View style={s.card}>
          <Button title="Start delivery" icon="🛵" onPress={start} loading={busy === 'start'} disabled={!!busy} />
          <Text style={[s.muted, { marginTop: 10 }]}>The customer can then see your location on a map, also when your screen is locked. Sharing stops by itself when you mark the order delivered.</Text>
        </View>
      ) : null}
      {out && !finishing ? (
        <>
          <Button title="Mark delivered" icon="✅" onPress={() => (paid ? deliver() : setFinishing(true))} loading={busy === 'none'} disabled={!!busy} />
          <Button title="Tell the customer I’m nearby" icon="🔔" variant="outline" onPress={nearby} loading={busy === 'near'} disabled={!!busy} />
        </>
      ) : null}
      {out && finishing ? (
        <View style={[s.card, { gap: 10 }]}>
          <Text style={s.name}>How did the customer pay {inr(o.total)}?</Text>
          {methods.map((m, i) => (
            <Button key={m} variant={i ? 'outline' : 'primary'} icon={m === 'UPI' ? '📱' : '💵'} title={m === 'UPI' ? 'Paid by UPI' : 'Paid in cash'} onPress={() => deliver(m)} loading={busy === m} disabled={!!busy} />
          ))}
          <Pressable onPress={() => deliver()} disabled={!!busy} style={s.plain} accessibilityRole="button"><Text style={{ color: colors.red, fontWeight: '700' }}>Delivered, but not paid</Text></Pressable>
          <Pressable onPress={() => setFinishing(false)} disabled={!!busy} style={s.plain} accessibilityRole="button"><Text style={s.muted}>Not delivered yet</Text></Pressable>
        </View>
      ) : null}

      <Text style={s.group}>Items ({o.itemCount})</Text>
      <View style={s.card}>
        {o.items.map((it) => <Text key={it.id} style={[s.body, { marginVertical: 3 }]}>{it.quantity} × {it.name}{it.unit ? ` · ${it.unit}` : ''}</Text>)}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.dark, paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8 },
  headerTitle: { color: '#fff', fontSize: font.xl, fontWeight: '900', marginTop: 8 },
  headerSub: { color: '#cbd5e1', fontSize: font.sm, marginTop: 2 },
  bar: { backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: 14 },
  barWarn: { backgroundColor: colors.accentSoft },
  barText: { fontSize: font.md, fontWeight: '800', color: colors.primaryDark },
  barSmall: { fontSize: font.sm, color: colors.ink2, marginTop: 2 },
  card: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, ...shadow, shadowOpacity: 0.05 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  doneRow: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 8, paddingTop: 8 },
  name: { fontSize: font.lg, fontWeight: '800', color: colors.ink, flexShrink: 1 },
  big: { fontSize: font.xl, fontWeight: '900', color: colors.ink, marginVertical: 4 },
  body: { fontSize: font.md, color: colors.ink },
  strong: { fontWeight: '900' },
  muted: { fontSize: font.sm, color: colors.muted },
  amount: { fontSize: font.lg, fontWeight: '900', color: colors.ink },
  group: { fontSize: font.sm, fontWeight: '800', color: colors.ink2, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 8 },
  noteBox: { backgroundColor: colors.amberSoft, borderRadius: radius.sm, padding: 10, marginTop: 10, fontSize: font.md, color: colors.ink },
  note: { fontSize: font.md, color: colors.accentText, textAlign: 'center', fontWeight: '700' },
  plain: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  done: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#fff' },
  doneTitle: { fontSize: font.xxl, fontWeight: '900', color: colors.primaryDark, marginVertical: 8 },
});
