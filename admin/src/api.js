// Thin fetch wrapper for the Mohana Mart API.
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'fm_admin_token';

export const auth = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token) {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  },
};

// The branch the Super Admin is looking at ('' = all branches). Sent with every admin request as ?branch=;
// the server ignores it for branch managers, who always see their own branch.
const BRANCH_KEY = 'fm_admin_branch';
export const branchPref = {
  get: () => localStorage.getItem(BRANCH_KEY) || '',
  set: (id) => (id ? localStorage.setItem(BRANCH_KEY, String(id)) : localStorage.removeItem(BRANCH_KEY)),
};
function withBranch(path) {
  const b = branchPref.get();
  if (!b || !path.startsWith('/admin/') || path.startsWith('/admin/login') || /[?&]branch=/.test(path)) return path;
  return `${path}${path.includes('?') ? '&' : '?'}branch=${b}`;
}

export async function api(path, { method = 'GET', body, raw = false } = {}) {
  path = withBranch(path);
  const headers = {};
  if (auth.token) headers.Authorization = `Bearer ${auth.token}`;
  const isForm = body instanceof FormData;
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_URL}/api${path}`, {
    method,
    headers,
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/admin/login')) {
    auth.set(null);
    window.location.href = '/login';
    throw new Error('Session expired');
  }
  if (raw) {
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return res;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, details: data.details });
  return data;
}

/** Download a CSV report with the auth header. */
export async function downloadCsv(path, filename) {
  const res = await api(path, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const inr = (n) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(n || 0));

export const dt = (iso) =>
  iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—';

/** "just now", "25 min ago", "3 h 10 min ago", "2 days ago" */
export function ago(iso) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''} ago`;
  const days = Math.floor(min / 1440);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export const dateLabel = (ymd) =>
  ymd ? new Date(`${ymd}T00:00:00+05:30`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : '—';

export const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export const STATUS = {
  PENDING: { label: 'Pending', tone: 'amber' },
  CONFIRMED: { label: 'Confirmed', tone: 'blue' },
  PREPARING: { label: 'Preparing', tone: 'violet' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', tone: 'teal' },
  DELIVERED: { label: 'Delivered', tone: 'green' },
  CANCELLED: { label: 'Cancelled', tone: 'red' },
};

/**
 * Optimistic update: change the screen right away, then confirm with the server.
 * If the server refuses, the previous data is put back and the error is re-thrown for a toast.
 *   await optimistic(setData, (d) => ({ ...d, done: true }), () => api('/thing', { method: 'PATCH' }));
 */
export async function optimistic(setData, update, request) {
  let before;
  setData((d) => {
    before = d;
    return d == null ? d : update(d);
  });
  try {
    return await request();
  } catch (e) {
    setData(before);
    throw e;
  }
}

/** Same rule the API uses, so a stock change can be shown before the server confirms it. */
export function withStock(p, stock) {
  const stockStatus = stock <= 0 ? 'OUT_OF_STOCK' : stock <= p.lowStockThreshold ? 'LOW_STOCK' : 'IN_STOCK';
  return { ...p, stock, stockStatus };
}
