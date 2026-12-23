// Barcodes are text, so leading zeros are kept.
const { q } = require('../db');

/** Scanners and spreadsheets can add spaces or line breaks around or inside the code. */
const cleanBarcode = (v) => String(v ?? '').replace(/\s+/g, '');

/** A 12-digit UPC and the same code read as a 13-digit EAN (with a 0 in front) are one barcode. */
function barcodeForms(code) {
  if (/^\d{12}$/.test(code)) return [code, `0${code}`];
  if (/^0\d{12}$/.test(code)) return [code, code.slice(1)];
  return [code, code];
}

/** Other products (hidden ones too) that already use this barcode. */
function barcodeOwners(barcode, exceptId = 0) {
  if (!barcode) return [];
  return q.all('SELECT id, name, unit, is_active FROM products WHERE barcode IN (?, ?) AND id != ? ORDER BY name LIMIT 5', ...barcodeForms(barcode), exceptId)
    .map((r) => ({ id: r.id, name: r.name, unit: r.unit, isActive: !!r.is_active }));
}

/** Search terms for barcode columns: [as typed, as the other UPC/EAN form], ready for LIKE. */
const barcodeLike = (search) => barcodeForms(cleanBarcode(search)).map((c) => `%${c}%`);

module.exports = { cleanBarcode, barcodeForms, barcodeOwners, barcodeLike };
