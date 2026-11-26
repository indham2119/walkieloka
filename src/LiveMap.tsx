import { type ComponentType, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import type { Member } from './types';

// Tipe WebView belum cocok dengan @types/react terbaru, jadi dibungkus agar typecheck lolos.
type WebViewRef = { injectJavaScript: (js: string) => void };
const WebViewView = WebView as unknown as ComponentType<Record<string, unknown> & { ref?: unknown }>;

/**
 * Peta berbasis Leaflet + OpenStreetMap di dalam WebView.
 * Tidak butuh API key Google Maps, jadi APK langsung jalan di Android maupun iOS.
 */
export type LiveMapHandle = { focus: (lat: number, lng: number, zoom?: number) => void };

type Props = {
  members: Member[];
  meId: string;
  myLocation: { lat: number; lng: number } | null;
};

const HTML = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  html,body,#map{margin:0;padding:0;height:100%;width:100%;background:#e5e7eb}
  .pin{display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);position:absolute}
  .pin .lbl{background:#fff;border-radius:10px;padding:2px 8px;font:600 12px -apple-system,Roboto,sans-serif;
    box-shadow:0 1px 4px rgba(0,0,0,.3);white-space:nowrap;margin-bottom:3px}
  .pin .dot{width:18px;height:18px;border-radius:50%;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}
  .me .dot{width:16px;height:16px;background:#2563EB}
</style></head><body><div id="map"></div><script>
  var map = L.map('map',{zoomControl:false,attributionControl:true}).setView([-6.2,106.816],11);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
  var markers = {};
  var centered = false;
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function icon(m, isMe){
    var html = '<div class="pin'+(isMe?' me':'')+'"><div class="lbl">'+esc(isMe?'Saya':m.name)+'</div><div class="dot" style="background:'+(isMe?'#2563EB':m.color)+'"></div></div>';
    return L.divIcon({html:html,className:'',iconSize:[0,0]});
  }
  window.update = function(data){
    var seen = {};
    data.members.forEach(function(m){
      if(m.lat==null||m.lng==null) return;
      var isMe = m.id===data.meId;
      seen[m.id]=true;
      if(markers[m.id]){ markers[m.id].setLatLng([m.lat,m.lng]); markers[m.id].setIcon(icon(m,isMe)); }
      else { markers[m.id]=L.marker([m.lat,m.lng],{icon:icon(m,isMe)}).addTo(map); }
    });
    if(data.me){
      seen['__me']=true;
      var meM={id:'__me',name:'Saya'};
      if(markers['__me']) markers['__me'].setLatLng([data.me.lat,data.me.lng]);
      else markers['__me']=L.marker([data.me.lat,data.me.lng],{icon:icon(meM,true),zIndexOffset:1000}).addTo(map);
      if(!centered){ centered=true; map.setView([data.me.lat,data.me.lng],15); }
    }
    Object.keys(markers).forEach(function(id){ if(!seen[id]){ map.removeLayer(markers[id]); delete markers[id]; } });
  };
  window.focusOn = function(lat,lng,z){ map.setView([lat,lng], z||16); };
  window.ReactNativeWebView && window.ReactNativeWebView.postMessage('ready');
</script></body></html>`;

export const LiveMap = forwardRef<LiveMapHandle, Props>(function LiveMap({ members, meId, myLocation }, ref) {
  const web = useRef<WebViewRef>(null);
  const [ready, setReady] = useState(false);

  useImperativeHandle(ref, () => ({
    focus: (lat, lng, zoom) => web.current?.injectJavaScript(`window.focusOn(${lat},${lng},${zoom ?? 16});true;`),
  }));

  useEffect(() => {
    if (!ready) return;
    // Lokasi saya digambar terpisah (biru), jadi keluarkan diri sendiri dari daftar anggota.
    const data = { meId, me: myLocation, members: members.filter((m) => m.id !== meId) };
    web.current?.injectJavaScript(`window.update(${JSON.stringify(data)});true;`);
  }, [ready, members, meId, myLocation]);

  return (
    <WebViewView
      ref={web}
      style={StyleSheet.absoluteFill}
      originWhitelist={['*']}
      source={{ html: HTML, baseUrl: 'https://walkieloka.local/' }}
      onMessage={(e: { nativeEvent: { data: string } }) => e.nativeEvent.data === 'ready' && setReady(true)}
      javaScriptEnabled
      scrollEnabled={false}
    />
  );
});
