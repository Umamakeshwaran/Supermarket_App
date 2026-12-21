import { Fragment, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { inr, downloadCsv, todayIST } from '../api';
import { useApi, Loader, ErrorBox, PageHead, StockBadge, Thumb } from '../components/ui';
import { useApp } from '../App';

function SalesReport() {
  const [period, setPeriod] = useState('daily');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = new URLSearchParams({ period });
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const { data, error, loading, reload } = useApi(`/admin/reports/sales?${q}`);
  const { branch, branchName, isSuper } = useApp();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const s = data?.summary;
  return (
    <>
      <div className="toolbar">
        <div className="seg">
          {['daily', 'weekly', 'monthly'].map((p) => (
            <button key={p} className={period === p ? 'active' : ''} onClick={() => setPeriod(p)}>{p[0].toUpperCase() + p.slice(1)}</button>
          ))}
        </div>
        <label className="inline">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="inline">To <input type="date" value={to} max={todayIST()} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="btn ghost" onClick={() => downloadCsv(`/admin/reports/sales?${q}&format=csv`, `sales-${period}.csv`)}>⬇ Export CSV</button>
      </div>
      {loading && !data ? <Loader /> : (
        <>
          <p className="muted">Showing {data.from} to {data.to} (IST) · {branch ? branchName(branch) : 'all branches combined'}</p>
          <div className="stats-grid">
            <div className="card stat"><div className="stat-icon tone-green">💰</div><div><div className="stat-label">Gross sales</div><div className="stat-value">{inr(s.gross_sales)}</div></div></div>
            <div className="card stat"><div className="stat-icon tone-blue">✅</div><div><div className="stat-label">Delivered sales</div><div className="stat-value">{inr(s.delivered_sales)}</div></div></div>
            <div className="card stat"><div className="stat-icon tone-teal">💵</div><div><div className="stat-label">Payments collected</div><div className="stat-value">{inr(s.collected)}</div></div></div>
            <div className="card stat"><div className="stat-icon tone-violet">🧾</div><div><div className="stat-label">Orders</div><div className="stat-value">{s.orders}</div><div className="stat-sub">⚡ {s.immediate_orders} · 📅 {s.regular_orders}</div></div></div>
            <div className="card stat"><div className="stat-icon tone-red">❌</div><div><div className="stat-label">Cancelled</div><div className="stat-value">{s.cancelled}</div></div></div>
          </div>
          {isSuper && !branch && data.byBranch.length > 0 && (
            <div className="card">
              <div className="card-head">
                <h3>By branch</h3>
                <button className="btn ghost sm" onClick={() => downloadCsv(`/admin/reports/sales?${q}&format=csv&table=branches`, `sales-by-branch-${data.from}-to-${data.to}.csv`)}>⬇ CSV</button>
              </div>
              <div className="table-wrap"><table>
                <thead><tr><th>Branch</th><th>Orders</th><th>Cancelled</th><th>Gross</th><th>Delivered</th><th>Collected</th><th>Cash</th><th>UPI</th><th>Avg order</th><th>Share</th></tr></thead>
                <tbody>{data.byBranch.map((r) => (
                  <tr key={r.branch_id}>
                    <td><strong>{r.branch}</strong></td><td>{r.orders}</td><td>{r.cancelled}</td><td>{inr(r.gross_sales)}</td><td>{inr(r.delivered_sales)}</td>
                    <td>{inr(r.collected)}</td><td>{inr(r.cash_collected)}</td><td>{inr(r.upi_collected)}</td><td>{inr(r.avg_order_value)}</td>
                    <td>{s.gross_sales > 0 ? `${Math.round((r.gross_sales / s.gross_sales) * 100)}%` : '—'}</td>
                  </tr>
                ))}</tbody>
                <tfoot><tr><th>All branches</th><th>{s.orders}</th><th>{s.cancelled}</th><th>{inr(s.gross_sales)}</th><th>{inr(s.delivered_sales)}</th><th>{inr(s.collected)}</th><th /><th /><th /><th>100%</th></tr></tfoot>
              </table></div>
            </div>
          )}
          <div className="card">
            <div className="card-head"><h3>Sales by {period.replace('ly', '').replace('dai', 'day')}</h3></div>
            {data.series.length === 0 ? <p className="muted pad">No orders in this range.</p> : (
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={data.series} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8ecef" />
                  <XAxis dataKey="period" tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis tickLine={false} axisLine={false} fontSize={12} width={56} tickFormatter={(v) => `₹${v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : v}`} />
                  <Tooltip formatter={(v) => inr(v)} />
                  <Legend />
                  <Bar dataKey="gross_sales" name="Gross" fill="#2e7d32" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="collected" name="Collected" fill="#2563eb" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="grid-2">
            <div className="card">
              <div className="card-head"><h3>Top products</h3></div>
              <div className="table-wrap"><table>
                <thead><tr><th>Product</th><th>Qty</th><th>Revenue</th></tr></thead>
                <tbody>{data.topProducts.map((p) => <tr key={p.name}><td>{p.name}</td><td>{p.quantity}</td><td>{inr(p.revenue)}</td></tr>)}</tbody>
              </table></div>
            </div>
            <div className="card">
              <div className="card-head"><h3>By category</h3></div>
              <div className="table-wrap"><table>
                <thead><tr><th>Category</th><th>Qty</th><th>Revenue</th></tr></thead>
                <tbody>{data.byCategory.map((c) => <tr key={c.category}><td>{c.category}</td><td>{c.quantity}</td><td>{inr(c.revenue)}</td></tr>)}</tbody>
              </table></div>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h3>Breakdown</h3></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Period</th><th>Orders</th><th>Cancelled</th><th>Gross</th><th>Delivered</th><th>Cash</th><th>UPI</th><th>Delivery fees</th><th>Avg order</th></tr></thead>
              <tbody>{data.series.map((r) => (
                <tr key={r.period}><td>{r.period}</td><td>{r.orders}</td><td>{r.cancelled}</td><td>{inr(r.gross_sales)}</td><td>{inr(r.delivered_sales)}</td><td>{inr(r.cash_collected)}</td><td>{inr(r.upi_collected)}</td><td>{inr(r.delivery_charges)}</td><td>{inr(r.avg_order_value)}</td></tr>
              ))}</tbody>
            </table></div>
          </div>
        </>
      )}
    </>
  );
}

function InventoryReport() {
  const { data, error, loading, reload } = useApi('/admin/reports/inventory');
  const { branch } = useApp();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loader />;
  const s = data.summary;
  return (
    <>
      <div className="toolbar">
        <button className="btn ghost" onClick={() => downloadCsv('/admin/reports/inventory?format=csv', `inventory-${todayIST()}.csv`)}>⬇ Export CSV</button>
      </div>
      <div className="stats-grid">
        <div className="card stat"><div className="stat-icon tone-blue">📦</div><div><div className="stat-label">Active products</div><div className="stat-value">{s.totalProducts}</div></div></div>
        <div className="card stat"><div className="stat-icon tone-violet">🔢</div><div><div className="stat-label">Units in stock</div><div className="stat-value">{s.totalUnits}</div></div></div>
        <div className="card stat"><div className="stat-icon tone-green">💰</div><div><div className="stat-label">Stock value (selling price)</div><div className="stat-value">{inr(s.stockValue)}</div></div></div>
        <div className="card stat"><div className="stat-icon tone-amber">⚠️</div><div><div className="stat-label">Low stock</div><div className="stat-value">{s.lowStock}</div></div></div>
        <div className="card stat"><div className="stat-icon tone-red">⛔</div><div><div className="stat-label">Out of stock</div><div className="stat-value">{s.outOfStock}</div></div></div>
      </div>
      {!branch && data.byBranch.length > 1 && (
        <div className="card">
          <div className="card-head"><h3>By branch</h3></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Branch</th><th>Products</th><th>Units</th><th>Stock value</th><th>Low stock</th><th>Out of stock</th></tr></thead>
            <tbody>{data.byBranch.map((b) => (
              <tr key={b.branchId}><td><strong>{b.branch}</strong></td><td>{b.products}</td><td>{b.units}</td><td>{inr(b.stockValue)}</td><td>{b.lowStock}</td><td>{b.outOfStock}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
      <div className="card">
        <div className="table-wrap"><table>
          <thead><tr><th>Product</th>{!branch && <th>Branch</th>}<th>Category</th><th>Stock</th><th>Status</th><th>Sold (30d)</th><th>Restocked (30d)</th><th>Days of cover</th><th>Stock value</th></tr></thead>
          <tbody>{data.products.map((p) => (
            <tr key={`${p.branchId}-${p.id}`}>
              <td><div className="row"><Thumb imageUrl={p.imageUrl} emoji={p.emoji} size={30} />{p.name}</div></td>
              {!branch && <td>{p.branchName}</td>}
              <td>{p.categoryName}</td><td>{p.stock}</td><td><StockBadge status={p.stockStatus} stock={p.stock} /></td>
              <td>{p.sold30d}</td><td>{p.restocked30d}</td><td>{p.daysOfCover ?? '—'}</td><td>{inr(p.stockValue)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </div>
    </>
  );
}

/** Branch report: sales, orders, deliveries, payments and stock per branch, with a consolidated total. */
function BranchReport() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = new URLSearchParams();
  if (from) q.set('from', from);
  if (to) q.set('to', to);
  const { data, error, loading, reload } = useApi(`/admin/reports/branches?${q}`);
  const { setBranch, isSuper } = useApp();
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  const rows = data?.branches || [];
  const t = data?.total;
  const mins = (m) => (m === null || m === undefined ? '–' : m >= 120 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m} min`);
  const STATUS_TONE = { ACTIVE: 'tone-green', TEMP_CLOSED: 'tone-amber', INACTIVE: 'tone-red' };
  const label = { ACTIVE: 'Active', TEMP_CLOSED: 'Temporarily closed', INACTIVE: 'Inactive' };
  const sections = [
    ['Sales', [['Gross sales', (r) => inr(r.grossSales)], ['Delivered sales', (r) => inr(r.deliveredSales)], ['Avg order', (r) => inr(r.avgOrderValue)], ['Delivery charges', (r) => inr(r.deliveryCharges)]]],
    ['Orders', [['Orders', (r) => r.orders], ['Delivered', (r) => r.delivered], ['Cancelled', (r) => r.cancelled], ['Open now', (r) => r.openOrders]]],
    ['Deliveries', [['Immediate', (r) => r.immediateOrders], ['Scheduled', (r) => r.regularOrders], ['Out for delivery', (r) => r.outForDelivery], ['Avg time to deliver', (r) => mins(r.avgDeliveryMinutes)]]],
    ['Payments', [['Cash collected', (r) => inr(r.cashCollected)], ['UPI collected', (r) => inr(r.upiCollected)], ['Payment due', (r) => inr(r.paymentDue)]]],
    ['Inventory (now)', [['Products', (r) => r.products], ['Low stock', (r) => r.lowStock], ['Out of stock', (r) => r.outOfStock], ['Stock value', (r) => inr(r.stockValue)]]],
  ];
  return (
    <>
      <div className="toolbar">
        <label className="inline">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="inline">To <input type="date" value={to} max={todayIST()} onChange={(e) => setTo(e.target.value)} /></label>
        {data && <span className="muted small">{data.from} to {data.to}</span>}
        <button className="btn ghost" onClick={() => downloadCsv(`/admin/reports/branches?${q}&format=csv`, `branch-report-${data?.from || ''}-to-${data?.to || ''}.csv`)}>⬇ Export CSV</button>
      </div>
      {loading && !data ? <Loader /> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th></th>
                {rows.map((r) => (
                  <th key={r.branchId} className="right">
                    {isSuper && rows.length > 1 ? <button className="link" onClick={() => setBranch(String(r.branchId))} title="Show only this branch">{r.branchName}</button> : r.branchName}
                    <div className="muted small">{r.branchCode} · <span className={`badge ${STATUS_TONE[r.status]}`}>{label[r.status]}</span></div>
                  </th>
                ))}
                {rows.length > 1 && <th className="right">All branches</th>}
              </tr>
            </thead>
            <tbody>
              {sections.map(([title, metrics]) => (
                <Fragment key={title}>
                  <tr className="section-row"><td colSpan={rows.length + 2}><strong>{title}</strong></td></tr>
                  {metrics.map(([name, get]) => (
                    <tr key={title + name}>
                      <td className="muted">{name}</td>
                      {rows.map((r) => <td key={r.branchId} className="right">{get(r)}</td>)}
                      {rows.length > 1 && <td className="right"><strong>{get(t)}</strong></td>}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function Reports() {
  const [tab, setTab] = useState('sales');
  return (
    <>
      <PageHead title="Reports" subtitle="Daily, weekly and monthly sales · inventory health · pick a branch at the top, or all branches for the consolidated view" />
      <div className="tabs">
        <button className={`tab ${tab === 'sales' ? 'active' : ''}`} onClick={() => setTab('sales')}>📈 Sales</button>
        <button className={`tab ${tab === 'inventory' ? 'active' : ''}`} onClick={() => setTab('inventory')}>📦 Inventory</button>
        <button className={`tab ${tab === 'branches' ? 'active' : ''}`} onClick={() => setTab('branches')}>🏬 Branches</button>
      </div>
      {tab === 'sales' ? <SalesReport /> : tab === 'inventory' ? <InventoryReport /> : <BranchReport />}
    </>
  );
}
