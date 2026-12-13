"""Serveur du site de réservation : fichiers statiques + API JSON.
Lancer : python server.py  puis ouvrir http://localhost:8000
Les réservations sont partagées entre tous les visiteurs et stockées dans bookings.json.
"""
import json, os, re, secrets, threading
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(ROOT, "bookings.json")
LOCK = threading.Lock()
HOURS = range(8, 22)
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
PHONE = re.compile(r"^[+\d][\d\s.\-()]{7,}$")


def load():
    try:
        with open(DB, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, ValueError):
        return []


def save(data):
    tmp = DB + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, DB)


def public(b):
    return {k: b[k] for k in ("code", "date", "hour", "name", "email", "phone")}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):
        pass

    def send_json(self, status, obj):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        try:
            n = int(self.headers.get("Content-Length", 0))
            d = json.loads(self.rfile.read(n) or b"{}")
            return d if isinstance(d, dict) else {}
        except ValueError:
            return {}

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/taken":
            with LOCK:
                out = {}
                for b in load():
                    out.setdefault(b["date"], []).append(b["hour"])
            return self.send_json(200, out)
        if path in ("/bookings.json", "/server.py"):
            return self.send_error(404)
        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        d = self.read_json()
        email = str(d.get("email", "")).strip().lower()

        if path == "/api/book":
            name = str(d.get("name", "")).strip()
            phone = str(d.get("phone", "")).strip()
            date, hour = d.get("date"), d.get("hour")
            try:
                when = datetime.strptime(str(date), "%Y-%m-%d").replace(hour=int(hour))
            except (ValueError, TypeError):
                return self.send_json(400, {"error": "Créneau invalide."})
            if int(hour) not in HOURS or when <= datetime.now():
                return self.send_json(400, {"error": "Ce créneau n'est pas réservable."})
            if len(name) < 2 or not EMAIL.match(email) or not PHONE.match(phone):
                return self.send_json(400, {"error": "Informations invalides."})
            with LOCK:  # le verrou garantit que le premier arrivé obtient le créneau
                data = load()
                if any(b["date"] == date and b["hour"] == int(hour) for b in data):
                    return self.send_json(409, {"error": "Ce créneau vient d'être réservé par quelqu'un d'autre."})
                b = {"code": "TC-" + secrets.token_hex(3).upper(), "date": date, "hour": int(hour),
                     "name": name[:80], "email": email[:120], "phone": phone[:30]}
                data.append(b)
                save(data)
            return self.send_json(201, public(b))

        if path == "/api/lookup":
            if not EMAIL.match(email):
                return self.send_json(400, {"error": "E-mail invalide."})
            with LOCK:
                found = [public(b) for b in load() if b["email"] == email]
            return self.send_json(200, found)

        if path == "/api/cancel":
            code = str(d.get("code", "")).strip().upper()
            with LOCK:
                data = load()
                rest = [b for b in data if not (b["code"] == code and b["email"] == email)]
                if len(rest) == len(data):
                    return self.send_json(404, {"error": "Réservation introuvable."})
                save(rest)
            return self.send_json(200, {"ok": True})

        self.send_error(404)


if __name__ == "__main__":
    print("Site disponible sur http://localhost:8000  (Ctrl+C pour arrêter)")
    ThreadingHTTPServer(("0.0.0.0", 8000), Handler).serve_forever()
