import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { api, inr, STATUS } from '../api';
import { useApi, Loader, ErrorBox, PageHead, StatusBadge, PayBadge, Empty } from '../components/ui';
import PartnerSelect from '../components/PartnerSelect';
import { useApp } from '../App';

const LIVE_SECONDS = 120; // same as the server
const secondsAgo = (s) => (s < 15 ? 'just now' : s < 60 ? `${Math.floor(s / 5) * 5} sec ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`);
const icon = (emoji, cls, label = '') => {
  const el = document.createElement('div');
  el.className = `map-pin ${cls}`;
  el.textContent = emoji;
  if (label) {
    const tag = document.createElement('span');
    tag.textContent = label;
    el.append(tag);
  }
  return L.divIcon({ className: '', html: el, iconSize: [40, 40], iconAnchor: [20, 20] });
};
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Partners glide to their new position; doors are orange, branches grey. `focus` is the order picked in the list. */
function LiveMap({ deliveries, branches, focus, onPick }) {
  const box = useRef(null);
  const map = useRef(null);
  const marks = useRef(new Map());
  const pick = useRef(onPick);
  pick.current = onPick;
  const fitted = useRef('');

  useEffect(() => {
    const m = L.map(box.current, { scrollWheelZoom: true }).setView([12.87, 80.05], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
    map.current = m;
    const watch = new ResizeObserver(() => m.invalidateSize());
    watch.observe(box.current);
    const all = marks.current;
    return () => { watch.disconnect(); all.forEach((x) => cancelAnimationFrame(x.frame)); all.clear(); m.remove(); };
  }, []);

  useEffect(() => {
    const m = map.current;
    const seen = new Set();
    const put = (key, p, look, make, glide) => {
      seen.add(key);
      let x = marks.current.get(key);
      if (!x) {
        x = { mk: L.marker([p.lat, p.lng], make()).addTo(m), look, at: Date.now() };
        marks.current.set(key, x);
        return x;
      }
      if (x.look !== look) { x.mk.setIcon(make().icon); x.look = look; }
      const from = x.mk.getLatLng();
      const to = L.latLng(p.lat, p.lng);
      if (from.distanceTo(to) < 1 || (x.to && x.to.equals(to))) return x;
      x.to = to;
      cancelAnimationFrame(x.frame);
      const gap = Date.now() - x.at;
      x.at = Date.now();
      if (!glide || still() || from.distanceTo(to) > 1500) { x.mk.setLatLng(to); return x; }
      const time = Math.max(800, Math.min(9000, gap));
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / time);
        x.mk.setLatLng([from.lat + (to.lat - from.lat) * k, from.lng + (to.lng - from.lng) * k]);
        if (k < 1) x.frame = requestAnimationFrame(step);
      };
      x.frame = requestAnimationFrame(step);
      return x;
    };
    const points = [];
    for (const b of branches) {
      if (b.lat === null || b.lat === undefined) continue;
      put(`b${b.id}`, b, b.name, () => ({ icon: icon('🏬', 'shop'), title: b.name }));
    }
    const riders = new Map(); // one marker per partner, however many orders they carry
    for (const d of deliveries) {
      if (d.destination) {
        const on = d.orderId === focus;
        put(`d${d.orderId}`, d.destination, String(on), () => ({ icon: icon('🏠', on ? 'home on' : 'home'), title: `${d.orderNo} · ${d.contactName}`, zIndexOffset: 100 })).mk.off('click').on('click', () => pick.current(d.orderId));
        points.push(d.destination);
      }
      if (d.location && !riders.has(d.partnerId)) riders.set(d.partnerId, d);
    }
    for (const d of riders.values()) {
      const on = deliveries.some((x) => x.orderId === focus && x.partnerId === d.partnerId);
      put(`p${d.partnerId}`, d.location, `${d.fresh}${on}${d.partner?.name}`, () => ({ icon: icon('🛵', `rider ${d.fresh ? '' : 'old'} ${on ? 'on' : ''}`, d.partner?.name), title: d.partner?.name, zIndexOffset: 500 }), true)
        .mk.off('click').on('click', () => pick.current(d.orderId));
      points.push(d.location);
    }
    for (const [k, x] of marks.current) if (!seen.has(k)) { cancelAnimationFrame(x.frame); x.mk.remove(); marks.current.delete(k); }

    // Show everything when a delivery starts or ends, or one is picked; otherwise leave the map where the admin moved it.
    const f = deliveries.find((d) => d.orderId === focus);
    const want = f ? [f.destination, f.location].filter(Boolean) : points;
    const key = `${focus || ''}|${deliveries.map((d) => `${d.orderId}${d.destination ? 'd' : ''}${d.location ? 'p' : ''}`).join()}|${branches.length}`;
    if (key !== fitted.current) {
      fitted.current = key;
      const pts = want.length ? want : branches.filter((b) => b.lat !== null && b.lat !== undefined);
      if (pts.length) m.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng])), { padding: [50, 50], maxZoom: 16, animate: !still() });
    }
  }, [deliveries, branches, focus]);

  return <div ref={box} className="live-map" role="region" aria-label="Map of active deliveries" />;
}

export default function LiveDeliveries() {
  const { data, error, loading, reload, setData } = useApi('/admin/delivery/live');
  const partners = useApi('/admin/delivery/partners');
  const { onLive, onTrack, branch, branches, branchName, toast } = useApp();
  const navigate = useNavigate();
  const [focus, setFocus] = useState(null);
  const [busy, setBusy] = useState(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => onLive(() => { reload(); partners.reload(); }), [onLive, reload, partners.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onTrack((t) => setData((d) => d && ({
    ...d,
    deliveries: d.deliveries.map((x) => (x.orderId === t.orderId ? { ...x, ...t } : x)),
  }))), [onTrack, setData]);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 5000);
    const poll = setInterval(reload, 60000); // safety net
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [reload]);

  // When each row's figures arrived, so its age keeps counting without trusting this computer's clock.
  const got = useRef(new Map());
  const list = (data?.deliveries || []).map((d) => {
    const key = `${d.lastUpdateAt}|${d.ageSeconds}`;
    if (got.current.get(d.orderId)?.key !== key) got.current.set(d.orderId, { at: Date.now(), key });
    const age = d.ageSeconds === null ? null : d.ageSeconds + Math.max(0, Math.round((now - got.current.get(d.orderId).at) / 1000));
    return { ...d, age, fresh: age !== null && age <= LIVE_SECONDS };
  });
  const shown = branch ? branches.filter((b) => String(b.id) === String(branch)) : branches.filter((b) => b.status !== 'INACTIVE');

  const setStatus = async (d, status) => {
    if (status === 'CANCELLED' && !window.confirm(`Cancel ${d.orderNo}? Stock will be returned to inventory.`)) return;
    setBusy(d.orderId);
    try {
      await api(`/admin/orders/${d.orderId}/status`, { method: 'PATCH', body: { status } });
      toast(`${d.orderNo} → ${STATUS[status].label}`, 'success');
      if (focus === d.orderId) setFocus(null);
      reload();
    } catch (e) {
      toast(e.message, 'danger');
    } finally {
      setBusy(null);
    }
  };

  const arrival = (d) => {
    if (d.fresh && d.etaMinutes) return <><strong>{d.nearby ? 'Almost there' : `About ${d.etaMinutes} min`}</strong><small className="muted">{d.distanceKm} km left · updated {secondsAgo(d.age)}</small></>;
    if (d.fresh) return <><strong>On the way</strong><small className="muted">No arrival time: the customer has not marked their door · updated {secondsAgo(d.age)}</small></>;
    if (d.age !== null) return <><strong className="late">Location not available</strong><small className="muted">Last updated {secondsAgo(d.age)}</small></>;
    return <><strong className="late">{d.partner ? 'No location yet' : 'No delivery partner'}</strong><small className="muted">{d.partner ? `${d.partner.name}'s phone has not shared it` : 'Assign one to follow this delivery'}</small></>;
  };

  return (
    <>
      <PageHead title="Live Deliveries" subtitle={`${branch ? branchName(branch) : 'All branches'} · orders out for delivery, updated as partners move`} />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? <Loader /> : (
        <div className="live">
          <div className="card live-map-card"><LiveMap deliveries={list} branches={shown} focus={focus} onPick={setFocus} /></div>
          <div className="live-list">
            {!list.length && <Empty icon="🛵" title="Nothing is out for delivery">Orders appear here when they are marked Out for Delivery.</Empty>}
            {list.map((d) => (
              <div key={d.orderId} className={`card live-card ${focus === d.orderId ? 'on' : ''}`}>
                <div className="row between">
                  <button className="mono link" onClick={() => navigate(`/orders?open=${d.orderId}`)}>{d.orderNo}</button>
                  <StatusBadge status={d.status} />
                </div>
                {d.branch && <span className="branch-tag">🏬 {d.branch.name}</span>}
                <div className="live-eta">{arrival(d)}</div>
                <div className="small"><strong>{d.contactName}</strong> · <a href={`tel:${d.contactMobile}`}>{d.contactMobile}</a><br />
                  <span className="muted">{[d.address.line1, d.address.line2, d.address.landmark, d.address.city, d.address.pincode].filter(Boolean).join(', ')}</span></div>
                <PartnerSelect order={{ id: d.orderId, orderNo: d.orderNo, branchId: d.branch?.id, partnerId: d.partnerId, partnerName: d.partner?.name }}
                  partners={partners.data?.partners} onDone={() => { reload(); partners.reload(); }} />
                <div className="row between small"><span>{inr(d.total)}</span><PayBadge order={d} /></div>
                <div className="row wrap">
                  {(d.location || d.destination) && <button className="btn ghost sm" aria-pressed={focus === d.orderId} onClick={() => setFocus(focus === d.orderId ? null : d.orderId)}>{focus === d.orderId ? 'Show all' : 'Show on map'}</button>}
                  <button className="btn primary sm" disabled={busy === d.orderId} onClick={() => setStatus(d, 'DELIVERED')}>Mark Delivered</button>
                  <button className="btn danger ghost sm" disabled={busy === d.orderId} onClick={() => setStatus(d, 'CANCELLED')}>Cancel</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
