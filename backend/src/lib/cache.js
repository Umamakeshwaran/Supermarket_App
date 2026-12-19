// Tiny in-memory cache for data that rarely changes (settings, categories, offers, store info).
// Entries are dropped by tag whenever the admin changes the underlying data, plus a TTL as a safety net.
// This is per-process: run one API process (the default), or swap this for Redis if you scale out.
const store = new Map(); // key -> { value, tags, expires }

const DEFAULT_TTL_MS = 10 * 60 * 1000;

function cached(key, tags, compute, ttlMs = DEFAULT_TTL_MS) {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = compute();
  store.set(key, { value, tags, expires: Date.now() + ttlMs });
  return value;
}

/** Drop every entry carrying any of the given tags. */
function invalidate(...tags) {
  for (const [key, entry] of store) if (entry.tags.some((t) => tags.includes(t))) store.delete(key);
}

/** Express middleware: after a successful write (POST/PUT/PATCH/DELETE), drop the given tags. */
function invalidateOnWrite(...tags) {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.on('finish', () => { if (res.statusCode < 400) invalidate(...tags); });
    }
    next();
  };
}

module.exports = { cached, invalidate, invalidateOnWrite };
