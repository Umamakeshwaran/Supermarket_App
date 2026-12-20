import { useState } from 'react';
import { api, inr } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field, Empty } from '../components/ui';
import { useApp } from '../App';

const EMPTY = {
  name: '', address: '', area: '', city: '', state: 'Tamil Nadu', pincode: '', phone: '', lat: '', lng: '',
  openTime: '07:00', closeTime: '22:00', deliveryPincodes: '', deliveryRadiusKm: 10,
  immediateEnabled: true, immediateEtaMinutes: 45, regularEnabled: true, isActive: true, sortOrder: 0, copyFromBranchId: '',
};

function BranchForm({ branch, branches, isSuper, onClose, onSaved }) {
  const [f, setF] = useState(
    branch
      ? { ...EMPTY, ...branch, lat: branch.lat ?? '', lng: branch.lng ?? '', area: branch.area || '', phone: branch.phone || '', deliveryPincodes: branch.deliveryPincodes.join(', ') }
      : EMPTY
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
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
        {locked && <div className="alert span-2">You can change your branch's phone, opening hours and delivery options. Ask the Super Admin to change the rest.</div>}
        <Field label="Branch name *"><input value={f.name} onChange={set('name')} required disabled={locked} /></Field>
        <Field label="Phone"><input value={f.phone} onChange={set('phone')} placeholder="+91 …" /></Field>
        <Field label="Street address *" span><input value={f.address} onChange={set('address')} required disabled={locked} /></Field>
        <Field label="Area / locality"><input value={f.area} onChange={set('area')} disabled={locked} /></Field>
        <Field label="City *"><input value={f.city} onChange={set('city')} required disabled={locked} /></Field>
        <Field label="State *"><input value={f.state} onChange={set('state')} required disabled={locked} /></Field>
        <Field label="PIN code *"><input value={f.pincode} onChange={set('pincode')} required pattern="\d{6}" disabled={locked} /></Field>
        <Field label="Latitude" hint="Used to find the branch nearest to a customer"><input type="number" step="any" value={f.lat} onChange={set('lat')} disabled={locked} /></Field>
        <Field label="Longitude" hint={locked ? '' : <button type="button" className="link" onClick={useMyLocation}>Use this device's location</button>}><input type="number" step="any" value={f.lng} onChange={set('lng')} disabled={locked} /></Field>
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
        {isSuper && <label className="check span-2"><input type="checkbox" checked={f.isActive} onChange={set('isActive')} /> Open for orders (customers can choose this branch)</label>}
        {!branch && (
          <Field label="Products for the new branch" span hint="Stock starts at 0 either way; add it on the Inventory page.">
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
    if (!window.confirm(`Remove ${b.name}? Customers who chose it will be asked to pick another branch.`)) return;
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

  return (
    <>
      <PageHead title={isSuper ? 'Branches' : 'My branch'} subtitle={isSuper ? `${list.length} branches · addresses, hours and delivery areas` : 'Hours and delivery options for your branch'}>
        {isSuper && <button className="btn primary" onClick={() => setEditing('new')}>＋ Add branch</button>}
      </PageHead>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : list.length === 0 ? <Empty icon="🏬" title="No branches yet" /> : (
        <div className="branch-grid">
          {list.map((b) => {
            const s = stats.get(b.id);
            return (
              <div key={b.id} className={`card branch-card ${b.isActive ? '' : 'inactive'}`}>
                <div className="row wrap" style={{ justifyContent: 'space-between' }}>
                  <h3 style={{ margin: 0 }}>{b.name}</h3>
                  {b.isActive ? (b.isOpen ? <span className="badge tone-green">Open now</span> : <span className="badge tone-amber">Closed now</span>) : <span className="badge tone-red">Not taking orders</span>}
                </div>
                <p className="muted small" style={{ margin: '6px 0' }}>
                  {b.address}{b.area ? `, ${b.area}` : ''}, {b.city} – {b.pincode}{b.phone ? ` · 📞 ${b.phone}` : ''}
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
