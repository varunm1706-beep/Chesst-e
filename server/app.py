"""Single-process loopback HTTP service for the Vite build and game API."""
import argparse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import socket
from urllib.parse import parse_qs, urlsplit

from .config import ROOT
from .store import Conflict, GameStore


def player_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-f-]{36}", value):
        raise ValueError("This browser is missing its local player ID.")
    return value


def question_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-z]+-[0-9a-f]{12}", value):
        raise ValueError("This round is missing its question ID.")
    return value


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "dist"), **kwargs)

    def reply(self, body, status=HTTPStatus.OK):
        payload = json.dumps(body, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        url = urlsplit(self.path)
        if not url.path.startswith("/api/"):
            # SimpleHTTPRequestHandler would otherwise list the build directory.
            if url.path != "/" and (ROOT / "dist" / url.path.strip("/")).is_dir():
                return self.send_error(HTTPStatus.NOT_FOUND)
            return super().do_GET()

        params = parse_qs(url.query)
        self.run_api(url.path, {key: values[0] for key, values in params.items()}, "GET")

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 4096:
                raise ValueError("The request body has an invalid size.")
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict):
                raise ValueError("The request body must be an object.")
        except (ValueError, UnicodeError):
            return self.reply({"error": "The request body is invalid."}, HTTPStatus.BAD_REQUEST)

        self.run_api(urlsplit(self.path).path, data, "POST")

    def run_api(self, path, data, method):
        store = self.server.store
        try:
            match method, path:
                case "GET", "/api/overview":
                    result = store.overview(player_id(data.get("player")))
                case "GET", "/api/daily":
                    result = store.daily(player_id(data.get("player")))
                case "GET", "/api/practice":
                    result = store.practice(data.get("mode"), data.get("exclude", "").split(",")[:250])
                case "POST", "/api/practice/answer":
                    result = store.check_practice(question_id(data.get("id")), data.get("guess"))
                case "POST", "/api/daily/answer" | "/api/daily/next":
                    result = store.daily(
                        player_id(data.get("player")), path.rsplit("/", 1)[1],
                        question_id(data.get("id")), data.get("guess"),
                    )
                case _:
                    return self.reply({"error": "This endpoint does not exist."}, HTTPStatus.NOT_FOUND)
        except Conflict as err:
            return self.reply({"error": str(err)}, HTTPStatus.CONFLICT)
        except ValueError as err:
            return self.reply({"error": str(err)}, HTTPStatus.BAD_REQUEST)
        except LookupError as err:
            return self.reply({"error": str(err)}, HTTPStatus.NOT_FOUND)

        return self.reply(result)


class LocalServer(ThreadingHTTPServer):
    # Windows allows multiple SO_REUSEADDR listeners, which can make loopback connections unreliable.
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4173)
    args = parser.parse_args()
    try:
        server = LocalServer(("127.0.0.1", args.port), Handler)
    except OSError as error:
        parser.exit(1, f"Could not listen on port {args.port}: {error}\n")
    server.store = GameStore()
    print(f"Chesstle is ready at http://127.0.0.1:{server.server_port}", flush=True)
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
