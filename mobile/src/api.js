import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

/**
 * API base URL resolution:
 * 1. EXPO_PUBLIC_API_URL (set per build profile in eas.json, or in .env for dev)
 * 2. expo.extra.apiUrl in app.json
 * 3. In development: the computer running `expo start`, on port 4000
 */
function resolveBaseUrl() {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  const fromExtra = Constants.expoConfig?.extra?.apiUrl;
  if (fromExtra) return fromExtra.replace(/\/$/, '');
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return host ? `http://${host}:4000` : 'http://localhost:4000';
}

export const BASE_URL = resolveBaseUrl();
const TOKEN_KEY = 'fm_token';
let token = null;
let onUnauthorized = () => {};

export const session = {
  async load() {
    token = await AsyncStorage.getItem(TOKEN_KEY);
    return token;
  },
  async set(t) {
    token = t;
    if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
    else await AsyncStorage.removeItem(TOKEN_KEY);
  },
  get token() {
    return token;
  },
  onUnauthorized(fn) {
    onUnauthorized = fn;
  },
};

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// ---------- Instant screens: stale-while-revalidate cache ----------
// Catalogue responses (categories, offers, store info, product lists) are kept in memory and on the
// phone. Screens show the saved copy immediately via peek(), then refresh from the server.
const CACHE_PREFIX = 'apicache:';
const CACHEABLE = [/^\/categories$/, /^\/offers$/, /^\/store$/, /^\/products\?(?!ids=)/]; // not the cart's own stock checks
const MAX_PERSISTED = 40;
const memory = new Map();

// ---------- Selected branch ----------
// Every request carries the branch the customer shops from, so the server answers with that
// branch's products, prices, stock, offers and delivery options. Saved copies are kept per branch.
let branchId = null;
export function setApiBranch(id) {
  branchId = id ? Number(id) : null;
}
export const currentApiBranch = () => branchId;
const cacheKey = (path, b = branchId) => `${b || 0}|${path}`;

/** Last saved response for a GET path at the current branch, or undefined. */
export function peek(path) {
  return memory.get(cacheKey(path));
}

/** Load saved responses from the phone into memory (call once at startup). */
export async function warmCache() {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(CACHE_PREFIX));
    for (const [k, v] of await AsyncStorage.multiGet(keys)) {
      if (v) memory.set(k.slice(CACHE_PREFIX.length), JSON.parse(v));
    }
  } catch {
    // a broken cache only means a slower first screen
  }
}

function remember(path, data) {
  memory.set(path, data);
  if (memory.size > MAX_PERSISTED) {
    const oldest = memory.keys().next().value;
    memory.delete(oldest);
    AsyncStorage.removeItem(CACHE_PREFIX + oldest).catch(() => {});
  }
  AsyncStorage.setItem(CACHE_PREFIX + path, JSON.stringify(data)).catch(() => {});
}

export async function clearApiCache() {
  memory.clear();
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(CACHE_PREFIX));
  await AsyncStorage.multiRemove(keys);
}

/** branch: ask about a branch other than the selected one (e.g. re-pricing the cart before switching). */
export async function api(path, { method = 'GET', body, branch } = {}) {
  const b = branch || branchId;
  let res;
  try {
    res = await fetch(`${BASE_URL}/api${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(b ? { 'X-Branch-Id': String(b) } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the store right now. Check your internet connection.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && !/^\/(auth|admin)\/login/.test(path)) onUnauthorized();
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong', res.status, data.details);
  if (method === 'GET' && CACHEABLE.some((re) => re.test(path))) remember(cacheKey(path, b), data);
  return data;
}
