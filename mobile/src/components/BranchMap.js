// Map of the branches (OpenStreetMap via Leaflet inside a web view: no API key needed).
// Tapping a branch's "Choose" button calls onPick(branchId).
import { useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function html(branches, selectedId, coords) {
  const points = branches
    .filter((b) => b.lat !== null && b.lat !== undefined && b.lng !== null && b.lng !== undefined)
    .map((b) => ({
      id: b.id,
      lat: b.lat,
      lng: b.lng,
      selected: b.id === selectedId,
      closed: !b.orderable,
      popup:
        `<b>${esc(b.name)}</b><br>${esc([b.address, b.area, b.city].filter(Boolean).join(', '))} – ${esc(b.pincode)}` +
        (b.distanceKm !== null && b.distanceKm !== undefined ? `<br>📍 ${b.distanceKm} km away` : '') +
        (b.orderable
          ? `<br>${b.isOpen ? `Open till ${esc(b.closeTime)}` : `Opens ${esc(b.openTime)}`}`
          : `<br><span style="color:#b45309">Temporarily closed${b.statusNote ? ': ' + esc(b.statusNote) : ''}</span>`) +
        (b.id === selectedId
          ? '<br><i>Your branch</i>'
          : b.orderable ? `<br><button onclick="pick(${b.id})">Shop from here</button>` : ''),
    }));
  const me = coords ? { lat: coords.lat, lng: coords.lng } : null;
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<style>html,body,#m{height:100%;margin:0} button{margin-top:6px;background:#2e7d32;color:#fff;border:0;border-radius:8px;padding:8px 12px;font-weight:700;font-size:14px}
.dot{width:16px;height:16px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 2px #2563eb}</style></head>
<body><div id="m"></div><script>
var points=${JSON.stringify(points)}, me=${JSON.stringify(me)};
function pick(id){window.ReactNativeWebView.postMessage(String(id));}
var map=L.map('m',{zoomControl:true});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
var bounds=[];
points.forEach(function(p){
  var color=p.selected?'#2e7d32':(p.closed?'#9ca3af':'#f59e0b');
  var icon=L.divIcon({className:'',html:'<div style="font-size:30px;line-height:30px;filter:drop-shadow(0 2px 2px rgba(0,0,0,.3))"><span style="background:'+color+';border-radius:50%;padding:2px 4px">🏬</span></div>',iconSize:[34,34],iconAnchor:[17,30],popupAnchor:[0,-26]});
  var mk=L.marker([p.lat,p.lng],{icon:icon}).addTo(map).bindPopup(p.popup);
  if(p.selected) mk.openPopup();
  bounds.push([p.lat,p.lng]);
});
if(me){L.marker([me.lat,me.lng],{icon:L.divIcon({className:'',html:'<div class="dot"></div>',iconSize:[22,22],iconAnchor:[11,11]})}).addTo(map).bindPopup('You are here');bounds.push([me.lat,me.lng]);}
if(bounds.length>1) map.fitBounds(bounds,{padding:[40,40]}); else if(bounds.length) map.setView(bounds[0],14); else map.setView([13.0827,80.2707],11);
</script></body></html>`;
}

export default function BranchMap({ branches, selectedId, coords, onPick, style }) {
  const ref = useRef(null);
  const source = useMemo(() => ({ html: html(branches, selectedId, coords), baseUrl: 'https://mpmart.app/' }), [branches, selectedId, coords]);
  return (
    <View style={[styles.wrap, style]}>
      <WebView
        ref={ref}
        originWhitelist={['*']}
        source={source}
        onMessage={(e) => {
          const id = Number(e.nativeEvent.data);
          if (id) onPick(id);
        }}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        style={{ flex: 1 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, borderRadius: 16, overflow: 'hidden', backgroundColor: '#e5e7eb' },
});
