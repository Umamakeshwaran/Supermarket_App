import { useCallback, useEffect, useState } from 'react';
import { Image, FlatList, RefreshControl, ScrollView, StyleSheet, Text, View, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { api, peek } from '../api';
import { useAuth } from '../context/AuthContext';
import { useBranch } from '../context/BranchContext';
import { useStock } from '../context/StockContext';
import { CartBar, ErrorNote, FadeIn, LazyProvider, LazyView, Loading, ProductCard, Section, Tap, useLazyScroll } from '../components/ui';
import { colors, font, inr, radius, shadow } from '../theme';

function greeting() {
  const h = Number(new Date(Date.now() + 330 * 60000).toISOString().slice(11, 13));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

const HOME_PATHS = ['/categories', '/offers', '/products?featured=true', '/products?onOffer=true&sort=discount', '/store', '/products?inStock=true&limit=20'];

function fromCache() {
  const [c, o, f, d, st, a] = HOME_PATHS.map(peek);
  if (!c || !o || !f || !d || !st) return null;
  return { categories: c.categories, offers: o.offers, featured: f.products, deals: d.products.slice(0, 10), store: st, available: a?.products || [] };
}

export default function HomeScreen({ navigation }) {
  const { user } = useAuth();
  const { branch, version } = useBranch();
  const { stockVersion } = useStock();
  // Show the last saved copy instantly (no spinner on return visits); load() then refreshes it.
  const [data, setData] = useState(() => fromCache());
  // A different branch: show its saved copy (or a spinner) straight away, then load it.
  useEffect(() => { setData(fromCache()); }, [version]);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const lazy = useLazyScroll();

  const load = useCallback(async () => {
    try {
      const [c, o, f, d, st, a] = await Promise.all(HOME_PATHS.map((p) => api(p)));
      setData({ categories: c.categories, offers: o.offers, featured: f.products, deals: d.products.slice(0, 10), store: st, available: a.products });
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [version, stockVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reload whenever the screen comes into view or the branch's stock changes, so admin changes (new products, prices, stock) show up.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openProduct = (p) => navigation.navigate('ProductDetail', { product: p });
  const openCategory = (c) => navigation.navigate('ProductList', { categoryId: c.id, title: c.name });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <LazyProvider value={lazy}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
        contentContainerStyle={{ paddingBottom: 110 }}
        {...lazy.scrollProps}
      >
        <LinearGradient colors={['#2e7d32', '#1b5e20']} style={s.header}>
          <SafeAreaView edges={['top']}>
            <View style={s.top}>
              <View style={{ flex: 1 }}>
                <Text style={s.hello}>{greeting()},</Text>
                <Text style={s.name} numberOfLines={1}>{user?.name?.split(' ')[0]} 👋</Text>
              </View>
              <View style={s.logoTile}><Image source={require('../../assets/logo-mark.png')} style={s.logo} resizeMode="contain" accessibilityLabel="Mohana Mart" /></View>
            </View>
            <Tap onPress={() => navigation.navigate('BranchPicker')} style={s.branch} accessibilityLabel="Change branch">
              <Text style={s.branchIcon}>🏬</Text>
              <View style={{ flex: 1 }}>
                <Text style={s.branchLabel}>Shopping from</Text>
                <Text style={s.branchName} numberOfLines={1}>{branch ? branch.name.replace(/^Mohana Mart\s+/i, '') : 'Choose a branch'}</Text>
                {branch && (
                  <Text style={s.branchMeta} numberOfLines={1}>
                    {branch.name.endsWith(branch.area) ? branch.city : branch.area || branch.city}{branch.distanceKm != null ? ` · ${branch.distanceKm} km` : ''} · {branch.openTime}–{branch.closeTime}
                  </Text>
                )}
              </View>
              <Text style={s.addrChange}>Change ›</Text>
            </Tap>
            <Pressable onPress={() => navigation.navigate('EditProfile')} style={s.addr}>
              <Text style={s.addrText} numberOfLines={1}>📍 Deliver to {user?.address?.line1}, {user?.address?.city}</Text>
              <Text style={s.addrChange}>Edit</Text>
            </Pressable>
            {branch && branch.orderable === false && (
              <Tap onPress={() => navigation.navigate('BranchPicker')} style={s.closed} accessibilityLabel="Branch temporarily closed. Choose another branch">
                <Text style={s.closedTitle}>⏸ {branch.name} is temporarily closed</Text>
                {branch.statusNote ? <Text style={s.closedText}>{branch.statusNote}</Text> : null}
                <Text style={s.closedLink}>You can browse, but to order please choose another branch ›</Text>
              </Tap>
            )}
            <Tap onPress={() => navigation.navigate('Browse', { focus: Date.now() })} style={s.search}>
              <Text style={s.searchText}>🔍  Search for milk, rice, fruits…</Text>
            </Tap>
          </SafeAreaView>
        </LinearGradient>

        <ErrorNote message={error} onRetry={load} />
        {!data && !error ? (
          <Loading />
        ) : data ? (
          <>
            {data.store.freeDeliveryAbove > 0 && (
              <FadeIn style={s.freeBanner}>
                <Text style={s.freeText}>🚚 Free delivery on regular orders above {inr(data.store.freeDeliveryAbove)}</Text>
              </FadeIn>
            )}

            <FlatList
              data={data.offers}
              horizontal
              showsHorizontalScrollIndicator={false}
              keyExtractor={(o) => String(o.id)}
              contentContainerStyle={{ paddingHorizontal: 16, gap: 12, marginTop: 16 }}
              renderItem={({ item, index }) => (
                <FadeIn delay={index * 80}>
                  <Tap
                    onPress={() => item.categoryId ? navigation.navigate('ProductList', { categoryId: item.categoryId, title: item.title }) : navigation.navigate('ProductList', { onOffer: true, title: 'Deals' })}
                    style={[s.offer, { backgroundColor: item.color || colors.primary }]}
                  >
                    <View style={{ flex: 1 }}>
                      {item.badge ? <Text style={s.offerBadge}>{item.badge}</Text> : null}
                      <Text style={s.offerTitle}>{item.title}</Text>
                      <Text style={s.offerSub} numberOfLines={2}>{item.subtitle}</Text>
                      <Text style={s.offerCta}>Shop now ›</Text>
                    </View>
                    <Text style={s.offerEmoji}>{item.emoji}</Text>
                  </Tap>
                </FadeIn>
              )}
            />

            <Section title="Shop by category" action="See all" onAction={() => navigation.navigate('Browse')}>
              <View style={s.catGrid}>
                {data.categories.map((c, i) => (
                  <FadeIn key={c.id} delay={i * 30} style={s.catCell}>
                    <Tap onPress={() => openCategory(c)} style={{ alignItems: 'center' }} accessibilityLabel={c.name}>
                      <View style={[s.catIcon, { backgroundColor: c.color || colors.primarySoft }]}>
                        <Text style={{ fontSize: 34 }}>{c.emoji}</Text>
                      </View>
                      <Text style={s.catName} numberOfLines={2}>{c.name}</Text>
                    </Tap>
                  </FadeIn>
                ))}
              </View>
            </Section>

            {data.featured.length > 0 && (
              <LazyView>
              <Section title="⭐ Featured" action="View all" onAction={() => navigation.navigate('ProductList', { featured: true, title: 'Featured' })}>
                <FlatList
                  data={data.featured}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyExtractor={(p) => String(p.id)}
                  contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 6 }}
                  renderItem={({ item }) => <ProductCard product={item} width={170} onPress={() => openProduct(item)} />}
                  initialNumToRender={3}
                  maxToRenderPerBatch={3}
                  windowSize={3}
                />
              </Section>
              </LazyView>
            )}

            {data.deals.length > 0 && (
              <LazyView>
              <Section title="🔥 Best deals" action="View all" onAction={() => navigation.navigate('ProductList', { onOffer: true, title: 'Best deals' })}>
                <FlatList
                  data={data.deals}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyExtractor={(p) => String(p.id)}
                  contentContainerStyle={{ paddingHorizontal: 16, gap: 12, paddingBottom: 6 }}
                  renderItem={({ item }) => <ProductCard product={item} width={170} onPress={() => openProduct(item)} />}
                  initialNumToRender={3}
                  maxToRenderPerBatch={3}
                  windowSize={3}
                />
              </Section>
              </LazyView>
            )}

            {data.available.length > 0 && (
              <LazyView>
              <Section title="🛒 Available now" action="View all"
                onAction={() => navigation.navigate('ProductList', { inStock: true, title: 'Available now' })}>
                {branch ? <Text style={s.availableAt}>In stock at {branch.name}</Text> : null}
                <View style={s.grid}>
                  {data.available.map((p) => (
                    <View key={p.id} style={s.gridCell}><ProductCard product={p} onPress={() => openProduct(p)} /></View>
                  ))}
                </View>
              </Section>
              </LazyView>
            )}
          </>
        ) : null}
      </ScrollView>
      </LazyProvider>
      <CartBar onPress={() => navigation.navigate('Cart')} />
    </View>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 6 },
  logoTile: { backgroundColor: '#fff', borderRadius: radius.md, paddingHorizontal: 8, paddingVertical: 5 },
  logo: { width: 36, height: 43 },
  header: { borderBottomWidth: 4, borderBottomColor: colors.accent, paddingHorizontal: 18, paddingBottom: 22, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  hello: { color: '#e8f5e9', fontSize: font.md, marginTop: 8 },
  name: { color: '#fff', fontSize: font.xxl, fontWeight: '900' },
  addr: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 8 },
  branch: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10 },
  branchIcon: { fontSize: 24 },
  closed: { marginTop: 10, backgroundColor: '#fef3c7', borderRadius: radius.md, padding: 12, gap: 2 },
  closedTitle: { color: '#92400e', fontWeight: '900', fontSize: font.md },
  closedText: { color: '#92400e', fontSize: font.sm },
  closedLink: { color: '#b45309', fontWeight: '800', fontSize: font.sm, marginTop: 2 },
  branchLabel: { color: '#e8f5e9', fontSize: font.xs, fontWeight: '700' },
  branchName: { color: '#fff', fontSize: font.md, fontWeight: '900' },
  branchMeta: { color: '#e8f5e9', fontSize: font.xs },
  addrText: { color: '#fff', fontSize: font.sm, flexShrink: 1 },
  addrChange: { color: '#fff3e0', fontWeight: '800', fontSize: font.sm },
  search: { backgroundColor: '#fff', borderRadius: radius.md, padding: 15, marginTop: 14, ...shadow },
  searchText: { color: colors.muted, fontSize: font.md },
  freeBanner: { marginHorizontal: 16, marginTop: 16, backgroundColor: colors.primarySoft, borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: '#bbf7d0' },
  freeText: { color: colors.primaryDark, fontWeight: '700', fontSize: font.sm },
  offer: { width: 290, minHeight: 140, borderRadius: radius.lg, padding: 18, flexDirection: 'row', alignItems: 'center', ...shadow },
  offerBadge: { alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.25)', color: '#fff', fontWeight: '800', fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden' },
  offerTitle: { color: '#fff', fontSize: font.xl, fontWeight: '900', marginTop: 6 },
  offerSub: { color: 'rgba(255,255,255,0.9)', fontSize: font.sm, marginTop: 2 },
  offerCta: { color: '#fff', fontWeight: '800', marginTop: 10 },
  offerEmoji: { fontSize: 60, marginLeft: 6 },
  availableAt: { color: colors.ink2, fontSize: font.sm, paddingHorizontal: 16, marginTop: -4, marginBottom: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', paddingHorizontal: 16, rowGap: 12 },
  gridCell: { width: '48.5%' },
  catGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 10 },
  catCell: { width: '25%', paddingHorizontal: 4, marginBottom: 14 },
  catIcon: { width: 70, height: 70, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  catName: { fontSize: font.xs + 1, fontWeight: '700', color: colors.ink, textAlign: 'center', marginTop: 6 },
});
