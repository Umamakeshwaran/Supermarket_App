import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';

const CartContext = createContext(null);
export const useCart = () => useContext(CartContext);
const KEY = 'fm_cart_v1';

/** Cart lines are stored with a product snapshot so the cart renders offline; prices are re-checked at checkout. */
export function CartProvider({ children }) {
  // { [productId]: { product, quantity, note } }. Quantity 0 = kept in the cart but out of stock right now; note = what changed.
  const [lines, setLines] = useState({});
  const [loaded, setLoaded] = useState(false);
  const linesRef = useRef(lines);
  linesRef.current = lines;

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
      return { ...l, [productId]: { ...cur, quantity: cur.quantity - 1, note: undefined } };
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
      return { ...l, [productId]: { ...l[productId], quantity, note: undefined } };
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

  /**
   * Switch the cart to another branch's products: products it does not sell are removed, prices and stock
   * become that branch's, and quantities above its stock are lowered. Returns the names that changed.
   */
  const replaceFromBranch = useCallback((products) => {
    const byId = new Map(products.map((p) => [p.id, p]));
    const removed = [];
    const capped = [];
    // Worked out from the current cart right away (not inside a state updater) so the caller gets the changes.
    const next = {};
    for (const [id, line] of Object.entries(linesRef.current)) {
      const p = byId.get(Number(id));
      if (!p || p.stock <= 0) {
        if (line.quantity > 0) removed.push(line.product.name);
        continue;
      }
      const max = Math.max(0, Math.min(p.stock, p.maxPerOrder || 10));
      if (line.quantity > max) capped.push(`${p.name} (now ${max})`);
      next[id] = { product: { ...line.product, ...p }, quantity: Math.min(line.quantity, max) };
    }
    linesRef.current = next;
    setLines(next);
    return { removed, capped };
  }, []);

  /**
   * Apply the branch's latest stock to the cart. Sold-out items stay in the cart with quantity 0 (not ordered, not
   * counted) and quantities above the stock are lowered. ids: the products that were asked about; products: the
   * ones the branch sells. Returns what to tell the customer: [{ id, text }].
   */
  const applyStock = useCallback((ids, products) => {
    const byId = new Map(products.map((p) => [p.id, p]));
    const changes = [];
    const next = { ...linesRef.current };
    for (const id of ids) {
      const line = next[id];
      if (!line) continue; // removed while we were asking
      const name = line.product.name;
      const p = byId.get(Number(id));
      const product = p ? { ...line.product, ...p } : { ...line.product, stock: 0, stockStatus: 'OUT_OF_STOCK' };
      const max = maxFor(product);
      if (max <= 0) {
        // Also when it had come back meanwhile: the customer may still be reading "back in stock".
        if (line.quantity > 0 || line.product.stock > 0) changes.push({ id, text: p ? `${name} is now out of stock.` : `${name} is no longer sold at this branch.` });
        next[id] = { product, quantity: 0, note: p ? 'Out of stock. It will not be ordered.' : 'No longer sold at this branch.' };
      } else if (line.quantity === 0) {
        const back = line.product.stock <= 0;
        if (back) changes.push({ id, text: `${name} is back in stock.` });
        next[id] = { ...line, product, note: back ? 'Back in stock. Tap ADD to buy it.' : line.note };
      } else if (line.quantity > max) {
        changes.push({ id, text: `${name}: only ${max} available, so your quantity is now ${max}.` });
        next[id] = { product, quantity: max, note: `Only ${max} available. Quantity changed from ${line.quantity} to ${max}.` };
      } else {
        next[id] = { ...line, product };
      }
    }
    linesRef.current = next;
    setLines(next);
    return changes;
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
      replaceFromBranch,
      applyStock,
      clear,
      maxFor,
    };
  }, [lines, add, decrement, remove, setQuantity, syncFromQuote, replaceFromBranch, applyStock, clear]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}
