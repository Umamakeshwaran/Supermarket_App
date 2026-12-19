import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);
const KEY = 'fm_cart_v1';

/** Cart lines are stored with a product snapshot so the cart renders offline; prices are re-checked at checkout. */
export function CartProvider({ children }) {
  const [lines, setLines] = useState({}); // { [productId]: { product, quantity } }
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => raw && setLines(JSON.parse(raw)))
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (loaded) AsyncStorage.setItem(KEY, JSON.stringify(lines));
  }, [lines, loaded]);

  const maxFor = (p) => Math.max(0, Math.min(p.stock, p.maxPerOrder || 10));

  const add = useCallback((product) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    setLines((l) => {
      const cur = l[product.id]?.quantity || 0;
      if (cur >= maxFor(product)) return l;
      return { ...l, [product.id]: { product, quantity: cur + 1 } };
    });
  }, []);

  const decrement = useCallback((productId) => {
    Haptics.selectionAsync().catch(() => {});
    setLines((l) => {
      const cur = l[productId];
      if (!cur) return l;
      if (cur.quantity <= 1) {
        const { [productId]: _, ...rest } = l;
        return rest;
      }
      return { ...l, [productId]: { ...cur, quantity: cur.quantity - 1 } };
    });
  }, []);

  const remove = useCallback((productId) => {
    setLines((l) => {
      const { [productId]: _, ...rest } = l;
      return rest;
    });
  }, []);

  const setQuantity = useCallback((productId, quantity) => {
    setLines((l) => {
      if (!l[productId]) return l;
      if (quantity <= 0) {
        const { [productId]: _, ...rest } = l;
        return rest;
      }
      return { ...l, [productId]: { ...l[productId], quantity } };
    });
  }, []);

  /** Refresh product snapshots (price/stock) from the server quote. */
  const syncFromQuote = useCallback((quoteItems) => {
    setLines((l) => {
      const next = { ...l };
      for (const it of quoteItems) {
        if (next[it.productId]) {
          next[it.productId] = {
            ...next[it.productId],
            product: { ...next[it.productId].product, price: it.price, mrp: it.mrp, stock: it.stock },
          };
        }
      }
      return next;
    });
  }, []);

  const clear = useCallback(() => setLines({}), []);

  const value = useMemo(() => {
    const items = Object.values(lines);
    const count = items.reduce((s, i) => s + i.quantity, 0);
    const subtotal = items.reduce((s, i) => s + i.product.price * i.quantity, 0);
    const mrpTotal = items.reduce((s, i) => s + (i.product.mrp || i.product.price) * i.quantity, 0);
    return {
      items,
      count,
      subtotal: Math.round(subtotal * 100) / 100,
      savings: Math.round((mrpTotal - subtotal) * 100) / 100,
      quantityOf: (id) => lines[id]?.quantity || 0,
      add,
      decrement,
      remove,
      setQuantity,
      syncFromQuote,
      clear,
      maxFor,
    };
  }, [lines, add, decrement, remove, setQuantity, syncFromQuote, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
