import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { api, peek } from '../api';
import { useBranch } from '../context/BranchContext';
import { useStock } from '../context/StockContext';
import { Button, CartBar, Empty, ErrorNote, Loading, ProductCard } from '../components/ui';
import { colors, font, radius, shadow } from '../theme';

const SORTS = [
  ['popular', 'Popular'],
  ['price_asc', 'Price: Low to High'],
  ['price_desc', 'Price: High to Low'],
  ['discount', 'Biggest discount'],
  ['name', 'Name (A–Z)'],
];
const PRICE_RANGES = [
  ['', '', 'Any price'],
  ['', '50', 'Under ₹50'],
  ['50', '150', '₹50 – ₹150'],
  ['150', '300', '₹150 – ₹300'],
  ['300', '', 'Above ₹300'],
];

/**
 * Used both as the "Browse" tab (search + category chips) and as a pushed screen
 * for a category, featured list or deals.
 */
export default function ProductListScreen({ navigation, route }) {
  const params = route.params || {};
  const isBrowseTab = route.name === 'Browse';
  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState(params.categoryId || null);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filters, setFilters] = useState({ sort: 'popular', inStock: !!params.inStock, onOffer: !!params.onOffer, min: '', max: '' });
  const [showFilters, setShowFilters] = useState(false);
  const [products, setProducts] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const inputRef = useRef(null);
  const { branch, version } = useBranch();
  const { stockVersion } = useStock();
  // A different branch has a different range: clear the old list while the new one loads.
  useEffect(() => { setProducts(null); }, [version]);

  useEffect(() => {
    if (params.title && !isBrowseTab) navigation.setOptions({ title: params.title });
  }, [navigation, params.title, isBrowseTab]);

  useEffect(() => {
    if (params.focus) setTimeout(() => inputRef.current?.focus(), 300);
  }, [params.focus]);

  useFocusEffect(
    useCallback(() => {
      if (peek('/categories')) setCategories(peek('/categories').categories);
      api('/categories').then((d) => setCategories(d.categories)).catch(() => {});
    }, [version]) // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    const q = new URLSearchParams();
    if (debounced) q.set('search', debounced);
    if (category) q.set('category', String(category));
    if (params.featured) q.set('featured', 'true');
    if (filters.onOffer) q.set('onOffer', 'true');
    if (filters.inStock) q.set('inStock', 'true');
    if (filters.min) q.set('minPrice', filters.min);
    if (filters.max) q.set('maxPrice', filters.max);
    q.set('sort', filters.sort);
    const path = `/products?${q}`;
    const saved = peek(path); // saved copies are kept per branch
    if (saved) setProducts(saved.products); // instant, then refreshed below
    try {
      const d = await api(path);
      setProducts(d.products);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [debounced, category, filters, params.featured, version, stockVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload whenever the screen comes into view or the branch's stock changes, so admin changes (new products, prices, stock) show up.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const activeFilterCount = (filters.sort !== 'popular') + filters.inStock + filters.onOffer + !!(filters.min || filters.max);

  const header = (
    <View>
      <View style={s.searchRow}>
        <View style={s.searchBox}>
          <Text style={{ fontSize: 18 }}>🔍</Text>
          <TextInput
            ref={inputRef}
            value={search}
            onChangeText={setSearch}
            placeholder="Search products"
            placeholderTextColor={colors.muted}
            style={s.searchInput}
            returnKeyType="search"
          />
          {search ? <Text onPress={() => setSearch('')} style={s.clear}>✕</Text> : null}
        </View>
        <Pressable onPress={() => setShowFilters(true)} style={[s.filterBtn, activeFilterCount > 0 && { backgroundColor: colors.primary }]} accessibilityLabel="Filters">
          <Text style={[s.filterText, activeFilterCount > 0 && { color: '#fff' }]}>⚙︎ Filter{activeFilterCount ? ` (${activeFilterCount})` : ''}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        <Pressable onPress={() => setCategory(null)} style={[s.chip, !category && s.chipOn]}>
          <Text style={[s.chipText, !category && s.chipTextOn]}>🛒 All</Text>
        </Pressable>
        {categories.map((c) => (
          <Pressable key={c.id} onPress={() => setCategory(c.id)} style={[s.chip, category === c.id && s.chipOn]}>
            <Text style={[s.chipText, category === c.id && s.chipTextOn]}>{c.emoji} {c.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {products && <Text style={s.count}>{products.length} product{products.length === 1 ? '' : 's'}{branch ? ` at ${branch.name}` : ''}</Text>}
    </View>
  );

  const Wrapper = isBrowseTab ? SafeAreaView : View;

  return (
    <Wrapper style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      {isBrowseTab && <Text style={s.title}>Browse</Text>}
      <ErrorNote message={error} onRetry={load} />
      {!products && !error ? (
        <>{header}<Loading /></>
      ) : (
        <FlatList
          data={products || []}
          keyExtractor={(p) => String(p.id)}
          numColumns={2}
          ListHeaderComponent={header}
          columnWrapperStyle={{ gap: 12, paddingHorizontal: 16 }}
          contentContainerStyle={{ gap: 12, paddingBottom: 110 }}
          keyboardShouldPersistTaps="handled"
          // Render (and fetch photos for) only what's on screen plus a little ahead.
          initialNumToRender={6}
          maxToRenderPerBatch={6}
          windowSize={5}
          removeClippedSubviews
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          renderItem={({ item }) => (
            <View style={{ flex: 1, maxWidth: '50%' }}>
              <ProductCard product={item} onPress={() => navigation.navigate('ProductDetail', { product: item })} />
            </View>
          )}
          ListEmptyComponent={<Empty icon="🔎" title="No products found" subtitle="Try another word or clear the filters" />}
        />
      )}
      <CartBar onPress={() => navigation.navigate(isBrowseTab ? 'Cart' : 'Tabs', isBrowseTab ? undefined : { screen: 'Cart' })} />

      <Modal visible={showFilters} animationType="slide" transparent onRequestClose={() => setShowFilters(false)}>
        <Pressable style={s.backdrop} onPress={() => setShowFilters(false)} />
        <View style={s.sheet}>
          <View style={s.handle} />
          <Text style={s.sheetTitle}>Filters & sort</Text>
          <Text style={s.group}>Sort by</Text>
          <View style={s.wrap}>
            {SORTS.map(([k, l]) => (
              <Pressable key={k} onPress={() => setFilters({ ...filters, sort: k })} style={[s.chip, filters.sort === k && s.chipOn]}>
                <Text style={[s.chipText, filters.sort === k && s.chipTextOn]}>{l}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.group}>Price</Text>
          <View style={s.wrap}>
            {PRICE_RANGES.map(([min, max, l]) => {
              const on = filters.min === min && filters.max === max;
              return (
                <Pressable key={l} onPress={() => setFilters({ ...filters, min, max })} style={[s.chip, on && s.chipOn]}>
                  <Text style={[s.chipText, on && s.chipTextOn]}>{l}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={s.group}>Show</Text>
          <View style={s.wrap}>
            <Pressable onPress={() => setFilters({ ...filters, inStock: !filters.inStock })} style={[s.chip, filters.inStock && s.chipOn]}>
              <Text style={[s.chipText, filters.inStock && s.chipTextOn]}>✓ In stock only</Text>
            </Pressable>
            <Pressable onPress={() => setFilters({ ...filters, onOffer: !filters.onOffer })} style={[s.chip, filters.onOffer && s.chipOn]}>
              <Text style={[s.chipText, filters.onOffer && s.chipTextOn]}>🏷️ On offer</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 20 }}>
            <Button style={{ flex: 1 }} variant="outline" title="Clear" onPress={() => setFilters({ sort: 'popular', inStock: false, onOffer: false, min: '', max: '' })} />
            <Button style={{ flex: 1 }} title="Show results" onPress={() => setShowFilters(false)} />
          </View>
        </View>
      </Modal>
    </Wrapper>
  );
}

const s = StyleSheet.create({
  title: { fontSize: font.xxl, fontWeight: '900', color: colors.ink, paddingHorizontal: 16, paddingTop: 8 },
  searchRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12 },
  searchBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: radius.md, paddingHorizontal: 14, ...shadow, shadowOpacity: 0.05 },
  searchInput: { flex: 1, fontSize: font.md, paddingVertical: 13, color: colors.ink },
  clear: { color: colors.muted, fontSize: font.lg, padding: 4 },
  filterBtn: { backgroundColor: '#fff', borderRadius: radius.md, paddingHorizontal: 14, justifyContent: 'center', ...shadow, shadowOpacity: 0.05 },
  filterText: { fontWeight: '700', color: colors.ink, fontSize: font.sm },
  chips: { paddingHorizontal: 16, gap: 8, paddingVertical: 14 },
  chip: { borderWidth: 1.5, borderColor: colors.line, backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: font.sm, fontWeight: '700', color: colors.ink2 },
  chipTextOn: { color: '#fff' },
  count: { paddingHorizontal: 16, color: colors.muted, marginBottom: 4, fontSize: font.sm },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 36 },
  handle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: 12 },
  sheetTitle: { fontSize: font.xl, fontWeight: '900', color: colors.ink },
  group: { fontSize: font.sm, fontWeight: '800', color: colors.muted, textTransform: 'uppercase', letterSpacing: 1, marginTop: 18, marginBottom: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
