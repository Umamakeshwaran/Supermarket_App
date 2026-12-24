// Store admin screens inside the Mohana Mart app: the day's numbers, orders (status, payment) and stock.
// They use the same admin API as the web dashboard; anything not here (products, offers, delivery
// slots, reports, settings) opens in the web dashboard from the More tab.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, AppState, FlatList, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, BASE_URL } from '../api';
import { useAuth } from '../context/AuthContext';
import { Button, Empty, ErrorNote, Input, Loading, ProductImage, StatusPill, Tap } from '../components/ui';
import { colors, dateLabel, dateTime, font, inr, radius, shadow, STATUS } from '../theme';

const REFRESH_MS = 30000; // while an admin screen is open, reload it every 30 seconds

// ---------------------------------------------------------------- Branch filter
// The Super Admin can look at all branches together or one branch; the choice is shared by every
// admin tab and remembered on the phone. A branch manager always sees their own branch (the server
// enforces this too).
const ADMIN_BRANCH_KEY = 'fm_admin_branch';
let adminBranch = null; // null = all branches
let branchList = [];
const listeners = new Set();
AsyncStorage.getItem(ADMIN_BRANCH_KEY).then((v) => { if (v) { adminBranch = Number(v); listeners.forEach((l) => l()); } }).catch(() => {});

function setAdminBranch(id) {
  adminBranch = id || null;
  if (id) AsyncStorage.setItem(ADMIN_BRANCH_KEY, String(id)).catch(() => {});
  else AsyncStorage.removeItem(ADMIN_BRANCH_KEY).catch(() => {});
  listeners.forEach((l) => l());
}

export const isSuperAdmin = (admin) => !admin?.role || admin.role === 'SUPER_ADMIN';

/** { branchId, branches, isSuper, branchName, setBranch, withBranch(path) } for the signed-in admin. */
function useAdminBranch() {
  const { admin } = useAuth();
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    if (!branchList.length) {
      api('/admin/branches').then((d) => { branchList = d.branches; listeners.forEach((x) => x()); }).catch(() => {});
    }
    return () => listeners.delete(l);
  }, []);
  const sup = isSuperAdmin(admin);
  const branchId = sup ? (branchList.length && !branchList.some((b) => b.id === adminBranch) ? null : adminBranch) : admin?.branchId;
  const branchName = branchId ? branchList.find((b) => b.id === branchId)?.name || admin?.branchName || 'Branch' : 'All branches';
  const withBranch = (path) => (sup && branchId ? `${path}${path.includes('?') ? '&' : '?'}branch=${branchId}` : path);
  return { branchId, branches: branchList, isSuper: sup, branchName, setBranch: setAdminBranch, withBranch };
}

/** Forget the branch list when an admin signs out (another admin may sign in next). */
export function resetAdminBranches() {
  branchList = [];
  adminBranch = null;
  AsyncStorage.removeItem(ADMIN_BRANCH_KEY).catch(() => {});
}

function BranchBar() {
  const { isSuper, branches, branchId, branchName, setBranch } = useAdminBranch();
  if (!isSuper) {
    return <View style={s.branchFixed}><Text style={s.branchFixedText}>🏬 {branchName}</Text></View>;
  }
  if (branches.length < 2) return null;
  const opts = [{ id: null, name: 'All branches' }, ...branches];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginTop: 10 }} contentContainerStyle={{ gap: 8 }}>
      {opts.map((b) => {
        const on = (b.id || null) === (branchId || null);
        return (
          <Pressable key={b.id || 'all'} onPress={() => setBranch(b.id)} style={[s.branchChip, on && s.branchChipOn]}
            accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[s.branchChipText, on && s.branchChipTextOn]}>{b.id ? b.name.replace(/^(MPMart|Mohana Mart)\s+/i, '') : '🏬 All'}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/**
 * Load an admin API path when the screen opens, on pull-to-refresh, every REFRESH_MS while it is open,
 * and when the app comes back from the background (phones pause timers there).
 */
function useAdminData(path) {
  const [data, setDataState] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const pathRef = useRef(path);
  pathRef.current = path;
  const seq = useRef(0); // only the newest load may change the screen
  const loading = useRef(0);
  const hold = useRef(false); // true while a change is being saved: skip automatic refreshes

  const load = useCallback(async (manual = false) => {
    const n = ++seq.current;
    loading.current += 1;
    if (manual) setRefreshing(true);
    try {
      const d = await api(pathRef.current);
      if (n !== seq.current) return;
      setDataState(d);
      setUpdatedAt(new Date());
      setError('');
    } catch (e) {
      if (n === seq.current) setError(e.message);
    } finally {
      loading.current -= 1;
      if (manual) setRefreshing(false);
    }
  }, []);

  // A change made on this screen wins over a load that started before it.
  const setData = useCallback((next) => {
    seq.current += 1;
    setDataState(next);
  }, []);

  // Runs when the screen comes into view and again whenever the filter or search (path) changes.
  useFocusEffect(
    useCallback(() => {
      load();
      const t = setInterval(() => { if (!hold.current && !loading.current) load(); }, REFRESH_MS);
      const app = AppState.addEventListener('change', (st) => { if (st === 'active' && !hold.current) load(); });
      return () => { clearInterval(t); app.remove(); };
    }, [load, path])
  );

  return { data, setData, error, refreshing, updatedAt, hold, reload: () => load(true) };
}

const updatedText = (at) => (at ? `Updated ${at.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : '');

const refresher = (h) => <RefreshControl refreshing={h.refreshing} onRefresh={h.reload} colors={[colors.primary]} tintColor={colors.primary} />;

function Header({ title, subtitle, updatedAt, branches = true }) {
  return (
    <SafeAreaView edges={['top']} style={s.header}>
      <Text style={s.headerTitle}>{title}</Text>
      {subtitle ? <Text style={s.headerSub}>{subtitle}</Text> : null}
      {updatedAt ? <Text style={s.headerSub}>{updatedText(updatedAt)}</Text> : null}
      {branches ? <BranchBar /> : null}
    </SafeAreaView>
  );
}

function Card({ children, style }) {
  return <View style={[s.card, style]}>{children}</View>;
}

function OrderRow({ order, onPress, compact }) {
  return (
    <Tap onPress={onPress} style={s.orderRow} accessibilityLabel={`Order ${order.orderNo}`}>
      <View style={{ flex: 1 }}>
        <Text style={s.orderNo}>{order.orderNo}</Text>
        <Text style={s.orderMeta} numberOfLines={1}>{order.contactName} · {dateTime(order.createdAt)}</Text>
        {order.branchName ? <Text style={s.orderBranch} numberOfLines={1}>🏬 {order.branchName}</Text> : null}
        {compact ? null : <Text style={s.orderMeta}>
          {order.deliveryType === 'IMMEDIATE' ? '⚡ Immediate' : `📅 ${dateLabel(order.deliveryDate)}${order.slotLabel ? ` · ${order.slotLabel}` : ''}`}
        </Text>}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text style={s.orderTotal}>{inr(order.total)}</Text>
        <StatusPill status={order.status} />
        {order.status === 'DELIVERED' && order.paymentStatus !== 'PAID' ? <Text style={s.unpaid}>Payment due</Text> : null}
      </View>
    </Tap>
  );
}

// ---------------------------------------------------------------- Dashboard
export function AdminDashboardScreen({ navigation }) {
  const { admin } = useAuth();
  const ab = useAdminBranch();
  const h = useAdminData(ab.withBranch('/admin/dashboard'));
  const d = h.data;
  const tiles = d
    ? [
        { label: "Today's sales", value: inr(d.stats.todaySales), icon: '💰', color: colors.primary },
        { label: "Today's orders", value: d.stats.todayOrders, icon: '🧾', color: colors.blue },
        { label: 'New orders', value: d.stats.newOrders, icon: '🔔', color: colors.amber, go: () => navigation.navigate('AdminOrders', { filter: 'NEW', at: Date.now() }) },
        { label: 'To deliver', value: d.stats.pendingDeliveries, icon: '🛵', color: '#0d9488', go: () => navigation.navigate('AdminOrders', { filter: 'ACTIVE', at: Date.now() }) },
        { label: 'Payment due', value: inr(d.stats.paymentsPending), icon: '⏳', color: '#7c3aed', go: () => navigation.navigate('AdminOrders', { filter: 'UNPAID', at: Date.now() }) },
        { label: 'Low stock', value: d.stats.lowStockProducts, icon: '📉', color: colors.amber, go: () => navigation.navigate('AdminStock', { filter: 'low', at: Date.now() }) },
        { label: 'Out of stock', value: d.stats.outOfStockProducts, icon: '🚫', color: colors.red, go: () => navigation.navigate('AdminStock', { filter: 'out', at: Date.now() }) },
        { label: 'Customers', value: d.stats.registeredCustomers, icon: '👥', color: colors.ink2 },
      ]
    : [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={`Hello, ${admin?.name?.split(' ')[0] || 'Admin'} 👋`} subtitle={`Mohana Mart · ${ab.branchName}`} updatedAt={h.updatedAt} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} refreshControl={refresher(h)}>
        <ErrorNote message={h.error} onRetry={h.reload} />
        {!d && !h.error ? <Loading /> : null}
        {d ? (
          <>
            <View style={s.tiles}>
              {tiles.map((t) => (
                <Tap key={t.label} onPress={t.go} disabled={!t.go} dimWhenDisabled={false} style={s.tile} accessibilityLabel={`${t.label}: ${t.value}`}>
                  <Text style={{ fontSize: 22 }}>{t.icon}</Text>
                  <Text style={[s.tileValue, { color: t.color }]} numberOfLines={1} adjustsFontSizeToFit>{t.value}</Text>
                  <Text style={s.tileLabel}>{t.label}{t.go ? ' ›' : ''}</Text>
                </Tap>
              ))}
            </View>

            <Text style={s.section}>Recent orders</Text>
            <Card style={{ padding: 0 }}>
              {d.recentOrders.length ? (
                d.recentOrders.map((o, i) => (
                  <View key={o.id} style={i ? s.divider : null}>
                    <OrderRow order={{ ...o, orderNo: o.order_no, contactName: o.contact_name, createdAt: o.created_at, deliveryType: o.delivery_type, paymentStatus: o.payment_status, branchName: ab.branchId ? null : o.branch_name }}
                      compact onPress={() => navigation.navigate('AdminOrderDetail', { id: o.id })} />
                  </View>
                ))
              ) : (
                <Text style={s.none}>No orders yet</Text>
              )}
            </Card>

            {d.lowStock.length ? (
              <>
                <Text style={s.section}>Running low</Text>
                <Card>
                  {d.lowStock.map((p) => (
                    <Pressable key={p.id} onPress={() => navigation.navigate('AdminStock', { filter: p.stock <= 0 ? 'out' : 'low', at: Date.now() })} style={s.lowRow}>
                      <Text style={{ fontSize: 20 }}>{p.emoji || '📦'}</Text>
                      <Text style={s.lowName} numberOfLines={1}>{p.name}{!ab.branchId && p.branch_name ? ` · ${p.branch_name.replace(/^(MPMart|Mohana Mart)\s+/i, '')}` : ''}</Text>
                      <Text style={[s.lowQty, { color: p.stock <= 0 ? colors.red : colors.amber }]}>
                        {p.stock <= 0 ? 'Out' : `${p.stock} left`}
                      </Text>
                    </Pressable>
                  ))}
                </Card>
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------- Orders list
const FILTERS = [
  { key: 'NEW', label: 'New', query: 'status=PENDING', count: (c) => c.PENDING },
  { key: 'ACTIVE', label: 'To deliver', query: 'status=CONFIRMED,PREPARING,OUT_FOR_DELIVERY', count: (c) => (c.CONFIRMED || 0) + (c.PREPARING || 0) + (c.OUT_FOR_DELIVERY || 0) },
  { key: 'UNPAID', label: 'Payment due', query: 'status=DELIVERED&paymentStatus=PENDING' },
  { key: 'DELIVERED', label: 'Delivered', query: 'status=DELIVERED', count: (c) => c.DELIVERED },
  { key: 'CANCELLED', label: 'Cancelled', query: 'status=CANCELLED', count: (c) => c.CANCELLED },
  { key: 'ALL', label: 'All', query: '' },
];

export function AdminOrdersScreen({ navigation, route }) {
  const [filter, setFilter] = useState(route.params?.filter || 'NEW');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');

  // The dashboard tiles open this tab with a filter.
  useEffect(() => {
    if (route.params?.filter) setFilter(route.params.filter);
  }, [route.params?.filter, route.params?.at]);
  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const f = FILTERS.find((x) => x.key === filter);
  const qs = [f.query, term && `search=${encodeURIComponent(term)}`, 'pageSize=100'].filter(Boolean).join('&');
  const ab = useAdminBranch();
  const h = useAdminData(ab.withBranch(`/admin/orders?${qs}`));
  const counts = h.data?.counts || {};

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Orders" updatedAt={h.updatedAt} />
      <View style={s.searchWrap}>
        <TextInput value={search} onChangeText={setSearch} placeholder="Search order no., name or mobile" placeholderTextColor={colors.muted}
          style={s.search} autoCorrect={false} returnKeyType="search" />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.chips}>
        {FILTERS.map((x) => {
          const n = x.count ? x.count(counts) : null;
          const on = x.key === filter;
          return (
            <Pressable key={x.key} onPress={() => setFilter(x.key)} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[s.chipText, on && s.chipTextOn]}>{x.label}{n ? ` (${n})` : ''}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
      <ErrorNote message={h.error} onRetry={h.reload} />
      {!h.data && !h.error ? (
        <Loading />
      ) : (
        <FlatList
          data={h.data?.orders || []}
          keyExtractor={(o) => String(o.id)}
          contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 40, flexGrow: 1 }}
          refreshControl={refresher(h)}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          renderItem={({ item }) => (
            <Card style={{ padding: 0 }}>
              <OrderRow order={{ ...item, branchName: ab.branchId ? null : item.branchName }} onPress={() => navigation.navigate('AdminOrderDetail', { id: item.id })} />
            </Card>
          )}
          ListEmptyComponent={<Empty icon="🧾" title="No orders here" subtitle={term ? 'Try another search' : 'New orders appear here automatically'} />}
        />
      )}
    </View>
  );
}

// ---------------------------------------------------------------- Order detail
const NEXT_LABEL = {
  CONFIRMED: { title: 'Confirm order', icon: '✅' },
  PREPARING: { title: 'Start preparing', icon: '🧺' },
  OUT_FOR_DELIVERY: { title: 'Out for delivery', icon: '🛵' },
  DELIVERED: { title: 'Mark delivered', icon: '🎉' },
};

export function AdminOrderDetailScreen({ route, navigation }) {
  const id = route.params.id;
  const h = useAdminData(`/admin/orders/${id}`);
  const [busy, setBusy] = useState('');
  const d = h.data;

  useEffect(() => {
    if (d?.order) navigation.setOptions({ title: d.order.orderNo });
  }, [d?.order, navigation]);

  // Optimistic: show the change at once, put it back if the server refuses.
  const act = async (key, patch, request, done) => {
    const before = h.data;
    setBusy(key);
    h.hold.current = true;
    h.setData((cur) => ({ ...cur, order: { ...cur.order, ...patch } }));
    try {
      const r = await request();
      h.setData((cur) => ({ ...cur, order: r.order }));
      api(`/admin/orders/${id}`).then(h.setData).catch(() => {}); // refresh allowed next steps
      if (done) Alert.alert('Done', done);
    } catch (e) {
      h.setData(before);
      Alert.alert('Could not update', e.message);
    } finally {
      h.hold.current = false;
      setBusy('');
    }
  };

  const setStatus = (status, note) =>
    act(status, { status }, () => api(`/admin/orders/${id}/status`, { method: 'PATCH', body: { status, ...(note ? { note } : {}) } }));

  const cancel = () =>
    Alert.alert('Cancel this order?', 'The items go back into stock and the customer is told the order was cancelled.', [
      { text: 'Keep order', style: 'cancel' },
      { text: 'Cancel order', style: 'destructive', onPress: () => setStatus('CANCELLED', 'Cancelled by store') },
    ]);

  const markPaid = () =>
    Alert.alert(`Payment received: ${inr(d.order.total)}`, 'How did the customer pay?', [
      { text: 'Not yet', style: 'cancel' },
      { text: '💵 Cash', onPress: () => pay('COD') },
      { text: '📱 UPI', onPress: () => pay('UPI') },
    ]);
  const pay = (method) =>
    act('PAY', { paymentStatus: 'PAID', paymentMethod: method },
      () => api(`/admin/orders/${id}/payment`, { method: 'PATCH', body: { paymentStatus: 'PAID', paymentMethod: method } }));

  if (h.error && !d) return <ErrorNote message={h.error} onRetry={h.reload} />;
  if (!d) return <Loading />;
  const { order, customer } = d;
  const allowed = d.allowedNext || [];
  const forward = allowed.filter((x) => x !== 'CANCELLED');
  const a = order.address || {};
  const addressText = [a.line1, a.line2, a.landmark && `Near ${a.landmark}`, a.city, a.state && `${a.state} - ${a.pincode}`].filter(Boolean).join(', ');
  const paid = order.paymentStatus === 'PAID';

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 48 }} refreshControl={refresher(h)}>
      <Card>
        <View style={s.rowBetween}>
          <StatusPill status={order.status} />
          <Text style={s.muted}>{dateTime(order.createdAt)}</Text>
        </View>
        <Text style={s.bigTotal}>{inr(order.total)}</Text>
        {order.branchName || order.branch?.name ? <Text style={s.orderBranch}>🏬 {order.branch?.name || order.branchName}</Text> : null}
        <Text style={[s.payState, { color: paid ? colors.primaryDark : colors.amber }]}>
          {paid ? `✅ Paid by ${order.paymentMethod === 'UPI' ? 'UPI' : 'cash'}` : `⏳ ${order.paymentPreference === 'UPI' ? 'UPI' : 'Cash'} on delivery · not paid yet`}
        </Text>

        {forward.length ? (
          <View style={{ gap: 10, marginTop: 14 }}>
            {forward.map((st, i) => (
              <Button key={st} title={NEXT_LABEL[st]?.title || STATUS[st]?.label} icon={NEXT_LABEL[st]?.icon}
                variant={i === 0 ? 'primary' : 'outline'} loading={busy === st} disabled={!!busy} onPress={() => setStatus(st)} />
            ))}
          </View>
        ) : null}
        {!paid && order.status !== 'CANCELLED' ? (
          <Button title="Record payment" icon="💰" variant="secondary" style={{ marginTop: 10 }} loading={busy === 'PAY'} disabled={!!busy} onPress={markPaid} />
        ) : null}
        {allowed.includes('CANCELLED') ? (
          <Pressable onPress={cancel} disabled={!!busy} style={{ marginTop: 14, alignSelf: 'center', padding: 6 }}>
            <Text style={{ color: colors.red, fontWeight: '700' }}>Cancel order</Text>
          </Pressable>
        ) : null}
      </Card>

      <Text style={s.section}>Customer</Text>
      <Card>
        <Text style={s.strong}>{order.contactName}</Text>
        <Text style={s.muted}>+91 {order.contactMobile}{customer?.orderCount ? ` · ${customer.orderCount} orders` : ''}</Text>
        <Text style={[s.body, { marginTop: 8 }]}>{addressText}</Text>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <Button small style={{ flex: 1 }} variant="secondary" icon="📞" title="Call" onPress={() => Linking.openURL(`tel:+91${order.contactMobile}`)} />
          <Button small style={{ flex: 1 }} variant="outline" icon="🗺️" title="Map"
            onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressText)}`)} />
        </View>
      </Card>

      <Text style={s.section}>Delivery</Text>
      <Card>
        <Text style={s.body}>
          {order.deliveryType === 'IMMEDIATE'
            ? `⚡ Immediate delivery${order.etaMinutes ? ` · about ${order.etaMinutes} min` : ''}`
            : `📅 ${dateLabel(order.deliveryDate)}${order.slotLabel ? ` · ${order.slotLabel}` : ''}`}
        </Text>
        {order.notes ? <Text style={[s.muted, { marginTop: 6 }]}>Note: {order.notes}</Text> : null}
        {order.cancelReason ? <Text style={[s.muted, { marginTop: 6, color: colors.red }]}>Cancelled: {order.cancelReason}</Text> : null}
      </Card>

      {['DELIVERED', 'CANCELLED'].includes(order.status) ? (order.partnerName ? <Text style={[s.muted, { marginTop: 8 }]}>🛵 {order.partnerName}</Text> : null) : (
        <PartnerPicker order={order} busy={busy} onPick={(p) => act('PARTNER', { partnerId: p?.id ?? null, partnerName: p?.name ?? null },
          () => api(`/admin/orders/${id}/partner`, { method: 'PATCH', body: { partnerId: p?.id ?? null } }))} />
      )}

      <Text style={s.section}>Items ({order.itemCount})</Text>
      <Card>
        {order.items.map((it) => (
          <View key={it.id} style={s.itemRow}>
            <ProductImage product={it} size={44} />
            <View style={{ flex: 1 }}>
              <Text style={s.body} numberOfLines={2}>{it.name}</Text>
              <Text style={s.muted}>{it.quantity} × {inr(it.price)}{it.unit ? ` · ${it.unit}` : ''}</Text>
            </View>
            <Text style={s.strong}>{inr(it.lineTotal)}</Text>
          </View>
        ))}
        <View style={s.totals}>
          <Line label="Items" value={inr(order.subtotal)} />
          <Line label="Delivery" value={order.deliveryCharge ? inr(order.deliveryCharge) : 'Free'} />
          <Line label="Total" value={inr(order.total)} bold />
        </View>
      </Card>

      {order.history?.length ? (
        <>
          <Text style={s.section}>History</Text>
          <Card>
            {order.history.map((x, i) => (
              <View key={i} style={{ marginBottom: 10 }}>
                <Text style={s.body}>{STATUS[x.status]?.icon} {x.note || STATUS[x.status]?.label}</Text>
                <Text style={s.muted}>{dateTime(x.at)}{x.actor ? ` · ${x.actor}` : ''}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}

/** Choose who delivers the order: the delivery partners of its branch. */
function PartnerPicker({ order, busy, onPick }) {
  const [partners, setPartners] = useState(null);
  useEffect(() => { api(`/admin/delivery/partners?branch=${order.branchId}`).then((d) => setPartners(d.partners)).catch(() => setPartners([])); }, [order.branchId, order.partnerId]);
  return (
    <>
      <Text style={s.section}>Delivery partner</Text>
      <Card>
        {!partners ? <Text style={s.muted}>Loading…</Text> : !partners.length ? (
          <Text style={s.muted}>No delivery partners at this branch yet. The Super Admin adds them in the web dashboard under Staff.</Text>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {partners.map((p) => {
              const on = p.id === order.partnerId;
              return (
                <Pressable key={p.id} disabled={!!busy || on} onPress={() => onPick(p)} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
                  <Text style={[s.chipText, on && s.chipTextOn]}>🛵 {p.name}{p.outNow ? ` · ${p.outNow} on the way` : ''}</Text>
                </Pressable>
              );
            })}
            {order.partnerId ? <Pressable disabled={!!busy} onPress={() => onPick(null)} style={s.chip} accessibilityRole="button"><Text style={s.chipText}>Remove</Text></Pressable> : null}
          </View>
        )}
      </Card>
    </>
  );
}

function Line({ label, value, bold }) {
  return (
    <View style={[s.rowBetween, { marginTop: 4 }]}>
      <Text style={bold ? s.strong : s.muted}>{label}</Text>
      <Text style={bold ? s.strong : s.body}>{value}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- Stock
const STOCK_FILTERS = [
  { key: '', label: 'All' },
  { key: 'low', label: 'Low stock' },
  { key: 'out', label: 'Out of stock' },
];

export function AdminStockScreen({ route }) {
  const [filter, setFilter] = useState(route.params?.filter ?? '');
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    if (route.params?.filter !== undefined) setFilter(route.params.filter);
  }, [route.params?.filter, route.params?.at]);
  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  const qs = [filter && `stock=${filter}`, term && `search=${encodeURIComponent(term)}`].filter(Boolean).join('&');
  const ab = useAdminBranch();
  const h = useAdminData(ab.withBranch(`/admin/inventory${qs ? `?${qs}` : ''}`));

  // One row per product per branch: the stock of each branch is kept separately.
  const saved = (product) =>
    h.setData((cur) => ({ ...cur, items: cur.items.map((p) => (p.id === product.id && p.branchId === product.branchId ? product : p)) }));

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="Stock" updatedAt={h.updatedAt} />
      <View style={s.searchWrap}>
        <TextInput value={search} onChangeText={setSearch} placeholder="Search by name or barcode" placeholderTextColor={colors.muted}
          style={s.search} autoCorrect={false} returnKeyType="search" />
      </View>
      <View style={s.chips}>
        {STOCK_FILTERS.map((x) => {
          const on = x.key === filter;
          return (
            <Pressable key={x.label} onPress={() => setFilter(x.key)} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[s.chipText, on && s.chipTextOn]}>{x.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <ErrorNote message={h.error} onRetry={h.reload} />
      {!h.data && !h.error ? (
        <Loading />
      ) : (
        <FlatList
          data={h.data?.items || []}
          keyExtractor={(p) => `${p.branchId}-${p.id}`}
          contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 40, flexGrow: 1 }}
          refreshControl={refresher(h)}
          initialNumToRender={12}
          windowSize={7}
          ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
          renderItem={({ item: p }) => (
            <Tap onPress={() => setEditing(p)} style={[s.card, s.stockRow]} accessibilityLabel={`${p.name}${p.branchName ? ` at ${p.branchName}` : ''}, ${p.stock} in stock. Change stock`}>
              <ProductImage product={p} size={52} />
              <View style={{ flex: 1 }}>
                <Text style={s.body} numberOfLines={2}>{p.name}{p.isActive ? '' : ' (hidden)'}</Text>
                <Text style={s.muted}>{inr(p.price)}{p.unit ? ` · ${p.unit}` : ''}</Text>
                {p.barcode ? <Text style={s.muted} numberOfLines={1}>Barcode: {p.barcode}</Text> : null}
                {!ab.branchId && p.branchName ? <Text style={s.orderBranch} numberOfLines={1}>🏬 {p.branchName}</Text> : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[s.stockNum, { color: p.stock <= 0 ? colors.red : p.stockStatus === 'LOW_STOCK' ? colors.amber : colors.ink }]}>{p.stock}</Text>
                <Text style={s.muted}>in stock ›</Text>
              </View>
            </Tap>
          )}
          ListEmptyComponent={<Empty icon="📦" title="No products here" subtitle={filter ? 'Nothing is running low 🎉' : 'Try another search'} />}
        />
      )}
      <StockModal product={editing} onClose={() => setEditing(null)} onSaved={saved} />
    </View>
  );
}

function StockModal({ product, onClose, onSaved }) {
  const [mode, setMode] = useState('add');
  const [qty, setQty] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setMode('add');
    setQty('');
    setError('');
  }, [product]);

  if (!product) return null;
  const n = Number(qty);
  const valid = qty !== '' && Number.isInteger(n) && n >= 0;
  const after = !valid ? null : mode === 'add' ? product.stock + n : mode === 'remove' ? product.stock - n : n;

  const save = async () => {
    setError('');
    if (!valid || (mode !== 'set' && n === 0)) return setError('Enter a quantity');
    if (after < 0) return setError(`Only ${product.stock} in stock`);
    setBusy(true);
    try {
      const r = await api(`/admin/inventory/${product.id}/adjust`, { method: 'POST', body: { mode, quantity: n, note: 'Updated from the app', branchId: product.branchId } });
      onSaved(r.product);
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.modalBg} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        <View style={s.sheet}>
          <Text style={s.sheetTitle} numberOfLines={2}>{product.name}</Text>
          {product.branchName ? <Text style={s.orderBranch}>🏬 Stock at {product.branchName}</Text> : null}
          {product.barcode ? <Text style={s.muted} selectable>Barcode: {product.barcode}</Text> : null}
          <Text style={s.muted}>Now in stock: <Text style={s.strong}>{product.stock}</Text></Text>
          <View style={[s.chips, { paddingHorizontal: 0, marginTop: 14 }]}>
            {[['add', '➕ Add'], ['remove', '➖ Remove'], ['set', '✏️ Set to']].map(([k, label]) => (
              <Pressable key={k} onPress={() => setMode(k)} style={[s.chip, mode === k && s.chipOn]} accessibilityRole="button" accessibilityState={{ selected: mode === k }}>
                <Text style={[s.chipText, mode === k && s.chipTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <Input label="Quantity" value={qty} onChangeText={(t) => setQty(t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" maxLength={6} autoFocus placeholder="0" />
          {after !== null && after >= 0 ? <Text style={[s.muted, { marginBottom: 10 }]}>Stock after saving: <Text style={s.strong}>{after}</Text></Text> : null}
          {error ? <Text style={{ color: colors.red, marginBottom: 10 }}>{error}</Text> : null}
          <Button title="Save stock" onPress={save} loading={busy} />
          <Button title="Cancel" variant="outline" style={{ marginTop: 10 }} onPress={onClose} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ---------------------------------------------------------------- More
export function AdminMoreScreen({ navigation }) {
  const { admin, logout } = useAuth();
  const confirmLogout = () =>
    Alert.alert('Log out?', 'You will stop getting new-order alerts on this phone.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: () => { resetAdminBranches(); logout(); } },
    ]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="More" branches={false} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <Card>
          <Text style={s.strong}>🔐 {admin?.name}</Text>
          <Text style={s.muted}>{admin?.email}</Text>
          <Text style={[s.orderBranch, { marginTop: 6 }]}>{isSuperAdmin(admin) ? '👑 Super Admin · all branches' : `🏬 Branch manager · ${admin?.branchName || ''}`}</Text>
          <Text style={[s.muted, { marginTop: 8 }]}>New orders and stock alerts arrive on this phone as notifications while you are logged in.</Text>
        </Card>
        <Card style={{ marginTop: 14, padding: 0 }}>
          <MoreRow icon="🖥️" label="Open full web dashboard" hint="Products, offers, delivery slots, reports, settings" onPress={() => Linking.openURL(BASE_URL)} />
          <MoreRow icon="🔑" label="Change password" onPress={() => navigation.navigate('AdminPassword')} divider />
          <MoreRow icon="🚪" label="Log out" danger onPress={confirmLogout} divider />
        </Card>
      </ScrollView>
    </View>
  );
}

function MoreRow({ icon, label, hint, onPress, danger, divider }) {
  return (
    <Pressable onPress={onPress} style={[s.moreRow, divider && s.divider]} accessibilityRole="button">
      <Text style={{ fontSize: 20 }}>{icon}</Text>
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontWeight: '700' }, danger && { color: colors.red }]}>{label}</Text>
        {hint ? <Text style={s.muted}>{hint}</Text> : null}
      </View>
      <Text style={s.muted}>›</Text>
    </Pressable>
  );
}

export function AdminPasswordScreen({ navigation }) {
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setError('');
    if (next.length < 8) return setError('New password must be at least 8 characters');
    if (next !== confirm) return setError('Passwords do not match');
    setBusy(true);
    try {
      await api('/admin/me/password', { method: 'PUT', body: { currentPassword: cur, newPassword: next } });
      Alert.alert('Done', 'Admin password changed');
      navigation.goBack();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView style={{ backgroundColor: '#fff' }} contentContainerStyle={{ padding: 18 }} keyboardShouldPersistTaps="handled">
      <Input label="Current password" value={cur} onChangeText={setCur} secureTextEntry />
      <Input label="New password (8+ characters)" value={next} onChangeText={setNext} secureTextEntry />
      <Input label="Confirm new password" value={confirm} onChangeText={setConfirm} secureTextEntry />
      {error ? <Text style={{ color: colors.red, marginBottom: 12 }}>{error}</Text> : null}
      <Button title="Change password" onPress={save} loading={busy} />
    </ScrollView>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.dark, paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8 },
  headerTitle: { color: '#fff', fontSize: font.xl, fontWeight: '900', marginTop: 8 },
  headerSub: { color: '#cbd5e1', fontSize: font.sm, marginTop: 2 },
  branchChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)' },
  branchChipOn: { backgroundColor: '#fff' },
  branchChipText: { color: '#e2e8f0', fontSize: font.sm, fontWeight: '700' },
  branchChipTextOn: { color: colors.dark },
  branchFixed: { alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.12)' },
  branchFixedText: { color: '#fff', fontSize: font.sm, fontWeight: '800' },
  orderBranch: { fontSize: font.xs, fontWeight: '700', color: colors.primaryDark, marginTop: 2 },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: 16, ...shadow },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  tile: { width: '48.5%', minHeight: 116, backgroundColor: colors.card, borderRadius: radius.lg, padding: 14, ...shadow },
  tileValue: { fontSize: font.xl, fontWeight: '900', marginTop: 6 },
  tileLabel: { fontSize: font.sm, color: colors.ink2, marginTop: 2, fontWeight: '600' },
  section: { fontSize: font.sm, fontWeight: '800', color: colors.ink2, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 22, marginBottom: 10 },
  orderRow: { flexDirection: 'row', padding: 14, gap: 10 },
  orderNo: { fontSize: font.md, fontWeight: '800', color: colors.ink },
  orderMeta: { fontSize: font.sm, color: colors.ink2, marginTop: 2 },
  orderTotal: { fontSize: font.md, fontWeight: '900', color: colors.ink },
  unpaid: { fontSize: font.xs, color: colors.amber, fontWeight: '800' },
  divider: { borderTopWidth: 1, borderTopColor: colors.line },
  none: { padding: 16, color: colors.muted, textAlign: 'center' },
  lowRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  lowName: { flex: 1, fontSize: font.md, color: colors.ink },
  lowQty: { fontWeight: '800', fontSize: font.sm },
  searchWrap: { paddingHorizontal: 16, paddingTop: 12 },
  search: { backgroundColor: '#fff', borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.line, paddingHorizontal: 14, paddingVertical: 11, fontSize: font.md, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1.5, borderColor: colors.line },
  chipOn: { backgroundColor: colors.dark, borderColor: colors.dark },
  chipText: { fontSize: font.sm, fontWeight: '700', color: colors.ink2 },
  chipTextOn: { color: '#fff' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bigTotal: { fontSize: 32, fontWeight: '900', color: colors.ink, marginTop: 12 },
  payState: { fontSize: font.md, fontWeight: '700', marginTop: 2 },
  strong: { fontSize: font.md, fontWeight: '800', color: colors.ink },
  body: { fontSize: font.md, color: colors.ink },
  muted: { fontSize: font.sm, color: colors.muted },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  totals: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10, marginTop: 4 },
  stockRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  stockNum: { fontSize: font.xl, fontWeight: '900' },
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 22, paddingBottom: 34 },
  sheetTitle: { fontSize: font.lg, fontWeight: '900', color: colors.ink, marginBottom: 4 },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 },
});
