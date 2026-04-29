"""CrimTrack — Configuration"""
import os
from dotenv import load_dotenv
load_dotenv()

class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "crimtrack-secret")
    DEBUG = bool(int(os.getenv("FLASK_DEBUG", "1")))
    PORT = int(os.getenv("PORT", "5000"))
    DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
    SUSPECTS_FILE = os.path.join(DATA_DIR, "suspects.json")
    TIPS_FILE = os.path.join(DATA_DIR, "tips.json")
    STATIONS = {
        "yelahanka": {"id":"yelahanka","name":"Yelahanka Police Station","zone":"Yelahanka, Bagalur, Jakkur, Thanisandra North","center":[13.1007,77.5963],"bounds":[[13.05,77.55],[13.16,77.66]],"color":"#f59e0b"},
        "hebbal":    {"id":"hebbal","name":"Hebbal Police Station","zone":"Hebbal, Nagawara, RT Nagar, Sanjay Nagar","center":[13.0358,77.5970],"bounds":[[12.99,77.55],[13.08,77.65]],"color":"#3b82f6"},
        "koramangala":{"id":"koramangala","name":"Koramangala Police Station","zone":"Koramangala, HSR Layout, BTM Layout, Ejipura","center":[12.9352,77.6245],"bounds":[[12.89,77.59],[12.97,77.66]],"color":"#10b981"},
        "cid":       {"id":"cid","name":"CID Headquarters","zone":"All zones — Full Bengaluru","center":[12.9716,77.5946],"bounds":[[12.85,77.45],[13.20,77.75]],"color":"#eab308"},
    }
