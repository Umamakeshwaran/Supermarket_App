// Order receipt as a self-contained page, for 80 mm thermal rolls or A4. Shown and printed by components/ReceiptModal.jsx.
import { inr, dateLabel, STATUS } from './api';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lines = (list) => list.filter(Boolean).map(esc).join('<br>');

const BASE = `
  * { box-sizing: border-box; }
  html, body { margin: 0; background: #fff; }
  body { color: #000; font-family: 'Segoe UI', system-ui, Roboto, 'Noto Sans', Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; overflow-wrap: anywhere; }
  h1, h2, p { margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; } td { vertical-align: top; }
  .r { text-align: right; white-space: nowrap; }
  tr { break-inside: avoid; }
  .totals, .thanks { break-inside: avoid; }
  .cancelled { text-align: center; font-weight: 700; border: 2px solid #000; }
`;

// Thermal printers have only black, so no greys or fills. 4 mm side margins fit the usual 72 mm print width.
const ROLL = `
  body { width: 80mm; padding: 4mm; font-size: 12px; line-height: 1.35; }
  .head { text-align: center; } .head img { height: 15mm; filter: grayscale(1) contrast(1.6); }
  h1 { font-size: 18px; } h2 { font-size: 13px; }
  .title { font-weight: 700; letter-spacing: .08em; margin-top: 2mm; }
  .info, .items, .totals { border-top: 1px dashed #000; margin-top: 2.5mm; padding-top: 2.5mm; }
  .info td:first-child { width: 1%; padding-right: 3mm; white-space: nowrap; } .info td:last-child { font-weight: 600; }
  .items th { border-bottom: 1px solid #000; padding-bottom: 1mm; }
  .items .name td { padding-top: 1.5mm; font-weight: 600; }
  .totals .grand td { font-size: 16px; font-weight: 800; border-top: 1px solid #000; padding-top: 1mm; }
  .thanks { text-align: center; border-top: 1px dashed #000; margin-top: 2.5mm; padding-top: 2.5mm; font-weight: 700; }
  .cancelled { margin-top: 2.5mm; padding: 1mm; }
`;

const A4 = `
  @page { size: A4; margin: 12mm; }
  body { width: 210mm; padding: 12mm; font-size: 13px; line-height: 1.5; }
  .head { display: flex; align-items: center; gap: 16px; border-bottom: 3px solid #f57c00; padding-bottom: 14px; }
  .head img { height: 68px; } .head .grow { flex: 1; } .head .title { font-size: 20px; font-weight: 800; }
  h1 { font-size: 24px; color: #1b5e20; } h2 { font-size: 15px; }
  .cols { display: flex; gap: 16px; margin-top: 16px; }
  .info { flex: 1; border: 1px solid #d5ddd6; border-radius: 8px; padding: 10px 14px; }
  .info td { padding: 2px 0; } .info td:first-child { width: 1%; color: #46564b; padding-right: 16px; white-space: nowrap; } .info td:last-child { font-weight: 600; }
  .items { margin-top: 18px; } .items th, .items td { padding: 8px 6px; border-bottom: 1px solid #d5ddd6; }
  .items th { font-size: 12px; color: #1b5e20; border-bottom: 2px solid #1b5e20; } .items th.r, .items td.r { padding-left: 14px; }
  .items small { color: #46564b; }
  .totals { width: 300px; margin: 12px 0 0 auto; } .totals td { padding: 3px 6px; }
  .totals .grand td { font-size: 18px; font-weight: 800; border-top: 2px solid #000; padding-top: 8px; }
  .thanks { text-align: center; margin-top: 28px; font-size: 15px; font-weight: 700; color: #1b5e20; }
  .cancelled { margin-top: 14px; padding: 6px; border-color: #b91c1c; color: #b91c1c; }
  @media print { body { width: auto; padding: 0; } }
`;

const row = ([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`;
const table = (rows) => `<table>${rows.filter(([, v]) => v).map(row).join('')}</table>`;

export function receiptHtml(o, store = {}, paper = '80mm') {
  const roll = paper === '80mm';
  const b = o.branch || {};
  // Deleted accounts keep their orders with '-' and 000000 in place of personal details: leave those out.
  const a = Object.fromEntries(Object.entries(o.address || {}).filter(([, v]) => v && v !== '-' && v !== '000000'));
  const paid = o.paymentStatus === 'PAID';
  const method = (paid ? o.paymentMethod : o.paymentPreference) === 'UPI' ? 'UPI' : 'Cash';
  const placed = new Date(o.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
  const phone = b.phone || store.phone;

  const head = `<div class="head">
    <img src="${esc(window.location.origin)}/logo-mark.svg" alt="">
    <div class="grow">
      <h1>${esc(store.name || 'Mohana Mart')}</h1>
      ${b.name ? `<h2>${esc(b.name)}${b.code ? ` (${esc(b.code)})` : ''}</h2>` : ''}
      <p>${esc([b.address, b.area && !String(b.address || '').includes(b.area) && b.area, b.city, b.state].filter(Boolean).join(', '))}${b.pincode ? ` – ${esc(b.pincode)}` : ''}</p>
      ${phone ? `<p>Phone: ${esc(phone)}</p>` : ''}
    </div>
    <div class="title">ORDER RECEIPT</div>
  </div>`;
  const order = [
    ['Order ID', esc(o.orderNo)],
    ['Date & time', esc(placed)],
    ['Order status', esc(STATUS[o.status]?.label || o.status)],
    ['Delivery type', o.deliveryType === 'IMMEDIATE' ? 'Immediate delivery' : lines(['Regular delivery', `${dateLabel(o.deliveryDate)}${o.slotLabel ? `, ${o.slotLabel}` : ''}`])],
    ['Payment method', esc(`${method}${paid ? '' : ' on delivery'}`) + (paid && o.paymentReference ? `<br>Ref: ${esc(o.paymentReference)}` : '')],
    ['Payment status', paid ? 'Paid' : 'Payment Pending'],
  ];
  const customer = [
    ['Customer', esc(o.contactName)],
    ['Mobile', o.contactMobile === '-' ? '' : esc(o.contactMobile)],
    ['Deliver to', lines([[a.line1, a.line2].filter(Boolean).join(', '), a.landmark && `Near ${a.landmark}`, `${[a.city, a.state].filter(Boolean).join(', ')}${a.pincode ? ` – ${a.pincode}` : ''}`])],
  ];
  const items = roll
    ? `<table class="items"><thead><tr><th>Item<br>Qty × Unit price</th><th class="r"><br>Total</th></tr></thead><tbody>${o.items.map((i) => `
        <tr class="name"><td colspan="2">${esc(i.name)}${i.unit ? ` (${esc(i.unit)})` : ''}</td></tr>
        <tr><td>${i.quantity} × ${inr(i.price)}</td><td class="r">${inr(i.lineTotal)}</td></tr>`).join('')}</tbody></table>`
    : `<table class="items"><thead><tr><th>#</th><th>Product</th><th class="r">Quantity</th><th class="r">Unit price</th><th class="r">Line total</th></tr></thead><tbody>${o.items.map((i, n) => `
        <tr><td>${n + 1}</td><td>${esc(i.name)}${i.unit ? `<br><small>${esc(i.unit)}</small>` : ''}</td><td class="r">${i.quantity}</td><td class="r">${inr(i.price)}</td><td class="r">${inr(i.lineTotal)}</td></tr>`).join('')}</tbody></table>`;
  // Product prices already include the discount off MRP, so show MRP first: every step then adds up.
  const sum = (k, v, cls = '') => `<tr class="${cls}"><td>${k}</td><td class="r">${v}</td></tr>`;
  const totals = `<table class="totals">
    ${o.savings > 0 ? sum('Total at MRP', inr(o.subtotal + o.savings)) : ''}
    ${sum('Discount', o.savings > 0 ? `−${inr(o.savings)}` : inr(0))}
    ${sum('Subtotal', inr(o.subtotal))}
    ${sum('Delivery charges', o.deliveryCharge ? inr(o.deliveryCharge) : 'FREE')}
    ${sum(paid ? 'Total paid' : o.status === 'CANCELLED' ? 'Order total' : 'Amount payable', inr(o.total), 'grand')}
  </table>`;
  const cancelled = o.status === 'CANCELLED' ? `<div class="cancelled">ORDER CANCELLED${paid ? '' : ' – no payment due'}</div>` : '';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Receipt ${esc(o.orderNo)}</title><style>${BASE}${roll ? ROLL : A4}</style></head><body>
    ${head}${cancelled}
    <div class="cols"><div class="info">${table(order)}</div><div class="info">${table(customer)}</div></div>
    ${items}${totals}
    <p class="thanks">Thank you for shopping with us!</p>
  </body></html>`;
}
