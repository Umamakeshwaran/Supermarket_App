import { useState } from 'react';
import { api, optimistic } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field } from '../components/ui';
import { useApp } from '../App';
import { ImageInput } from './Products';

const EMPTY = { name: '', emoji: '', color: '#E3F6E5', imageUrl: '', sortOrder: 0, isActive: true };

export default function Categories() {
  const { data, error, loading, reload, setData } = useApi('/admin/categories');
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useApp();

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...edit, sortOrder: Number(edit.sortOrder), imageUrl: edit.imageUrl || null };
      if (edit.id) await api(`/admin/categories/${edit.id}`, { method: 'PUT', body });
      else await api('/admin/categories', { method: 'POST', body });
      toast('Category saved', 'success');
      setEdit(null);
      reload();
    } catch (err) {
      toast(err.message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (c) => {
    if (!window.confirm(`Delete category "${c.name}"?`)) return;
    try {
      await optimistic(
        setData,
        (d) => ({ ...d, categories: d.categories.filter((x) => x.id !== c.id) }),
        () => api(`/admin/categories/${c.id}`, { method: 'DELETE' })
      );
      toast('Category deleted', 'success');
    } catch (err) {
      toast(err.message, 'danger');
    }
  };

  return (
    <>
      <PageHead title="Categories" subtitle="Shown as shopping aisles in the customer app">
        <button className="btn primary" onClick={() => setEdit(EMPTY)}>＋ Add category</button>
      </PageHead>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : data && (
        <div className="cat-grid">
          {data.categories.map((c) => (
            <div key={c.id} className={`card cat-card ${c.isActive ? '' : 'inactive'}`} style={{ background: c.color || undefined }}>
              <div className="cat-emoji">{c.imageUrl ? <img src={c.imageUrl} alt="" loading="lazy" decoding="async" /> : c.emoji || '🗂️'}</div>
              <strong>{c.name}</strong>
              <small>{c.productCount} products{c.isActive ? '' : ' · hidden'}</small>
              <div className="row">
                <button className="btn ghost sm" onClick={() => setEdit({ ...EMPTY, ...c, imageUrl: c.imageUrl || '' })}>Edit</button>
                <button className="btn ghost sm danger" onClick={() => remove(c)}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {edit && (
        <Modal title={edit.id ? 'Edit category' : 'Add category'} onClose={() => setEdit(null)}
          footer={<><button className="btn ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" form="cf" disabled={busy}>Save</button></>}>
          <form id="cf" onSubmit={save} className="form-grid">
            <Field label="Name *" span><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
            <Field label="Emoji"><input value={edit.emoji || ''} maxLength={8} onChange={(e) => setEdit({ ...edit, emoji: e.target.value })} /></Field>
            <Field label="Tile colour"><input type="color" value={edit.color || '#E3F6E5'} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></Field>
            <Field label="Sort order"><input type="number" value={edit.sortOrder} onChange={(e) => setEdit({ ...edit, sortOrder: e.target.value })} /></Field>
            <label className="check"><input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} /> Visible</label>
            <Field label="Image (optional)" span><ImageInput value={edit.imageUrl} onChange={(v) => setEdit({ ...edit, imageUrl: v })} /></Field>
          </form>
        </Modal>
      )}
    </>
  );
}
