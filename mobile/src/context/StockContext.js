import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { io } from 'socket.io-client';
import { api, BASE_URL, session } from '../api';
import { useAuth } from './AuthContext';
import { useBranch } from './BranchContext';
import { useCart } from './CartContext';

const StockContext = createContext(null);
export const useStock = () => useContext(StockContext);
const CHECK_EVERY = 15 * 1000; // only while the live connection is down

/**
 * Keeps products, stock and the cart current while the app is open, without touching the screen the customer is on.
 * - The server says "stock changed" over a live connection (e.g. after an inventory sync).
 * - After being offline or in the background, the app compares the branch's stock version and catches up.
 * Screens add `stockVersion` to what they load by, so the visible one reloads and the others do when opened.
 */
export function StockProvider({ children }) {
  const { user, admin } = useAuth();
  const { branch } = useBranch();
  const cart = useCart();
  const [stockVersion, setStockVersion] = useState(0);
  const [notices, setNotices] = useState([]); // [{ id: productId, text }]
  const known = useRef({}); // { branchId, version } the app last loaded
  const missed = useRef(false); // the connection was lost: reload once it is back
  const running = useRef(null);
  const live = useRef({});
  live.current = { branchId: branch?.id, cart };
  const active = !!user && !admin && !!branch;

  const dismiss = useCallback(() => setNotices([]), []);

  /** Bring the cart in line with the branch's latest stock and tell the customer what changed. Throws when offline. */
  const refreshCart = useCallback(async () => {
    const { branchId, cart: c } = live.current;
    const ids = c.items.map((i) => i.product.id);
    if (!branchId || !ids.length) return;
    const { products } = await api(`/products?ids=${ids.join(',')}`, { branch: branchId });
    if (live.current.branchId !== branchId) return; // switched branch meanwhile: that re-priced the cart already
    const changes = live.current.cart.applyStock(ids, products);
    if (changes.length) setNotices((list) => [...list.filter((n) => !changes.some((x) => x.id === n.id)), ...changes]);
  }, []);

  /** Compare with the server and reload when something changed. Never throws; tries again later when offline. */
  const check = useCallback(async () => {
    if (running.current) {
      running.current.again = true;
      return;
    }
    const run = { again: false };
    running.current = run;
    try {
      do {
        run.again = false;
        const { branchId } = live.current;
        if (!branchId || AppState.currentState === 'background') return;
        const { version } = await api('/stock/version', { branch: branchId });
        const first = known.current.branchId !== branchId;
        if (first || missed.current || known.current.version !== version) {
          await refreshCart();
          known.current = { branchId, version };
          // On opening a branch the screens have just loaded it themselves.
          if (!first || missed.current) setStockVersion((v) => v + 1);
          missed.current = false;
        }
      } while (run.again);
    } catch {
      missed.current = true;
    } finally {
      running.current = null;
    }
  }, [refreshCart]);

  useEffect(() => {
    if (!active) return undefined;
    let timer;
    // A short random wait: many phones don't ask at the same instant, and quick changes are loaded once.
    const soon = () => { clearTimeout(timer); timer = setTimeout(check, 100 + Math.random() * 700); };
    const socket = io(BASE_URL, { auth: { token: session.token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 5000, timeout: 10000 });
    socket.on('connect', check);
    socket.on('disconnect', () => { missed.current = true; });
    socket.on('stock:changed', ({ versions } = {}) => { if (versions?.[live.current.branchId]) soon(); });
    const poll = setInterval(() => { if (!socket.connected) check(); }, CHECK_EVERY);
    const app = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      check();
      if (!socket.connected) socket.connect();
    });
    return () => { clearTimeout(timer); clearInterval(poll); app.remove(); socket.disconnect(); };
  }, [active, user?.id, check]);

  // Another branch: compare with that branch from now on.
  useEffect(() => {
    if (!active) return;
    setNotices([]);
    check();
  }, [active, branch?.id, check]);

  // Nothing left to say once the cart is empty (order placed, cart cleared, signed out).
  useEffect(() => { if (!cart.items.length) setNotices([]); }, [cart.items.length]);

  const value = useMemo(() => ({ stockVersion, notices, dismiss, refreshCart }), [stockVersion, notices, dismiss, refreshCart]);
  return <StockContext.Provider value={value}>{children}</StockContext.Provider>;
}
