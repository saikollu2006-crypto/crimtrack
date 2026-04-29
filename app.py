"""
CrimTrack — Criminal Movement Prediction System
================================================
SETUP:
  pip install -r requirements.txt
  python app.py
  Open http://127.0.0.1:5000
"""
import json, math, os, random, string, sqlite3
from datetime import datetime
from flask import Flask, render_template, request, jsonify, redirect, session, url_for
from flask_cors import CORS
from config import Config

app = Flask(__name__)
app.config.from_object(Config)
CORS(app)

DB_PATH = "data/crimtrack.db"

def get_db():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db

def init_db():
    try:
        os.makedirs("data", exist_ok=True)
        with get_db() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS suspects (
                id TEXT PRIMARY KEY,
                name TEXT,
                status TEXT,
                last_lat REAL,
                last_lng REAL
            )""")
            
            # Seed from JSON if empty
            count = db.execute("SELECT COUNT(*) FROM suspects").fetchone()[0]
            if count == 0:
                suspects = load_json(Config.SUSPECTS_FILE, [])
                for s in suspects:
                    last_coords = s["movements"][-1]["coords"] if s.get("movements") else [0.0, 0.0]
                    db.execute("INSERT INTO suspects (id, name, status, last_lat, last_lng) VALUES (?,?,?,?,?)",
                               (s["id"], s["name"], s["status"], last_coords[0], last_coords[1]))
                db.commit()
    except Exception as e:
        print(f"Database init error: {e}")

def load_json(path, default):
    try:
        if not os.path.exists(path): return default
        with open(path, "r", encoding="utf-8") as f: 
            content = f.read().strip()
            return json.loads(content) if content else default
    except Exception as e: 
        print(f"Error loading {path}: {e}")
        return default

def save_json(path, data):
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f: json.dump(data, f, indent=2, ensure_ascii=False)
    except Exception as e:
        print(f"Error saving {path}: {e}")

init_db()

def haversine(a, b):
    R=6371.0; p1,p2=math.radians(a[0]),math.radians(b[0])
    dp=math.radians(b[0]-a[0]); dl=math.radians(b[1]-a[1])
    x=math.sin(dp/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return round(2*R*math.asin(math.sqrt(x)),2)

def filter_by_station(suspects, sid):
    if sid=="cid" or not sid: return suspects
    return [s for s in suspects if s.get("zone_id")==sid]

@app.route("/")
def login():
    return render_template("login.html", stations=Config.STATIONS)

@app.route("/public-dashboard")
def public_dashboard():
    return render_template("public_dashboard.html")

@app.route("/cid-login", methods=["GET", "POST"])
def cid_login():
    if request.method == "POST":
        username = request.form.get("username")
        password = request.form.get("password")
        if username == "admin" and password == "cid123":
            session["logged_in"] = True
            session["role"] = "police"
            return redirect(url_for("dashboard", station="cid", role="police"))
        else:
            return render_template("cid_login.html", error="Invalid credentials")
    return render_template("cid_login.html")

@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))

@app.route("/dashboard")
def dashboard():
    role = request.args.get("role", "public")
    station_id = request.args.get("station", "koramangala")
    
    if role == "police":
        if not session.get("logged_in"):
            return redirect(url_for("cid_login"))
    
    if station_id not in Config.STATIONS: station_id = "koramangala"
    return render_template("index.html", station=Config.STATIONS[station_id], stations=Config.STATIONS, role=role)


@app.route("/report")
def report(): return render_template("report.html")

@app.route("/informer")
def informer(): return render_template("informer.html")

@app.route("/suspect/<sid>")
def suspect_detail(sid):
    suspects = load_json(Config.SUSPECTS_FILE, [])
    s = next((x for x in suspects if x["id"] == sid), None)
    if not s: return redirect("/wanted")
    return render_template("suspect_detail.html", s=s)

@app.route("/wanted")
def wanted():
    return render_template("wanted.html", suspects=load_json(Config.SUSPECTS_FILE, []))

@app.route("/api/stations")
def api_stations(): return jsonify(Config.STATIONS)

@app.route("/api/suspects", methods=["GET", "POST"])
def api_suspects():
    if request.method == "POST":
        try:
            d = request.get_json(force=True, silent=True) or {}
            sid = d.get("id")
            if not sid: return jsonify({"error": "missing id"}), 400
            
            suspects = load_json(Config.SUSPECTS_FILE, [])
            found_s = None
            for s in suspects:
                if s["id"] == sid:
                    if "status" in d: s["status"] = d["status"]
                    if "risk_level" in d: s["risk_level"] = d["risk_level"]
                    found_s = s
                    break
            
            if found_s:
                save_json(Config.SUSPECTS_FILE, suspects)
                # Sync to SQLite
                with get_db() as db:
                    db.execute("UPDATE suspects SET status = ? WHERE id = ?", (found_s["status"], sid))
                    db.commit()
                return jsonify({"ok": True, "suspect": found_s})
            return jsonify({"error": "not found"}), 404
        except Exception as e:
            print(f"Update error: {e}")
            return jsonify({"error": str(e)}), 500

    sid = request.args.get("station","cid")
    suspects = load_json(Config.SUSPECTS_FILE, [])

    # Merge status from DB to ensure persistence
    try:
        with get_db() as db:
            db_data = {row["id"]: row["status"] for row in db.execute("SELECT id, status FROM suspects").fetchall()}
            for s in suspects:
                if s["id"] in db_data:
                    s["status"] = db_data[s["id"]]
    except Exception as e:
        print(f"DB Read error: {e}")

    tips = load_json(Config.TIPS_FILE, [])
    for s in suspects:
        s["tip_count"] = len([t for t in tips if t.get("suspect_id")==s["id"]]) + s.get("base_tip_count",0)
    return jsonify(filter_by_station(suspects, sid))

@app.route("/api/alerts")
def api_alerts():
    sid = request.args.get("station","cid")
    suspects = filter_by_station(load_json(Config.SUSPECTS_FILE, []), sid)
    out = []
    for s in suspects:
        for a in s.get("alerts", []):
            out.append({**a,"suspect_id":s["id"],"suspect_name":s["name"],"zone_id":s["zone_id"]})
    out.sort(key=lambda x: x.get("time",""), reverse=True)
    return jsonify(out)

@app.route("/api/stats")
def api_stats():
    sid = request.args.get("station","cid")
    suspects = filter_by_station(load_json(Config.SUSPECTS_FILE, []), sid)
    tips = load_json(Config.TIPS_FILE, [])
    today = datetime.utcnow().strftime("%Y-%m-%d")
    return jsonify({
        "suspects": len(suspects),
        "high_risk": len([s for s in suspects if s.get("risk_level")=="HIGH"]),
        "alerts": sum(len(s.get("alerts",[])) for s in suspects),
        "tips": max(len([t for t in tips if t.get("date","").startswith(today)]), 1),
    })

@app.route("/api/suspect/<sid>/status", methods=["PUT"])
def api_update_status(sid):
    try:
        d = request.get_json(force=True, silent=True) or {}
        new_status = d.get("status")
        if not new_status: return jsonify({"error": "missing status"}), 400

        # Update JSON
        suspects = load_json(Config.SUSPECTS_FILE, [])
        found_s = None
        for s in suspects:
            if s["id"] == sid:
                s["status"] = new_status
                found_s = s
                break
        
        if not found_s: return jsonify({"error": "not found"}), 404
        save_json(Config.SUSPECTS_FILE, suspects)

        # Update DB
        with get_db() as db:
            db.execute("UPDATE suspects SET status = ? WHERE id = ?", (new_status, sid))
            db.commit()

        return jsonify(found_s)
    except Exception as e:
        print(f"Status PUT error: {e}")
        return jsonify({"error": str(e)}), 500

@app.route("/api/predict/<sid>")
def api_predict(sid):
    try:
        suspects = load_json(Config.SUSPECTS_FILE, [])
        tips_data = load_json(Config.TIPS_FILE, [])
        s = next((x for x in suspects if x["id"] == sid), None)
        if not s: return jsonify({"error": "not found"}), 404
        
        movements = s.get("movements", [])
        hotspots = s.get("hotspots", [])
        tips = [t for t in tips_data if t.get("suspect_id") == sid]

        candidates = []
        
        # 1. Trend Analysis (Movement Score)
        if len(movements) >= 2:
            c_curr = movements[-1]["coords"]
            c_prev = movements[-2]["coords"]
            lat_diff = c_curr[0] - c_prev[0]
            lng_diff = c_curr[1] - c_prev[1]
            pred_coords = [c_curr[0] + lat_diff, c_curr[1] + lng_diff]
            candidates.append({
                "coords": pred_coords,
                "place": f"Predicted corridor near {movements[-1]['place']}",
                "base_score": 0.8,
                "type": "movement"
            })
        elif movements:
            candidates.append({
                "coords": movements[-1]["coords"],
                "place": movements[-1]["place"],
                "base_score": 0.4,
                "type": "stationary"
            })

        # 2. Hotspot Scoring
        for h in hotspots:
            candidates.append({
                "coords": h["coords"],
                "place": h.get("place", "Known Hotspot"),
                "base_score": h.get("intensity", 0.5),
                "type": "hotspot"
            })

        # 3. Tip Boost & Final Scoring
        best_candidate = None
        max_total_score = -1

        for c in candidates:
            # 1. Movement Component (40%)
            if c["type"] == "movement":
                m_comp = c["base_score"] * 0.4
            else:
                m_comp = 0.2 * 0.4 # Minimal movement confidence for non-trend candidates

            # 2. Hotspot Component (40%)
            if c["type"] == "hotspot":
                h_comp = c["base_score"] * 0.4
            else:
                # Find nearest hotspot to this candidate to get some intensity
                best_h = 0.1
                for h in hotspots:
                    dist = haversine(c["coords"], h["coords"])
                    if dist <= 1.0:
                        best_h = max(best_h, h.get("intensity", 0.5))
                h_comp = best_h * 0.4

            # 3. Public Tips Component (20%)
            nearby_tips = sum(1 for t in tips if t.get("coords") and haversine(c["coords"], t["coords"]) <= 1.0)
            tip_score = min(nearby_tips * 0.25, 1.0) # 4 tips = max tip influence
            t_comp = tip_score * 0.2

            total_score = m_comp + h_comp + t_comp

            if total_score > max_total_score:
                max_total_score = total_score
                best_candidate = c
                best_candidate["nearby_tips"] = nearby_tips
                best_candidate["total_score"] = total_score
                best_candidate["components"] = {"movement": m_comp, "hotspot": h_comp, "tips": t_comp}

        if not best_candidate:
            return jsonify({
                "place": "Unknown",
                "coords": [12.9716, 77.5946],
                "confidence": 0,
                "reasoning": "Insufficient data for prediction."
            })

        # --- Enhanced Confidence Calculation ---
        # Weights: Movement 0.4, Hotspot 0.4, Tips 0.2
        max_possible_score = 1.0  # (0.4 + 0.4 + 0.2)
        normalized = best_candidate["total_score"] / max_possible_score
        
        # Base formula: 60% to 95% range
        confidence = int(60 + (normalized * 35))
        
        # Data Quality Adjustments
        if best_candidate.get("nearby_tips", 0) == 0:
            confidence -= 5
        
        if best_candidate["type"] == "hotspot" and best_candidate.get("base_score", 0) > 0.7:
            confidence += 5
            
        if best_candidate["type"] == "movement":
            confidence += 5

        # Final Clamp
        confidence = max(55, min(confidence, 95))

        # Dynamic Reasoning based on confidence thresholds and components
        factors = []
        comps = best_candidate.get("components", {})
        if comps.get("movement", 0) > 0.25: factors.append("predictive movement vector")
        if comps.get("hotspot", 0) > 0.3: factors.append("historical hotspot density")
        if comps.get("tips", 0) > 0.1: factors.append("recent public sightings")
        
        if not factors: factors = ["general behavior patterns"]
        
        reasoning = f"Analysis driven by {', '.join(factors)}. "
        if confidence >= 85:
            reasoning += "High-fidelity correlation across multiple intelligence streams."
        elif confidence >= 70:
            reasoning += "Moderate correlation; suspect likely operating within this corridor."
        else:
            reasoning += "Low correlation; awaiting further verified sightings to refine zone."

        return jsonify({
            "place": best_candidate["place"],
            "coords": best_candidate["coords"],
            "confidence": confidence,
            "reasoning": reasoning,
            "components": comps
        })

    except Exception as e:
        print(f"Prediction Error: {e}")
        return jsonify({"error": str(e)}), 500

@app.route("/api/heatmap")
def api_heatmap():
    try:
        suspects = load_json(Config.SUSPECTS_FILE, [])
        tips = load_json(Config.TIPS_FILE, [])
        out = []
        
        # 1. Suspect movements (High intensity)
        for s in suspects:
            for m in s.get("movements", []):
                if "coords" in m:
                    out.append([m["coords"][0], m["coords"][1], 0.8])
            
            # 2. Known Hotspots
            for h in s.get("hotspots", []):
                if "coords" in h:
                    out.append([h["coords"][0], h["coords"][1], h.get("intensity", 0.5)])
        
        # 3. Public Tips (Medium intensity)
        for t in tips:
            if "coords" in t:
                out.append([t["coords"][0], t["coords"][1], 0.6])
                
        return jsonify(out)
    except Exception as e:
        print(f"Heatmap Error: {e}")
        return jsonify({"error": str(e)}), 500

@app.route("/api/tips", methods=["GET","POST"])
def api_tips():
    tips = load_json(Config.TIPS_FILE, [])
    if request.method=="POST":
        d = request.get_json(force=True, silent=True) or {}
        sid = d.get("suspect_id")
        tip = {
            "id": "TIP-"+"".join(random.choices(string.digits,k=4)),
            "suspect_id": sid,
            "activity": d.get("activity","Unknown"),
            "description": d.get("description",""),
            "location": d.get("location",""),
            "coords": d.get("coords",[12.9716,77.5946]),
            "urgency": d.get("urgency","medium"),
            "date": datetime.utcnow().isoformat(),
        }
        tips.append(tip)
        save_json(Config.TIPS_FILE, tips)
        
        # Increment suspect tip count and add movement if location is provided
        if sid:
            suspects = load_json(Config.SUSPECTS_FILE, [])
            for s in suspects:
                if s["id"] == sid:
                    s["base_tip_count"] = s.get("base_tip_count", 0) + 1
                    # Update last seen info if tip includes location
                    if tip["location"] and tip["coords"]:
                        s["last_seen"] = tip["location"]
                        s["last_seen_time"] = datetime.utcnow().strftime("%d %b %Y, %H:%M")
                        # Optionally add to movements
                        if "movements" not in s: s["movements"] = []
                        s["movements"].append({
                            "time": datetime.utcnow().strftime("%H:%M"),
                            "place": tip["location"],
                            "coords": tip["coords"]
                        })
                    break
            save_json(Config.SUSPECTS_FILE, suspects)
            
        return jsonify({"ok":True,"tip_id":tip["id"]})
    return jsonify(tips)

@app.route("/api/tips-nearby/<sid>")
def api_tips_nearby(sid):
    try:
        suspects = load_json(Config.SUSPECTS_FILE, [])
        tips_data = load_json(Config.TIPS_FILE, [])
        s = next((x for x in suspects if x["id"] == sid), None)
        if not s or not s.get("movements"): return jsonify([])
        
        last_coords = s["movements"][-1]["coords"]
        nearby = []
        for t in tips_data:
            if t.get("coords"):
                dist = haversine(last_coords, t["coords"])
                if dist <= 2.0:
                    nearby.append({
                        "lat": t["coords"][0],
                        "lng": t["coords"][1],
                        "description": t.get("description", ""),
                        "activity": t.get("activity", ""),
                        "time": t.get("date", "")
                    })
        return jsonify(nearby)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__=="__main__":
    print("="*60)
    print(" CrimTrack — Predict. Track. Catch.")
    print(f" http://127.0.0.1:{Config.PORT}")
    print("="*60)
    app.run(host="0.0.0.0", port=Config.PORT, debug=Config.DEBUG)
