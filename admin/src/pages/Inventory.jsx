import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, inr, dt, optimistic, withStock } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field, Thumb, StockBadge, Empty } from '../components/ui';
import { useApp } from '../App';

const REASON = { ORDER: 'Order', CANCEL: 'Order cancelled', RESTOCK: 'Restock', ADJUST: 'Adjustment', INITIAL: 'Opening stock', SYNC: 'Excel sync' };

export default function Inventory() {
  const [params, setParams] = useSearchParams();
  const stock = params.get('stock') || '';
  const [search, setSearch] = useState('');
  const [adjust, setAdjust] = useState(null);
  const [showLog, setShowLog] = useState(false);
  const q = new URLSearchParams();
  if (stock) q.set('stock', stock);
  if (search) q.set('search', search);
  const { data, error, loading, reload, setData } = useApi(`/admin/inventory?${q}`);
  const log = useApi(showLog ? '/admin/inventory/movements' : null);
  const { toast, branch, branchName, isSuper, onLive } = useApp();
  useEffect(() => onLive((ev) => ev === 'inventory:synced' && reload()), [onLive, reload]);
  const showBranch = !branch; // all branches: one row per branch and product
  const same = (x, p) => x.id === p.id && x.branchId === p.branchId;

  const submit = async (e) => {
    e.preventDefault();
    const { product, mode } = adjust;
    const n = Number(adjust.quantity);
    const target = mode === 'add' ? product.stock + n : mode === 'remove' ? product.stock - n : n;
    setAdjust(null);
    try {
      await optimistic(
        setData,
        (d) => ({ ...d, items: d.items.map((x) => (same(x, product) ? withStock(x, target) : x)) }),
        () => api(`/admin/inventory/${product.id}/adjust`, { method: 'POST', body: { mode, quantity: n, note: adjust.note || undefined, branchId: product.branchId } })
      );
      toast('Stock updated', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  const quickAdd = async (p, n) => {
    try {
      await optimistic(
        setData,
        (d) => ({ ...d, items: d.items.map((x) => (same(x, p) ? withStock(x, x.stock + n) : x)) }),
        () => api(`/admin/inventory/${p.id}/adjust`, { method: 'POST', body: { mode: 'add', quantity: n, note: 'Quick restock', branchId: p.branchId } })
      );
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  return (
    <>
      <PageHead title="Inventory" subtitle={`${branch ? branchName(branch) : 'All branches'} · stock updates automatically when orders are placed or cancelled`}>
        {isSuper && <Link className="btn ghost" to="/inventory-sync">🔄 Sync from Excel</Link>}
        <button className="btn ghost" onClick={() => setShowLog(true)}>Stock movement log</button>
      </PageHead>
      <div className="tabs">
        {[['', 'All'], ['low', '⚠️ Low stock'], ['out', '⛔ Out of stock']].map(([k, l]) => (
          <button key={k} className={`tab ${stock === k ? 'active' : ''}`} onClick={() => setParams(k ? { stock: k } : {})}>{l}</button>
        ))}
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search by name or barcode…" aria-label="Search by name or barcode" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : data && data.items.length === 0 ? <Empty icon="📦" title="Nothing here" >No products match this filter.</Empty> : data && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Product</th><th>Barcode</th>{showBranch && <th>Branch</th>}<th>Category</th><th>Price</th><th>Stock</th><th>Alert at</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={`${p.branchId}-${p.id}`}>
                    <td><div className="row"><Thumb imageUrl={p.imageUrl} emoji={p.emoji} size={34} /><span>{p.name}<br /><small className="muted">{p.unit}</small></span></div></td>
                    <td className="mono small">{p.barcode || <span className="muted">—</span>}</td>
                    {showBranch && <td><span className="branch-tag">{p.branchName}</span></td>}
                    <td>{p.categoryName}</td>
                    <td>{inr(p.price)}</td>
                    <td><strong>{p.stock}</strong></td>
                    <td>{p.lowStockThreshold}</td>
                    <td><StockBadge status={p.stockStatus} stock={p.stock} /></td>
                    <td>
                      <div className="row">
                        <button className="btn ghost sm" onClick={() => quickAdd(p, 10)}>+10</button>
                        <button className="btn ghost sm" onClick={() => setAdjust({ product: p, mode: 'add', quantity: '', note: '' })}>Adjust…</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {adjust && (
        <Modal title={`Adjust stock · ${adjust.product.name} · ${adjust.product.branchName}`} onClose={() => setAdjust(null)}
          footer={<><button className="btn ghost" onClick={() => setAdjust(null)}>Cancel</button><button className="btn primary" form="af">Update stock</button></>}>
          <p>Current stock: <strong>{adjust.product.stock}</strong> {adjust.product.unit}</p>
          <form id="af" onSubmit={submit} className="form-grid">
            <Field label="Action">
              <select value={adjust.mode} onChange={(e) => setAdjust({ ...adjust, mode: e.target.value })}>
                <option value="add">Add (restock received)</option>
                <option value="remove">Remove (damaged / expired)</option>
                <option value="set">Set exact count (stock take)</option>
              </select>
            </Field>
            <Field label="Quantity"><input type="number" min="0" required value={adjust.quantity} onChange={(e) => setAdjust({ ...adjust, quantity: e.target.value })} autoFocus /></Field>
            <Field label="Note" span><input value={adjust.note} onChange={(e) => setAdjust({ ...adjust, note: e.target.value })} placeholder="Supplier invoice no., reason…" /></Field>
          </form>
        </Modal>
      )}
      {showLog && (
        <Modal title="Stock movement log (latest 200)" onClose={() => setShowLog(false)} wide>
          {log.loading ? <Loader /> : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>When</th><th>Product</th>{showBranch && <th>Branch</th>}<th>Change</th><th>Reason</th><th>Reference</th><th>Stock after</th></tr></thead>
                <tbody>
                  {(log.data?.movements || []).map((m) => (
                    <tr key={m.id}>
                      <td className="muted">{dt(m.created_at)}</td>
                      <td>{m.product_name}</td>
                      {showBranch && <td>{m.branch_name || '—'}</td>}
                      <td className={m.change > 0 ? 'green' : 'red'}>{m.change > 0 ? `+${m.change}` : m.change}</td>
                      <td>{REASON[m.reason] || m.reason}</td>
                      <td className="mono small">{m.reference}</td>
                      <td>{m.stock_after}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
