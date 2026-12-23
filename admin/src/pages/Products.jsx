import { useEffect, useState } from 'react';
import { api, inr, optimistic } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Modal, Field, Thumb, StockBadge, Empty } from '../components/ui';
import { BarcodeScanner, SearchBox } from '../components/barcode';
import { useApp } from '../App';

const EMPTY = {
  name: '', barcode: '', description: '', categoryId: '', price: '', mrp: '', unit: '1 pc', stock: 0,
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

/** One row per branch: sold there or not, and the branch's own price, MRP, stock and alert level. */
function initialLines(product, branches) {
  return branches.map((b) => {
    const l = product?.branches?.find((x) => x.branchId === b.id);
    return l
      ? { branchId: b.id, name: b.name, isAvailable: l.isAvailable, price: l.price, mrp: l.mrp ?? '', stock: l.stock, lowStockThreshold: l.lowStockThreshold }
      : { branchId: b.id, name: b.name, isAvailable: !product, price: product?.price ?? '', mrp: product?.mrp ?? '', stock: 0, lowStockThreshold: product?.lowStockThreshold ?? 10, isNew: true };
  });
}

/** Barcode: typed, read by a USB/Bluetooth scanner, or scanned with the camera. Warns when another product has it. */
function BarcodeField({ value, onChange, original, exceptId }) {
  const [scanning, setScanning] = useState(false);
  const [dupes, setDupes] = useState([]);
  const code = value.replace(/\s+/g, '');
  useEffect(() => {
    setDupes([]);
    if (!code) return;
    let live = true;
    const t = setTimeout(() => {
      api(`/admin/products/barcode-check?barcode=${encodeURIComponent(code)}&except=${exceptId || ''}`)
        .then((d) => live && setDupes(d.duplicates))
        .catch(() => {}); // the server checks again on save
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [code, exceptId]);
  return (
    <div className="field span-2">
      <label className="field-label" htmlFor="barcode">Barcode</label>
      <div className="row">
        <input id="barcode" className="grow mono" value={value} onChange={(e) => onChange(e.target.value)} maxLength={80}
          placeholder="e.g. 8901030865237" autoComplete="off" spellCheck={false} aria-describedby="barcode-note"
          // Handheld scanners press Enter after the code: that must not submit a half-filled form.
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
        <button type="button" className="btn ghost" onClick={() => setScanning(true)}>📷 Scan</button>
      </div>
      <div id="barcode-note" aria-live="polite">
        {dupes.length > 0 ? (
          <div className="alert warn barcode-warn">
            ⚠️ {code === original ? 'This barcode is also on' : 'This barcode is already used by'}{' '}
            {dupes.map((d) => `${d.name} (${d.unit}${d.isActive ? '' : ', hidden'})`).join(', ')}.
          </div>
        ) : <span className="field-hint">Type it, use a handheld scanner, or scan with the camera. Leading zeros are kept.</span>}
      </div>
      {scanning && <BarcodeScanner onClose={() => setScanning(false)} onScan={(c) => { setScanning(false); onChange(c); }} />}
    </div>
  );
}

function ProductForm({ product, categories, branches, onClose, onSaved }) {
  // The list may show one branch's price; the form edits the product's base figures.
  const base = product?.base || {};
  const [f, setF] = useState(product ? { ...EMPTY, ...product, ...base, barcode: product.barcode || '', categoryId: product.categoryId || '', mrp: (base.mrp ?? product.mrp) || '' } : EMPTY);
  const [lines, setLines] = useState(() => initialLines(product, branches));
  const setLine = (i, k, v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  // Typing the base price fills it in for branches that still have no price of their own.
  const setBase = (k) => (e) => {
    const v = e.target.value;
    setF((x) => ({ ...x, [k]: v }));
    if (k === 'price' || k === 'mrp' || k === 'lowStockThreshold') {
      const field = k;
      setLines((ls) => ls.map((l) => (l.isNew || l[field] === '' || l[field] === f[k] ? { ...l, [field]: v } : l)));
    }
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e && e.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    if (!lines.some((l) => l.isAvailable)) {
      setBusy(false);
      return setError('Tick at least one branch that sells this product');
    }
    const body = {
      ...f,
      categoryId: f.categoryId ? Number(f.categoryId) : null,
      mrp: f.mrp === '' ? null : Number(f.mrp),
      price: Number(f.price),
      stock: 0,
      lowStockThreshold: Number(f.lowStockThreshold),
      maxPerOrder: Number(f.maxPerOrder),
      imageUrl: f.imageUrl || null,
      emoji: f.emoji || null,
      barcode: f.barcode || null,
      branches: lines.map((l) => ({
        branchId: l.branchId,
        isAvailable: l.isAvailable,
        price: Number(l.price || f.price),
        mrp: l.mrp === '' || l.mrp === null ? null : Number(l.mrp),
        stock: Number(l.stock || 0),
        lowStockThreshold: Number(l.lowStockThreshold === '' ? f.lowStockThreshold : l.lowStockThreshold),
      })),
    };
    delete body.branchId;
    delete body.isAvailable;
    const send = (extra) => (product
      ? api(`/admin/products/${product.id}`, { method: 'PUT', body: { ...body, ...extra } })
      : api('/admin/products', { method: 'POST', body: { ...body, ...extra } }));
    try {
      let d;
      try {
        d = await send();
      } catch (err) {
        if (err.details?.code !== 'DUPLICATE_BARCODE') throw err;
        if (!window.confirm(`${err.message}.\n\nSave this product with the same barcode anyway?`)) return setError(err.message);
        d = await send({ allowDuplicateBarcode: true });
      }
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
        <BarcodeField value={f.barcode} original={product?.barcode} exceptId={product?.id} onChange={(barcode) => setF((x) => ({ ...x, barcode }))} />
        <Field label="Category">
          <select value={f.categoryId} onChange={set('categoryId')}>
            <option value="">— None —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
          </select>
        </Field>
        <Field label="Unit / pack size *" hint="e.g. 1 kg, 500 ml, 6 pcs"><input value={f.unit} onChange={set('unit')} required /></Field>
        <Field label="Base selling price (₹) *" hint="Default for branches; each branch can differ below"><input type="number" step="0.01" min="0.01" value={f.price} onChange={setBase('price')} required /></Field>
        <Field label="Base MRP (₹)" hint="Shown struck-through when higher than price"><input type="number" step="0.01" min="0" value={f.mrp} onChange={setBase('mrp')} /></Field>
        <Field label="Low-stock alert at (default)"><input type="number" min="0" value={f.lowStockThreshold} onChange={setBase('lowStockThreshold')} /></Field>
        <Field label="Max per order"><input type="number" min="1" max="100" value={f.maxPerOrder} onChange={set('maxPerOrder')} /></Field>
        <Field label="Emoji (fallback icon)"><input value={f.emoji || ''} onChange={set('emoji')} maxLength={8} placeholder="🍎" /></Field>
        <div className="span-2">
          <span className="field-label">Branch location, price and stock *</span>
          <div className="table-wrap">
            <table className="branch-lines">
              <thead><tr><th>Sold at</th><th>Price (₹)</th><th>MRP (₹)</th><th>Stock</th><th>Alert at</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={l.branchId} className={l.isAvailable ? '' : 'off'}>
                    <td><label className="check" style={{ margin: 0 }}><input type="checkbox" checked={l.isAvailable} onChange={(e) => setLine(i, 'isAvailable', e.target.checked)} /> {l.name}</label></td>
                    <td><input type="number" step="0.01" min="0.01" value={l.price} onChange={(e) => setLine(i, 'price', e.target.value)} required={l.isAvailable} /></td>
                    <td><input type="number" step="0.01" min="0" value={l.mrp} onChange={(e) => setLine(i, 'mrp', e.target.value)} /></td>
                    <td><input type="number" min="0" value={l.stock} onChange={(e) => setLine(i, 'stock', e.target.value)} /></td>
                    <td><input type="number" min="0" value={l.lowStockThreshold} onChange={(e) => setLine(i, 'lowStockThreshold', e.target.value)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <span className="field-hint">Untick a branch to stop selling there; its stock is kept. Stock changes are recorded in the stock movement log.</span>
        </div>
        <Field label="Product image" span><ImageInput value={f.imageUrl} onChange={set('imageUrl')} /></Field>
        <Field label="Description" span><textarea rows={3} value={f.description || ''} onChange={set('description')} /></Field>
        <label className="check"><input type="checkbox" checked={f.isFeatured} onChange={set('isFeatured')} /> Featured on home screen</label>
        <label className="check"><input type="checkbox" checked={f.isActive} onChange={set('isActive')} /> Visible to customers</label>
      </form>
    </Modal>
  );
}

/** Branch manager (or Super Admin viewing one branch): this branch's price, stock and availability. */
function BranchPriceForm({ product, branchId, branchName, onClose, onSaved }) {
  const [f, setF] = useState({ isAvailable: product.isAvailable !== false, price: product.price, mrp: product.mrp ?? '', stock: product.stock, lowStockThreshold: product.lowStockThreshold });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const d = await api(`/admin/products/${product.id}/branches/${branchId}`, {
        method: 'PUT',
        body: { isAvailable: f.isAvailable, price: Number(f.price), mrp: f.mrp === '' ? null : Number(f.mrp), stock: Number(f.stock), lowStockThreshold: Number(f.lowStockThreshold) },
      });
      onSaved(d.product);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`${product.name} · ${branchName}`} onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" form="bpf" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="bpf" onSubmit={save} className="form-grid">
        {error && <div className="alert error span-2">{error}</div>}
        <Field label="Selling price (₹)"><input type="number" step="0.01" min="0.01" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        <Field label="MRP (₹)"><input type="number" step="0.01" min="0" value={f.mrp} onChange={(e) => setF({ ...f, mrp: e.target.value })} /></Field>
        <Field label="Stock"><input type="number" min="0" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></Field>
        <Field label="Low-stock alert at"><input type="number" min="0" value={f.lowStockThreshold} onChange={(e) => setF({ ...f, lowStockThreshold: e.target.value })} /></Field>
        <label className="check span-2"><input type="checkbox" checked={f.isAvailable} onChange={(e) => setF({ ...f, isAvailable: e.target.checked })} /> Sold at {branchName}</label>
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
  const { toast, isSuper, branch, branches, branchName } = useApp();
  const [branchEdit, setBranchEdit] = useState(null);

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
      <PageHead title="Products" subtitle={data ? `${data.products.length} products${branch ? ` at ${branchName(branch)}` : ' across all branches'}` : ''}>
        {isSuper && <button className="btn primary" onClick={() => setEditing('new')}>＋ Add product</button>}
      </PageHead>
      <div className="toolbar">
        <SearchBox value={search} onChange={setSearch} />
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
                {p.barcode && <small className="muted barcode" title="Barcode">Barcode: <span className="mono">{p.barcode}</span></small>}
                <div className="price-row">
                  <span className="price">{inr(p.price)}</span>
                  {p.mrp > p.price && <><s className="muted">{inr(p.mrp)}</s><span className="badge tone-green">{p.discountPercent}% off</span></>}
                </div>
                <StockBadge status={p.stockStatus} stock={p.stock} />
                {!branch && (
                  <div className="branch-chips" title="Branches that sell this product">
                    {p.branches.map((l) => (
                      <span key={l.branchId} className={`chip ${l.isAvailable ? '' : 'off'}`}>{l.branchName.replace(/^(MPMart|Mohana Mart)\s+/i, '')}{l.isAvailable ? ` · ${l.stock}` : ''}</span>
                    ))}
                  </div>
                )}
              </div>
              <div className="pc-actions">
                {branch && <button className="btn ghost sm" onClick={() => setBranchEdit(p)}>{isSuper ? 'Branch price & stock' : 'Edit price & stock'}</button>}
                {isSuper && <button className="btn ghost sm" onClick={() => setEditing(p)}>Edit</button>}
                {isSuper && <button className="btn ghost sm danger" onClick={() => remove(p)}>Remove</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && (
        <ProductForm
          product={editing === 'new' ? null : editing}
          categories={cats.data?.categories || []}
          branches={branches}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); toast('Product saved', 'success'); reload(); }}
        />
      )}
      {branchEdit && (
        <BranchPriceForm
          product={branchEdit}
          branchId={Number(branch)}
          branchName={branchName(branch)}
          onClose={() => setBranchEdit(null)}
          onSaved={() => { setBranchEdit(null); toast('Saved', 'success'); reload(); }}
        />
      )}
    </>
  );
}
