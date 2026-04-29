/* CrimTrack — map.js (Leaflet + CartoDB Dark + heat + playback) */
(function () {
  const DARK="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
  const LIGHT="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
  const body=document.body;
  const center=[parseFloat(body.dataset.centerLat),parseFloat(body.dataset.centerLng)];
  const sw=[parseFloat(body.dataset.boundSwLat),parseFloat(body.dataset.boundSwLng)];
  const ne=[parseFloat(body.dataset.boundNeLat),parseFloat(body.dataset.boundNeLng)];
  const stationColor=body.dataset.stationColor||"#3b82f6";

  const map=L.map("map",{zoomControl:true,attributionControl:true}).setView(center,12);
  let tile=L.tileLayer(DARK,{maxZoom:19,attribution:"© OpenStreetMap © CartoDB"}).addTo(map);
  map.fitBounds([sw,ne]);
  setTimeout(()=>map.invalidateSize(),200);
  window.addEventListener("resize",()=>map.invalidateSize());

  const layers={
    trail:L.layerGroup().addTo(map),
    heatmap:L.layerGroup(),
    prediction:L.layerGroup().addTo(map),
    tips:L.layerGroup().addTo(map),
    zones:L.layerGroup().addTo(map),
    markers:L.layerGroup().addTo(map),
  };
  let active=null, playInterval=null, playMarker=null, playIdx=0, playSpd=1, stationsData=null;

  function divIcon(cls,html){return L.divIcon({className:"",html:`<div class="divmarker ${cls}">${html||""}</div>`,iconSize:[28,28],iconAnchor:[14,14]});}
  function predTag(text){return L.divIcon({className:"",html:`<div class="divmarker green live">★</div><div class="predtag">${text}</div>`,iconSize:[28,28],iconAnchor:[14,14]});}
  
  function clearAll(){
    Object.values(layers).forEach(g => {
        if (g && typeof g.clearLayers === 'function') {
            g.clearLayers();
        }
    });
  }

  function renderGlobalHeatmap(data) {
    layers.heatmap.clearLayers();
    if(data && data.length && L.heatLayer) {
        L.heatLayer(data, {radius: 25, blur: 15, maxZoom: 10}).addTo(layers.heatmap);
    }
  }

  function renderNearbyTips(tips) {
    layers.tips.clearLayers();
    if(!tips) return;
    tips.forEach(t => {
      L.circleMarker([t.lat, t.lng], {
        radius: 6,
        color: '#38bdf8',
        fillColor: '#38bdf8',
        fillOpacity: 0.7
      }).addTo(layers.tips)
        .bindPopup(`<b>Public Tip</b><br/>${t.activity || 'Sighting'}<br/><small>${t.description || ''}</small>`);
    });
  }

  function renderZones(activeZoneId) {
    layers.zones.clearLayers();
    const draw = (data) => {
      Object.values(data).forEach(s => {
        if(s.id === 'cid') return;
        const isActive = s.id === activeZoneId;
        const rect = L.rectangle(s.bounds, {
          color: s.color,
          weight: isActive ? 4 : 1.5,
          fillColor: s.color,
          fillOpacity: isActive ? 0.2 : 0.05,
          dashArray: isActive ? null : "6, 8",
          className: isActive ? "zone-active" : ""
        }).addTo(layers.zones);
        rect.bindTooltip(s.name, {permanent: false, direction: "center", className: "zone-label"});
      });
    };

    if(stationsData) {
      draw(stationsData);
    } else {
      fetch('/api/stations').then(r=>r.json()).then(data => {
        stationsData = data;
        draw(data);
      });
    }
  }

  function renderSuspect(s){
    if(!s) return;
    active=s; 
    clearAll(); 
    
    renderZones(s.zone_id);
    
    if(s.zone_polygon) L.polygon(s.zone_polygon,{color:stationColor,weight:1.5,fillColor:stationColor,fillOpacity:0.05,dashArray:"4,4"}).addTo(layers.zones);
    const coords=(s.movements||[]).map(m=>m.coords);
    if(coords.length>1) L.polyline(coords,{color:"#ef4444",weight:3,opacity:0.85}).addTo(layers.trail);
    coords.forEach((c,i)=>{
      const isLast=i===coords.length-1;
      const m=L.marker(c,{icon:divIcon(isLast?"green live":"purple",isLast?"▲":"")}).addTo(layers.markers);
      m.bindPopup(`<b>${s.movements[i].place}</b><br/>${s.movements[i].time}`);
    });
    const heat=(s.hotspots||[]).map(h=>[h.coords[0],h.coords[1],h.intensity]);
    if(heat.length&&L.heatLayer){
      L.heatLayer(heat,{radius:35,blur:25,maxZoom:14,gradient:{0.2:"#3b82f6",0.5:"#f59e0b",0.8:"#ef4444",1:"#fff"}}).addTo(layers.heatmap);
    }
    if(s.predicted_location?.coords){
      const p=s.predicted_location;
      L.marker(p.coords,{icon:predTag(`★ ${p.place} ${p.confidence}%`)}).addTo(layers.prediction);
      if(coords.length) L.polyline([coords[coords.length-1],p.coords],{color:"#10b981",weight:2,dashArray:"6,8",opacity:0.85}).addTo(layers.prediction);
    }
    const b=L.latLngBounds(coords.concat([s.predicted_location?.coords]).filter(Boolean));
    if(b.isValid()) map.fitBounds(b.pad(0.25));
  }
  function flyTo(latlng,zoom=15){map.flyTo(latlng,zoom,{duration:1.2});}
  function setLayerVisible(name,visible){if(visible){if(!map.hasLayer(layers[name])) map.addLayer(layers[name]);}else{if(map.hasLayer(layers[name])) map.removeLayer(layers[name]);}}
  function addTipMarker(latlng,text){const m=L.marker(latlng,{icon:divIcon("blue live","i")}).addTo(layers.tips); m.bindPopup(`<b>Public Tip</b><br/>${text||""}`).openPopup(); return m;}
  function setTheme(mode){map.removeLayer(tile); tile=L.tileLayer(mode==="light"?LIGHT:DARK,{maxZoom:19}).addTo(map);}

  function play(){
    if(!active || !active.movements) return;
    const coords=active.movements.map(m=>m.coords);
    if(coords.length<2) return;
    stop();
    playIdx=0;
    if(!playMarker){
      playMarker=L.circleMarker(coords[0],{
        radius:9,
        color:"#FFFF00",
        fillColor:"#FFD700",
        fillOpacity:1,
        weight:3,
        className: "glow-marker"
      }).addTo(map);
    }
    playMarker.setLatLng(coords[0]);
    playMarker.bringToFront();
    
    playInterval=setInterval(()=>{
      playIdx++;
      if(playIdx>=coords.length){ stop(); return; }
      playMarker.setLatLng(coords[playIdx]);
      playMarker.bringToFront();
      map.panTo(coords[playIdx]);
    },1000/playSpd);
  }

  function stop(){if(playInterval){clearInterval(playInterval); playInterval=null;}}
  function reset(){stop(); playIdx=0; if(playMarker&&active) playMarker.setLatLng(active.movements[0].coords);}

  window.CrimMap={map,renderSuspect,renderGlobalHeatmap,renderNearbyTips,renderZones,flyTo,setLayerVisible,addTipMarker,setTheme,play,stop,reset,layers};
})();
