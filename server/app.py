"""Loopback app. Set CHESSTLE_ORIGIN to the public HTTPS origin behind a trusted proxy."""
import argparse
import errno
from collections import defaultdict, deque
from http.cookies import SimpleCookie, CookieError
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import secrets
import socket
import threading
import time
from urllib.parse import urlsplit

from .admin_key import authenticate, authorized, digest
from .catalog import prepare_pools, refresh_levels, request_practice, search
from .config import MODE_IDS, ROOT
from .database import audit, Conflict, transaction
from .publishing import manage
from .store import GameStore

limits = defaultdict(deque)
guard = threading.Lock()


def allowed(key, limit, period=60):
    now = time.monotonic()
    with guard:
        events = limits[key]
        while events and events[0] < now-period:
            events.popleft()
        if len(events) >= limit:
            return False
        events.append(now)
        return True


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "dist"), **kwargs)

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def end_headers(self):
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Referrer-Policy","no-referrer")
        self.send_header("Content-Security-Policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:")
        super().end_headers()

    def reply(self, body, status=200, cookie=None):
        payload = json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        if cookie:
            name, value, age = cookie
            secure = "; Secure" if self.server.origin.startswith("https://") else ""
            prefix = "__Host-" if secure else ""
            self.send_header("Set-Cookie",f"{prefix}{name}={value}; Path=/; Max-Age={age}; HttpOnly; SameSite=Strict{secure}")
        self.end_headers()
        self.wfile.write(payload)

    def list_directory(self, path):
        self.send_error(404)

    def do_GET(self):
        if urlsplit(self.path).path in ("/admin","/admin/"):
            self.path = "/index.html"
        return super().do_GET()

    def do_POST(self):
        origin = self.server.origin
        if (self.headers.get("Origin") != origin or self.headers.get("Host") != urlsplit(origin).netloc
            or self.headers.get_content_type() != "application/json" or self.headers.get("X-Chesstle") != "1"):
            return self.reply({"error":"Same-origin JSON requests only."},403)
        path = urlsplit(self.path).path
        ip = self.client_address[0]
        if not allowed((ip,"requests"),240) or (path == "/api/admin/login" and not allowed((ip,"login"),6,300)):
            return self.reply({"error":"Too many requests. Try again later."},429)
        try:
            size = int(self.headers.get("Content-Length","0"))
            if not 0 < size <= 16384:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            if not isinstance(data,dict):
                raise ValueError
            cookies = SimpleCookie()
            cookies.load(self.headers.get("Cookie",""))
            prefix = "__Host-" if origin.startswith("https://") else ""
            def cookie(name):
                item = cookies.get(prefix+name)
                return item.value if item else ""
            token = cookie("control")
            def check(db):
                if not authorized(db,token):
                    raise PermissionError
            if path == "/api/admin/login":
                with transaction(True) as db:
                    session = authenticate(db,data.get("key"))
                if not session:
                    raise PermissionError
                return self.reply({},cookie=("control",session,3600))
            if path == "/api/admin":
                with transaction(True) as db:
                    check(db)
                    if data.get("action")=="logout":
                        db.execute("DELETE FROM session WHERE digest=?",(digest(token),))
                        audit(db,"logout")
                        result = None
                    else:
                        result = manage(db,data)
                return self.reply(result or {},cookie=("control","",0) if result is None else None)
            if path == "/api/admin/search":
                return self.reply(search(data,check))
            raw = cookie("player")
            issue = None
            if not raw:
                raw = secrets.token_urlsafe(32)
                issue = ("player",raw,31536000)
            player = digest(raw)
            store = self.server.store
            uid = data.get("id","")
            if not isinstance(uid,str) or len(uid)>64:
                raise ValueError
            match path:
                case "/api/overview":
                    result = store.overview(player)
                case "/api/daily":
                    result = store.daily(player)
                case "/api/practice":
                    mode = data.get("mode")
                    if mode in MODE_IDS and os.getenv("CHESSTLE_QA") != "1":
                        request_practice(mode)
                    result = store.practice(player,mode)
                case "/api/practice/answer":
                    result = store.check_practice(player,uid,data.get("guess"))
                case "/api/daily/answer" | "/api/daily/next":
                    result = store.daily(player,path.rsplit("/",1)[1],uid,data.get("guess"))
                case "/api/mate":
                    if not allowed((ip,"mate"),20):
                        return self.reply({"error":"Please wait before requesting more analysis."},429)
                    result = store.explore(player,uid,data.get("moves"))
                case _:
                    return self.reply({"error":"Unknown endpoint."},404)
            return self.reply(result,cookie=issue)
        except PermissionError:
            return self.reply({"error":"Administrator sign-in required."},401)
        except Conflict as err:
            return self.reply({"error":str(err)},409)
        except (ValueError,LookupError) as err:
            return self.reply({"error":str(err) or "Invalid request."},400)
        except (CookieError,TypeError,RecursionError):
            return self.reply({"error":"Invalid request."},400)
        except Exception:
            return self.reply({"error":"Request failed. Check database and engine configuration."},500)


class LocalServer(ThreadingHTTPServer):
    # Windows allows multiple SO_REUSEADDR listeners, which can make loopback connections unreliable.
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, help="Loopback port (default: 4173, or an available port if busy)")
    args = parser.parse_args()
    port = 4173 if args.port is None else args.port
    try:
        server = LocalServer(("127.0.0.1", port), Handler)
    except OSError as error:
        busy = error.errno == errno.EADDRINUSE or getattr(error, "winerror", None) in (10013, 10048)
        if args.port is not None or not busy or os.getenv("CHESSTLE_ORIGIN"):
            parser.exit(1, f"Could not listen on port {port}: {error}\n")
        try:
            server = LocalServer(("127.0.0.1", 0), Handler)
        except OSError as fallback_error:
            parser.exit(1, f"Could not find an available loopback port: {fallback_error}\n")
        print(f"Port {port} is busy; using {server.server_port} instead.", flush=True)
    server.origin = os.getenv("CHESSTLE_ORIGIN",f"http://127.0.0.1:{server.server_port}").rstrip("/")
    if not server.origin.startswith(("https://","http://127.0.0.1:","http://localhost:")):
        parser.error("Use an HTTPS origin or loopback.")
    server.store = GameStore()
    refresh_levels()
    if os.getenv("CHESSTLE_QA") != "1":
        threading.Thread(target=prepare_pools, daemon=True, name="puzzle-preparation").start()
    print(f"Chesstle is ready at http://127.0.0.1:{server.server_port}", flush=True)
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
