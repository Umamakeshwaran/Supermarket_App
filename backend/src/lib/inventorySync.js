// Bulk inventory sync from an Excel file: read the file, compare it with the current stock, apply it after the
// admin confirms, and keep a history. A row is matched by Branch Name + Barcode; only stock is ever changed.
const XLSX = require('xlsx');
const { q, tx } = require('../db');
const { HttpError } = require('./http');
const { cleanBarcode, barcodeForms } = require('./barcodes');
const { adjustStockMany } = require('./orders');
const { allBranches } = require('./branches');
const { notifyAdmins, emitAdmins, stockChanged } = require('./notify');

const MAX_ROWS = 20000;
const MAX_QTY = 1000000;
const PREVIEW_MINUTES = 60; // a comparison older than this must be made again
const CHUNK = 500; // rows per SQL statement

const HEADERS = ['Branch Name', 'Barcode', 'Product Name', 'Quantity'];
const norm = (s) => String(s ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const letters = (s) => norm(s).replace(/[^\p{L}\p{N}]/gu, '');

// ---------- Reading the file ----------
function openWorkbook(buffer, fileName) {
  const csv = /\.csv$/i.test(fileName);
  const zip = buffer.length > 3 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  const ole = buffer.length > 3 && buffer[0] === 0xd0 && buffer[1] === 0xcf;
  if (!csv && !zip && !ole) throw new HttpError(400, 'This is not an Excel file. Save it as .xlsx and upload it again.');
  try {
    // CSV: raw keeps every value as text, so barcodes keep their leading zeros.
    const opts = { cellNF: true, sheetRows: MAX_ROWS + 50 };
    return csv
      ? XLSX.read(buffer.toString('utf8').replace(/^\uFEFF/, ''), { ...opts, type: 'string', raw: true })
      : XLSX.read(buffer, { ...opts, type: 'buffer' });
  } catch (err) {
    throw new HttpError(400, /password|encrypt/i.test(err.message)
      ? 'This file is password-protected. Remove the password and upload it again.'
      : 'This Excel file cannot be read. Save it again as .xlsx and upload it.');
  }
}

/**
 * Find the four required columns by their headings, wherever they are: any order, any number of other columns,
 * on any sheet, up to 9 rows below a title. Only these exact names count (capitals, spaces and punctuation don't
 * matter), so an extra column such as "Stock" or "Item" is never read by mistake.
 */
function findTable(wb) {
  const required = [['branch', HEADERS[0]], ['barcode', HEADERS[1]], ['name', HEADERS[2]], ['quantity', HEADERS[3]]];
  const keyOf = new Map(required.map(([key, label]) => [letters(label), key]));
  const labels = Object.fromEntries(required);
  const need = `The file needs these four column headings: ${HEADERS.join(', ')}. They can be in any order, and other columns are ignored.`;
  let best = null; // the closest row, to say which headings are missing
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 9); r++) {
      const cols = {};
      const twice = new Set();
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        const key = cell && keyOf.get(letters(cell.v));
        if (!key) continue;
        if (cols[key] === undefined) cols[key] = c;
        else twice.add(labels[key]);
      }
      const missing = required.filter(([key]) => cols[key] === undefined).map(([, label]) => label);
      if (!missing.length) {
        if (twice.size) throw new HttpError(400, `More than one column is named ${[...twice].join(', ')}. Rename or remove the extra one, so the right column is used.`);
        return { ws, range, headerRow: r, cols };
      }
      if (!best || missing.length < best.length) best = missing;
    }
  }
  if (!best || best.length === 4) throw new HttpError(400, `No column headings found. ${need}`);
  throw new HttpError(400, `Missing column${best.length > 1 ? 's' : ''}: ${best.join(', ')}. ${need}`);
}

const cellText = (cell) => (!cell || cell.v === undefined || cell.v === null ? '' : cell.t === 'e' ? cell.w || '#ERROR' : String(cell.v).trim());

/** Barcode exactly as the sheet shows it. Returns { code, problem }. */
function readBarcode(cell) {
  if (cell && cell.t === 'n') {
    if (!Number.isInteger(cell.v) || cell.v < 0) return { code: String(cell.v), problem: 'Barcode is not valid' };
    // Excel keeps only 15 digits of a number: the rest have already been replaced by zeros.
    if (cell.v >= 1e15) return { code: cell.v.toFixed(0), problem: 'Excel shortened this barcode. Format the Barcode column as Text and enter it again' };
    let code = cell.v.toFixed(0);
    if (/^0+$/.test(cell.z || '')) code = code.padStart(cell.z.length, '0'); // number shown with leading zeros
    return { code };
  }
  const code = cleanBarcode(cellText(cell)).replace(/^'/, '');
  if (/^\d(\.\d+)?e\+\d+$/i.test(code)) return { code, problem: 'Excel changed this barcode to a short form. Format the Barcode column as Text and enter it again' };
  return { code };
}

/** Whole number, 0 or more. Returns { quantity, problem }. */
function readQuantity(cell) {
  const text = cellText(cell);
  if (text === '') return { quantity: null, problem: 'Quantity is missing' };
  const n = cell.t === 'n' ? cell.v : /^-?(\d+|\d{1,3}(,\d{2,3})+)(\.\d+)?$/.test(text) ? Number(text.replace(/,/g, '')) : NaN;
  if (cell.t === 'b' || !Number.isFinite(n)) return { quantity: null, problem: `Quantity "${text.slice(0, 30)}" is not a number` };
  if (n < 0) return { quantity: null, problem: 'Quantity cannot be negative' };
  if (!Number.isInteger(n)) return { quantity: null, problem: 'Quantity must be a whole number' };
  if (n > MAX_QTY) return { quantity: null, problem: `Quantity is more than ${MAX_QTY.toLocaleString('en-IN')}` };
  return { quantity: n };
}

function readRows(buffer, fileName) {
  const { ws, range, headerRow, cols } = findTable(openWorkbook(buffer, fileName));
  const full = ws['!fullref'] ? XLSX.utils.decode_range(ws['!fullref']) : range;
  const rows = [];
  for (let r = headerRow + 1; r <= range.e.r; r++) {
    const at = (k) => ws[XLSX.utils.encode_cell({ r, c: cols[k] })];
    const branchName = cellText(at('branch'));
    const productName = cellText(at('name'));
    const bar = readBarcode(at('barcode'));
    const quantityText = cellText(at('quantity'));
    if (!branchName && !productName && !bar.code && !quantityText) continue; // blank line
    const qty = readQuantity(at('quantity'));
    rows.push({ row: r + 1, branchName, productName, barcode: bar.code, barcodeProblem: bar.problem, quantityText, quantity: qty.quantity, quantityProblem: qty.problem });
  }
  if (!rows.length) throw new HttpError(400, 'The file has no rows below the headings.');
  if (rows.length > MAX_ROWS || (full.e.r > range.e.r && rows.length >= MAX_ROWS)) {
    throw new HttpError(400, `The file has more than ${MAX_ROWS.toLocaleString('en-IN')} rows. Split it into smaller files.`);
  }
  return rows;
}

// ---------- Comparing with the current stock ----------
function lookups() {
  const branches = new Map(); // name or branch ID -> [branch]
  const put = (map, key, value) => { if (key && !map.get(key)?.includes(value)) map.set(key, [...(map.get(key) || []), value]); };
  for (const b of allBranches()) {
    put(branches, norm(b.name), b);
    put(branches, norm(b.code), b);
  }
  const products = new Map(); // barcode (either UPC/EAN form) -> [product]
  const withoutZeros = new Map();
  for (const p of q.all("SELECT id, name, unit, barcode, is_active FROM products WHERE barcode IS NOT NULL AND barcode != ''")) {
    for (const form of new Set(barcodeForms(p.barcode))) put(products, form.toLowerCase(), p);
    put(withoutZeros, p.barcode.replace(/^0+/, '').toLowerCase(), p);
  }
  const stock = new Map(q.all('SELECT branch_id, product_id, stock, is_available FROM branch_products').map((r) => [`${r.branch_id}|${r.product_id}`, r]));
  return { branches, products, withoutZeros, stock };
}

/** Check every row and work out what would change. */
function compare(rows) {
  const db = lookups();
  const seen = new Map();
  const out = rows.map((r) => {
    const problems = [];
    const notes = [];
    let branch = null;
    let product = null;
    if (!r.branchName) problems.push('Branch name is missing');
    else {
      const found = db.branches.get(norm(r.branchName)) || [];
      if (found.length === 1) [branch] = found;
      else problems.push(found.length ? 'More than one branch has this name. Use the branch ID instead' : 'Branch not found');
    }
    if (!r.barcode) problems.push('Barcode is missing');
    else if (r.barcodeProblem) problems.push(r.barcodeProblem);
    else {
      const found = db.products.get(r.barcode.toLowerCase()) || [];
      const active = found.filter((p) => p.is_active);
      if (active.length === 1) [product] = active;
      else if (active.length > 1) problems.push(`Barcode is used by ${active.length} products: ${active.map((p) => p.name).join(', ')}`);
      else if (found.length) problems.push(`${found[0].name} is hidden in Products`);
      else {
        const near = (db.withoutZeros.get(r.barcode.replace(/^0+/, '').toLowerCase()) || [])[0];
        problems.push(`Barcode not found${near ? `. Did you mean ${near.barcode} (${near.name})? Leading zeros may have been lost: format the Barcode column as Text` : ''}`);
      }
    }
    if (!r.productName) problems.push('Product name is missing');
    if (r.quantityProblem) problems.push(r.quantityProblem);
    const bp = branch && product ? db.stock.get(`${branch.id}|${product.id}`) : null;
    if (branch && product && !(bp && bp.is_available)) problems.push(`${product.name} is not sold at this branch`);

    // The same product at the same branch may appear only once: with two quantities we can't know which is right.
    if (r.branchName && r.barcode) {
      const key = `${branch ? branch.id : norm(r.branchName)}|${product ? product.id : r.barcode.toLowerCase()}`;
      seen.set(key, [...(seen.get(key) || []), r.row]);
      r.key = key;
    }
    if (product && r.productName) {
      const a = letters(r.productName);
      if (a !== letters(product.name) && a !== letters(`${product.name}${product.unit || ''}`)) notes.push(`File says "${r.productName.slice(0, 80)}"`);
    }
    return { src: r, branch, product, bp, problems, notes };
  });

  return out.map(({ src, branch, product, bp, problems, notes }) => {
    const same = src.key ? seen.get(src.key) : [];
    if (same.length > 1) {
      const others = same.filter((n) => n !== src.row);
      problems.push(`Duplicate of row ${others.slice(0, 5).join(', ')}${others.length > 5 ? '…' : ''}`);
    }
    const valid = problems.length === 0;
    const current = bp ? bp.stock : null;
    return {
      row: src.row,
      branchName: branch ? branch.name : src.branchName,
      productName: product ? product.name : src.productName,
      unit: product ? product.unit : null,
      barcode: src.barcode,
      current,
      quantity: src.quantity ?? null,
      action: !valid ? 'REVIEW' : src.quantity === current ? 'NO_CHANGE' : src.quantity === 0 ? 'OUT_OF_STOCK' : 'UPDATE',
      problems,
      note: notes.join('. ') || null,
      // as typed in the file, for the error report
      file: { branchName: src.branchName, productName: src.productName, quantity: src.quantityText },
      branchId: branch?.id,
      productId: product?.id,
    };
  });
}

// ---------- History ----------
const syncOut = (s) => s && {
  id: s.id, fileName: s.file_name, uploadedAt: s.uploaded_at, finishedAt: s.finished_at, adminName: s.admin_name, status: s.status,
  totalRows: s.total_rows, validRows: s.valid_rows, failedRows: s.failed_rows, updatedRows: s.updated_rows, outOfStockRows: s.out_of_stock_rows,
  error: s.error,
};
const COLS = 'id, file_name, uploaded_at, finished_at, admin_name, status, total_rows, valid_rows, failed_rows, updated_rows, out_of_stock_rows, error';
const getSync = (id) => syncOut(q.get(`SELECT ${COLS} FROM inventory_syncs WHERE id = ?`, id));

function history(page = 1, pageSize = 20) {
  const total = q.get('SELECT COUNT(*) AS n FROM inventory_syncs').n;
  const rows = q.all(`SELECT ${COLS} FROM inventory_syncs ORDER BY id DESC LIMIT ? OFFSET ?`, pageSize, (page - 1) * pageSize);
  return { syncs: rows.map(syncOut), total, page, pageSize };
}

const lastSync = () => syncOut(q.get(`SELECT ${COLS} FROM inventory_syncs WHERE status IN ('COMPLETED', 'PARTIAL') ORDER BY finished_at DESC LIMIT 1`)) || null;

const errorRows = (rows) => JSON.stringify(rows.map((r) => [r.row, r.file.branchName, r.barcode, r.file.productName, r.file.quantity, r.problems.join('. ')]));

/** Step 1: read and check the uploaded file. Nothing changes in the inventory; the upload is added to the history. */
function preview(buffer, fileName, admin) {
  // Only the newest comparison can be confirmed.
  q.run("UPDATE inventory_syncs SET status = 'CANCELLED', rows_json = NULL WHERE status = 'PREVIEW' AND admin_id = ?", admin.id);
  let rows;
  try {
    rows = compare(readRows(buffer, fileName));
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    q.run("INSERT INTO inventory_syncs (file_name, admin_id, admin_name, status, error, finished_at) VALUES (?, ?, ?, 'FAILED', ?, ?)",
      fileName, admin.id, admin.name, err.message, new Date().toISOString());
    throw err;
  }
  const valid = rows.filter((r) => r.action !== 'REVIEW');
  const bad = rows.filter((r) => r.action === 'REVIEW');
  const info = q.run(
    `INSERT INTO inventory_syncs (file_name, admin_id, admin_name, status, total_rows, valid_rows, failed_rows, rows_json, errors_json, error, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    fileName, admin.id, admin.name, valid.length ? 'PREVIEW' : 'FAILED', rows.length, valid.length, bad.length,
    valid.length ? JSON.stringify(valid.map((r) => [r.branchId, r.productId, r.quantity, r.row, r.file, r.barcode])) : null,
    bad.length ? errorRows(bad) : null,
    valid.length ? null : 'No row could be used', valid.length ? null : new Date().toISOString()
  );
  const count = (a) => rows.filter((r) => r.action === a).length;
  return {
    sync: getSync(info.lastInsertRowid),
    summary: { total: rows.length, valid: valid.length, invalid: bad.length, toUpdate: count('UPDATE') + count('OUT_OF_STOCK'), outOfStock: count('OUT_OF_STOCK'), unchanged: count('NO_CHANGE') },
    rows: rows.map(({ file, branchId, productId, ...r }) => r),
  };
}

/** Step 2: replace the stock with the file's quantities, all rows or none. */
function confirm(id) {
  const touched = new Map(); // branchId -> { updated, out, low }
  tx(() => {
    const s = q.get('SELECT * FROM inventory_syncs WHERE id = ?', id);
    if (!s) throw new HttpError(404, 'Upload not found');
    if (s.status !== 'PREVIEW') throw new HttpError(409, s.status === 'COMPLETED' || s.status === 'PARTIAL' ? 'This file has already been synced' : 'This upload can no longer be synced. Upload the file again.');
    if (Date.now() - Date.parse(s.uploaded_at) > PREVIEW_MINUTES * 60000) throw new HttpError(409, 'This comparison is more than an hour old. Upload the file again.');
    if (q.get("SELECT 1 FROM inventory_syncs WHERE status IN ('COMPLETED', 'PARTIAL') AND finished_at > ?", s.uploaded_at)) {
      throw new HttpError(409, 'Another file was synced after you uploaded this one. Upload the file again to see the current stock.');
    }
    // Compare with the stock right now: orders may have come in since the preview.
    const now = new Map(q.all(
      `SELECT bp.branch_id, bp.product_id, bp.stock, bp.low_stock_threshold AS low FROM branch_products bp
         JOIN products p ON p.id = bp.product_id WHERE p.is_active = 1 AND bp.is_available = 1`
    ).map((r) => [`${r.branch_id}|${r.product_id}`, r]));
    const perBranch = new Map();
    const lost = [];
    let updated = 0;
    let out = 0;
    for (const [branchId, productId, quantity, row, file, barcode] of JSON.parse(s.rows_json)) {
      const cur = now.get(`${branchId}|${productId}`);
      if (!cur) { lost.push([row, file.branchName, barcode, file.productName, file.quantity, 'No longer sold at this branch']); continue; }
      const t = touched.get(branchId) || { updated: 0, out: 0, low: 0 };
      touched.set(branchId, t);
      if (cur.stock === quantity) continue;
      updated++;
      t.updated++;
      if (quantity === 0) { out++; t.out++; } else if (quantity <= cur.low && cur.stock > cur.low) t.low++;
      if (!perBranch.has(branchId)) perBranch.set(branchId, []);
      perBranch.get(branchId).push({ productId, change: quantity - cur.stock });
    }
    for (const [branchId, changes] of perBranch) {
      for (let i = 0; i < changes.length; i += CHUNK) adjustStockMany(branchId, changes.slice(i, i + CHUNK), 'SYNC', `Excel sync #${id}`);
    }
    const errors = [...JSON.parse(s.errors_json || '[]'), ...lost].sort((a, b) => a[0] - b[0]);
    q.run(
      `UPDATE inventory_syncs SET status = ?, finished_at = ?, valid_rows = ?, failed_rows = ?, updated_rows = ?, out_of_stock_rows = ?, rows_json = NULL, errors_json = ? WHERE id = ?`,
      errors.length ? 'PARTIAL' : 'COMPLETED', new Date().toISOString(), s.total_rows - errors.length, errors.length, updated, out,
      errors.length ? JSON.stringify(errors) : null, id
    );
  });

  // Customers' open apps reload the stock of these branches; dashboards refresh their figures.
  const changed = [...touched].filter(([, t]) => t.updated).map(([branchId]) => branchId);
  if (changed.length) stockChanged(changed);
  emitAdmins('inventory:synced', { sync: getSync(id) }, [...touched.keys()]);
  // One alert per branch, not one per product.
  for (const [branchId, t] of touched) {
    if (!t.out && !t.low) continue;
    const parts = [`${t.updated} updated`, t.out && `${t.out} now out of stock`, t.low && `${t.low} now low`].filter(Boolean);
    notifyAdmins({ type: 'INVENTORY_SYNC', title: `Inventory synced · ${allBranches().find((b) => b.id === branchId)?.name || ''}`, body: parts.join(' · '), branchId });
  }
  return getSync(id);
}

function cancel(id) {
  q.run("UPDATE inventory_syncs SET status = 'CANCELLED', rows_json = NULL WHERE id = ? AND status = 'PREVIEW'", id);
  return getSync(id);
}

// ---------- Files to download ----------
function toXlsx(sheets) {
  const wb = XLSX.utils.book_new();
  for (const { name, rows, widths, textColumns = [] } of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = widths.map((wch) => ({ wch }));
    // Text format, so Excel keeps leading zeros and all digits of a barcode.
    for (const c of textColumns) {
      for (let r = 1; r < rows.length; r++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell) Object.assign(cell, { t: 's', v: String(cell.v ?? ''), z: '@' });
      }
    }
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
}

/** The template: every product with a barcode at every branch, with an empty Quantity column to fill in. */
function template(branchId) {
  const rows = q.all(
    `SELECT b.name AS branch, p.barcode, p.name FROM branch_products bp
       JOIN products p ON p.id = bp.product_id JOIN branches b ON b.id = bp.branch_id
      WHERE p.is_active = 1 AND bp.is_available = 1 AND p.barcode IS NOT NULL AND p.barcode != ''
        AND ${branchId ? 'b.id = ?' : "b.status != 'INACTIVE'"}
      ORDER BY b.sort_order, b.id, p.name`,
    ...(branchId ? [branchId] : [])
  ).map((r) => [r.branch, r.barcode, r.name, null]);
  const blank = Array.from({ length: 200 }, () => ['', '', '', null]); // ready-formatted lines for more products
  const help = [
    ['How to fill in this file'],
    ['1. Enter the new stock in the Quantity column of the Inventory sheet. It replaces the current stock.'],
    ['2. Delete the rows you do not want to change. Products that are not in the file keep their stock.'],
    ['3. Use 0 to mark a product Out of Stock at that branch.'],
    ['4. List a product once per branch. Keep the Barcode column as Text so leading zeros stay.'],
    ['5. Products need a barcode in the dashboard (Products > Edit) before they can be synced.'],
    [''],
    ['Branch names you can use'],
    ...allBranches().map((b) => [b.name]),
  ];
  return toXlsx([
    { name: 'Inventory', rows: [HEADERS, ...rows, ...blank], widths: [36, 20, 40, 12], textColumns: [1] },
    { name: 'Help', rows: help, widths: [100] },
  ]);
}

function errorReport(id) {
  const s = q.get('SELECT errors_json FROM inventory_syncs WHERE id = ?', id);
  if (!s) throw new HttpError(404, 'Upload not found');
  if (!s.errors_json) throw new HttpError(404, 'This upload has no rows to review');
  const rows = JSON.parse(s.errors_json);
  return toXlsx([{ name: 'Rows to review', rows: [['Row', ...HEADERS, 'Problem'], ...rows], widths: [6, 36, 20, 40, 12, 70], textColumns: [2] }]);
}

const productsWithoutBarcode = () => q.get("SELECT COUNT(*) AS n FROM products WHERE is_active = 1 AND (barcode IS NULL OR barcode = '')").n;

module.exports = { preview, confirm, cancel, history, lastSync, template, errorReport, productsWithoutBarcode };
