import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { api, auth, API_URL, dt, branchPref } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Orders from './pages/Orders';
import Products from './pages/Products';
import Categories from './pages/Categories';
import Inventory from './pages/Inventory';
import InventorySync from './pages/InventorySync';
import Delivery from './pages/Delivery';
import Customers from './pages/Customers';
import Reports from './pages/Reports';
import Offers from './pages/Offers';
import Settings from './pages/Settings';
import Branches from './pages/Branches';
import Staff from './pages/Staff';

const LiveDeliveries = lazy(() => import('./pages/LiveDeliveries')); // brings the map code with it

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

// [path, icon, label, super-admin only]
const NAV = [
  ['/', '📊', 'Dashboard'],
  ['/orders', '🧾', 'Orders'],
  ['/live', '🛵', 'Live Deliveries'],
  ['/delivery', '🚚', 'Delivery'],
  ['/products', '🛍️', 'Products'],
  ['/categories', '🗂️', 'Categories', true],
  ['/inventory', '📦', 'Inventory'],
  ['/inventory-sync', '🔄', 'Inventory Sync', true],
  ['/customers', '👥', 'Customers'],
  ['/reports', '📈', 'Reports'],
  ['/offers', '🏷️', 'Offers', true],
  ['/branches', '🏬', 'Branches'],
  ['/staff', '🔑', 'Staff', true],
  ['/settings', '⚙️', 'Settings'],
];
export const isSuperAdmin = (admin) => admin && admin.role === 'SUPER_ADMIN';

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [880, 1175].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.connect(g);
      g.connect(ctx.destination);
      g.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.16);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.17);
    });
  } catch {
    /* audio not allowed until user interacts */
  }
}

function Shell({ admin, onLogout }) {
  const isSuper = isSuperAdmin(admin);
  // Super Admin: chosen branch ('' = all). Branch manager: always their own branch.
  const [branch, setBranchState] = useState(() => (isSuper ? branchPref.get() : String(admin.branchId)));
  const [branches, setBranches] = useState([]);
  const loadBranches = useCallback(() => api('/admin/branches').then((d) => setBranches(d.branches)).catch(() => {}), []);
  useEffect(() => { loadBranches(); }, [loadBranches]);
  useEffect(() => {
    // Forget a saved branch that no longer exists.
    if (isSuper && branch && branches.length && !branches.some((b) => String(b.id) === branch)) setBranch('');
  }, [branches]); // eslint-disable-line react-hooks/exhaustive-deps
  const setBranch = (id) => {
    if (!isSuper) return;
    branchPref.set(id);
    setBranchState(String(id || ''));
  };
  const branchName = (id) => branches.find((b) => b.id === Number(id))?.name || '';
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [toasts, setToasts] = useState([]);
  const [connected, setConnected] = useState(false);
  const listeners = useRef(new Set());
  const trackers = useRef(new Set()); // partner positions come every few seconds: only the live map listens
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const toast = useCallback((message, tone = 'info', action) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'order' ? 12000 : 4000);
  }, []);

  const loadNotifications = useCallback(async () => {
    try {
      const d = await api('/admin/notifications');
      setNotifications(d.notifications);
      setUnread(d.unread);
    } catch {
      /* ignore */
    }
  }, [branch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Subscribe to live events from any page: returns an unsubscribe fn.
  const onLive = useCallback((fn) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);
  const onTrack = useCallback((fn) => {
    trackers.current.add(fn);
    return () => trackers.current.delete(fn);
  }, []);

  useEffect(() => {
    loadNotifications();
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    const socket = io(API_URL || undefined, { auth: { token: auth.token }, transports: ['websocket', 'polling'] });
    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('notification', (n) => {
      // While a Super Admin is looking at one branch, alerts from the others still toast but stay out of the bell list.
      const current = branchPref.get();
      if (!isSuper || !current || !n.branch_id || String(n.branch_id) === current) {
        setNotifications((list) => [n, ...list].slice(0, 100));
        setUnread((u) => u + 1);
      }
      if (n.type === 'NEW_ORDER') {
        beep();
        toast(n.title, 'order', { label: 'View', to: `/orders?open=${n.order_id}` });
        if ('Notification' in window && Notification.permission === 'granted') {
          const bn = new Notification(n.title, { body: n.body, tag: `order-${n.order_id}` });
          bn.onclick = () => { window.focus(); navigate(`/orders?open=${n.order_id}`); };
        }
      } else {
        toast(n.title, n.type === 'OUT_OF_STOCK' || n.type === 'ORDER_CANCELLED' ? 'danger' : 'warn');
      }
    });
    for (const ev of ['order:new', 'order:updated', 'inventory:synced']) {
      socket.on(ev, (data) => listeners.current.forEach((fn) => fn(ev, data)));
    }
    socket.on('delivery:location', ({ tracking }) => trackers.current.forEach((fn) => fn(tracking)));
    return () => socket.disconnect();
  }, [loadNotifications, toast, navigate, isSuper]);

  const markAllRead = async () => {
    const before = { unread, notifications };
    setUnread(0);
    setNotifications((l) => l.map((n) => ({ ...n, is_read: 1 })));
    try {
      await api('/admin/notifications/read', { method: 'POST', body: {} });
    } catch (e) {
      setUnread(before.unread);
      setNotifications(before.notifications);
      toast(e.message, 'danger');
    }
  };

  const openNotification = (n) => {
    setBellOpen(false);
    if (n.order_id) navigate(`/orders?open=${n.order_id}`);
    else if (n.type === 'INVENTORY_SYNC') navigate('/inventory?stock=out');
    else if (n.product_id) navigate('/inventory');
  };

  return (
    <AppCtx.Provider value={{ admin, isSuper, branch, setBranch, branches, branchName, reloadBranches: loadBranches, toast, onLive, onTrack }}>
      <div className={`shell ${menuOpen ? 'menu-open' : ''}`}>
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-logo"><img src="/logo-mark.svg" alt="" /></span>
            <div>
              <strong>Mohana <em>Mart</em></strong>
              <small>{isSuper ? 'Super Admin' : `Manager · ${admin.branchName || 'Branch'}`}</small>
            </div>
          </div>
          <nav>
            {NAV.filter(([, , , superOnly]) => isSuper || !superOnly).map(([to, icon, label]) => (
              label === 'Branches' && !isSuper ? (
                <NavLink key={to} to={to} className="nav-link"><span className="nav-icon">{icon}</span>My branch</NavLink>
              ) : (
              <NavLink key={to} to={to} end={to === '/'} className="nav-link">
                <span className="nav-icon">{icon}</span>
                {label}
              </NavLink>
              )
            ))}
          </nav>
          <div className="sidebar-foot">
            <span className={`dot ${connected ? 'on' : ''}`} /> {connected ? 'Live updates on' : 'Reconnecting…'}
          </div>
        </aside>
        <div className="scrim" onClick={() => setMenuOpen(false)} />
        <div className="main">
          <header className="topbar">
            <button className="icon-btn hamburger" onClick={() => setMenuOpen((o) => !o)} aria-label="Menu">☰</button>
            {isSuper ? (
              <label className="branch-switch" title="Show one branch, or all branches together">
                <span>🏬</span>
                <select value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch">
                  <option value="">All branches</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.status === 'INACTIVE' ? ' (inactive)' : b.status === 'TEMP_CLOSED' ? ' (temporarily closed)' : ''}</option>)}
                </select>
              </label>
            ) : (
              <span className="branch-switch fixed">🏬 {admin.branchName}</span>
            )}
            <div className="topbar-spacer" />
            <div className="bell-wrap">
              <button className="icon-btn bell" onClick={() => setBellOpen((o) => !o)} aria-label="Notifications">
                🔔{unread > 0 && <span className="bell-count">{unread > 99 ? '99+' : unread}</span>}
              </button>
              {bellOpen && (
                <div className="bell-panel">
                  <div className="bell-head">
                    <strong>Notifications</strong>
                    {unread > 0 && <button className="link" onClick={markAllRead}>Mark all read</button>}
                  </div>
                  <div className="bell-list">
                    {notifications.length === 0 && <p className="muted pad">No notifications yet</p>}
                    {notifications.map((n) => (
                      <button key={n.id} className={`bell-item ${n.is_read ? '' : 'unread'}`} onClick={() => openNotification(n)}>
                        <span className="bell-icon">
                          {{ NEW_ORDER: '🛒', LOW_STOCK: '⚠️', OUT_OF_STOCK: '⛔', ORDER_CANCELLED: '❌', INVENTORY_SYNC: '🔄' }[n.type] || '🔔'}
                        </span>
                        <span>
                          <strong>{n.title}</strong>
                          {isSuper && !branch && n.branch_name && !n.title.includes(n.branch_name) && <small className="muted">🏬 {n.branch_name}</small>}
                          {n.body && <small>{n.body}</small>}
                          <small className="muted">{dt(n.created_at)}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="admin-chip">
              <span className="avatar">{admin.name[0]}</span>
              <span className="admin-name">{admin.name}</span>
              <button className="btn ghost sm" onClick={onLogout}>Log out</button>
            </div>
          </header>
          {/* Changing branch re-opens the page so it loads that branch's data. */}
          <main className="content" key={branch}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/orders" element={<Orders />} />
              <Route path="/live" element={<Suspense fallback={<div className="loader"><span /><span /><span /></div>}><LiveDeliveries /></Suspense>} />
              <Route path="/delivery" element={<Delivery />} />
              <Route path="/products" element={<Products />} />
              <Route path="/categories" element={<Categories />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/customers" element={<Customers />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/offers" element={<Offers />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/branches" element={<Branches />} />
              {isSuper && <Route path="/inventory-sync" element={<InventorySync />} />}
              {isSuper && <Route path="/staff" element={<Staff />} />}
              {!isSuper && <Route path="/categories" element={<Navigate to="/" replace />} />}
              {!isSuper && <Route path="/offers" element={<Navigate to="/" replace />} />}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
        <div className="toasts">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.tone}`}>
              <span>{t.message}</span>
              {t.action && (
                <button className="btn sm" onClick={() => { navigate(t.action.to); setToasts((l) => l.filter((x) => x.id !== t.id)); }}>
                  {t.action.label}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </AppCtx.Provider>
  );
}

export default function App() {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(!!auth.token);

  useEffect(() => {
    if (!auth.token) return;
    api('/admin/me')
      .then((d) => setAdmin(d.admin))
      .catch(() => auth.set(null))
      .finally(() => setChecking(false));
  }, []);

  if (checking) return <div className="center-screen"><div className="loader"><span /><span /><span /></div></div>;

  const logout = () => {
    auth.set(null);
    setAdmin(null);
  };

  return (
    <BrowserRouter>
      {admin?.role === 'DELIVERY_PARTNER' ? (
        <div className="center-screen">
          <div className="card pad-lg center" style={{ maxWidth: 420 }}>
            <div style={{ fontSize: 44 }}>🛵</div>
            <h2>Your deliveries are in the app</h2>
            <p className="muted" style={{ margin: '8px 0 16px' }}>Open the Mohana Mart app on your phone, choose “Store staff or delivery partner” on the login screen and log in with the same email and password.</p>
            <button className="btn primary" onClick={logout}>Log out</button>
          </div>
        </div>
      ) : admin ? (
        <Routes>
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/*" element={<Shell admin={admin} onLogout={logout} />} />
        </Routes>
      ) : (
        <Routes>
          <Route path="*" element={<Login onLogin={(token, a) => { auth.set(token); setAdmin(a); }} />} />
        </Routes>
      )}
    </BrowserRouter>
  );
}
