// Images uploaded through the admin are stored as relative paths ("/uploads/abc.jpg").
// - Responses: relative paths become absolute URLs using the host the client actually connected to
//   (http://192.168.0.11:4000 from a phone on Wi-Fi, https://api.example.in in production behind a proxy),
//   so every device gets a link it can reach. Done with a JSON.stringify replacer: no copy of the response.
// - Requests: absolute links that point at this server's own /uploads/ folder are stored back as relative paths.
const config = require('../config');

const IMAGE_KEYS = new Set(['imageUrl', 'image_url']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** "http://host:port/uploads/x.jpg" -> "/uploads/x.jpg" when the host is this server; otherwise unchanged. */
function toRelative(url, reqHost) {
  const m = /^https?:\/\/([^/]+)(\/uploads\/[^?#]+)/i.exec(url || '');
  if (!m) return url;
  const host = m[1].toLowerCase();
  const hostname = host.replace(/:\d+$/, '');
  const publicHost = config.publicUrl.replace(/^https?:\/\//i, '').toLowerCase();
  const ours = host === String(reqHost || '').toLowerCase() || host === publicHost || LOCAL_HOSTS.has(hostname);
  return ours ? m[2] : url;
}

function walk(value, fn) {
  if (Array.isArray(value)) return value.map((v) => walk(v, fn));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = IMAGE_KEYS.has(k) && typeof v === 'string' ? fn(v) : walk(v, fn);
    return out;
  }
  return value;
}

// A real PUBLIC_URL (not localhost) wins: behind some proxies the server only sees an internal Host
// such as 127.0.0.1:4000. Otherwise (local development) use the address the device connected to,
// so a phone on Wi-Fi gets http://192.168.x.x:4000.
const PUBLIC_IS_LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(config.publicUrl);
function imageBase(req) {
  if (!PUBLIC_IS_LOCAL) return config.publicUrl;
  return `${req.protocol}://${req.get('x-forwarded-host') || req.get('host')}`;
}

function absoluteImageUrls(req, res, next) {
  const host = req.get('host');
  if (req.body && typeof req.body === 'object') req.body = walk(req.body, (v) => toRelative(v, host));
  const base = imageBase(req);
  const replacer = (key, value) =>
    IMAGE_KEYS.has(key) && typeof value === 'string' && value.startsWith('/uploads/') ? base + value : value;
  res.json = (body) => {
    if (!res.get('Content-Type')) res.type('json');
    return res.send(JSON.stringify(body, replacer));
  };
  next();
}

module.exports = absoluteImageUrls;
module.exports.toRelative = toRelative;
