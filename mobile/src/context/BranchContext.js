import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { api, setApiBranch } from '../api';
import { useAuth } from './AuthContext';
import { useCart } from './CartContext';

const BranchContext = createContext(null);
export const useBranch = () => useContext(BranchContext);
const KEY = 'fm_branch_v1';

/**
 * Ask for the phone's location (only while the app is in use). Returns { lat, lng } or null when the
 * customer says no, location is switched off, or it takes too long; the app then falls back to the
 * saved delivery address (PIN code) or lets the customer pick a branch.
 */
export async function getLocation({ ask = true } = {}) {
  try {
    let { status, canAskAgain } = await Location.getForegroundPermissionsAsync();
    // ask: true asks once (first time only); 'force' asks again when the phone still allows it
    // (the customer tapped "Use my current location").
    const mayAsk = (ask === true && status === 'undetermined') || (ask === 'force' && canAskAgain);
    if (status !== 'granted' && mayAsk) ({ status } = await Location.requestForegroundPermissionsAsync());
    if (status !== 'granted') return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000 });
    const pos =
      last ||
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise((resolve) => setTimeout(() => resolve(null), 8000)),
      ]));
    return pos ? { lat: Number(pos.coords.latitude.toFixed(3)), lng: Number(pos.coords.longitude.toFixed(3)) } : null;
  } catch {
    return null;
  }
}

/** Branches sorted nearest first, with the one to suggest (by location, else PIN code). */
export async function findBranches({ coords, pincode } = {}) {
  const q = new URLSearchParams();
  if (coords) {
    q.set('lat', coords.lat);
    q.set('lng', coords.lng);
  }
  if (pincode) q.set('pincode', pincode);
  return api(`/branches?${q}`);
}

/**
 * The branch the customer shops from. It is saved on the phone (so the app opens instantly) and on the
 * customer's account. Changing it re-prices the cart for the new branch.
 */
export function BranchProvider({ children }) {
  const { user, admin, setUser, ready } = useAuth();
  const cart = useCart();
  const [branch, setBranchState] = useState(null);
  const [coords, setCoords] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [version, setVersion] = useState(0); // bumps on every branch change so screens reload
  const detecting = useRef(false);

  const apply = useCallback((b) => {
    setApiBranch(b ? b.id : null);
    setBranchState(b);
    setVersion((v) => v + 1);
    if (b) AsyncStorage.setItem(KEY, JSON.stringify(b)).catch(() => {});
    else AsyncStorage.removeItem(KEY).catch(() => {});
  }, []);

  // Open with the branch saved on the phone.
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) {
          const b = JSON.parse(raw);
          setApiBranch(b.id);
          setBranchState(b);
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  /**
   * Re-price the cart at another branch: drop what it does not sell, cap quantities at its stock.
   * Returns the lines that changed so the customer can be told.
   */
  const repriceCart = useCallback(
    async (branchId) => {
      if (!cart.items.length) return { removed: [], capped: [] };
      const ids = cart.items.map((i) => i.product.id).join(',');
      const { products } = await api(`/products?ids=${ids}`, { branch: branchId });
      return cart.replaceFromBranch(products);
    },
    [cart]
  );

  /** Switch branch. Saves it to the account when a customer is signed in. */
  const chooseBranch = useCallback(
    async (b, { location } = {}) => {
      if (!b || (branch && b.id === branch.id)) return;
      const changes = await repriceCart(b.id);
      if (user) {
        const d = await api('/auth/me/branch', {
          method: 'PUT',
          body: { branchId: b.id, lat: location?.lat ?? coords?.lat ?? null, lng: location?.lng ?? coords?.lng ?? null },
        });
        setUser(d.user);
      }
      apply(b);
      const lines = [];
      if (changes.removed.length) lines.push(`Removed (not sold at ${b.name}): ${changes.removed.join(', ')}`);
      if (changes.capped.length) lines.push(`Fewer left at ${b.name}: ${changes.capped.join(', ')}`);
      if (lines.length) Alert.alert('Your cart was updated', lines.join('\n\n'));
    },
    [branch, user, coords, repriceCart, setUser, apply]
  );

  /**
   * Find the nearest branch from the phone's location, else the delivery address.
   * Used at registration, after login and from the branch picker.
   */
  const detect = useCallback(
    async ({ ask = true, pincode } = {}) => {
      const location = await getLocation({ ask });
      if (location) setCoords(location);
      const result = await findBranches({ coords: location, pincode: pincode || user?.address?.pincode });
      return { ...result, location };
    },
    [user]
  );

  // After sign-in: use the customer's saved branch; if they have none yet, pick the nearest one.
  useEffect(() => {
    if (!loaded || !ready || admin || !user || detecting.current) return;
    if (user.branchId && branch && branch.id === user.branchId) return;
    detecting.current = true;
    (async () => {
      try {
        if (user.branchId) {
          // Saved on the account (e.g. another phone): load its details.
          const { branch: b } = await api(`/branches/${user.branchId}`);
          if (!branch || branch.id !== b.id) {
            await repriceCart(b.id).catch(() => {});
            apply(b);
          }
          // At login: ask for location the first time (never again if refused), to show distances.
          getLocation({ ask: true }).then((c) => c && setCoords(c));
        } else {
          const r = await detect({ ask: true });
          const pick = r.branches.find((x) => x.id === r.recommendedId);
          if (pick) {
            await chooseBranch(pick, { location: r.location });
            Alert.alert(
              `Shopping from ${pick.name}`,
              `${r.location ? `It is the nearest branch to you${pick.distanceKm !== null ? ` (${pick.distanceKm} km)` : ''}.` : 'Chosen from your delivery address.'} You can change the branch from the Home screen.`
            );
          }
        }
      } catch {
        // The branch saved on the account was closed: let the customer pick again.
        if (user.branchId && !branch) {
          const r = await findBranches({ pincode: user.address?.pincode }).catch(() => null);
          const pick = r?.branches.find((x) => x.id === r.recommendedId);
          if (pick) await chooseBranch(pick).catch(() => {});
        }
      } finally {
        detecting.current = false;
      }
    })();
  }, [loaded, ready, user?.id, user?.branchId, admin]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Keep the selected branch's details current (hours, status, closed message) when the app opens or
   * comes back to the front. If the branch was made Inactive (hidden), move the customer to the
   * suggested branch and tell them.
   */
  const refreshing = useRef(false);
  const refreshBranch = useCallback(async () => {
    if (!branch || admin || refreshing.current) return;
    refreshing.current = true;
    try {
      const q = coords ? `?lat=${coords.lat}&lng=${coords.lng}` : '';
      const { branch: b } = await api(`/branches/${branch.id}${q}`);
      const changed = b.status !== branch.status || b.orderable !== branch.orderable;
      setBranchState(b);
      AsyncStorage.setItem(KEY, JSON.stringify(b)).catch(() => {});
      if (changed) setVersion((v) => v + 1);
    } catch (e) {
      if (e.status === 404 || e.status === 409) {
        const old = branch.name;
        const r = await findBranches({ coords, pincode: user?.address?.pincode }).catch(() => null);
        const next = r?.branches.find((x) => x.id === r.recommendedId);
        if (next) {
          setApiBranch(null); // stop asking for the closed branch while switching
          await chooseBranch(next).catch(() => apply(next));
          Alert.alert(`${old} is no longer available`, `You are now shopping from ${next.name}. You can pick another branch from the Home screen.`);
        }
      }
    } finally {
      refreshing.current = false;
    }
  }, [branch, admin, coords, user, chooseBranch, apply]);

  const refreshRef = useRef(refreshBranch);
  refreshRef.current = refreshBranch;
  useEffect(() => {
    if (!loaded || !ready) return undefined;
    refreshRef.current();
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') refreshRef.current(); });
    return () => sub.remove();
  }, [loaded, ready, branch?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Signing out forgets the branch on this phone.
  useEffect(() => {
    if (loaded && ready && !user && !admin && branch) apply(null);
  }, [user, admin, loaded, ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(
    () => ({ branch, coords, loaded, version, chooseBranch, detect, setCoords }),
    [branch, coords, loaded, version, chooseBranch, detect]
  );
  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>;
}
