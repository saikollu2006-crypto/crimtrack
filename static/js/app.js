/* CrimTrack — app.js */
(function () {
  const stationId=document.body.dataset.station;
  const role=document.body.dataset.role;
  const stationName=document.body.dataset.stationName;
  const $=id=>document.getElementById(id);
  let suspects=[], active=null, chart=null;

  // --- View Switching ---
  window.showView = function(viewId) {
    if (viewId === 'dashboard') {
      $("dashboardContainer").style.display = 'block';
      $("intelligenceSection").style.display = 'none';
      if(window.CrimMap) CrimMap.map.invalidateSize();
    } else if (viewId === 'intelligence') {
      $("dashboardContainer").style.display = 'none';
      $("intelligenceSection").style.display = 'block';
      loadIntelligence();
    }
    // Close menu after selection
    const mc = $("menuContent");
    if(mc) mc.classList.remove("show");
  };

  // --- Dropdown Logic ---
  const menuBtn = $("menuBtn");
  const menuContent = $("menuContent");
  if(menuBtn && menuContent) {
    menuBtn.onclick = (e) => {
      e.stopPropagation();
      menuContent.classList.toggle("show");
    };
    menuContent.onclick = (e) => e.stopPropagation();
    document.addEventListener("click", () => {
      menuContent.classList.remove("show");
    });
  }

  async function loadIntelligence() {
    try {
      const tips = await api('/api/tips');
      const tbody = $("intelTableBody");
      if(!tbody) return;
      tbody.innerHTML = tips.map(t => {
        const sevClass = (t.urgency || 'medium').toLowerCase();
        return `
          <tr>
            <td><b style="color:var(--primary)">${t.id || 'TIP-0000'}</b></td>
            <td>${t.date ? new Date(t.date).toLocaleString() : 'N/A'}</td>
            <td><span class="sev-pill" style="border:0; background:var(--bg-3)">${t.activity || 'Sighting'}</span></td>
            <td>${t.location || 'Unknown'}</td>
            <td><span class="sev-pill ${sevClass}">${t.urgency || 'Medium'}</span></td>
            <td style="color:var(--muted)">${t.description}</td>
          </tr>
        `;
      }).reverse().join('');
    } catch (e) {
      console.error("Failed to load intelligence feed:", e);
    }
  }

  // --- Theme Management ---
  function applyTheme() {
    const theme = localStorage.getItem("theme") || "dark";
    document.body.classList.remove("dark", "light");
    document.body.classList.add(theme);
    if($("modeToggle")) $("modeToggle").textContent = theme === "dark" ? "☀" : "🌙";
    if(window.CrimMap && CrimMap.setTheme) CrimMap.setTheme(theme);
  }
  applyTheme();

  // --- Station Pill Styling ---
  const pill = $("stationPill");
  if(pill) {
    const c = document.body.dataset.stationColor;
    pill.style.borderColor = c;
    pill.style.color = c;
  }

  if($("modeToggle")) {
    $("modeToggle").onclick = () => {
      const isDark = document.body.classList.contains("dark");
      const newTheme = isDark ? "light" : "dark";
      localStorage.setItem("theme", newTheme);
      applyTheme();
    };
  }

  async function api(path){
    try{const r=await fetch(path); if(!r.ok) throw new Error("bad");
      $("offlineBanner").classList.add("hidden"); return await r.json();
    }catch(e){
      console.error(`API Error (${path}):`, e);
      $("offlineBanner").classList.remove("hidden"); 
      throw e;
    }
  }

  function tick(){
    const d=new Date();
    $("clock").textContent=`${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}:${String(d.getSeconds()).padStart(2,"0")}`;
    const h=d.getHours(); $("shift").textContent=(h>=19||h<7)?"Night Shift 🌙":"Day Shift ☀";
  }
  setInterval(tick,1000); tick();

  function renderTabs(){
    const w=$("suspectTabs"); if(!w) return;
    w.innerHTML="";
    const query = ($("searchInput") ? $("searchInput").value : "").toLowerCase();
    
    const filtered = suspects.filter(s => 
      s.name.toLowerCase().includes(query) || 
      (s.crime_type || "").toLowerCase().includes(query) || 
      (s.path_summary || "").toLowerCase().includes(query) ||
      (s.last_seen || "").toLowerCase().includes(query)
    );

    filtered.forEach((s,i)=>{
      const t=document.createElement("div");
      t.className="tab"+((active && s.id === active.id) ?" active":"");
      const parts=s.name.split(" ");
      const displayName = parts[0]+" "+(parts[1]?parts[1][0]+".":"");
      
      // Highlight match
      let htmlName = displayName;
      if(query && displayName.toLowerCase().includes(query)) {
        const idx = displayName.toLowerCase().indexOf(query);
        htmlName = displayName.substring(0, idx) + `<span class="search-hl">${displayName.substring(idx, idx+query.length)}</span>` + displayName.substring(idx+query.length);
      }

      t.innerHTML = `
        <div class="tab-main">
          <b>${htmlName}</b>
          <span class="tab-tag ${s.risk_level.toLowerCase()}">${s.risk_level[0]}</span>
        </div>
        <div class="tab-sub">${s.last_seen || 'Unknown'}</div>
      `;

      t.onclick=()=>{ setActive(s); document.querySelectorAll(".tab").forEach(x=>x.classList.remove("active")); t.classList.add("active"); };
      w.appendChild(t);
    });
  }

  if($("searchInput")) {
    $("searchInput").addEventListener("input", () => {
      renderTabs();
    });
    $("searchBtn").onclick = () => renderTabs();
  }

  // --- Station Filtering ---
  if($("stationFilter")) {
    $("stationFilter").onchange = async (e) => {
      const sid = e.target.value;
      
      // 1. Zoom to Zone
      const stations = await api('/api/stations');
      const s = stations[sid];
      if(s && window.CrimMap) {
        CrimMap.map.fitBounds(s.bounds, { padding: [20, 20], duration: 1.5 });
        CrimMap.renderZones(sid);
      }

      // 2. Re-fetch and Render
      suspects = await api(`/api/suspects?station=${sid}`);
      renderTabs();
      if(suspects.length) {
        setActive(suspects[0]);
      } else {
        $("suspectInfo").innerHTML = "<p class='muted'>No suspects found in this jurisdiction.</p>";
        if(window.CrimMap) CrimMap.renderSuspect(null);
      }

      loadStats();
      loadAlerts();
    };
  }

  function haversine(a,b){
    if(!a || !b) return 0;
    const R=6371,toR=x=>x*Math.PI/180; const dLat=toR(b[0]-a[0]),dLng=toR(b[1]-a[1]); const x=Math.sin(dLat/2)**2+Math.cos(toR(a[0]))*Math.cos(toR(b[0]))*Math.sin(dLng/2)**2; return Math.round(2*R*Math.asin(Math.sqrt(x))*10)/10;
  }

  function setActive(s){
    if(!s) return;
    active=s;
    $("suspectInfo").innerHTML=`
      <div class="avatar" style="background:${s.avatar_color}">${s.initials}</div>
      <div class="suspect-name">${s.name}</div>
      <div class="suspect-meta">Age: ${s.age}</div>
      <div class="suspect-meta">${s.crime_type}</div>
      <div class="risk-badge ${s.risk_level.toLowerCase()}">${s.risk_level} RISK</div>`;
    $("statusSelect").value=s.status;
    $("lastSeen").textContent=s.last_seen || "Unknown";
    $("lastTime").textContent=s.last_seen_time || "N/A";
    $("tipCount").textContent=`${s.tip_count || 0} Tips`;
    $("accomplices").innerHTML=(s.accomplices||[]).map(a=>`<div class="acc"><b>${a.name}</b><span>${a.role}</span></div>`).join("") || "<div class='small muted'>No known accomplices</div>";
    
    // Fetch dynamic prediction data
    api(`/api/predict/${s.id}`).then(p => {
        $("predPlace").textContent=p.place;
        $("predFill").style.width=p.confidence+"%";
        $("predConf").textContent=`${p.confidence}% Confidence`;
        $("predConf").style.color=p.confidence>=80?"#10b981":p.confidence>=60?"#f59e0b":"#ef4444";
        $("predReason").textContent=p.reasoning;
        const lastCoords = s.movements && s.movements.length ? s.movements[s.movements.length-1].coords : [0,0];
        const dist=haversine(lastCoords, p.coords);
        $("predMeta").innerHTML=`Est. arrival: ${p.eta || "TBD"}<br/>Predicted location is ${dist} km from last known position`;
        
        // Update suspect object with new prediction data for map rendering
        s.predicted_location = p;
        CrimMap.renderSuspect(s);
    }).catch(e => {
        console.error("Prediction failed:", e);
        $("predPlace").textContent="Unable to predict";
        $("predReason").textContent="Data analytics service temporarily unavailable.";
        CrimMap.renderSuspect(s);
    });

    // Fetch nearby tips
    api(`/api/tips-nearby/${s.id}`).then(tips => {
        if(window.CrimMap) CrimMap.renderNearbyTips(tips);
    });
    
    renderTimeline(s);
  }

  // --- Heatmap Toggle ---
  let heatLayer = null;
  if($("heatToggle")) {
    $("heatToggle").onclick = async (e) => {
      const btn = e.currentTarget;
      const isActive = btn.classList.toggle("active");
      
      if(isActive) {
        btn.style.borderColor = "var(--primary)";
        btn.style.color = "var(--primary)";
        try {
          const data = await api("/api/heatmap");
          if(window.CrimMap && window.L && L.heatLayer) {
            heatLayer = L.heatLayer(data, {radius: 25, blur: 15, maxZoom: 17});
            heatLayer.addTo(CrimMap.map);
          }
        } catch(e) { console.error("Heatmap failed", e); }
      } else {
        btn.style.borderColor = "";
        btn.style.color = "";
        if(heatLayer && window.CrimMap) {
          CrimMap.map.removeLayer(heatLayer);
          heatLayer = null;
        }
      }
    };
  }

  async function loadAlerts(){
    const alerts=await api(`/api/alerts?station=${stationId}`);
    const feed=$("alertsFeed"); feed.innerHTML="";
    alerts.forEach(a=>{
      const isCross=stationId!=="cid"&&a.zone_id!==stationId;
      const lvl=isCross?"cross":a.level;
      const div=document.createElement("div");
      div.className="alert "+lvl;
      div.innerHTML=`<div class="al-row"><span>${a.time}</span><span class="al-tag ${lvl}">${(isCross?"CROSS-JURIS":a.level).toUpperCase()}</span></div><div class="al-text">${a.text}</div>`;
      feed.appendChild(div);
    });
    $("alCount").textContent=alerts.length;
  }

  async function loadStats(){
    const s=await api(`/api/stats?station=${stationId}`);
    $("statSuspects").textContent=s.suspects;
    $("statHigh").textContent=s.high_risk;
    $("statAlerts").textContent=s.alerts;
    $("statTips").textContent=s.tips;
    
    // Global Heatmap Refresh
    fetch('/api/heatmap').then(r=>r.json()).then(data=>{
        CrimMap.renderGlobalHeatmap(data);
    });
  }

  function renderTimeline(s){
    const ctx=$("timelineChart");
    const labels=s.movements.map(m=>m.time);
    const moves=s.movements.map((_,i)=>i+1);
    const tips=s.movements.map(()=>Math.floor(Math.random()*3)+1);
    const incidents=s.movements.map((_,i)=>Math.min(i+1,(s.alerts||[]).length));
    if(chart) chart.destroy();
    chart=new Chart(ctx,{
      type:"line",
      data:{labels,datasets:[
        {label:"Movements",data:moves,borderColor:"#3b82f6",backgroundColor:"#3b82f633",tension:.35},
        {label:"Incidents",data:incidents,borderColor:"#ef4444",backgroundColor:"#ef444433",tension:.35},
        {label:"Tips",data:tips,borderColor:"#a855f7",backgroundColor:"#a855f733",tension:.35},
      ]},
      options:{responsive:true,maintainAspectRatio:false,
        plugins:{legend:{labels:{color:"#cbd5e1",boxWidth:12}}},
        scales:{x:{ticks:{color:"#8a93a6"},grid:{color:"#1c2438"}},y:{ticks:{color:"#8a93a6"},grid:{color:"#1c2438"}}},
        onClick:(e,els)=>{if(!els.length) return; CrimMap.flyTo(s.movements[els[0].index].coords,15);}
      }
    });
  }

  document.querySelectorAll(".map-tab").forEach(b=>{
    b.onclick=()=>{ 
        b.classList.toggle("active"); 
        if(window.CrimMap) CrimMap.setLayerVisible(b.dataset.layer, b.classList.contains("active")); 
    };
  });

  async function updateMapForSuspect(sid) {
    try {
        // 1. Fetch fresh data directly from source to avoid stale global variables
        const response = await fetch(`/api/suspects?station=${stationId}`);
        const allSuspects = await response.json();
        const freshSuspect = allSuspects.find(x => x.id === sid);
        
        if (!freshSuspect) return;

        // 2. Fetch fresh prediction data
        const predResponse = await fetch(`/api/predict/${sid}`);
        const freshPred = await predResponse.json();
        freshSuspect.predicted_location = freshPred;

        // 3. Force re-render with fresh object
        CrimMap.renderSuspect(freshSuspect);
        
        // 4. Update the active global reference for other UI components
        active = freshSuspect;
    } catch (e) {
        console.error("Map update failed:", e);
    }
  }

  $("statusSelect").onchange=async e=>{
    if(!active) return;
    const sid = active.id;
    const newStatus = e.target.value;
    const oldStatus = active.status;
    
    // UI Feedback
    const avatar = document.querySelector(".avatar");
    if(avatar) avatar.style.background = newStatus==="Arrested"?"#10b981":newStatus==="Absconding"?"#ef4444":"#3b82f6";

    try {
        const r = await fetch(`/api/suspect/${sid}/status`, {
            method: "PUT",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({ status: newStatus })
        });
        if(!r.ok) throw new Error("Update failed");
        
        // RE-FETCH AND RE-RENDER EVERYTHING FRESH
        await updateMapForSuspect(sid);
        
        // Update auxiliary UI
        $("lastSeen").textContent = active.last_seen;
        $("lastTime").textContent = active.last_seen_time;
        $("predPlace").textContent = active.predicted_location.place;
        $("predReason").textContent = active.predicted_location.reasoning;
        
        // Local alert
        const feed = $("alertsFeed");
        const t = new Date();
        const div = document.createElement("div");
        div.className = "alert verified";
        div.innerHTML = `<div class="al-row"><span>${String(t.getHours()).padStart(2,"0")}:${String(t.getMinutes()).padStart(2,"0")}</span><span class="al-tag verified">UPDATE</span></div><div class="al-text">${active.name} is now ${newStatus}</div>`;
        if(feed) feed.prepend(div);
        
        await loadStats();
    } catch(err) {
        console.error("Status update error:", err);
        $("statusSelect").value = oldStatus;
        alert("Failed to update status on server.");
    }
  };

  $("printFIR").onclick=()=>{
    if(!active) return;
    const w=window.open("","_blank");
    w.document.write(`<html><head><title>FIR — ${active.name}</title>
      <style>body{font-family:Georgia,serif;padding:40px;max-width:800px;margin:auto}
      h1{text-align:center;border-bottom:2px solid #000;padding-bottom:10px}
      .row{display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px dashed #999}
      .seal{text-align:center;color:#7a1212;font-weight:800;letter-spacing:2px}</style></head><body>
      <div class="seal">🛡 KARNATAKA STATE — CID HEADQUARTERS</div>
      <h1>FIRST INFORMATION REPORT</h1>
      <div class="row"><span>FIR No.:</span><b>FIR-${Date.now().toString().slice(-6)}/2025</b></div>
      <div class="row"><span>Station:</span><b>${stationName}</b></div>
      <div class="row"><span>Suspect:</span><b>${active.name}</b></div>
      <div class="row"><span>Age:</span><b>${active.age}</b></div>
      <div class="row"><span>Offence:</span><b>${active.crime_type}</b></div>
      <div class="row"><span>Risk:</span><b>${active.risk_level}</b></div>
      <div class="row"><span>Last seen:</span><b>${active.last_seen} (${active.last_seen_time})</b></div>
      <h3>Movement Log</h3>
      ${active.movements.map(m=>`<div class="row"><span>${m.time}</span><b>${m.place}</b></div>`).join("")}
      <p style="margin-top:40px">Issued by: ____________________ &nbsp;&nbsp; Date: ${new Date().toLocaleDateString()}</p>
      </body></html>`);
    w.document.close(); setTimeout(()=>w.print(),300);
  };

  $("exportCSV").onclick=()=>{
    if(!active) return;
    const rows=[["time","place","lat","lng"],...active.movements.map(m=>[m.time,m.place,m.coords[0],m.coords[1]])];
    const csv=rows.map(r=>r.map(x=>`"${x}"`).join(",")).join("\n");
    const blob=new Blob([csv],{type:"text/csv"});
    const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=`${active.id}_movements.csv`; a.click();
  };

  $("notifyBtn").onclick=()=> {
    if(!active) return;
    const btn = $("notifyBtn");
    const originalText = btn.textContent;
    btn.textContent = "📡 Sending Alerts...";
    btn.disabled = true;
    setTimeout(() => {
      alert(`📡 Emergency dispatch alerts sent to all nearby units for ${active.name} in vicinity of ${active.predicted_location.place}`);
      btn.textContent = originalText;
      btn.disabled = false;
    }, 800);
  };

  let curSpd=1;
  $("playBtn").onclick=()=>CrimMap.play(curSpd);
  $("pauseBtn").onclick=()=>CrimMap.stop();
  $("resetBtn").onclick=()=>CrimMap.reset();
  document.querySelectorAll(".speed[data-spd]").forEach(b=>{
    b.onclick=()=>{
      document.querySelectorAll(".speed[data-spd]").forEach(x=>x.classList.remove("active"));
      b.classList.add("active"); curSpd=parseInt(b.dataset.spd); CrimMap.play(curSpd);
    };
  });

  $("searchBtn").onclick=doSearch;
  $("searchInput").addEventListener("keypress",e=>{if(e.key==="Enter") doSearch();});
  function doSearch(){
    const q=$("searchInput").value.trim().toLowerCase(); if(!q) return;
    const s=suspects.find(x=>x.name.toLowerCase().includes(q));
    if(s){setActive(s); CrimMap.flyTo(s.movements[s.movements.length-1].coords,14); return;}
    for(const sp of suspects){
      const m=sp.movements.find(mm=>mm.place.toLowerCase().includes(q));
      if(m){setActive(sp); CrimMap.flyTo(m.coords,15); return;}
    }
    alert("No match found.");
  }

  $("modeToggle").onclick=()=>{
    const isLight=document.body.classList.toggle("light");
    document.body.classList.toggle("dark",!isLight);
    CrimMap.setTheme(isLight?"light":"dark");
    $("modeToggle").textContent=isLight?"🌙":"☀";
  };

  $("tlToggle").onclick=()=>{document.getElementById("timelineWrap").classList.toggle("collapsed"); setTimeout(()=>CrimMap.map.invalidateSize(),350);};
  document.addEventListener("keydown",e=>{if(e.key==="t"||e.key==="T") $("tlToggle").click();});

  async function boot(){
    suspects=await api(`/api/suspects?station=${stationId}`);
    if(role === 'police') {
      if(!suspects.length){$("suspectInfo").innerHTML="<p style='color:#8a93a6'>No suspects in this jurisdiction.</p>"; return;}
      renderTabs(); setActive(suspects[0]);
    } else {
      renderPublicPortal();
    }
    await loadStats(); await loadAlerts();
    if(window.CrimMap) CrimMap.renderZones();
    setInterval(loadAlerts,15000); setInterval(loadStats,20000);
  }

  function renderPublicPortal() {
    const list = $("publicSuspectList");
    if(!list) return;
    
    // Show top 3 high/medium risk suspects
    const preview = suspects
      .filter(s => s.risk_level !== 'Low')
      .slice(0, 3);
      
    if(preview.length === 0) {
      list.innerHTML = "<div class='small muted' style='padding:20px 0;'>No critical alerts in this zone.</div>";
    } else {
      list.innerHTML = preview.map(s => `
        <div class="portal-card">
          <div class="card-avatar" style="background:${s.avatar_color}">${s.initials}</div>
          <div class="card-info">
            <div class="card-name">${s.name}</div>
            <div class="card-meta">${s.crime_type}</div>
          </div>
          <div class="card-badge ${s.risk_level.toLowerCase()}">${s.risk_level[0]}</div>
        </div>
      `).join("");
    }
    
    // Map is already clearing and doing heatmap in loadStats/init logic
  }

  window.CrimApp={get suspects(){return suspects;}, get active(){return active;}, setActive, loadAlerts, loadStats};
  boot();
})();
