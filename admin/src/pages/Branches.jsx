import { useState } from 'react';
import { api, inr } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field, Empty } from '../components/ui';
import { useApp } from '../App';

const STATUSES = [
  ['ACTIVE', 'Active', 'Customers can choose it and order'],
  ['TEMP_CLOSED', 'Temporarily closed', 'Customers see it as closed and cannot order (e.g. holiday, repairs)'],
  ['INACTIVE', 'Inactive', 'Hidden from customers; its orders and reports are kept'],
];
const STATUS_TONE = { ACTIVE: 'tone-green', TEMP_CLOSED: 'tone-amber', INACTIVE: 'tone-red' };

/** Coordinates in a pasted Google Maps link (@lat,lng · q=lat,lng · !3dlat!4dlng), if any. */
function coordsFromLink(url) {
  if (!url) return null;
  let s = url;
  try { s = decodeURIComponent(url); } catch { /* keep as is */ }
  for (const re of [/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/, /[?&](?:q|query|ll|destination|center)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/]) {
    const m = s.match(re);
    if (m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180) return { lat: m[1], lng: m[2] };
  }
  return null;
}

const EMPTY = {
  code: '', status: 'ACTIVE', statusNote: '', mapsUrl: '',
  name: '', address: '', area: '', city: '', state: 'Tamil Nadu', pincode: '', phone: '', lat: '', lng: '',
  openTime: '07:00', closeTime: '22:00', deliveryPincodes: '', deliveryRadiusKm: 10,
  immediateEnabled: true, immediateEtaMinutes: 45, regularEnabled: true, isActive: true, sortOrder: 0, copyFromBranchId: '',
};

function BranchForm({ branch, branches, isSuper, onClose, onSaved }) {
  const [f, setF] = useState(
    branch
      ? { ...EMPTY, ...branch, lat: branch.lat ?? '', lng: branch.lng ?? '', area: branch.area || '', phone: branch.phone || '', deliveryPincodes: branch.deliveryPincodes.join(', '),
          code: branch.code || '', statusNote: branch.statusNote || '', mapsUrl: branch.savedMapsUrl || '' }
      : EMPTY
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  // Pasting a Google Maps link fills in the coordinates when the link has them.
  const setLink = (e) => {
    const v = e.target.value;
    const c = coordsFromLink(v);
    setF((x) => ({ ...x, mapsUrl: v, ...(c ? { lat: c.lat, lng: c.lng } : {}) }));
  };
  const hasCoords = f.lat !== '' && f.lng !== '' && !Number.isNaN(Number(f.lat)) && !Number.isNaN(Number(f.lng));
  // A branch manager may change hours, phone and delivery switches only.
  const locked = !isSuper;

  const useMyLocation = () => {
    if (!navigator.geolocation) return setError('This browser cannot share its location');
    navigator.geolocation.getCurrentPosition(
      (p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => setError('Location permission was refused')
    );
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const num = (v) => (v === '' || v === null ? null : Number(v));
    const body = {
      ...f,
      code: f.code.trim() || null,
      lat: num(f.lat), lng: num(f.lng),
      deliveryRadiusKm: Number(f.deliveryRadiusKm), immediateEtaMinutes: Number(f.immediateEtaMinutes), sortOrder: Number(f.sortOrder),
      copyFromBranchId: f.copyFromBranchId ? Number(f.copyFromBranchId) : null,
    };
    try {
      const d = branch
        ? await api(`/admin/branches/${branch.id}`, { method: 'PUT', body })
        : await api('/admin/branches', { method: 'POST', body });
      onSaved(d.branch);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={branch ? `Edit ${branch.name}` : 'Add branch'}
      onClose={onClose}
      wide
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" form="bf" disabled={busy}>{busy ? 'Saving…' : 'Save branch'}</button></>}
    >
      <form id="bf" onSubmit={save} className="form-grid">
        {error && <div className="alert error span-2">{error}</div>}
        {locked && <div className="alert span-2">You can change your branch's phone, opening hours, delivery options and mark it temporarily closed. Ask the Super Admin to change the rest.</div>}
        <Field label="Branch name *"><input value={f.name} onChange={set('name')} required disabled={locked} /></Field>
        <Field label="Branch ID" hint={branch ? 'Unique code used in reports and invoices' : 'Leave empty to get the next one (BR004…)'}>
          <input value={f.code} onChange={set('code')} placeholder="BR004" maxLength={16} disabled={locked} style={{ textTransform: 'uppercase' }} />
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={set('status')}>
            {STATUSES.filter(([k]) => isSuper || k !== 'INACTIVE' || f.status === 'INACTIVE').map(([k, label]) => <option key={k} value={k} disabled={!isSuper && k === 'INACTIVE'}>{label}</option>)}
          </select>
          <small className="muted">{STATUSES.find(([k]) => k === f.status)?.[2]}</small>
        </Field>
        {f.status !== 'ACTIVE' && (
          <Field label="Message for customers" hint="Shown in the app, e.g. Closed for Pongal, open again on 17 Jan" span>
            <input value={f.statusNote} onChange={set('statusNote')} maxLength={160} />
          </Field>
        )}
        <Field label="Phone"><input value={f.phone} onChange={set('phone')} placeholder="+91 …" /></Field>
        <Field label="Street address *" span><input value={f.address} onChange={set('address')} required disabled={locked} /></Field>
        <Field label="Area / locality"><input value={f.area} onChange={set('area')} disabled={locked} /></Field>
        <Field label="City *"><input value={f.city} onChange={set('city')} required disabled={locked} /></Field>
        <Field label="State *"><input value={f.state} onChange={set('state')} required disabled={locked} /></Field>
        <Field label="PIN code *"><input value={f.pincode} onChange={set('pincode')} required pattern="\d{6}" disabled={locked} /></Field>
        <Field label="Google Maps link" span hint="Open the shop in Google Maps → Share → Copy link, and paste it here. Customers use it for directions. Full links fill in the coordinates below.">
          <input value={f.mapsUrl} onChange={setLink} placeholder="https://www.google.com/maps/place/…/@13.0850,80.2101,17z" disabled={locked} />
        </Field>
        <Field label="Latitude" hint="Used to find the branch nearest to a customer"><input type="number" step="any" value={f.lat} onChange={set('lat')} disabled={locked} /></Field>
        <Field label="Longitude" hint={locked ? '' : <button type="button" className="link" onClick={useMyLocation}>Use this device's location</button>}><input type="number" step="any" value={f.lng} onChange={set('lng')} disabled={locked} /></Field>
        {hasCoords && (
          <div className="span-2 map-preview">
            <iframe title="Branch location" loading="lazy" referrerPolicy="no-referrer-when-downgrade"
              src={`https://maps.google.com/maps?q=${Number(f.lat)},${Number(f.lng)}&z=16&output=embed`} />
          </div>
        )}
        <Field label="Opens at"><input type="time" value={f.openTime} onChange={set('openTime')} required /></Field>
        <Field label="Closes at"><input type="time" value={f.closeTime} onChange={set('closeTime')} required /></Field>

        <h3 className="span-2">Delivery area</h3>
        <Field label="Delivers to PIN codes" hint="Comma separated. Leave empty to deliver to any PIN code." span>
          <input value={f.deliveryPincodes} onChange={set('deliveryPincodes')} placeholder="600040, 600101, 600102" disabled={locked} />
        </Field>
        <Field label="Suggest this branch within (km)" hint="Customers this close are offered this branch first"><input type="number" min="0.5" step="0.5" value={f.deliveryRadiusKm} onChange={set('deliveryRadiusKm')} disabled={locked} /></Field>
        <Field label="Display order"><input type="number" value={f.sortOrder} onChange={set('sortOrder')} disabled={locked} /></Field>

        <h3 className="span-2">Delivery options</h3>
        <label className="check"><input type="checkbox" checked={f.immediateEnabled} onChange={set('immediateEnabled')} /> Immediate delivery</label>
        <Field label="Immediate delivery time (minutes)"><input type="number" min="5" value={f.immediateEtaMinutes} onChange={set('immediateEtaMinutes')} /></Field>
        <label className="check span-2"><input type="checkbox" checked={f.regularEnabled} onChange={set('regularEnabled')} /> Regular delivery (date and time slot)</label>
        {!branch && (
          <Field label="Products for the new branch" span hint="Stock starts at 0 either way. Then set prices and stock per branch on the Products or Inventory page, and assign a manager on the Staff page. The branch appears in the customer app as soon as it is Active.">
            <select value={f.copyFromBranchId} onChange={set('copyFromBranchId')}>
              <option value="">Every active product at its base price</option>
              {branches.map((b) => <option key={b.id} value={b.id}>Same products and prices as {b.name}</option>)}
            </select>
          </Field>
        )}
      </form>
    </Modal>
  );
}

export default function Branches() {
  const { data, error, loading, reload } = useApi('/admin/branches?branch=');
  const dash = useApi('/admin/dashboard?branch=');
  const { isSuper, toast, reloadBranches } = useApp();
  const [editing, setEditing] = useState(null);

  const saved = () => {
    setEditing(null);
    toast('Branch saved', 'success');
    reload();
    reloadBranches();
  };

  const remove = async (b) => {
    if (!window.confirm(`Remove ${b.name}? If it has orders it becomes Inactive (hidden from customers, history kept). Customers who chose it will be asked to pick another branch.`)) return;
    try {
      const d = await api(`/admin/branches/${b.id}`, { method: 'DELETE' });
      toast(d.archived ? d.message : 'Branch deleted', 'success');
      reload();
      reloadBranches();
    } catch (e) {
      toast(e.message, 'danger');
    }
  };

  const stats = new Map((dash.data?.byBranch || []).map((s) => [s.branchId, s]));
  const list = data?.branches || [];
  const counts = list.reduce((c, b) => ({ ...c, [b.status]: (c[b.status] || 0) + 1 }), {});

  return (
    <>
      <PageHead title={isSuper ? 'Branches' : 'My branch'} subtitle={isSuper ? `${list.length} branches · ${counts.ACTIVE || 0} active${counts.TEMP_CLOSED ? ` · ${counts.TEMP_CLOSED} temporarily closed` : ''}${counts.INACTIVE ? ` · ${counts.INACTIVE} inactive` : ''}` : 'Hours, delivery options and status of your branch'}>
        {isSuper && <button className="btn primary" onClick={() => setEditing('new')}>＋ Add branch</button>}
      </PageHead>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : list.length === 0 ? <Empty icon="🏬" title="No branches yet" /> : (
        <div className="branch-grid">
          {list.map((b) => {
            const s = stats.get(b.id);
            return (
              <div key={b.id} className={`card branch-card ${b.status === 'ACTIVE' ? '' : 'inactive'}`}>
                <div className="row wrap" style={{ justifyContent: 'space-between' }}>
                  <h3 style={{ margin: 0 }}>{b.name} <span className="muted small">· {b.code}</span></h3>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={`badge ${STATUS_TONE[b.status]}`}>{b.statusLabel}</span>
                    {b.status === 'ACTIVE' && (b.isOpen ? <span className="badge tone-green">Open now</span> : <span className="badge tone-amber">Closed now</span>)}
                  </span>
                </div>
                {b.statusNote && b.status !== 'ACTIVE' && <p className="small" style={{ margin: '6px 0', color: 'var(--amber, #b45309)' }}>💬 {b.statusNote}</p>}
                <p className="muted small" style={{ margin: '6px 0' }}>
                  {b.address}{b.area ? `, ${b.area}` : ''}, {b.city}, {b.state} – {b.pincode}{b.phone ? ` · 📞 ${b.phone}` : ''}
                  {' · '}<a href={b.mapsUrl} target="_blank" rel="noreferrer">📍 Google Maps</a>
                </p>
                <p className="small" style={{ margin: '4px 0' }}>
                  🕘 {b.openTime}–{b.closeTime} · {b.immediateEnabled ? `⚡ Immediate ~${b.immediateEtaMinutes} min` : '⚡ No immediate'} · {b.regularEnabled ? '📅 Slots' : '📅 No slots'}
                </p>
                <p className="small muted" style={{ margin: '4px 0' }}>
                  Delivers to: {b.deliveryPincodes.length ? b.deliveryPincodes.join(', ') : 'any PIN code'}{b.lat !== null ? ` · suggested within ${b.deliveryRadiusKm} km` : ' · no map location set'}
                </p>
                <div className="meta">
                  <div>Products<strong>{b.counts.products}</strong></div>
                  <div>Customers<strong>{b.counts.customers}</strong></div>
                  <div>Orders<strong>{b.counts.orders}</strong></div>
                  {s && <div>Today<strong>{inr(s.todaySales)}</strong></div>}
                  {s && <div>Pending deliveries<strong>{s.pendingDeliveries}</strong></div>}
                  {s && <div>Low / out of stock<strong>{s.lowStock} / {s.outOfStock}</strong></div>}
                  {isSuper && <div>Managers<strong>{b.counts.managers}</strong></div>}
                </div>
                <div className="row">
                  <button className="btn ghost sm" onClick={() => setEditing(b)}>Edit</button>
                  {isSuper && <button className="btn ghost sm danger" onClick={() => remove(b)}>Remove</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {editing && (
        <BranchForm
          branch={editing === 'new' ? null : editing}
          branches={list}
          isSuper={isSuper}
          onClose={() => setEditing(null)}
          onSaved={saved}
        />
      )}
    </>
  );
}
