/* CrimTrack — simulate.js */
(function () {
  const btn=document.getElementById("simulateTip"); if(!btn) return;
  btn.addEventListener("click",()=>{
    const s=window.CrimApp?.active; if(!s) return;
    const last=s.movements[s.movements.length-1].coords;
    const j=()=>(Math.random()-0.5)*0.02;
    const c=[last[0]+j(),last[1]+j()];
    CrimMap.addTipMarker(c,`Public sighting near ${s.last_seen}`);
    CrimMap.flyTo(c,14);
    const feed=document.getElementById("alertsFeed");
    const t=new Date(); const hh=String(t.getHours()).padStart(2,"0"); const mm=String(t.getMinutes()).padStart(2,"0");
    const div=document.createElement("div");
    div.className="alert tip";
    div.innerHTML=`<div class="al-row"><span>${hh}:${mm}</span><span class="al-tag tip">PUBLIC TIP</span></div><div class="al-text">New anonymous tip: ${s.name} spotted near ${s.last_seen}</div>`;
    feed.prepend(div);
    const tipPill=document.getElementById("tipCount");
    tipPill.textContent=`${(parseInt(tipPill.textContent)||0)+1} Tips`;
    const st=document.getElementById("statTips"); st.textContent=(parseInt(st.textContent)||0)+1;
    const ac=document.getElementById("alCount"); ac.textContent=(parseInt(ac.textContent)||0)+1;
    fetch("/api/tips",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({suspect_id:s.id,activity:"Sighting",description:"Simulated tip",coords:c,urgency:"high"})}).catch(()=>{});
  });
})();
