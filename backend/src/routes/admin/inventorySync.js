// Admin: Inventory Sync, the Super Admin's hourly stock update from an Excel file.
const express = require('express');
const path = require('path');
const multer = require('multer');
const { HttpError } = require('../../lib/http');
const { istDate } = require('../../lib/time');
const { adminBranch, requireSuper } = require('../../lib/branches');
const sync = require('../../lib/inventorySync');

const router = express.Router();
const BASE = '/inventory/sync';
router.use(BASE, requireSuper);

const upload = multer({
  storage: multer.memoryStorage(), // read once and thrown away; the file itself is never kept
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!/\.(xlsx|xls|csv)$/i.test(file.originalname)) return cb(new HttpError(400, 'Upload an Excel file (.xlsx, .xls or .csv)'));
    cb(null, true);
  },
});

function sendXlsx(res, buffer, name) {
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Cache-Control': 'no-store',
  });
  res.send(buffer);
}

router.get(BASE, (req, res) => {
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  res.json({ ...sync.history(page), lastSync: sync.lastSync(), productsWithoutBarcode: sync.productsWithoutBarcode() });
});

router.get(`${BASE}/template`, (req, res) => sendXlsx(res, sync.template(adminBranch(req)), `inventory-template-${istDate()}.xlsx`));

// Check the file and compare it with the current stock. Changes nothing until it is confirmed.
router.post(`${BASE}/preview`, upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an Excel file first');
  // Multer reads file names as latin1; browsers send UTF-8 (e.g. Tamil file names).
  const name = path.basename(Buffer.from(req.file.originalname, 'latin1').toString('utf8')).slice(0, 200);
  res.status(201).json(sync.preview(req.file.buffer, name, req.admin));
});

router.post(`${BASE}/:id/confirm`, (req, res) => res.json({ sync: sync.confirm(Number(req.params.id)) }));
router.post(`${BASE}/:id/cancel`, (req, res) => res.json({ sync: sync.cancel(Number(req.params.id)) }));
router.get(`${BASE}/:id/errors`, (req, res) => sendXlsx(res, sync.errorReport(Number(req.params.id)), `inventory-errors-${Number(req.params.id)}.xlsx`));

module.exports = router;
