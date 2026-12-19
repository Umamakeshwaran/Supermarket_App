import { useState } from 'react';
import { api, inr, optimistic } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field, Thumb, StockBadge, Empty } from '../components/ui';
import { useApp } from '../App';

const EMPTY = {
  name: '', description: '', categoryId: '', price: '', mrp: '', unit: '1 pc', stock: 0,
  lowStockThreshold: 10, maxPerOrder: 10, imageUrl: '', emoji: '', isFeatured: false, isActive: true,
};

export function ImageInput({ value, onChange }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useApp();
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const d = await api('/admin/uploads', { method: 'POST', body: fd });
      onChange(d.url);
    } catch (e) {
      toast(e.message, 'danger');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="image-input">
      <Thumb imageUrl={value} size={64} />
      <div className="grow">
        <input placeholder="https://… image URL" value={value || ''} onChange={(e) => onChange(e.target.value)} />
        <div className="row" style={{ marginTop: 6 }}>
          <label className="btn ghost sm">
            {busy ? 'Uploading…' : '⬆ Upload image'}
            <input type="file" accept="image/*" hidden onChange={(e) => upload(e.target.files[0])} />
          </label>
          {value && <button type="button" className="btn ghost sm" onClick={() => onChange('')}>Remove</button>}
        </div>
      </div>
    </div>
  );
}

function ProductForm({ product, categories, onClose, onSaved }) {
  const [f, setF] = useState(product ? { ...EMPTY, ...product, categoryId: product.categoryId || '', mrp: product.mrp || '' } : EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e && e.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const body = {
      ...f,
      categoryId: f.categoryId ? Number(f.categoryId) : null,
      mrp: f.mrp === '' ? null : Number(f.mrp),
      price: Number(f.price),
      stock: Number(f.stock),
      lowStockThreshold: Number(f.lowStockThreshold),
      maxPerOrder: Number(f.maxPerOrder),
      imageUrl: f.imageUrl || null,
      emoji: f.emoji || null,
    };
    try {
      const d = product
        ? await api(`/admin/products/${product.id}`, { method: 'PUT', body })
        : await api('/admin/products', { method: 'POST', body });
      onSaved(d.product);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={product ? `Edit ${product.name}` : 'Add product'}
      onClose={onClose}
      wide
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" form="pf" disabled={busy}>{busy ? 'Saving…' : 'Save product'}</button></>}
    >
      <form id="pf" onSubmit={save} className="form-grid">
        {error && <div className="alert error span-2">{error}</div>}
        <Field label="Product name *" span><input value={f.name} onChange={set('name')} required /></Field>
        <Field label="Category">
          <select value={f.categoryId} onChange={set('categoryId')}>
            <option value="">— None —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
          </select>
        </Field>
        <Field label="Unit / pack size *" hint="e.g. 1 kg, 500 ml, 6 pcs"><input value={f.unit} onChange={set('unit')} required /></Field>
        <Field label="Selling price (₹) *"><input type="number" step="0.01" min="0.01" value={f.price} onChange={set('price')} required /></Field>
        <Field label="MRP (₹)" hint="Shown struck-through when higher than price"><input type="number" step="0.01" min="0" value={f.mrp} onChange={set('mrp')} /></Field>
        <Field label="Stock quantity"><input type="number" min="0" value={f.stock} onChange={set('stock')} /></Field>
        <Field label="Low-stock alert at"><input type="number" min="0" value={f.lowStockThreshold} onChange={set('lowStockThreshold')} /></Field>
        <Field label="Max per order"><input type="number" min="1" max="100" value={f.maxPerOrder} onChange={set('maxPerOrder')} /></Field>
        <Field label="Emoji (fallback icon)"><input value={f.emoji || ''} onChange={set('emoji')} maxLength={8} placeholder="🍎" /></Field>
        <Field label="Product image" span><ImageInput value={f.imageUrl} onChange={set('imageUrl')} /></Field>
        <Field label="Description" span><textarea rows={3} value={f.description || ''} onChange={set('description')} /></Field>
        <label className="check"><input type="checkbox" checked={f.isFeatured} onChange={set('isFeatured')} /> Featured on home screen</label>
        <label className="check"><input type="checkbox" checked={f.isActive} onChange={set('isActive')} /> Visible to customers</label>
      </form>
    </Modal>
  );
}

export default function Products() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState(null); // product | 'new' | null
  const q = new URLSearchParams();
  if (search) q.set('search', search);
  if (category) q.set('category', category);
  const { data, error, loading, reload, setData } = useApi(`/admin/products?${q}`);
  const cats = useApi('/admin/categories');
  const { toast } = useApp();

  const remove = async (p) => {
    if (!window.confirm(`Remove "${p.name}"?`)) return;
    try {
      const d = await optimistic(
        setData,
        (x) => ({ ...x, products: x.products.filter((y) => y.id !== p.id) }),
        () => api(`/admin/products/${p.id}`, { method: 'DELETE' })
      );
      toast(d.archived ? d.message : 'Product deleted', 'success');
      if (d.archived) reload(); // archived products stay in the list as hidden
    } catch (e) {
      toast(e.message, 'danger');
    }
  };

  return (
    <>
      <PageHead title="Products" subtitle={data ? `${data.products.length} products` : ''}>
        <button className="btn primary" onClick={() => setEditing('new')}>＋ Add product</button>
      </PageHead>
      <div className="toolbar">
        <input type="search" placeholder="Search products…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {(cats.data?.categories || []).map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
        </select>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : data && data.products.length === 0 ? <Empty icon="🛍️" title="No products found" /> : data && (
        <div className="product-grid">
          {data.products.map((p) => (
            <div key={p.id} className={`card product-card ${p.isActive ? '' : 'inactive'}`}>
              <div className="pc-media">
                <Thumb imageUrl={p.imageUrl} emoji={p.emoji} size={72} />
                {p.isFeatured && <span className="pc-flag">★ Featured</span>}
                {!p.isActive && <span className="pc-flag gray">Hidden</span>}
              </div>
              <div className="pc-body">
                <strong>{p.name}</strong>
                <small className="muted">{p.categoryName || 'Uncategorised'} · {p.unit}</small>
                <div className="price-row">
                  <span className="price">{inr(p.price)}</span>
                  {p.mrp > p.price && <><s className="muted">{inr(p.mrp)}</s><span className="badge tone-green">{p.discountPercent}% off</span></>}
                </div>
                <StockBadge status={p.stockStatus} stock={p.stock} />
              </div>
              <div className="pc-actions">
                <button className="btn ghost sm" onClick={() => setEditing(p)}>Edit</button>
                <button className="btn ghost sm danger" onClick={() => remove(p)}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <ProductForm
          product={editing === 'new' ? null : editing}
          categories={cats.data?.categories || []}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast('Product saved', 'success'); reload(); }}
        />
      )}
    </>
  );
}
