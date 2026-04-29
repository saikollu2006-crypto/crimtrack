/* CrimTrack — public_dashboard.js */
(function() {
    let suspects = [];
    let map = null;
    let marker = null;
    let coords = [12.9716, 77.5946];
    let urgency = "medium";

    // --- Navigation ---
    function showSection(sectionId) {
        document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
        const target = document.getElementById(sectionId);
        if (target) target.classList.add('active');

        document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
        const menu = document.querySelector(`.menu-item[data-section="${sectionId}"]`);
        if (menu) menu.classList.add('active');

        if (sectionId === 'report') {
            // Fix Leaflet map sizing issues when becoming visible
            setTimeout(() => {
                if (!map) initMap();
                else map.invalidateSize();
            }, 100);
        }
    }

    document.querySelectorAll('.menu-item').forEach(m => {
        m.onclick = () => showSection(m.dataset.section);
    });

    window.showSection = showSection; // Export to global for back button

    // --- Data Loading ---
    async function loadData() {
        try {
            const r = await fetch('/api/suspects');
            suspects = await r.json();
            renderNoticeboard();
            populateReportSelect();
        } catch (e) {
            console.error("Failed to load data:", e);
        }
    }

    function renderNoticeboard() {
        const grid = document.getElementById('noticeboardGrid');
        if (!grid) return;
        grid.innerHTML = suspects.map(s => `
            <div class="wanted-poster">
                <div class="poster-photo" style="background: ${s.avatar_color || '#1a2233'}">
                    <div class="blurred">${s.initials}</div>
                    <span class="risk ${s.risk_level.toLowerCase()}">${s.risk_level}</span>
                </div>
                <div class="poster-body" style="padding: 20px;">
                    <h3 style="margin: 0; font-size: 18px;">Subject: ${s.name}</h3>
                    <div style="font-size: 13px; color: var(--muted); margin: 8px 0;">Crime: ${s.crime_type}</div>
                    <div style="font-size: 13px; color: var(--muted); margin-bottom: 20px;">Last seen: ${s.last_seen}</div>
                    <button class="btn-blue" onclick="viewDetails('${s.id}')" style="width: 100%; border-radius: 8px; border: 0; background: var(--primary); color: #fff; padding: 10px; cursor: pointer; font-weight: 600;">View Details</button>
                </div>
            </div>
        `).join('');
    }

    function populateReportSelect() {
        const select = document.getElementById('reportSuspectSelect');
        if (!select) return;
        suspects.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s.id;
            opt.textContent = s.name;
            select.appendChild(opt);
        });
    }

    // --- Detail View ---
    function viewDetails(id) {
        const s = suspects.find(x => x.id === id);
        if (!s) return;

        const detailsMenuItem = document.getElementById('detailsMenuItem');
        detailsMenuItem.style.display = 'flex';
        
        document.getElementById('detailsContent').innerHTML = `
            <div class="detail-card">
                <div class="poster-photo" style="background: ${s.avatar_color || '#1a2233'}; height: 100%;">
                    <div class="blurred" style="font-size: 120px;">${s.initials}</div>
                    <span class="risk ${s.risk_level.toLowerCase()}" style="font-size: 14px; padding: 6px 14px;">${s.risk_level} Risk</span>
                </div>
                <div class="detail-body" style="padding: 40px;">
                    <h1 style="margin: 0; font-size: 36px;">${s.name}</h1>
                    <div style="color: var(--primary); font-weight: 700; margin-top: 8px; text-transform: uppercase; letter-spacing: 1px;">${s.crime_type}</div>
                    
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin: 30px 0;">
                        <div>
                            <div style="font-size: 11px; color: var(--muted); font-weight: 700; text-transform: uppercase;">Age</div>
                            <div style="font-size: 18px; font-weight: 600;">${s.age || 'N/A'}</div>
                        </div>
                        <div>
                            <div style="font-size: 11px; color: var(--muted); font-weight: 700; text-transform: uppercase;">Status</div>
                            <div style="font-size: 18px; font-weight: 600;">${s.status}</div>
                        </div>
                        <div>
                            <div style="font-size: 11px; color: var(--muted); font-weight: 700; text-transform: uppercase;">Last Seen</div>
                            <div style="font-size: 18px; font-weight: 600;">${s.last_seen}</div>
                        </div>
                        <div>
                            <div style="font-size: 11px; color: var(--muted); font-weight: 700; text-transform: uppercase;">Time</div>
                            <div style="font-size: 18px; font-weight: 600;">${s.last_seen_time || 'N/A'}</div>
                        </div>
                    </div>

                    <div style="color: var(--muted); line-height: 1.6; margin-bottom: 30px;">
                        ${s.path_summary || `Subject wanted in connection with ${s.crime_type}. Known to frequent the ${s.last_seen} area. Highly dangerous — do not approach. Use the anonymous tip line to report sightings.`}
                    </div>

                    <button class="btn-primary" onclick="prepareReport('${s.id}')" style="width: auto; padding: 16px 30px; border-radius: 8px; border: 0; background: var(--primary); color: #fff; font-weight: 700; cursor: pointer;">Report Sighting of This Person →</button>
                </div>
            </div>
        `;

        showSection('details');
    }
    window.viewDetails = viewDetails;

    function prepareReport(id) {
        document.getElementById('reportSuspectSelect').value = id;
        showSection('report');
    }
    window.prepareReport = prepareReport;

    // --- Map & Reporting ---
    function initMap() {
        if (map) return;
        const mapEl = document.getElementById("reportMap");
        if (!mapEl) return;
        
        map = L.map("reportMap").setView([12.9716, 77.5946], 12);
        L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
            maxZoom: 19,
            attribution: "© CartoDB"
        }).addTo(map);

        map.on("click", e => {
            coords = [e.latlng.lat, e.latlng.lng];
            if (marker) marker.setLatLng(e.latlng);
            else marker = L.marker(e.latlng).addTo(map);
        });
    }

    document.querySelectorAll(".urg").forEach(b => {
        b.onclick = () => {
            document.querySelectorAll(".urg").forEach(x => x.classList.remove("active"));
            b.classList.add("active");
            urgency = b.dataset.u;
        };
    });

    const submitBtn = document.getElementById("submitTip");
    if (submitBtn) {
        submitBtn.onclick = async () => {
            const activity = document.getElementById("activity").value;
            const desc = document.getElementById("desc").value;
            if (!activity || !desc) {
                alert("Please fill in the required fields.");
                return;
            }

            const suspectId = document.getElementById('reportSuspectSelect').value;

            try {
                const r = await fetch("/api/tips", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        suspect_id: suspectId || null,
                        activity,
                        description: desc,
                        coords,
                        urgency
                    })
                });
                const j = await r.json();
                document.getElementById("successBox").classList.remove("hidden");
                submitBtn.disabled = true;
                submitBtn.textContent = "Tip Submitted Successfully";
            } catch (e) {
                alert("Submission failed. Please check your connection.");
            }
        };
    }

    // --- Init ---
    loadData();
})();
