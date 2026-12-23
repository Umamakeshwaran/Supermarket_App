import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, downloadCsv as download, dt, ago } from '../api';
import { useApi, Loader, ErrorBox, PageHead, Empty } from '../components/ui';
import { useApp } from '../App';

const ACTION = {
  UPDATE: ['Update', 'blue'],
  OUT_OF_STOCK: ['Out of Stock', 'red'],
  NO_CHANGE: ['No change', 'gray'],
  REVIEW: ['Review', 'amber'],
};
const STATUS = {
  COMPLETED: ['Completed', 'green'],
  PARTIAL: ['Completed, some rows failed', 'amber'],
  FAILED: ['Failed', 'red'],
  PREVIEW: ['Not confirmed', 'blue'],
  CANCELLED: ['Cancelled', 'gray'],
};
const Badge = ({ of: [label, tone] }) => <span className={`badge tone-${tone}`}>{label}</span>;
const PAGE = 100;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Figure({ label, value, tone }) {
  return <div className={`sync-figure tone-${tone}`}><strong>{value}</strong><span>{label}</span></div>;
}

/** The comparison: what is in stock now, what the file says, and which rows need a look. */
function Preview({ preview, busy, onConfirm, onCancel, onErrors }) {
  const { summary: s, rows, sync } = preview;
  const [show, setShow] = useState(s.toUpdate ? 'changes' : s.invalid ? 'review' : 'all');
  const [page, setPage] = useState(1);
  const tabs = [
    ['changes', `Changes (${s.toUpdate})`, (r) => r.action === 'UPDATE' || r.action === 'OUT_OF_STOCK'],
    ['review', `To review (${s.invalid})`, (r) => r.action === 'REVIEW'],
    ['same', `No change (${s.unchanged})`, (r) => r.action === 'NO_CHANGE'],
    ['all', `All (${s.total})`, () => true],
  ];
  const list = rows.filter(tabs.find(([k]) => k === show)[2]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const visible = list.slice((page - 1) * PAGE, page * PAGE);

  return (
    <section className="card" aria-label="Preview of inventory changes">
      <div className="card-head">
        <div><h3>Preview inventory changes</h3><span className="muted small">{sync.fileName} · nothing has changed yet</span></div>
        {s.invalid > 0 && <button className="btn ghost sm" onClick={() => onErrors(sync.id)}>⬇ Error report</button>}
      </div>
      <div className="sync-figures">
        <Figure label="Valid records" value={s.valid} tone="green" />
        <Figure label="Invalid records" value={s.invalid} tone={s.invalid ? 'red' : 'gray'} />
        <Figure label="Will be updated" value={s.toUpdate} tone="blue" />
        <Figure label="Will be out of stock" value={s.outOfStock} tone={s.outOfStock ? 'amber' : 'gray'} />
      </div>
      {s.invalid > 0 && (
        <div className="alert warn sync-note">
          {s.valid ? `${plural(s.invalid, 'row')} will be skipped. The other ${plural(s.valid, 'row')} can be synced now.` : 'No row can be synced. Correct the file and upload it again.'}
        </div>
      )}
      <div className="tabs sync-tabs">
        {tabs.map(([k, l]) => <button key={k} className={`tab ${show === k ? 'active' : ''}`} onClick={() => { setShow(k); setPage(1); }}>{l}</button>)}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Row</th><th>Branch</th><th>Product</th><th>Current stock</th><th>New stock</th><th>Action</th></tr></thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.row}>
                <td className="muted">{r.row}</td>
                <td>{r.branchName || <span className="muted">—</span>}</td>
                <td className="sync-product">
                  {r.productName || <span className="muted">—</span>}{r.unit && <small className="muted"> · {r.unit}</small>}
                  <div className="mono small muted">{r.barcode || 'no barcode'}</div>
                  {r.problems.map((p) => <div key={p} className="red small">{p}</div>)}
                  {r.note && <div className="muted small">{r.note}</div>}
                </td>
                <td>{r.current ?? <span className="muted">—</span>}</td>
                <td><strong>{r.quantity ?? <span className="muted">—</span>}</strong></td>
                <td><Badge of={ACTION[r.action]} /></td>
              </tr>
            ))}
            {!visible.length && <tr><td colSpan={6} className="muted center pad-lg">No rows here.</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="pager">
          <span className="muted">Rows {(page - 1) * PAGE + 1}–{Math.min(page * PAGE, list.length)} of {list.length}</span>
          <button className="btn ghost sm" disabled={page === 1} onClick={() => setPage(page - 1)}>‹ Previous</button>
          <button className="btn ghost sm" disabled={page === pages} onClick={() => setPage(page + 1)}>Next ›</button>
        </div>
      )}
      <div className="sync-actions">
        <span className="muted small grow">{s.valid ? 'Confirming replaces the current stock with the new stock. Products that are not in the file stay as they are.' : ''}</span>
        <button className="btn ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        {s.valid > 0 && <button className="btn primary" onClick={onConfirm} disabled={busy}>{busy ? 'Syncing…' : `Confirm & Sync (${plural(s.toUpdate, 'change')})`}</button>}
      </div>
    </section>
  );
}

export default function InventorySync() {
  const { toast } = useApp();
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi(`/admin/inventory/sync?page=${page}`);
  const [preview, setPreview] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(''); // '' | 'read' | 'sync'
  const [problem, setProblem] = useState('');
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const previewBox = useRef(null);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []); // keeps "20 min ago" right
  useEffect(() => { if (preview) previewBox.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [preview]);

  const get = async (path, name) => {
    try { await download(path, name); } catch (e) { toast(e.message, 'danger'); }
  };
  const errorReport = (id) => get(`/admin/inventory/sync/${id}/errors`, `inventory-errors-${id}.xlsx`);

  const read = async (file) => {
    if (!file || busy) return;
    setBusy('read');
    setProblem('');
    setDone(null);
    setPreview(null);
    try {
      const body = new FormData();
      body.append('file', file);
      setPreview(await api('/admin/inventory/sync/preview', { method: 'POST', body }));
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy('');
      if (input.current) input.current.value = ''; // the same file can be chosen again after correcting it
      reload();
    }
  };

  const confirm = async () => {
    setBusy('sync');
    setProblem('');
    try {
      const { sync } = await api(`/admin/inventory/sync/${preview.sync.id}/confirm`, { method: 'POST', body: {} });
      setDone(sync);
      toast('Inventory synced', 'success');
    } catch (e) {
      setProblem(e.message);
    } finally {
      setPreview(null);
      setBusy('');
      reload();
    }
  };

  const cancel = async () => {
    const { id, status } = preview.sync;
    setPreview(null);
    if (status === 'PREVIEW') await api(`/admin/inventory/sync/${id}/cancel`, { method: 'POST', body: {} }).catch(() => {});
    reload();
  };

  const last = data?.lastSync;
  return (
    <>
      <PageHead title="Inventory Sync" subtitle="Update the stock of every branch from one Excel file">
        <button className="btn ghost" onClick={() => get('/admin/inventory/sync/template', 'inventory-template.xlsx')}>⬇ Download Excel Template</button>
      </PageHead>
      <ErrorBox error={error} onRetry={reload} />
      {data && (
        <div className="card sync-last">
          <span className="sync-last-icon" aria-hidden="true">{last ? '✅' : '🕒'}</span>
          <div>
            <span className="muted small">Last successful sync</span>
            <strong>{last ? `${dt(last.finishedAt)} · ${ago(last.finishedAt)}` : 'No sync yet'}</strong>
            {last && <span className="muted small">{last.fileName} · {last.adminName} · {plural(last.updatedRows, 'product')} updated</span>}
          </div>
        </div>
      )}
      {data?.productsWithoutBarcode > 0 && (
        <div className="alert warn">
          {plural(data.productsWithoutBarcode, 'product has', 'products have')} no barcode, so an Excel file cannot update {data.productsWithoutBarcode === 1 ? 'it' : 'them'}. <Link to="/products">Add barcodes in Products →</Link>
        </div>
      )}

      <section className="card pad-lg" aria-label="Upload Excel file">
        <div
          className={`dropzone ${over ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); read(e.dataTransfer.files[0]); }}
        >
          <strong>{busy === 'read' ? 'Checking the file…' : 'Upload the Excel file with the new stock'}</strong>
          <span className="muted small">Needs these columns, in any order: Branch Name, Barcode, Product Name, Quantity. Other columns are ignored. You see every change before it is saved.</span>
          <button className="btn primary" onClick={() => input.current.click()} disabled={!!busy}>⬆ Upload Excel File</button>
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" hidden aria-label="Excel file" onChange={(e) => read(e.target.files[0])} />
        </div>
        <p className="muted small sync-tip">The quantity in the file replaces the stock in the app. Take app orders that are not in your count yet off the quantity first, or those items can be sold twice.</p>
      </section>

      {problem && <div className="alert error" role="alert">{problem}</div>}
      {done && (
        <div className={`alert ${done.failedRows ? 'warn' : 'success'}`} role="status">
          <strong>Inventory synced.</strong> {plural(done.updatedRows, 'product')} updated{done.outOfStockRows ? `, ${done.outOfStockRows} now out of stock` : ''}. Customers see the new stock now.
          {done.failedRows > 0 && <> {plural(done.failedRows, 'row')} failed. <button className="link" onClick={() => errorReport(done.id)}>Download error report</button></>}
        </div>
      )}
      <div ref={previewBox} className="sync-anchor">
        {preview && <Preview preview={preview} busy={busy === 'sync'} onConfirm={confirm} onCancel={cancel} onErrors={errorReport} />}
      </div>

      <section className="card" aria-label="Sync history">
        <div className="card-head"><h3>Sync history</h3></div>
        {loading && !data ? <Loader /> : data && (data.syncs.length === 0 ? <Empty icon="📄" title="No uploads yet">Your uploads will be listed here.</Empty> : (
          <>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Uploaded</th><th>File</th><th>Admin</th><th>Products updated</th><th>Failed records</th><th>Status</th><th>Report</th></tr></thead>
                <tbody>
                  {data.syncs.map((h) => (
                    <tr key={h.id}>
                      <td>{dt(h.uploadedAt)}</td>
                      <td className="sync-file">{h.fileName}</td>
                      <td>{h.adminName}</td>
                      <td>{h.updatedRows}</td>
                      <td>{h.failedRows}</td>
                      <td><Badge of={STATUS[h.status] || [h.status, 'gray']} />{h.error && <div className="muted small sync-file">{h.error}</div>}</td>
                      <td>{h.failedRows > 0 ? <button className="btn ghost sm" onClick={() => errorReport(h.id)}>⬇ Errors</button> : <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.total > data.pageSize && (
              <div className="pager">
                <span className="muted">{data.total} uploads</span>
                <button className="btn ghost sm" disabled={page === 1} onClick={() => setPage(page - 1)}>‹ Newer</button>
                <button className="btn ghost sm" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Older ›</button>
              </div>
            )}
          </>
        ))}
      </section>
    </>
  );
}
