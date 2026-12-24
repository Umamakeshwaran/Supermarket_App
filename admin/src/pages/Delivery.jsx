import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, inr, dateLabel, optimistic, todayIST, STATUS } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field, StatusBadge, PayBadge, Empty } from '../components/ui';
import PartnerSelect from '../components/PartnerSelect';
import { useApp } from '../App';

const EMPTY_SLOT = { label: '', startTime: '09:00', endTime: '11:00', capacity: 10, isActive: true };
const NEXT = { PENDING: 'CONFIRMED', CONFIRMED: 'PREPARING', PREPARING: 'OUT_FOR_DELIVERY', OUT_FOR_DELIVERY: 'DELIVERED' };

export default function Delivery() {
  const [date, setDate] = useState(todayIST());
  const [allDates, setAllDates] = useState(false);
  const board = useApi(`/admin/delivery/board${allDates ? '' : `?date=${date}`}`);
  const slots = useApi('/admin/delivery/slots');
  const partners = useApi('/admin/delivery/partners');
  const [slotEdit, setSlotEdit] = useState(null);
  const [closed, setClosed] = useState({ date: '', reason: '' });
  const { toast, onLive, isSuper, branch, branchName } = useApp();
  const navigate = useNavigate();
  useEffect(() => onLive(() => { board.reload(); slots.reload(); partners.reload(); }), [onLive, board.reload, slots.reload, partners.reload]); // eslint-disable-line

  const advance = async (o) => {
    const next = NEXT[o.status];
    try {
      // Delivered orders leave the board; others move to their next column right away.
      await optimistic(
        board.setData,
        (d) => ({
          ...d,
          orders: next === 'DELIVERED' ? d.orders.filter((x) => x.id !== o.id) : d.orders.map((x) => (x.id === o.id ? { ...x, status: next } : x)),
        }),
        () => api(`/admin/orders/${o.id}/status`, { method: 'PATCH', body: { status: next } })
      );
      toast(`${o.orderNo} → ${STATUS[next].label}`, 'success');
    } catch (e) {
      toast(e.message, 'danger');
    }
  };

  const saveSlot = async (e) => {
    e.preventDefault();
    try {
      const body = { ...slotEdit, capacity: Number(slotEdit.capacity) };
      if (slotEdit.id) await api(`/admin/delivery/slots/${slotEdit.id}`, { method: 'PUT', body });
      else await api('/admin/delivery/slots', { method: 'POST', body });
      setSlotEdit(null);
      slots.reload();
      toast('Slot saved', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  const addClosed = async (e) => {
    e.preventDefault();
    try {
      await api('/admin/delivery/closed-dates', { method: 'POST', body: { date: closed.date, reason: closed.reason || undefined } });
      setClosed({ date: '', reason: '' });
      slots.reload();
      toast('Date blocked for regular deliveries', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  const orders = board.data?.orders || [];
  const groups = {};
  for (const o of orders) {
    const key = o.deliveryType === 'IMMEDIATE' ? '⚡ Immediate (ASAP)' : `${allDates ? `${dateLabel(o.deliveryDate)} · ` : ''}${o.slotLabel}`;
    (groups[key] = groups[key] || []).push(o);
  }

  return (
    <>
      <PageHead title="Delivery" subtitle={`${branch ? branchName(branch) : 'All branches'} · plan today's runs, manage slots and holidays`}>
        <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setAllDates(false); }} />
        <label className="check"><input type="checkbox" checked={allDates} onChange={(e) => setAllDates(e.target.checked)} /> All upcoming</label>
      </PageHead>

      <ErrorBox error={board.error} onRetry={board.reload} />
      {board.loading && !board.data ? <Loader /> : orders.length === 0 ? (
        <Empty icon="🚚" title="No active deliveries">{allDates ? 'Nothing pending.' : `Nothing scheduled for ${dateLabel(date)}.`}</Empty>
      ) : (
        <div className="board">
          {Object.entries(groups).map(([k, list]) => (
            <div key={k} className="card board-col">
              <div className="card-head"><h3>{k}</h3><span className="badge tone-gray">{list.length}</span></div>
              {list.map((o) => (
                <div key={o.id} className="board-card">
                  <div className="row between">
                    <button className="mono link" onClick={() => navigate(`/orders?open=${o.id}`)}>{o.orderNo}</button>
                    <StatusBadge status={o.status} />
                  </div>
                  {!branch && o.branchName && <span className="branch-tag">🏬 {o.branchName}</span>}
                  <div><strong>{o.contactName}</strong> · <a href={`tel:${o.contactMobile}`}>{o.contactMobile}</a></div>
                  <small className="muted">{o.address.line1}, {o.address.city} {o.address.pincode}</small>
                  <div className="row between">
                    <span>{inr(o.total)} · {o.itemCount} items</span>
                    <PayBadge order={o} />
                  </div>
                  <PartnerSelect order={o} partners={partners.data?.partners} onDone={() => { board.reload(); partners.reload(); }} />
                  {NEXT[o.status] && <button className="btn primary sm block" onClick={() => advance(o)}>Mark {STATUS[NEXT[o.status]].label}</button>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-head">
            <h3>Delivery time slots</h3>
            {isSuper && <button className="btn ghost sm" onClick={() => setSlotEdit(EMPTY_SLOT)}>＋ Add slot</button>}
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Slot</th><th>Time</th><th title="Each branch can take this many orders per slot">Orders / slot / branch</th><th>Status</th><th /></tr></thead>
              <tbody>
                {(slots.data?.slots || []).map((s) => (
                  <tr key={s.id}>
                    <td>{s.label}</td>
                    <td>{s.startTime}–{s.endTime}</td>
                    <td>{s.capacity}</td>
                    <td>{s.isActive ? <span className="badge tone-green">Active</span> : <span className="badge tone-gray">Off</span>}</td>
                    <td>{isSuper && <button className="btn ghost sm" onClick={() => setSlotEdit(s)}>Edit</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h3>Holidays / no-delivery dates</h3></div>
          {isSuper && <form className="row wrap pad" onSubmit={addClosed}>
            <input type="date" required value={closed.date} min={todayIST()} onChange={(e) => setClosed({ ...closed, date: e.target.value })} />
            <input placeholder="Reason (e.g. Diwali)" value={closed.reason} onChange={(e) => setClosed({ ...closed, reason: e.target.value })} className="grow" />
            <button className="btn primary">Block date</button>
          </form>}
          <ul className="list">
            {(slots.data?.closedDates || []).map((c) => (
              <li key={c.date}>
                <span className="grow">🚫 {dateLabel(c.date)} {c.reason && <small className="muted">· {c.reason}</small>}</span>
                {isSuper && <button className="btn ghost sm" onClick={async () => { await api(`/admin/delivery/closed-dates/${c.date}`, { method: 'DELETE' }); slots.reload(); }}>Remove</button>}
              </li>
            ))}
            {slots.data && slots.data.closedDates.length === 0 && <li className="muted">No blocked dates</li>}
          </ul>
          <h4 className="pad">Slot availability (next days){branch ? ` · ${branchName(branch)}` : ' · choose a branch at the top to see its free places'}</h4>
          <div className="avail">
            {(slots.data?.schedule || []).map((d) => (
              <div key={d.date} className="avail-day">
                <strong>{dateLabel(d.date)}</strong>
                {d.closed ? <span className="badge tone-red">Closed</span> : d.slots.map((s) => (
                  <span key={s.id} className={`chip ${s.available ? '' : 'off'}`} title={`${s.label}: ${s.remaining} left`}>{s.startTime} · {s.remaining}</span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {slotEdit && (
        <Modal title={slotEdit.id ? 'Edit slot' : 'Add slot'} onClose={() => setSlotEdit(null)}
          footer={<><button className="btn ghost" onClick={() => setSlotEdit(null)}>Cancel</button><button className="btn primary" form="sf">Save</button></>}>
          <form id="sf" className="form-grid" onSubmit={saveSlot}>
            <Field label="Label" span><input required value={slotEdit.label} onChange={(e) => setSlotEdit({ ...slotEdit, label: e.target.value })} placeholder="Morning" /></Field>
            <Field label="Start"><input type="time" required value={slotEdit.startTime} onChange={(e) => setSlotEdit({ ...slotEdit, startTime: e.target.value })} /></Field>
            <Field label="End"><input type="time" required value={slotEdit.endTime} onChange={(e) => setSlotEdit({ ...slotEdit, endTime: e.target.value })} /></Field>
            <Field label="Max orders in this slot"><input type="number" min="1" value={slotEdit.capacity} onChange={(e) => setSlotEdit({ ...slotEdit, capacity: e.target.value })} /></Field>
            <label className="check"><input type="checkbox" checked={slotEdit.isActive} onChange={(e) => setSlotEdit({ ...slotEdit, isActive: e.target.checked })} /> Active</label>
          </form>
        </Modal>
      )}
    </>
  );
}
