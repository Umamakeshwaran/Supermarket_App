import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { useBranch, findBranches } from '../context/BranchContext';
import { useCart } from '../context/CartContext';
import { Button, ErrorNote, Tap } from '../components/ui';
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
        Alert.alert('Location not available', 'Allow location for MPMart in your phone settings, or pick a branch from the list. Branches are sorted using your delivery PIN code.');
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
            <Tap onPress={() => pick(b)} style={[s.card, selected && s.cardOn]} accessibilityLabel={`Choose ${b.name}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={s.name} numberOfLines={1}>{b.name}</Text>
                {selected && <Text style={[s.pill, s.pillOn]}>Selected</Text>}
                {!selected && recommended && <Text style={s.pill}>{data.reason === 'location' ? 'Nearest' : 'Suggested'}</Text>}
              </View>
              <Text style={s.addr}>{b.address}{b.area ? `, ${b.area}` : ''}, {b.city} – {b.pincode}</Text>
              <View style={s.metaRow}>
                {b.distanceKm !== null && <Text style={s.meta}>📍 {b.distanceKm} km</Text>}
                <Text style={[s.meta, { color: b.isOpen ? colors.primaryDark : colors.red }]}>{b.isOpen ? `Open · till ${b.closeTime}` : `Closed · opens ${b.openTime}`}</Text>
                <Text style={s.meta}>{b.immediateEnabled ? `⚡ ~${b.immediateEtaMinutes} min` : '📅 Scheduled only'}</Text>
              </View>
              {b.servesPincode === false && <Text style={s.warn}>Does not deliver to {pincode}</Text>}
              {saving === b.id && <ActivityIndicator color={colors.primary} style={{ marginTop: 6 }} />}
            </Tap>
          );
        }}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: font.md, color: colors.ink2 },
  card: { backgroundColor: '#fff', borderRadius: radius.lg, padding: 16, borderWidth: 2, borderColor: 'transparent', ...shadow, shadowOpacity: 0.05, gap: 4 },
  cardOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  name: { fontSize: font.lg, fontWeight: '800', color: colors.ink, flexShrink: 1 },
  pill: { fontSize: 11, fontWeight: '800', color: colors.primaryDark, backgroundColor: '#dcfce7', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  pillOn: { color: '#fff', backgroundColor: colors.primary },
  addr: { fontSize: font.sm, color: colors.ink2 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  meta: { fontSize: font.sm, fontWeight: '700', color: colors.ink2 },
  warn: { fontSize: font.sm, fontWeight: '700', color: colors.red, marginTop: 4 },
});
