import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { api } from '../api';
import { useBranch } from '../context/BranchContext';
import { Button } from './ui';
import { colors, font, radius } from '../theme';

const SEEN = 'fm_offer_seen';
const CHECK_EVERY = 60 * 1000;

/** Remember that the customer has seen this announcement, so it does not pop up (again). */
export async function markOfferSeen(at) {
  try {
    const seen = await AsyncStorage.getItem(SEEN);
    if (!seen || at > seen) await AsyncStorage.setItem(SEEN, at);
  } catch {
    /* storage unavailable: worst case it pops up once more */
  }
}

/** The product list an offer opens: its category, or every product on offer. */
export const offerParams = (o) =>
  o.categoryId ? { categoryId: Number(o.categoryId), title: o.title } : { onOffer: true, title: o.title || 'Deals' };

/**
 * Shows a newly announced offer once. Checks when the app opens, when it comes back to the front, when a
 * push arrives and every minute while open. busy() is true on screens that must not be interrupted.
 */
export default function OfferPopup({ onOpen, busy }) {
  const { branch } = useBranch();
  const [offer, setOffer] = useState(null);
  const checking = useRef(false);

  const check = useCallback(async () => {
    if (checking.current || AppState.currentState !== 'active' || busy()) return;
    checking.current = true;
    try {
      const { offer: o } = await api('/offers/announcement');
      const seen = await AsyncStorage.getItem(SEEN);
      if (o && (!seen || o.notifiedAt > seen) && !busy()) {
        await markOfferSeen(o.notifiedAt);
        setOffer(o);
      }
    } catch {
      /* offline: try again next time */
    } finally {
      checking.current = false;
    }
  }, [busy]);

  useEffect(() => {
    if (!branch) return undefined;
    const first = setTimeout(check, 1500); // let the first screen appear
    const timer = setInterval(check, CHECK_EVERY);
    const app = AppState.addEventListener('change', (st) => { if (st === 'active') setTimeout(check, 800); });
    const push = Notifications.addNotificationReceivedListener((n) => { if (n.request.content.data?.type === 'OFFER') check(); });
    return () => { clearTimeout(first); clearInterval(timer); app.remove(); push.remove(); };
  }, [branch?.id, check]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!offer) return null;
  const close = () => setOffer(null);
  return (
    <Modal transparent visible animationType="fade" onRequestClose={close} statusBarTranslucent>
      <View style={s.backdrop}>
        <View style={s.card} accessibilityViewIsModal>
          <View style={[s.banner, { backgroundColor: offer.color || colors.primary }]}>
            <Pressable onPress={close} style={s.close} accessibilityRole="button" accessibilityLabel="Close offer">
              <Text style={s.closeText}>✕</Text>
            </Pressable>
            <Text style={s.emoji}>{offer.emoji || '🎉'}</Text>
            {offer.badge ? <Text style={s.badge}>{offer.badge}</Text> : null}
          </View>
          <View style={s.body}>
            <Text style={s.title}>{offer.title}</Text>
            {offer.subtitle ? <Text style={s.sub}>{offer.subtitle}</Text> : null}
            <Button title="Shop this offer" onPress={() => { close(); onOpen(offer); }} style={{ marginTop: 18 }} />
            <Pressable onPress={close} style={s.later} accessibilityRole="button"><Text style={s.laterText}>Maybe later</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(12,28,14,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 380, backgroundColor: '#fff', borderRadius: radius.xl, overflow: 'hidden' },
  banner: { alignItems: 'center', paddingTop: 34, paddingBottom: 22, borderBottomWidth: 4, borderBottomColor: colors.accent },
  close: { position: 'absolute', top: 6, right: 6, width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#fff', fontSize: 20, fontWeight: '800' },
  emoji: { fontSize: 72 },
  badge: { marginTop: 10, backgroundColor: colors.accent, color: colors.onAccent, fontWeight: '900', fontSize: font.md, paddingHorizontal: 14, paddingVertical: 5, borderRadius: 999, overflow: 'hidden' },
  body: { padding: 22, paddingBottom: 10 },
  title: { fontSize: font.xl, fontWeight: '900', color: colors.ink, textAlign: 'center' },
  sub: { fontSize: font.md, color: colors.ink2, textAlign: 'center', marginTop: 6 },
  later: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  laterText: { color: colors.muted, fontWeight: '700', fontSize: font.md },
});
