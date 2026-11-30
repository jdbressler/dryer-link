#!/usr/bin/env python3
"""Shows a Dryer Link module's status page in a browser, without a module.

  python3 tools/status_preview.py [PORT] [--test-build] [--hours N]

  http://127.0.0.1:8642/             Dryer Link's own status page (components/dryer_link/status.html), switched to
                                     talk to a module, exactly as the firmware build embeds it
  http://127.0.0.1:8642/?esphome=1   ESPHome's own page, as on a module. It is read from the firmware build's sources,
                                     so build the firmware once first (esphome compile dryer-link.yaml)

What answers the page here is a stand-in for the module: the entities of dryer-link.yaml as a dryer like the
GTD65GBSJ3WS ends up with them after learning, with pretend readings, sent in the format of ESPHome 2026.10.2's
web_server.cpp. The switch and the buttons answer the way a module would; nothing real is behind them. A password
set on the page is asked for afterwards, as on a module (here with the simpler "Basic" login; a module uses "Digest").
--test-build behaves like dryer-link-test.yaml: no login, and the module does not install updates by itself.

The firmware's own rules for these addresses (who is let in, what is served where) are not tested here but in
tests/host/sim.cpp. This file is for looking at the page and for tests/host/status-live.js.

It listens on this computer only (127.0.0.1) and stops by itself after --hours (default 2).
"""
import base64
import gzip
import json
import queue
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
COMPONENT = ROOT / "components" / "dryer_link"
STOCK_PAGE = [ROOT / ".esphome" / "build" / name / "src" / "esphome" / "components" / "web_server" / "server_index_v3.h"
              for name in ("dryer-link", "dryer-link-test")]

NONE, CONFIG, DIAGNOSTIC = 0, 1, 2  # ESPHome's entity categories, as the page receives them
START = time.time()
BOOTED_AGO = 3 * 3600 + 41 * 60  # the pretend module has been up this long when the preview starts
MODULE = {"password": "", "login": True, "auto_update": True, "version": "0.2.0"}


def own_page() -> bytes:
    page = (COMPONENT / "status.html").read_text(encoding="utf-8")
    assert page.count("const LIVE = false;") == 1, "status.html must contain its LIVE switch exactly once"
    return page.replace("const LIVE = false;", "const LIVE = true;").encode("utf-8")  # pictures: fetched from /pictures/


def stock_page():
    header = next((h for h in STOCK_PAGE if h.is_file()), None)
    if header is None:
        return None
    src = header.read_text()
    start = src.index("INDEX_GZ[] PROGMEM = {")
    return gzip.decompress(bytes(int(x, 16) for x in re.findall(r"0x[0-9a-fA-F]{2}", src[start : src.index("};", start)])))


def uptime() -> int:
    return int(time.time() - START) + BOOTED_AGO


def sensor(name, value, decimals=0, uom="", icon="", category=NONE):
    return {"domain": "sensor", "name": name, "value": value, "decimals": decimals, "uom": uom, "icon": icon, "category": category}


def text(name, value, icon="", category=NONE):
    return {"domain": "text_sensor", "name": name, "value": value, "icon": icon, "category": category}


def binary(name, value, icon="", category=NONE):
    return {"domain": "binary_sensor", "name": name, "value": value, "icon": icon, "category": category}


# In the order a module lists them: binary sensors, sensors, switches, buttons, text sensors, updates.
# Left out, as on the module: what a GTD65GBSJ3WS does not have (Dryness Level, Heat Level, Cycles Run, Damp Alert,
# Blocked Vent, Extended Tumble Option).
ENTITIES = [
    binary("Bus Connected", True, category=DIAGNOSTIC),
    binary("Door", False),
    binary("Cycle Complete", False, "mdi:check-circle-outline"),
    sensor("Remaining Time", 34, 0, "min", "mdi:timer-outline"),
    sensor("Delay Remaining", 0, 0, "min", "mdi:timer-sand"),
    sensor("WiFi Signal", -58, 0, "dBm", category=DIAGNOSTIC),
    sensor("Uptime", uptime(), 0, "s", "mdi:timer-outline", DIAGNOSTIC),
    sensor("Module Temperature", 41.3, 1, "°C", category=DIAGNOSTIC),
    sensor("Free Memory", 187452, 0, "B", "mdi:counter", DIAGNOSTIC),
    sensor("Loop Time", 23, 0, "ms", "mdi:timer-outline", DIAGNOSTIC),
    sensor("Bus Checksum Errors", 2, 0, "", "mdi:alert-circle-outline", DIAGNOSTIC),
    sensor("Bus Requests Unanswered", 0, 0, "", "mdi:help-circle-outline", DIAGNOSTIC),
    {"domain": "switch", "name": "Extended Tumble", "value": False, "icon": "mdi:rotate-3d-variant", "category": NONE},
    {"domain": "button", "name": "Restart", "icon": "mdi:restart", "category": DIAGNOSTIC},
    {"domain": "button", "name": "Stop", "icon": "mdi:stop", "category": NONE},
    text("State", "Running", "mdi:tumble-dryer"),
    text("Phase", "Drying", "mdi:progress-clock"),
    text("Cycle", "Cottons", "mdi:tumble-dryer"),
    text("Cycle Type", "Sensor Dry", "mdi:water-percent"),
    text("Model", "GTD65GBSJ3WS", category=DIAGNOSTIC),
    text("Serial Number", "AB123456C", category=DIAGNOSTIC),
    text("Bus Address", "0x2B", "mdi:map-marker", DIAGNOSTIC),
    text("IP Address", "192.168.1.57", category=DIAGNOSTIC),
    text("Last Restart Reason", "power-on event", "mdi:restart", DIAGNOSTIC),
    # A newer release is at the update address, and the dryer is running, so the module is waiting to install it.
    {"domain": "update", "name": "Firmware", "state": "UPDATE AVAILABLE", "value": "0.2.1", "icon": "", "category": NONE},
]
BY_ID = {f"{e['domain']}/{e['name']}": e for e in ENTITIES}


def as_json(e: dict, detail: bool) -> str:
    """One entity the way web_server.cpp writes it: the short form for a change, the long form when a page connects."""
    d = e["domain"]
    out = {"id": f"{d}/{e['name']}"}
    if detail:
        out.update({"domain": d, "name": e["name"], "icon": e["icon"], "entity_category": e["category"]})
    if d == "sensor":
        v = e["value"]
        out["value"] = v
        out["state"] = f"{v:.{e['decimals']}f}" + (f" {e['uom']}" if e["uom"] else "")
        if detail and e["uom"]:
            out["uom"] = e["uom"]
    elif d == "text_sensor":
        out["value"] = out["state"] = e["value"]
    elif d in ("binary_sensor", "switch"):
        out["value"] = e["value"]
        out["state"] = "ON" if e["value"] else "OFF"
        if detail and d == "switch":
            out["assumed_state"] = False
    elif d == "update":
        out["value"] = e["value"]
        out["state"] = e["state"]
        if detail:
            out.update({"current_version": MODULE["version"], "title": "Dryer Link", "summary": f"Dryer Link {e['value']}",
                        "release_url": f"https://github.com/jdbressler/dryer-link/releases/tag/v{e['value']}"})
    return json.dumps(out, ensure_ascii=False, separators=(",", ":"))


clients = []
clients_lock = threading.Lock()


def send_all(event: str, data: str) -> None:
    with clients_lock:
        for q in clients:
            q.put((event, data))


def changed(entity_id: str, **fields) -> None:
    BY_ID[entity_id].update(fields)
    send_all("state", as_json(BY_ID[entity_id], False))


def log(level: str, tag: str, message: str) -> None:
    colour = {"I": "\033[0;32m", "W": "\033[0;33m", "D": "\033[0;36m"}[level]
    send_all("log", f"{colour}[{level}][{tag}]: {message}\033[0m")


def pretend_module() -> None:
    """Readings that move the way a module's do: uptime every minute, the cycle's time counting down."""
    tick = 0
    while True:
        time.sleep(10)
        tick += 1
        send_all("ping", json.dumps({"uptime": uptime()}))
        if tick % 2 == 0:
            changed("sensor/WiFi Signal", value=-58 + (tick // 2) % 3 - 1)
        if tick % 6 == 0:
            changed("sensor/Uptime", value=uptime())
            changed("sensor/Loop Time", value=21 + tick % 5)
            changed("sensor/Free Memory", value=187452 - 64 * (tick % 4))
            left = BY_ID["sensor/Remaining Time"]["value"]
            if BY_ID["text_sensor/State"]["value"] == "Running" and left > 1:
                changed("sensor/Remaining Time", value=left - 1)


class Handler(BaseHTTPRequestHandler):
    server_version = "dryer-link-status-preview"

    def log_message(self, *args):  # quiet
        pass

    def plain(self, code: int, body, kind: str = "text/plain; charset=utf-8", extra=()):
        data = body if isinstance(body, bytes) else body.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for name, value in extra:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def let_in(self) -> bool:
        """The owner's login, once they have chosen a password. Asks the browser for it when it is missing."""
        if not (MODULE["password"] and MODULE["login"]):
            return True
        want = "Basic " + base64.b64encode(("admin:" + MODULE["password"]).encode()).decode()
        if self.headers.get("Authorization", "") == want:
            return True
        self.plain(401, "", extra=[("WWW-Authenticate", 'Basic realm="Login Required"')])
        return False

    def do_GET(self):
        url = urlparse(self.path)
        path, query = url.path, parse_qs(url.query, keep_blank_values=True)
        if not self.let_in():
            return
        if path == "/" and "esphome" in query:
            page = stock_page()
            if page is None:
                self.plain(404, "ESPHome's own page was not found. Build the firmware once first: esphome compile dryer-link.yaml")
            else:
                self.plain(200, page, "text/html")
        elif path == "/":
            self.plain(200, own_page(), "text/html")
        elif path.startswith("/pictures/") and re.fullmatch(r"/pictures/\w+\.webp", path) and (COMPONENT / path[1:]).is_file():
            self.plain(200, (COMPONENT / path[1:]).read_bytes(), "image/webp")
        elif path == "/events":
            self.events()
        elif path == "/dl/status":
            secured = bool(MODULE["password"])
            self.plain(200, json.dumps({"name": "dryer-link-3fa2c4", "fw": MODULE["version"], "hotspot": False, "secured": secured,
                                        "login": secured and MODULE["login"], "auto_update": MODULE["auto_update"]}), "application/json")
        elif path == "/dl/password":
            new = query.get("new", [""])[0]
            if not self.headers.get("X-Dryer-Link"):
                self.plain(403, "Only from Dryer Link's own pages")
            elif new and not (8 <= len(new) <= 63 and all(0x21 <= ord(c) <= 0x7E for c in new)):
                self.plain(400, "A password is 8 to 63 characters, without spaces")
            else:
                MODULE["password"] = new
                self.plain(200, "{}", "application/json")
        elif path == "/dl/report":
            self.plain(200, f"Dryer Link report\nmodule dryer-link-3fa2c4 (a stand-in, not a module), firmware {MODULE['version']}\nmodel: GTD65GBSJ3WS\n")
        else:
            self.send_error(404)

    def events(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        q = queue.Queue()
        try:
            config = {"title": "Dryer Link 3fa2c4", "comment": f"Dryer Link {MODULE['version']} on OnionStraws Rev 2.2 mod1", "ota": False,
                      "log": True, "lang": "en", "uptime": uptime()}
            self.wfile.write(f"retry: 30000\nid: {uptime() * 1000}\nevent: ping\ndata: {json.dumps(config)}\n\n".encode())
            for e in ENTITIES:
                self.wfile.write(f"event: state\ndata: {as_json(e, True)}\n\n".encode())
            self.wfile.flush()
            with clients_lock:
                clients.append(q)
            while True:
                event, data = q.get()
                self.wfile.write(f"id: {uptime() * 1000}\nevent: {event}\ndata: {data}\n\n".encode())
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            with clients_lock:
                if q in clients:
                    clients.remove(q)

    def do_POST(self):
        if not self.let_in():
            return
        parts = [unquote(p) for p in urlparse(self.path).path.split("/") if p]
        if len(parts) != 3 or f"{parts[0]}/{parts[1]}" not in BY_ID:
            self.send_error(404)
            return
        entity_id, action = f"{parts[0]}/{parts[1]}", parts[2]
        if parts[0] == "switch" and action in ("turn_on", "turn_off", "toggle"):
            changed(entity_id, value=action == "turn_on" or (action == "toggle" and not BY_ID[entity_id]["value"]))
        elif entity_id == "button/Stop" and action == "press":
            changed("text_sensor/State", value="Idle")
            changed("text_sensor/Phase", value="Not Running")
            changed("sensor/Remaining Time", value=0)
            log("I", "preview", "Stop pressed. This is a stand-in for the module: no dryer was stopped.")
        elif entity_id == "button/Restart" and action == "press":
            log("I", "preview", "Restart pressed. This is a stand-in for the module: nothing restarted.")
        elif entity_id == "update/Firmware" and action == "install":
            changed(entity_id, state="INSTALLING")
            log("I", "dryer_link", "Installing firmware %s (try 1)" % BY_ID[entity_id]["value"])

            def done():  # a module would restart here and send everything again
                MODULE["version"] = BY_ID[entity_id]["value"]
                BY_ID[entity_id]["state"] = "NO UPDATE"
                send_all("state", as_json(BY_ID[entity_id], True))

            threading.Timer(2.0, done).start()
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()


def main() -> int:
    args = sys.argv[1:]
    port, hours = 8642, 2.0
    while args:
        a = args.pop(0)
        if a == "--hours":
            hours = float(args.pop(0))
        elif a == "--test-build":
            MODULE.update(login=False, auto_update=False, version="0.0.0-test")
        else:
            port = int(a)
    own_page()  # fail now, not on the first request, if the page is not what the build expects
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    threading.Thread(target=pretend_module, daemon=True).start()
    stop = threading.Timer(hours * 3600, server.shutdown)
    stop.daemon = True
    stop.start()
    print(f"Status page preview on http://127.0.0.1:{port}/  (ESPHome's own page: /?esphome=1); stops by itself in {hours:g} h", flush=True)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
