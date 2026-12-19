// Generates placeholder brand assets (icon, adaptive icon, splash, notification icon) with no dependencies.
// Replace the PNGs in ./assets with your designer's artwork before store submission.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Shape test for a shopping cart in a unit square (0..1). Returns true if (u,v) is "ink".
function cart(u, v) {
  const t = 0.045; // stroke
  // handle: horizontal bar then diagonal down to basket
  if (v > 0.22 && v < 0.22 + t && u > 0.14 && u < 0.27) return true;
  const dx = u - 0.25, dy = v - 0.24; // diagonal from (0.25,0.24) to (0.34,0.62)
  const len = Math.hypot(0.09, 0.38); const proj = (dx * 0.09 + dy * 0.38) / len;
  if (proj > 0 && proj < len && Math.abs(dx * 0.38 - dy * 0.09) / len < t / 2 + 0.005) return true;
  // basket: trapezoid between y 0.32..0.58, left edge slopes
  if (v > 0.32 && v < 0.58) {
    const left = 0.29 + (v - 0.32) * 0.18, right = 0.84 - (v - 0.32) * 0.25;
    if (u > left && u < right) return true;
  }
  // base bar
  if (v > 0.62 && v < 0.62 + t && u > 0.33 && u < 0.76) return true;
  // wheels
  for (const cx of [0.40, 0.70]) if (Math.hypot(u - cx, v - 0.76) < 0.06) return true;
  return false;
}

function draw(w, h, { bg, ink, scale = 1, transparent = false, roundness = 0 }) {
  const px = Buffer.alloc(w * h * 4);
  const s = Math.min(w, h) * scale, ox = (w - s) / 2, oy = (h - s) / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let r = 0, g = 0, b = 0, a = 0;
    if (!transparent) {
      const k = y / h; // vertical gradient
      r = bg[0][0] + (bg[1][0] - bg[0][0]) * k; g = bg[0][1] + (bg[1][1] - bg[0][1]) * k; b = bg[0][2] + (bg[1][2] - bg[0][2]) * k; a = 255;
    }
    // 2x2 supersampling for smoother edges
    let hits = 0;
    for (const sy of [0.25, 0.75]) for (const sx of [0.25, 0.75]) if (cart((x + sx - ox) / s, (y + sy - oy) / s)) hits++;
    if (hits) {
      const f = hits / 4;
      r = r * (1 - f) + ink[0] * f; g = g * (1 - f) + ink[1] * f; b = b * (1 - f) + ink[2] * f; a = Math.max(a, 255 * f);
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = a;
  }
  return png(w, h, px);
}

const out = path.join(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });
const G = [[34, 197, 94], [11, 128, 72]];
const W = [255, 255, 255];
fs.writeFileSync(path.join(out, 'icon.png'), draw(1024, 1024, { bg: G, ink: W, scale: 0.86 }));
fs.writeFileSync(path.join(out, 'adaptive-icon.png'), draw(1024, 1024, { bg: G, ink: W, transparent: true, scale: 0.6 }));
fs.writeFileSync(path.join(out, 'splash-icon.png'), draw(1024, 1024, { bg: G, ink: W, transparent: true, scale: 0.9 }));
fs.writeFileSync(path.join(out, 'notification-icon.png'), draw(96, 96, { bg: G, ink: W, transparent: true, scale: 0.95 }));
fs.writeFileSync(path.join(out, 'favicon.png'), draw(48, 48, { bg: G, ink: W, scale: 0.9 }));
console.log('Assets written to', out);
