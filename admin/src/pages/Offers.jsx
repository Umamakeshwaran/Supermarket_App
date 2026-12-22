import { useState } from 'react';
import { api, optimistic } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field } from '../components/ui';
import { useApp } from '../App';

const EMPTY = { title: '', subtitle: '', badge: '', color: '#2e7d32', emoji: '🎉', categoryId: '', branchId: '', isActive: true, sortOrder: 0 };

const sentText = (n) => `Offer sent to ${n.customers} customer${n.customers === 1 ? '' : 's'}`;
const when = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function Offers() {
  const { data, error, loading, reload, setData } = useApi('/admin/offers');
  const cats = useApi('/admin/categories');
  const [edit, setEdit] = useState(null);
  const { toast, branches } = useApp();

  const save = async (e) => {
    e.preventDefault();
    try {
      const body = { ...edit, categoryId: edit.categoryId ? Number(edit.categoryId) : null, branchId: edit.branchId ? Number(edit.branchId) : null, sortOrder: Number(edit.sortOrder) };
      delete body.branchName;
      const d = edit.id
        ? await api(`/admin/offers/${edit.id}`, { method: 'PUT', body })
        : await api('/admin/offers', { method: 'POST', body });
      setEdit(null);
      reload();
      toast(d.notified ? `Offer saved. ${sentText(d.notified)}` : 'Offer saved', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  const notify = async (o) => {
    if (!window.confirm(`Send "${o.title}" to ${o.branchName ? `customers of ${o.branchName}` : 'all customers'} now?`)) return;
    try {
      const d = await api(`/admin/offers/${o.id}/notify`, { method: 'POST' });
      reload();
      toast(sentText(d.notified), 'success');
    } catch (e) {
      toast(e.message, 'danger');
    }
  };

  const remove = async (o) => {
    if (!window.confirm(`Delete offer "${o.title}"?`)) return;
    try {
      await optimistic(
        setData,
        (d) => ({ ...d, offers: d.offers.filter((x) => x.id !== o.id) }),
        () => api(`/admin/offers/${o.id}`, { method: 'DELETE' })
      );
    } catch (e) {
      toast(e.message, 'danger');
    }
  };

  return (
    <>
      <PageHead title="Featured offers" subtitle="Banners on the customer app home screen">
        <button className="btn primary" onClick={() => setEdit({ ...EMPTY, notify: true })}>＋ Add offer</button>
      </PageHead>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : data && (
        <div className="offer-grid">
          {data.offers.map((o) => (
            <div key={o.id} className={`offer-card ${o.isActive ? '' : 'inactive'}`} style={{ background: o.color }}>
              <div>
                {o.badge && <span className="offer-badge">{o.badge}</span>}
                <h3>{o.title}</h3>
                <p>{o.subtitle}</p>
                <p><small>🏬 {o.branchName || 'All branches'}{o.notifiedAt ? ` · 🔔 Sent ${when(o.notifiedAt)}` : ''}</small></p>
                <div className="row">
                  <button className="btn sm light" onClick={() => setEdit({ ...EMPTY, ...o, categoryId: o.categoryId || '', branchId: o.branchId || '', notify: true })}>Edit</button>
                  {o.isActive && <button className="btn sm light" onClick={() => notify(o)}>🔔 Notify</button>}
                  <button className="btn sm light" onClick={() => remove(o)}>Delete</button>
                </div>
              </div>
              <span className="offer-emoji">{o.emoji}</span>
            </div>
          ))}
        </div>
      )}
      {edit && (
        <Modal title={edit.id ? 'Edit offer' : 'Add offer'} onClose={() => setEdit(null)}
          footer={<><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" form="of">Save</button></>}>
          <form id="of" className="form-grid" onSubmit={save}>
            <Field label="Title *" span><input required value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
            <Field label="Subtitle" span><input value={edit.subtitle || ''} onChange={(e) => setEdit({ ...edit, subtitle: e.target.value })} /></Field>
            <Field label="Badge"><input value={edit.badge || ''} onChange={(e) => setEdit({ ...edit, badge: e.target.value })} placeholder="20% OFF" /></Field>
            <Field label="Emoji"><input value={edit.emoji || ''} maxLength={8} onChange={(e) => setEdit({ ...edit, emoji: e.target.value })} /></Field>
            <Field label="Colour"><input type="color" value={edit.color || '#2e7d32'} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></Field>
            <Field label="Opens category">
              <select value={edit.categoryId} onChange={(e) => setEdit({ ...edit, categoryId: e.target.value })}>
                <option value="">— None —</option>
                {(cats.data?.categories || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Show at">
              <select value={edit.branchId} onChange={(e) => setEdit({ ...edit, branchId: e.target.value })}>
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name} only</option>)}
              </select>
            </Field>
            <Field label="Sort order"><input type="number" value={edit.sortOrder} onChange={(e) => setEdit({ ...edit, sortOrder: e.target.value })} /></Field>
            <label className="check"><input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} /> Active</label>
            {edit.isActive && (
              <label className="check span-2"><input type="checkbox" checked={!!edit.notify} onChange={(e) => setEdit({ ...edit, notify: e.target.checked })} />
                <span>🔔 Notify {edit.branchId ? 'this branch’s customers' : 'all customers'} when I save<br /><small className="muted">Untick for small fixes such as spelling</small></span>
              </label>
            )}
          </form>
        </Modal>
      )}
    </>
  );
}
