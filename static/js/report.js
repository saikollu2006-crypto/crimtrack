/* CrimTrack — report.js */
(function () {
  const map=L.map("reportMap").setView([12.9716,77.5946],11);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",{maxZoom:19,attribution:"© CartoDB"}).addTo(map);
  let marker=null, coords=[12.9716,77.5946];
  map.on("click",e=>{coords=[e.latlng.lat,e.latlng.lng]; if(marker) marker.setLatLng(e.latlng); else marker=L.marker(e.latlng).addTo(map);});
  
  const desc = document.getElementById("desc");
  const counter = document.getElementById("counter");
  let urgency = "medium";
  
  async function loadSuspects() {
    try {
      const r = await fetch("/api/suspects");
      const suspects = await r.json();
      const grid = document.getElementById("wantedGrid");
      grid.innerHTML = "";
      
      suspects.forEach(s => {
        const card = document.createElement("div");
        card.className = "wanted-card";
        card.dataset.id = s.id;
        card.dataset.name = s.name;
        card.dataset.crime = s.crime_type;
        
        card.innerHTML = `
          <div class="emoji" style="background:${s.avatar_color || '#1e293b'}; width:40px; height:40px; border-radius:50%; margin:0 auto 10px; display:flex; align-items:center; justify-content:center; font-size:16px; font-weight:800; color:white;">${s.initials}</div>
          <div class="w-name">${s.name}</div>
          <div class="w-crime">${s.crime_type}</div>
        `;
        
        card.onclick = () => {
          document.querySelectorAll(".wanted-card").forEach(x => x.classList.remove("active"));
          card.classList.add("active");
          const cr = s.crime_type || "";
          document.getElementById("activity").value = cr.includes("Fraud") ? "Cyber fraud call" : cr.includes("Drug") ? "Drug exchange" : "Suspicious loitering";
          const t = `Sight sighting report for ${s.name} (${cr}). `;
          desc.value = t;
          counter.textContent = t.length;
        };
        grid.appendChild(card);
      });

      // --- Pre-fill Logic (after loading) ---
      const selectedId = localStorage.getItem("selectedSuspect");
      const initialText = localStorage.getItem("initialReportText");
      
      if (selectedId) {
        const card = document.querySelector(`.wanted-card[data-id="${selectedId}"]`);
        if (card) {
          card.click();
          if (initialText) {
            desc.value = initialText + "\n\n" + desc.value;
            counter.textContent = desc.value.length;
            localStorage.removeItem("initialReportText"); // Clean up
          }
        }
      }
    } catch (e) {
      console.error("Failed to load suspects:", e);
      document.getElementById("wantedGrid").innerHTML = "<div style='grid-column:1/-1; color:var(--red);'>Failed to load suspects.</div>";
    }
  }

  loadSuspects();

  document.querySelectorAll(".urg").forEach(b=>{
    b.onclick=()=>{document.querySelectorAll(".urg").forEach(x=>x.classList.remove("active")); b.classList.add("active"); urgency=b.dataset.u;};
  });
  
  desc.addEventListener("input",()=>counter.textContent=desc.value.length);

  document.getElementById("submitTip").onclick=async()=>{
    const activity=document.getElementById("activity").value;
    if(!activity){alert("Please choose what you saw."); return;}
    const sel=document.querySelector(".wanted-card.active");
    try{
      const r=await fetch("/api/tips",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({suspect_id:sel?.dataset.id||null,activity,description:desc.value,location:document.getElementById("locText").value,coords,urgency})});
      const j=await r.json();
      document.getElementById("tipRef").textContent=j.tip_id;
      document.getElementById("successBox").classList.remove("hidden");
      window.scrollTo({top:document.body.scrollHeight,behavior:"smooth"});
    }catch(e){alert("Could not submit. Try again.");}
  };
})();
