// Delivery maps (OpenStreetMap via Leaflet in a web view, like BranchMap).
// LiveMap: the delivery partner gliding towards the customer's door. PinMap: the customer marks their door.
import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

const page = (style, body, script) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<style>html,body,#m{height:100%;margin:0;font-family:system-ui,Roboto,sans-serif;background:#e8eee9}
.none{display:flex;align-items:center;justify-content:center;height:100%;padding:24px;text-align:center;color:#46564b;font-size:15px}
.leaflet-control-attribution{font-size:10px;margin-bottom:20px!important}${style}</style></head><body><div id="m"></div>${body}<script>
if(!window.L){document.getElementById('m').innerHTML='<div class="none">The map could not load. Check your internet connection.</div>';}
else{
var say=function(m){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m));};
var map=L.map('m',{zoomControl:false}).setView([13.0827,80.2707],11);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
${script}
}</script></body></html>`;

const LIVE = page(
  `.pin{width:44px;height:44px;border-radius:50%;background:#fff;border:3px solid #2e7d32;box-shadow:0 3px 8px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;font-size:22px;box-sizing:border-box;position:relative}
.pin.home{border-color:#f57c00}.pin.shop{width:32px;height:32px;font-size:16px;border-width:2px;border-color:#9ca3af}
.live:before{content:"";position:absolute;inset:-3px;border-radius:50%;border:3px solid #2e7d32;animation:p 2s ease-out infinite}
.old{border-color:#9ca3af;filter:grayscale(1)}
@keyframes p{from{transform:scale(1);opacity:.7}to{transform:scale(1.8);opacity:0}}
#c{position:absolute;right:12px;top:12px;z-index:1000;width:44px;height:44px;border-radius:50%;border:0;background:#fff;box-shadow:0 2px 8px rgba(0,0,0,.3);font-size:20px;display:none}
@media (prefers-reduced-motion:reduce){.live:before{animation:none}}`,
  '<button id="c" aria-label="Show the whole route">🎯</button>',
  `var icon=function(e,c,s){return L.divIcon({className:'',html:'<div class="pin '+c+'">'+e+'</div>',iconSize:[s,s],iconAnchor:[s/2,s/2]});};
var rider,home,shop,line,state={},moved=false,anim=0,lastAt=0,btn=document.getElementById('c');
var still=window.matchMedia&&matchMedia('(prefers-reduced-motion:reduce)').matches;
var place=function(mk,p,ic,z){if(!p){if(mk)map.removeLayer(mk);return null;}if(!mk)return L.marker([p.lat,p.lng],{icon:ic,zIndexOffset:z,keyboard:false}).addTo(map);mk.setLatLng([p.lat,p.lng]);return mk;};
var fit=function(force){
  var pts=[state.partner,state.destination].filter(Boolean);
  if(!pts.length&&state.branch)pts=[state.branch];
  if(!pts.length)return;
  if(pts.length===1)return map.setView([pts[0].lat,pts[0].lng],force?15:Math.max(map.getZoom(),14),{animate:!force&&!still});
  var b=L.latLngBounds(pts.map(function(p){return[p.lat,p.lng];}));
  var zoom=Math.min(17,map.getBoundsZoom(b,false,L.point(120,120)));
  if(force||zoom>map.getZoom()||!map.getBounds().pad(-0.1).contains(b))map.fitBounds(b,{padding:[60,60],maxZoom:17,animate:!force&&!still});
};
var draw=function(){
  if(rider&&home){var pts=[rider.getLatLng(),home.getLatLng()];if(!line)line=L.polyline(pts,{color:'#2e7d32',weight:3,opacity:.45,dashArray:'6 8'}).addTo(map);else line.setLatLngs(pts);}
  else if(line){map.removeLayer(line);line=null;}
};
var glide=function(p){
  var a=rider.getLatLng(),b=L.latLng(p.lat,p.lng),now=Date.now(),gap=now-lastAt;lastAt=now;
  cancelAnimationFrame(anim);
  if(still||a.distanceTo(b)>1500||a.distanceTo(b)<1){rider.setLatLng(b);draw();return;}
  var time=Math.max(800,Math.min(9000,gap)),t0=performance.now();
  var step=function(t){var k=Math.min(1,(t-t0)/time);rider.setLatLng([a.lat+(b.lat-a.lat)*k,a.lng+(b.lng-a.lng)*k]);draw();if(k<1)anim=requestAnimationFrame(step);};
  anim=requestAnimationFrame(step);
};
window.update=function(s){
  var first=!state.partner&&s.partner||!state.destination&&s.destination||!state.seen;
  state=s;s.seen=true;
  home=place(home,s.destination,icon('🏠','home',44),10);
  shop=place(shop,s.branch,icon('🏬','shop',32),0);
  if(s.partner){
    var ic=icon('🛵',s.live?'live':'old',44);
    if(!rider){rider=place(null,s.partner,ic,20);lastAt=Date.now();rider.live=s.live;}
    else{if(rider.live!==s.live){rider.setIcon(ic);rider.live=s.live;}glide(s.partner);}
  }else if(rider){cancelAnimationFrame(anim);map.removeLayer(rider);rider=null;}
  draw();
  if(first||!moved)fit(!!first);
};
map.on('dragstart',function(){moved=true;btn.style.display='block';});
btn.onclick=function(){moved=false;btn.style.display='none';fit(true);};
say({ready:1});`
);

/** Send data into the page now, and again when the page (re)loads. */
function useBridge(value, fn) {
  const ref = useRef(null);
  const ready = useRef(false);
  const latest = useRef(value);
  latest.current = value;
  const push = () => ref.current?.injectJavaScript(`window.${fn}&&window.${fn}(${JSON.stringify(latest.current)});true;`);
  const key = JSON.stringify(value);
  useEffect(() => { if (ready.current) push(); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ref, onReady: () => { ready.current = true; push(); } };
}

const read = (e) => { try { return JSON.parse(e.nativeEvent.data); } catch { return {}; } };
const point = (p) => (p && p.lat !== null && p.lat !== undefined ? { lat: p.lat, lng: p.lng } : null);
const common = { originWhitelist: ['*'], javaScriptEnabled: true, domStorageEnabled: true, setSupportMultipleWindows: false, style: { flex: 1 } };

export default function LiveMap({ partner, destination, branch, live, style }) {
  const { ref, onReady } = useBridge({ partner: point(partner), destination: point(destination), branch: point(branch), live: !!live }, 'update');
  const source = useMemo(() => ({ html: LIVE, baseUrl: 'https://mpmart.app/' }), []);
  return (
    <View style={[styles.wrap, style]} accessible accessibilityLabel="Map with the delivery partner and your address">
      <WebView ref={ref} source={source} onMessage={(e) => { if (read(e).ready) onReady(); }} {...common} />
    </View>
  );
}

const PIN = page(
  `#p{position:absolute;left:50%;top:50%;z-index:1000;font-size:44px;line-height:44px;transform:translate(-50%,-92%);pointer-events:none;filter:drop-shadow(0 3px 3px rgba(0,0,0,.35));transition:transform .15s}
#p.up{transform:translate(-50%,-112%)}#d{position:absolute;left:50%;top:50%;z-index:999;width:8px;height:8px;margin:-4px;border-radius:50%;background:rgba(0,0,0,.4);pointer-events:none}`,
  '<div id="d"></div><div id="p">📍</div>',
  `var pin=document.getElementById('p');L.control.zoom({position:'topright'}).addTo(map);
map.on('movestart',function(){pin.className='up';});
map.on('moveend',function(){pin.className='';var c=map.getCenter();say({lat:c.lat,lng:c.lng,zoom:map.getZoom()});});
window.go=function(s){if(s)map.setView([s.lat,s.lng],s.zoom||17,{animate:false});};
say({ready:1});`
);

/** Drag the map under the pin. onChange gets the point under it and the zoom; change `target` ({ lat, lng, zoom }) to move there. */
export function PinMap({ target, onChange, style }) {
  const { ref, onReady } = useBridge(target, 'go');
  const source = useMemo(() => ({ html: PIN, baseUrl: 'https://mpmart.app/' }), []);
  return (
    <View style={[styles.wrap, style]}>
      <WebView ref={ref} source={source} {...common}
        onMessage={(e) => {
          const m = read(e);
          if (m.ready) onReady();
          else if (typeof m.lat === 'number') onChange({ lat: m.lat, lng: m.lng, zoom: m.zoom });
        }} />
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { flex: 1, overflow: 'hidden', backgroundColor: '#e8eee9' } });
