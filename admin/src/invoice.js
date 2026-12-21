// Printable order invoice with the branch's details. Opens a print window; the browser can save it as PDF.
import { inr } from './api';

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function printInvoice(o, store = {}) {
  const b = o.branch || {};
  const a = o.address || {};
  const when = new Date(o.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const delivery = o.deliveryType === 'IMMEDIATE' ? 'Immediate delivery' : `Regular delivery · ${o.deliveryDate} · ${o.slotLabel || ''}`;
  const pay = o.paymentStatus === 'PAID'
    ? `Paid by ${o.paymentMethod === 'UPI' ? 'UPI' : 'cash'}${o.paymentReference ? ` (ref ${esc(o.paymentReference)})` : ''}`
    : `To pay on delivery: ${o.paymentPreference === 'UPI' ? 'UPI' : 'Cash'}`;
  const rows = o.items.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.name)}<br><small>${esc(i.unit || '')}</small></td><td class="r">${i.quantity}</td><td class="r">${inr(i.price)}</td><td class="r">${inr(i.lineTotal)}</td></tr>`).join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Invoice ${esc(o.orderNo)}</title>
<style>
  body{font-family:system-ui,Segoe UI,Roboto,sans-serif;color:#0f172a;margin:32px;font-size:13px}
  h1{margin:0;font-size:22px;color:#2e7d32} .muted{color:#64748b} .r{text-align:right}
  .head{display:flex;justify-content:space-between;gap:24px;border-bottom:3px solid #f57c00;padding-bottom:12px}
  .cols{display:flex;gap:24px;margin:16px 0} .cols>div{flex:1;background:#f8fafc;border-radius:8px;padding:10px 12px}
  h3{margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:#64748b}
  table{width:100%;border-collapse:collapse;margin-top:8px} th,td{padding:7px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top}
  th{text-align:left;font-size:12px;color:#64748b} .tot td{border:0;padding:3px 6px} .grand td{font-size:16px;font-weight:800;border-top:2px solid #0f172a}
  .foot{margin-top:24px;font-size:11px} @media print{body{margin:12mm}}
</style></head><body>
<div class="head">
  <div style="display:flex;gap:14px"><img src="${location.origin}/logo-mark.svg" alt="" style="height:64px"><div><h1>${esc(store.name || 'Mohana Mart')}</h1>
    <div><strong>${esc(b.name || '')}</strong>${b.code ? ` <span class="muted">· Branch ${esc(b.code)}</span>` : ''}</div>
    <div class="muted">${esc([b.address, b.area && !String(b.address || '').includes(b.area) ? b.area : null, b.city, b.state].filter(Boolean).join(', '))}${b.pincode ? ' – ' + esc(b.pincode) : ''}</div>
    ${b.phone ? `<div class="muted">Phone ${esc(b.phone)}</div>` : ''}
  </div></div>
  <div class="r"><div style="font-size:18px;font-weight:800">ORDER INVOICE</div>
    <div>No. <strong>${esc(o.orderNo)}</strong></div><div class="muted">${esc(when)}</div><div class="muted">Status: ${esc(o.status)}</div></div>
</div>
<div class="cols">
  <div><h3>Deliver to</h3><strong>${esc(o.contactName)}</strong> · ${esc(o.contactMobile)}<br>
    ${esc([a.line1, a.line2, a.landmark && 'Near ' + a.landmark].filter(Boolean).join(', '))}<br>${esc(a.city)}, ${esc(a.state)} – ${esc(a.pincode)}</div>
  <div><h3>Delivery & payment</h3>${esc(delivery)}<br>${pay}</div>
</div>
<table><thead><tr><th>#</th><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table style="width:auto;margin-left:auto;margin-top:10px">
  <tr class="tot"><td>Items total</td><td class="r">${inr(o.subtotal)}</td></tr>
  ${o.savings ? `<tr class="tot"><td class="muted">You saved</td><td class="r muted">${inr(o.savings)}</td></tr>` : ''}
  <tr class="tot"><td>Delivery charge</td><td class="r">${o.deliveryCharge ? inr(o.deliveryCharge) : 'FREE'}</td></tr>
  <tr class="tot grand"><td>Total</td><td class="r">${inr(o.total)}</td></tr>
</table>
<p class="foot muted">Prices include applicable taxes. This is an order invoice for your records${store.phone ? ` · Questions: ${esc(store.phone)}` : ''}.</p>
<script>window.onload=()=>{window.print()}</script>
</body></html>`;
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
