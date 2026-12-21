import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useBranch, findBranches } from '../context/BranchContext';
import { useCart } from '../context/CartContext';
import { Button, ErrorNote, Tap } from '../components/ui';
import BranchMap from '../components/BranchMap';
import { colors, font, radius, shadow } from '../theme';

/** Lists the branches nearest first; the customer picks one (or lets the app use their location). */
export default function BranchPickerScreen({ navigation }) {
  const { user } = useAuth();
  const { branch, coords, chooseBranch, detect } = useBranch();
  const cart = useCart();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(null);
  const [view, setView] = useState('list'); // list | map
  const pincode = user?.address?.pincode;

  const load = useCallback(async (location = coords) => {
    try {
      setData(await findBranches({ coords: location, pincode }));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [coords, pincode]);

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const useLocation = async () => {
    setLocating(true);
    try {
      const r = await detect({ ask: 'force' });
      if (!r.location) {
        Alert.alert('Location not available', 'Allow location for Mohana Mart in your phone settings, or pick a branch from the list. Branches are sorted using your delivery PIN code.');
      }
      setData(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setLocating(false);
    }
  };

  const pick = (b) => {
    if (branch && b.id === branch.id) return navigation.goBack();
    if (!b.orderable) {
      return Alert.alert(`${b.name} is temporarily closed`, b.statusNote || 'It is not taking orders right now. Please choose another branch.');
    }
    const go = async () => {
      setSaving(b.id);
      try {
        await chooseBranch(b);
        navigation.goBack();
      } catch (e) {
        Alert.alert('Could not switch branch', e.message);
      } finally {
        setSaving(null);
      }
    };
    if (b.servesPincode === false) {
      return Alert.alert('Outside the delivery area', `${b.name} does not deliver to PIN code ${pincode}. You can browse it, but you will need a delivery address it covers to order.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch anyway', onPress: go },
      ]);
    }
    if (cart.count > 0) {
      return Alert.alert(`Switch to ${b.name}?`, 'Your cart will use this branch\'s prices and stock. Items it does not sell will be removed.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', onPress: go },
      ]);
    }
    go();
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['bottom']}>
      <View style={s.seg}>
        {[['list', '☰  List'], ['map', '🗺️  Map']].map(([k, label]) => (
          <Pressable key={k} onPress={() => setView(k)} style={[s.segBtn, view === k && s.segOn]} accessibilityRole="button" accessibilityState={{ selected: view === k }}>
            <Text style={[s.segText, view === k && s.segTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {view === 'map' ? (
        <View style={{ flex: 1, padding: 16, paddingTop: 8, gap: 10 }}>
          {data ? (
            <BranchMap branches={data.branches} selectedId={branch?.id} coords={data.location || coords}
              onPick={(id) => { const b = data.branches.find((x) => x.id === id); if (b) pick(b); }} />
          ) : <ActivityIndicator color={colors.primary} style={{ marginTop: 20 }} />}
          <Text style={s.hint}>Tap a branch on the map, then “Shop from here”. 🟢 your branch · 🟠 open · ⚪ temporarily closed</Text>
        </View>
      ) : (
      <FlatList
        data={data?.branches || []}
        keyExtractor={(b) => String(b.id)}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            <Text style={s.intro}>Products, prices, offers and delivery times depend on the branch you shop from.</Text>
            <Button title={locating ? 'Finding you…' : '📍  Use my current location'} variant="secondary" onPress={useLocation} loading={locating} />
            <ErrorNote message={error} onRetry={() => load()} />
            {!data && !error && <ActivityIndicator color={colors.primary} style={{ marginTop: 20 }} />}
          </View>
        }
        renderItem={({ item: b }) => {
          const selected = branch && branch.id === b.id;
          const recommended = data.recommendedId === b.id;
          return (
            <Tap onPress={() => pick(b)} style={[s.card, selected && s.cardOn, !b.orderable && { opacity: 0.75 }]} accessibilityLabel={`Choose ${b.name}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={s.name} numberOfLines={1}>{b.name}</Text>
                {selected && <Text style={[s.pill, s.pillOn]}>Selected</Text>}
                {!selected && recommended && <Text style={s.pill}>{data.reason === 'location' ? 'Nearest' : 'Suggested'}</Text>}
                {!b.orderable && <Text style={[s.pill, s.pillClosed]}>Temporarily closed</Text>}
              </View>
              <Text style={s.addr}>{b.address}{b.area ? `, ${b.area}` : ''}, {b.city}, {b.state} – {b.pincode}</Text>
              {!b.orderable && b.statusNote ? <Text style={s.warn}>💬 {b.statusNote}</Text> : null}
              <View style={s.metaRow}>
                {b.distanceKm !== null && <Text style={s.meta}>📍 {b.distanceKm} km</Text>}
                {b.orderable && <Text style={[s.meta, { color: b.isOpen ? colors.primaryDark : colors.red }]}>{b.isOpen ? `Open · till ${b.closeTime}` : `Closed · opens ${b.openTime}`}</Text>}
                <Text style={s.meta}>{b.immediateEnabled ? `⚡ ~${b.immediateEtaMinutes} min` : '📅 Scheduled only'}</Text>
              </View>
              {b.servesPincode === false && <Text style={s.warn}>Does not deliver to {pincode}</Text>}
              <View style={s.links}>
                <Text style={s.link} onPress={() => Linking.openURL(b.mapsUrl)}>🧭 Directions</Text>
                {b.phone ? <Text style={s.link} onPress={() => Linking.openURL(`tel:${b.phone.replace(/\s/g, '')}`)}>📞 Call</Text> : null}
              </View>
              {saving === b.id && <ActivityIndicator color={colors.primary} style={{ marginTop: 6 }} />}
            </Tap>
          );
        }}
      />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: font.md, color: colors.ink2 },
  card: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, borderWidth: 2, borderColor: 'transparent', ...shadow, shadowOpacity: 0.05, gap: 4 },
  cardOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  name: { fontSize: font.lg, fontWeight: '800', color: colors.ink, flexShrink: 1 },
  pill: { fontSize: 11, fontWeight: '800', color: colors.primaryDark, backgroundColor: '#e8f5e9', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  pillOn: { color: '#fff', backgroundColor: colors.primary },
  addr: { fontSize: font.sm, color: colors.ink2 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  meta: { fontSize: font.sm, fontWeight: '700', color: colors.ink2 },
  pillClosed: { color: '#92400e', backgroundColor: '#fef3c7' },
  seg: { flexDirection: 'row', margin: 16, marginBottom: 0, backgroundColor: '#e5e7eb', borderRadius: 999, padding: 4 },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: 999, alignItems: 'center' },
  segOn: { backgroundColor: '#fff', ...shadow, shadowOpacity: 0.08 },
  segText: { fontSize: font.md, fontWeight: '700', color: colors.ink2 },
  segTextOn: { color: colors.primaryDark },
  hint: { fontSize: font.sm, color: colors.ink2, textAlign: 'center' },
  links: { flexDirection: 'row', gap: 18, marginTop: 8 },
  link: { color: colors.primary, fontWeight: '800', fontSize: font.sm },
  warn: { fontSize: font.sm, fontWeight: '700', color: colors.red, marginTop: 4 },
});
