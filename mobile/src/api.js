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

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${BASE_URL}/api${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the store right now. Check your internet connection.', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && !path.startsWith('/auth/login')) onUnauthorized();
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong', res.status, data.details);
  return data;
}
