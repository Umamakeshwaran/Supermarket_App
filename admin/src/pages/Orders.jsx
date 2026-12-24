import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, inr, dt, dateLabel, optimistic, STATUS } from '../api';
import { useApi, Loader, ErrorBox, StatusBadge, PayBadge, PageHead, Modal, Field, Thumb, Empty } from '../components/ui';
import { useApp } from '../App';
import { printInvoice } from '../invoice';
import PartnerSelect from '../components/PartnerSelect';
import ReceiptModal from '../components/ReceiptModal';

const TABS = ['', 'PENDING', 'CONFIRMED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];

export function OrderDetail({ id, onClose, onChanged }) {
  const { data, error, loading, reload, setData } = useApi(`/admin/orders/${id}`);
  const { toast, onLive } = useApp();
  const branchId = data?.order.branchId;
  const partners = useApi(branchId ? `/admin/delivery/partners?branch=${branchId}` : null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [payMethod, setPayMethod] = useState('');
  const [payRef, setPayRef] = useState('');
  const [resched, setResched] = useState(null);
  const slots = useApi(resched ? '/admin/delivery/slots' : null);

  useEffect(() => onLive((ev, d) => d.order && d.order.id === id && reload()), [onLive, id, reload]);
  useEffect(() => {
    if (data) setPayMethod(data.order.paymentMethod || data.order.paymentPreference);
  }, [data]);

  // `patch` (optional) is shown immediately; the server's answer then replaces it, or it is rolled back.
  const act = async (fn, msg, patch) => {
    setBusy(true);
    try {
      const res = patch
        ? await optimistic(setData, (d) => ({ ...d, order: { ...d.order, ...patch }, allowedNext: [] }), fn)
        : await fn();
      if (res && res.order) setData((d) => ({ ...d, order: res.order }));
      toast(msg, 'success');
      setNote('');
      reload(); // refresh allowed next steps and the timeline in the background
      onChanged && onChanged();
    } catch (e) {
      toast(e.message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <Modal title="Order" onClose={onClose} wide><Loader /></Modal>;
  if (error) return <Modal title="Order" onClose={onClose}><ErrorBox error={error} /></Modal>;
  const { order: o, customer, allowedNext } = data;
  const setStatus = (status) => {
    if (status === 'CANCELLED' && !window.confirm('Cancel this order? Stock will be returned to inventory.')) return;
    act(() => api(`/admin/orders/${o.id}/status`, { method: 'PATCH', body: { status, note: note || undefined } }), `Marked ${STATUS[status].label}`, { status });
  };
  const a = o.address;

  return (
    <Modal title={`Order ${o.orderNo}`} onClose={onClose} wide>
      <div className="order-top">
        <StatusBadge status={o.status} />
        <PayBadge order={o} />
        <span className={`badge ${o.deliveryType === 'IMMEDIATE' ? 'tone-red' : 'tone-blue'}`}>
          {o.deliveryType === 'IMMEDIATE' ? `⚡ Immediate · ~${o.etaMinutes} min` : `📅 ${dateLabel(o.deliveryDate)} · ${o.slotLabel}`}
        </span>
        {o.branch && <span className="branch-tag">🏬 {o.branch.name}</span>}
        <span className="muted">Placed {dt(o.createdAt)}</span>
        <button className="btn ghost sm" style={{ marginLeft: 'auto' }}
          onClick={async () => {
            const store = await api('/store').catch(() => ({}));
            if (!printInvoice(o, store)) toast('Allow pop-ups for this site to print the invoice', 'danger');
          }}>🖨 Print invoice</button>
      </div>

      <div className="grid-2 tight">
        <div className="card flat">
          <h4>Customer</h4>
          <p><strong>{o.contactName}</strong><br /><a href={`tel:${o.contactMobile}`}>📞 {o.contactMobile}</a></p>
          <p className="muted small">{customer ? `${customer.orderCount} orders · ${inr(customer.totalSpent)} spent` : ''}</p>
          <h4>Delivery address</h4>
          <p>{[a.line1, a.line2, a.landmark && `Near ${a.landmark}`].filter(Boolean).join(', ')}<br />{a.city}, {a.state} – {a.pincode}</p>
          <a className="link small" target="_blank" rel="noreferrer"
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${a.line1} ${a.line2 || ''} ${a.city} ${a.pincode}`)}`}>
            Open in Google Maps ↗
          </a>
          {o.notes && <><h4>Customer note</h4><p className="note">{o.notes}</p></>}
          {o.branch && (
            <>
              <h4>Delivering branch</h4>
              <p className="small">{o.branch.name}{o.branch.code && <span className="muted"> · {o.branch.code}</span>}<br />{o.branch.address}{o.branch.area && !o.branch.address.includes(o.branch.area) ? `, ${o.branch.area}` : ''}, {o.branch.city} – {o.branch.pincode}{o.branch.phone && <><br />📞 {o.branch.phone}</>}
                {o.branch.mapsUrl && <><br /><a className="link" href={o.branch.mapsUrl} target="_blank" rel="noreferrer">📍 Branch on Google Maps ↗</a></>}</p>
            </>
          )}
        </div>
        <div className="card flat">
          <h4>Items ({o.itemCount})</h4>
          <ul className="list compact">
            {o.items.map((i) => (
              <li key={i.id}>
                <Thumb imageUrl={i.imageUrl} emoji={i.emoji} size={30} />
                <span className="grow">{i.name} <small className="muted">{i.unit}</small><br /><small className="muted">{i.quantity} × {inr(i.price)}</small></span>
                <strong>{inr(i.lineTotal)}</strong>
              </li>
            ))}
          </ul>
          <div className="totals">
            <div><span>Subtotal</span><span>{inr(o.subtotal)}</span></div>
            {o.savings > 0 && <div className="green"><span>Customer savings</span><span>−{inr(o.savings)}</span></div>}
            <div><span>Delivery charge</span><span>{o.deliveryCharge ? inr(o.deliveryCharge) : 'FREE'}</span></div>
            <div className="grand"><span>Amount to collect</span><span>{inr(o.total)}</span></div>
          </div>
        </div>
      </div>

      {!['DELIVERED', 'CANCELLED'].includes(o.status) && (
        <div className="card flat">
          <h4>Delivery partner</h4>
          <PartnerSelect order={o} partners={partners.data?.partners} onDone={(order) => { setData((d) => ({ ...d, order })); partners.reload(); onChanged && onChanged(); }} />
          {o.status === 'OUT_FOR_DELIVERY' && <p className="small" style={{ marginTop: 8 }}><Link className="link" to="/live">🛵 Follow it on the live map</Link></p>}
          <h4 style={{ marginTop: 16 }}>Update status</h4>
          <div className="row wrap">
            <input placeholder="Note (optional, shown in history / cancel reason)" value={note} onChange={(e) => setNote(e.target.value)} className="grow" />
          </div>
          <div className="row wrap" style={{ marginTop: 10 }}>
            {allowedNext.filter((s) => s !== 'CANCELLED').map((s) => (
              <button key={s} className="btn primary" disabled={busy} onClick={() => setStatus(s)}>Mark {STATUS[s].label}</button>
            ))}
            {allowedNext.includes('CANCELLED') && <button className="btn danger ghost" disabled={busy} onClick={() => setStatus('CANCELLED')}>Cancel order</button>}
            <button className="btn ghost" onClick={() => setResched({ deliveryType: o.deliveryType, deliveryDate: o.deliveryDate, slotId: o.slotId, etaMinutes: o.etaMinutes || 45 })}>Reschedule delivery</button>
          </div>
        </div>
      )}

      {resched && (
        <div className="card flat">
          <h4>Reschedule delivery</h4>
          <div className="form-grid">
            <Field label="Type">
              <select value={resched.deliveryType} onChange={(e) => setResched({ ...resched, deliveryType: e.target.value })}>
                <option value="IMMEDIATE">Immediate</option>
                <option value="REGULAR">Regular (slot)</option>
              </select>
            </Field>
            <Field label="Date"><input type="date" value={resched.deliveryDate || ''} onChange={(e) => setResched({ ...resched, deliveryDate: e.target.value })} /></Field>
            {resched.deliveryType === 'REGULAR' ? (
              <Field label="Slot">
                <select value={resched.slotId || ''} onChange={(e) => setResched({ ...resched, slotId: Number(e.target.value) })}>
                  <option value="">Select…</option>
                  {(slots.data?.slots || []).filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.label} ({s.startTime}–{s.endTime})</option>)}
                </select>
              </Field>
            ) : (
              <Field label="ETA (minutes)"><input type="number" min={5} value={resched.etaMinutes} onChange={(e) => setResched({ ...resched, etaMinutes: Number(e.target.value) })} /></Field>
            )}
          </div>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => act(async () => {
              await api(`/admin/orders/${o.id}/schedule`, { method: 'PATCH', body: resched });
              setResched(null);
            }, 'Delivery rescheduled; customer notified')}>Save schedule</button>
            <button className="btn ghost" onClick={() => setResched(null)}>Close</button>
          </div>
        </div>
      )}

      {o.status !== 'CANCELLED' && (
        <div className="card flat">
          <h4>Payment at delivery</h4>
          {o.paymentStatus === 'PAID' ? (
            <div className="row wrap">
              <span>✅ Received <strong>{inr(o.total)}</strong> via <strong>{o.paymentMethod}</strong>{o.paymentReference && ` (ref ${o.paymentReference})`} on {dt(o.paidAt)}</span>
              <button className="btn ghost sm" disabled={busy} onClick={() => act(() => api(`/admin/orders/${o.id}/payment`, { method: 'PATCH', body: { paymentStatus: 'PENDING' } }), 'Payment marked pending', { paymentStatus: 'PENDING', paymentMethod: null, paidAt: null })}>Undo</button>
            </div>
          ) : (
            <div className="row wrap">
              <span>Collect <strong>{inr(o.total)}</strong> · customer chose <strong>{o.paymentPreference}</strong></span>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                <option value="COD">Cash (COD)</option>
                <option value="UPI">UPI</option>
              </select>
              {payMethod === 'UPI' && <input placeholder="UPI txn ref (optional)" value={payRef} onChange={(e) => setPayRef(e.target.value)} />}
              <button className="btn success" disabled={busy} onClick={() => act(() => api(`/admin/orders/${o.id}/payment`, { method: 'PATCH', body: { paymentStatus: 'PAID', paymentMethod: payMethod, reference: payRef || undefined } }), 'Marked as paid', { paymentStatus: 'PAID', paymentMethod: payMethod, paymentReference: payRef || null, paidAt: new Date().toISOString() })}>
                Mark as Paid
              </button>
            </div>
          )}
        </div>
      )}

      <div className="card flat">
        <h4>Timeline</h4>
        <ol className="timeline">
          {o.history.map((h, i) => (
            <li key={i}>
              <StatusBadge status={h.status} />
              <span>{h.note}</span>
              <small className="muted">{h.actor} · {dt(h.at)}</small>
            </li>
          ))}
        </ol>
      </div>
    </Modal>
  );
}

export default function Orders() {
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const paymentStatus = params.get('paymentStatus') || '';
  const openId = params.get('open');
  const [search, setSearch] = useState('');
  const [deliveryType, setDeliveryType] = useState('');
  const [page, setPage] = useState(1);
  const [printId, setPrintId] = useState(null);
  const query = useMemo(() => {
    const p = new URLSearchParams({ page, pageSize: 25 });
    if (status) p.set('status', status);
    if (paymentStatus) p.set('paymentStatus', paymentStatus);
    if (search) p.set('search', search);
    if (deliveryType) p.set('deliveryType', deliveryType);
    return p.toString();
  }, [status, paymentStatus, search, deliveryType, page]);
  const { data, error, loading, reload } = useApi(`/admin/orders?${query}`);
  const { onLive, branch, branchName } = useApp();
  useEffect(() => onLive(() => reload()), [onLive, reload]);

  const setParam = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next);
    if (k !== 'open') setPage(1);
  };

  const counts = data?.counts || {};
  const all = Object.values(counts).reduce((s, n) => s + n, 0);

  return (
    <>
      <PageHead title="Orders" subtitle={`${branch ? branchName(branch) : 'All branches'} · new orders appear here instantly`} />
      <div className="tabs">
        {TABS.map((t) => (
          <button key={t} className={`tab ${status === t ? 'active' : ''}`} onClick={() => setParam('status', t)}>
            {t ? STATUS[t].label : 'All'} <span className="tab-count">{t ? counts[t] || 0 : all}</span>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <input type="search" placeholder="Search order no, name or mobile…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        <select value={deliveryType} onChange={(e) => { setDeliveryType(e.target.value); setPage(1); }}>
          <option value="">All delivery types</option>
          <option value="IMMEDIATE">⚡ Immediate</option>
          <option value="REGULAR">📅 Regular</option>
        </select>
        <select value={paymentStatus} onChange={(e) => setParam('paymentStatus', e.target.value)}>
          <option value="">Any payment</option>
          <option value="PENDING">Payment pending</option>
          <option value="PAID">Paid</option>
        </select>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : data && data.orders.length === 0 ? (
        <Empty icon="🧾" title="No orders match these filters" />
      ) : data && (
        <div className="card">
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Order</th>{!branch && <th>Branch</th>}<th>Customer</th><th>Items</th><th>Delivery preference</th><th>Value</th><th>Payment</th><th>Status</th><th>Placed</th><th className="actions">Actions</th></tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.id} className="clickable" onClick={() => setParam('open', o.id)}>
                    <td className="mono">{o.orderNo}</td>
                    {!branch && <td><span className="branch-tag">{o.branchName || '—'}</span></td>}
                    <td>{o.contactName}<br /><small className="muted">{o.contactMobile}</small></td>
                    <td>{o.itemCount}</td>
                    <td>{o.deliveryType === 'IMMEDIATE' ? <span className="badge tone-red">⚡ Immediate</span> : <span>📅 {dateLabel(o.deliveryDate)}<br /><small className="muted">{o.slotLabel}</small></span>}</td>
                    <td><strong>{inr(o.total)}</strong></td>
                    <td><PayBadge order={o} /></td>
                    <td><StatusBadge status={o.status} /></td>
                    <td className="muted">{dt(o.createdAt)}</td>
                    <td className="actions" onClick={(e) => e.stopPropagation()}>
                      <button className="btn ghost sm" onClick={() => setPrintId(o.id)} aria-label={`Print receipt for ${o.orderNo}`}>🖨 Print</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span className="muted">{data.total} orders</span>
            <button className="btn ghost sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
            <span>Page {page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}</span>
            <button className="btn ghost sm" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next →</button>
          </div>
        </div>
      )}
      {printId && <ReceiptModal id={printId} onClose={() => setPrintId(null)} />}
      {openId && <OrderDetail id={Number(openId)} onClose={() => setParam('open', '')} onChanged={reload} />}
    </>
  );
}
