import { useState } from 'react';
import { api } from '../api';
import { useApp } from '../App';

/** Give an order to one of its branch's delivery partners. `partners` comes from GET /admin/delivery/partners. */
export default function PartnerSelect({ order, partners, onDone }) {
  const { toast, isSuper } = useApp();
  const [busy, setBusy] = useState(false);
  const list = (partners || []).filter((p) => p.branchId === order.branchId);
  const change = async (e) => {
    const partnerId = Number(e.target.value) || null;
    setBusy(true);
    try {
      const r = await api(`/admin/orders/${order.id}/partner`, { method: 'PATCH', body: { partnerId } });
      toast(partnerId ? `${r.order.partnerName} will deliver ${order.orderNo}` : `${order.orderNo} has no delivery partner now`, 'success');
      onDone && onDone(r.order);
    } catch (err) {
      toast(err.message, 'danger');
    } finally {
      setBusy(false);
    }
  };
  if (partners && !list.length && !order.partnerId) {
    return <small className="muted">🛵 No delivery partners at this branch yet. {isSuper ? 'Add one under Staff.' : 'Ask the Super Admin to add one.'}</small>;
  }
  return (
    <label className="partner-select">
      <span aria-hidden="true">🛵</span>
      <select value={order.partnerId || ''} onChange={change} disabled={busy || !partners} aria-label={`Delivery partner for ${order.orderNo}`}>
        <option value="">Assign a delivery partner…</option>
        {order.partnerId && !list.some((p) => p.id === order.partnerId) && <option value={order.partnerId}>{order.partnerName}</option>}
        {list.map((p) => <option key={p.id} value={p.id}>{p.name}{p.outNow ? ` (${p.outNow} on the way)` : ''}</option>)}
      </select>
    </label>
  );
}
