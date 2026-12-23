import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ago, inr, dt, dateLabel } from '../api';
import { useApi, Loader, ErrorBox, StatusBadge, PageHead, Thumb } from '../components/ui';
import { useApp } from '../App';

function Stat({ icon, label, value, tone, to, sub }) {
  const body = (
    <>
      <div className={`stat-icon tone-${tone}`}>{icon}</div>
      <div>
        <div className="stat-label">{label}</div>
        <div className="stat-value">{value}</div>
        {sub && <div className="stat-sub">{sub}</div>}
      </div>
    </>
  );
  return to ? <Link to={to} className="card stat">{body}</Link> : <div className="card stat">{body}</div>;
}

export default function Dashboard() {
  const { data, error, loading, reload } = useApi('/admin/dashboard');
  const { onLive, branch, branchName, setBranch, isSuper } = useApp();
  useEffect(() => onLive(() => reload()), [onLive, reload]);

  if (loading && !data) return <Loader />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data.stats;
  const chart = data.last7.map((d) => ({ ...d, label: dateLabel(d.day) }));

  return (
    <>
      <PageHead title="Dashboard" subtitle={`Today at a glance · ${branch ? branchName(branch) : 'all branches'}`} />
      <div className="stats-grid">
        <Stat icon="💰" label="Total sales (delivered)" value={inr(s.totalSales)} tone="green" to="/reports" sub={`Today ${inr(s.todaySales)}`} />
        <Stat icon="🆕" label="New orders" value={s.newOrders} tone="amber" to="/orders?status=PENDING" sub={`${s.todayOrders} placed today`} />
        <Stat icon="🚚" label="Pending deliveries" value={s.pendingDeliveries} tone="blue" to="/delivery" />
        <Stat icon="👥" label="Registered customers" value={s.registeredCustomers} tone="violet" to="/customers" />
        <Stat icon="⚠️" label="Low stock products" value={s.lowStockProducts} tone="amber" to="/inventory?stock=low" />
        <Stat icon="⛔" label="Out of stock products" value={s.outOfStockProducts} tone="red" to="/inventory?stock=out" />
      </div>
      <div className="card sync-strip">
        <span>🔄 <strong>Last Successful Sync:</strong> {data.lastSync ? <>{dt(data.lastSync.finishedAt)} <span className="muted">· {ago(data.lastSync.finishedAt)} · {data.lastSync.updatedRows} updated</span></> : <span className="muted">no inventory sync yet</span>}</span>
        {isSuper && <Link to="/inventory-sync">Inventory Sync →</Link>}
      </div>
      {s.paymentsPending > 0 && (
        <div className="alert warn">
          {inr(s.paymentsPending)} delivered but not yet marked paid. <Link to="/orders?status=DELIVERED&paymentStatus=PENDING">Review payments →</Link>
        </div>
      )}

      {data.byBranch.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>Branches today</h3><span className="muted small">Tap a branch to see only its figures</span></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Branch</th><th>Today's sales</th><th>Orders today</th><th>New</th><th>Pending deliveries</th><th>Low stock</th><th>Out of stock</th><th>Delivered sales</th></tr></thead>
              <tbody>
                {data.byBranch.map((b) => (
                  <tr key={b.branchId} className={isSuper ? 'clickable' : ''} onClick={() => isSuper && setBranch(String(b.branchId))}>
                    <td><strong>{b.name}</strong>{!b.isActive && <small className="muted"> · closed</small>}</td>
                    <td>{inr(b.todaySales)}</td>
                    <td>{b.todayOrders}</td>
                    <td>{b.newOrders > 0 ? <span className="badge tone-amber">{b.newOrders}</span> : 0}</td>
                    <td>{b.pendingDeliveries}</td>
                    <td>{b.lowStock > 0 ? <span className="badge tone-amber">{b.lowStock}</span> : 0}</td>
                    <td>{b.outOfStock > 0 ? <span className="badge tone-red">{b.outOfStock}</span> : 0}</td>
                    <td>{inr(b.totalSales)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-head"><h3>Sales · last 7 days</h3></div>
          {chart.length === 0 ? (
            <p className="muted pad">No orders in the last 7 days.</p>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart data={chart} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2e7d32" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#2e7d32" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8ecef" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : v}`} width={48} />
                <Tooltip formatter={(v, n) => (n === 'sales' ? inr(v) : v)} />
                <Area type="monotone" dataKey="sales" stroke="#2e7d32" strokeWidth={2.5} fill="url(#g)" />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="card">
          <div className="card-head">
            <h3>Stock alerts</h3>
            <Link to="/inventory" className="link">Manage →</Link>
          </div>
          {data.lowStock.length === 0 ? (
            <p className="muted pad">All products are well stocked 🎉</p>
          ) : (
            <ul className="list">
              {data.lowStock.map((p) => (
                <li key={`${p.branch_id}-${p.id}`}>
                  <Thumb emoji={p.emoji} size={34} />
                  <span className="grow">{p.name} <small className="muted">· {p.unit}</small>{!branch && <><br /><small className="muted">🏬 {p.branch_name}</small></>}</span>
                  {p.stock <= 0 ? <span className="badge tone-red">Out</span> : <span className="badge tone-amber">{p.stock} left</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Recent orders</h3>
          <Link to="/orders" className="link">All orders →</Link>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Order</th>{!branch && <th>Branch</th>}<th>Customer</th><th>Delivery</th><th>Amount</th><th>Status</th><th>Placed</th></tr>
            </thead>
            <tbody>
              {data.recentOrders.map((o) => (
                <tr key={o.id}>
                  <td><Link to={`/orders?open=${o.id}`} className="mono link">{o.order_no}</Link></td>
                  {!branch && <td><span className="branch-tag">{o.branch_name || '—'}</span></td>}
                  <td>{o.contact_name}</td>
                  <td>{o.delivery_type === 'IMMEDIATE' ? '⚡ Immediate' : '📅 Regular'}</td>
                  <td>{inr(o.total)}</td>
                  <td><StatusBadge status={o.status} /></td>
                  <td className="muted">{dt(o.created_at)}</td>
                </tr>
              ))}
              {data.recentOrders.length === 0 && <tr><td colSpan={7} className="muted center">No orders yet</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
