"""Loopback helper for watching available TikTok LIVE video.

Public mode does not sign in. The optional account mode uses a separate local
browser session and respects access decisions returned by TikTok. Video is
converted to a temporary HLS playback buffer on this computer.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import webbrowser
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from tiktok_account import AccountError, AccountSession


ROOT = Path(__file__).resolve().parent
HOST = "127.0.0.1"
PORT = 8765
TIKTOK_HOSTS = {"www.tiktok.com", "tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"}
USERNAME = re.compile(r"[A-Za-z0-9._]{1,24}")
ID_RE = re.compile(r"[a-f0-9]{32}")
MEDIA_RE = re.compile(r"(?:index\.m3u8|segment-\d{6,}\.ts)")
MAX_BODY = 4096


class InputError(ValueError):
    pass


def canonical_url(username: str) -> str:
    if not USERNAME.fullmatch(username):
        raise InputError("Deze TikTok-gebruikersnaam is ongeldig.")
    return f"https://www.tiktok.com/@{username}/live"


def parse_tiktok_url(value: str, allow_short: bool = True) -> tuple[str, bool]:
    """Return canonical LIVE URL or a validated TikTok share URL."""
    value = value.strip()
    if USERNAME.fullmatch(value.removeprefix("@")):
        return canonical_url(value.removeprefix("@")), False
    if not value.startswith(("https://", "http://")):
        if re.match(r"(?:www\.|m\.|vm\.|vt\.)?tiktok\.com/", value, re.I):
            value = "https://" + value
        else:
            raise InputError("Plak een TikTok LIVE-link of vul een @gebruikersnaam in.")
    try:
        parsed = urlsplit(value)
        valid = (parsed.scheme in {"https", "http"} and parsed.hostname in TIKTOK_HOSTS
                 and parsed.username is None and parsed.password is None and parsed.port is None)
    except ValueError:
        valid = False
    if not valid:
        raise InputError("Alleen officiële TikTok-links worden ondersteund.")
    match = re.fullmatch(r"/@([A-Za-z0-9._]{1,24})(?:/live)?/?", parsed.path)
    if match:
        return canonical_url(match[1]), False
    if allow_short and (parsed.hostname in {"vm.tiktok.com", "vt.tiktok.com"}
                        or re.fullmatch(r"/t/[A-Za-z0-9_-]+/?", parsed.path)):
        if not re.fullmatch(r"/[A-Za-z0-9_/-]+/?", parsed.path):
            raise InputError("Deze gedeelde TikTok-link is ongeldig.")
        return f"https://{parsed.hostname}{parsed.path}", True
    raise InputError("Gebruik een link naar het TikTok-profiel of de openbare LIVE.")


class TikTokRedirect(HTTPRedirectHandler):
    """Keep share-link resolution inside TikTok's own HTTPS hosts."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urlsplit(newurl)
        if (parsed.scheme != "https" or parsed.hostname not in TIKTOK_HOSTS
                or parsed.username is not None or parsed.password is not None
                or parsed.port is not None):
            raise InputError("De gedeelde link verwijst buiten TikTok.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def resolve_url(value: str) -> str:
    url, short = parse_tiktok_url(value)
    if not short:
        return url
    try:
        opener = build_opener(TikTokRedirect())
        request = Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with opener.open(request, timeout=12) as response:
            resolved = response.geturl()
    except (URLError, TimeoutError, ValueError) as error:
        raise InputError("De gedeelde link kon niet worden geopend. Gebruik https://www.tiktok.com/@naam/live.") from error
    return parse_tiktok_url(resolved, allow_short=False)[0]


def command_path(name: str) -> str | None:
    # Also support a Windows portable binary in the supplied project directory.
    for candidate in (ROOT / f"{name}.exe", ROOT / name):
        if candidate.is_file():
            return str(candidate)
    return shutil.which(name)


def extractor_command() -> tuple[list[str], dict | None]:
    # Prefer the project-local yt-dlp when supplied. This leaves an existing
    # system installation and its dependent programs unchanged.
    dependencies = ROOT / ".deps"
    if (dependencies / "yt_dlp" / "__main__.py").is_file():
        return [sys.executable, "-m", "yt_dlp"], {**os.environ, "PYTHONPATH": str(dependencies)}
    executable = command_path("yt-dlp")
    return ([executable], None) if executable else ([], None)


def streamlink_command() -> tuple[list[str], dict | None]:
    dependencies = ROOT / ".streamlink-deps"
    if (dependencies / "streamlink" / "__init__.py").is_file():
        return [sys.executable, "-m", "streamlink"], {**os.environ, "PYTHONPATH": str(dependencies)}
    executable = command_path("streamlink")
    return ([executable], None) if executable else ([], None)


@dataclass
class Session:
    id: str
    url: str
    folder: Path
    state: str = "starting"
    message: str = "Openbare videobron zoeken…"
    title: str = ""
    username: str = ""
    process: subprocess.Popen | None = None
    cancelled: threading.Event = field(default_factory=threading.Event)
    lock: threading.RLock = field(default_factory=threading.RLock)
    last_seen: float = field(default_factory=time.monotonic)
    mode: str = "public"

    def update(self, **values):
        with self.lock:
            if self.cancelled.is_set():
                return
            for key, value in values.items():
                setattr(self, key, value)

    def snapshot(self):
        with self.lock:
            self.last_seen = time.monotonic()
            return {"state": self.state, "message": self.message, "title": self.title,
                    "username": self.username}

    def touch(self):
        with self.lock:
            self.last_seen = time.monotonic()

    def attach(self, process):
        with self.lock:
            if self.cancelled.is_set():
                terminate(process)
                return False
            self.process = process
            return True

    def stop(self):
        with self.lock:
            self.cancelled.set()
            self.state = "ended"
            self.message = "Weergave gestopt."
            process = self.process
        if process:
            terminate(process)


def terminate(process):
    if process.poll() is None:
        try:
            process.terminate()
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)
        except OSError:
            pass


def stream_format(metadata: dict) -> dict:
    """Select public HTTP media with video and audio, preferring FLV for LIVE."""
    def acceptable(item):
        url = item.get("url")
        if not isinstance(url, str):
            return False
        parsed = urlsplit(url)
        return (parsed.scheme in {"https", "http"} and bool(parsed.hostname)
                and parsed.username is None and parsed.password is None
                and item.get("vcodec") != "none" and item.get("acodec") != "none")

    candidates = [x for x in metadata.get("formats", []) if acceptable(x)]
    if not candidates and acceptable(metadata):
        candidates = [metadata]
    if not candidates:
        raise InputError("Geen publiek afspeelbare videobron gevonden. De LIVE kan offline zijn of toegang vereisen.")

    def score(item):
        proto = str(item.get("protocol", ""))
        flv = item.get("ext") == "flv" or ".flv" in urlsplit(item["url"]).path
        height = item.get("height") or 0
        # Favor reasonably sized combined A/V input. For equal size, prefer FLV.
        return (flv, min(height, 1080), -(max(height - 1080, 0)), item.get("tbr") or 0, "m3u8" in proto)

    return max(candidates, key=score)


def ffmpeg_args(ffmpeg: str, stream: dict, folder: Path) -> list[str]:
    # The extractor may supply media-specific public headers. Never forward cookies
    # or authentication credentials to this media process.
    headers = stream.get("http_headers") or {}
    options = []
    extra_headers = []
    for key in ("User-Agent", "Referer", "Origin"):
        value = headers.get(key)
        if isinstance(value, str) and "\r" not in value and "\n" not in value:
            if key == "User-Agent":
                options += ["-user_agent", value]
            else:
                extra_headers.append(f"{key}: {value}\r\n")
    if extra_headers:
        options += ["-headers", "".join(extra_headers)]
    # Re-encode to browser-compatible H.264/AAC with regular keyframes.
    # Segments are held briefly for playback and are removed after the session.
    return [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin",
            "-rw_timeout", "18000000", *options, "-i", stream["url"],
            "-map", "0:v:0", "-map", "0:a:0?", "-vf", r"scale=-2:min(ih\,720)",
            "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency",
            "-pix_fmt", "yuv420p", "-g", "60", "-keyint_min", "60", "-sc_threshold", "0",
            "-c:a", "aac", "-b:a", "128k", "-f", "hls", "-hls_time", "2",
            "-hls_list_size", "6", "-hls_delete_threshold", "2",
            "-hls_flags", "delete_segments+independent_segments+temp_file+omit_endlist",
            "-hls_segment_filename", str(folder / "segment-%06d.ts"), str(folder / "index.m3u8")]


def extract_failure(stderr: str) -> str:
    detail = stderr.lower()
    if any(fragment in detail for fragment in ("could not resolve host", "getaddrinfo failed", "name resolution",
                                                "dns servers", "network is unreachable", "timed out")):
        return "De lokale helper kan TikTok niet bereiken. Controleer je internetverbinding en DNS."
    if "captcha" in detail or "verify" in detail or "challenge" in detail:
        return "TikTok toont een verificatie. Deze openbare LIVE kan momenteel niet worden geopend."
    if "not currently live" in detail or "not live" in detail or "offline" in detail:
        return "Geen openbare LIVE-videobron gevonden. Het account kan offline zijn, of TikTok geeft de bron niet vrij."
    if any(fragment in detail for fragment in ("login", "sign in", "private", "age-restricted", "age restricted")):
        return "TikTok staat openbare toegang tot deze LIVE momenteel niet toe."
    return "De openbare videobron kon niet worden opgehaald. Controleer of de LIVE actief is en probeer opnieuw."


def run_session(session: Session, ytdlp: list[str], extractor_env: dict | None, ffmpeg: str,
                account: AccountSession | None = None):
    process = None
    try:
        url = resolve_url(session.url)
        username = url.split("/@", 1)[1].split("/", 1)[0]
        session.update(username=username)
        if session.cancelled.is_set():
            return
        stream = None
        if account is not None:
            session.update(message="TikTok-videobron ophalen met je toegelaten account.")
            stream = account.resolve(username)
            if not isinstance(stream, dict) or not stream.get("url"):
                raise InputError("TikTok geeft geen afspeelbare bron vrij voor dit account.")
            session.update(title=str(stream.get("title") or "")[:180])
            if session.cancelled.is_set():
                return
        streamlink, streamlink_env = streamlink_command()
        if stream is None and streamlink:
            process = subprocess.Popen([*streamlink, "--no-config", "--loglevel", "error", "--stream-url",
                                        "--http-timeout", "12", url, "best"],
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                       encoding="utf-8", errors="replace", env=streamlink_env)
            if not session.attach(process):
                return
            try:
                output, _error = process.communicate(timeout=32)
                direct = output.strip()
                parsed = urlsplit(direct)
                if (process.returncode == 0 and parsed.scheme in {"http", "https"} and parsed.hostname
                        and not any(char.isspace() for char in direct)):
                    stream = {"url": direct}
            except (subprocess.TimeoutExpired, ValueError):
                terminate(process)
            if session.cancelled.is_set():
                return
        if stream is None:
            session.update(message="Alternatieve openbare videobron zoeken…")
            process = subprocess.Popen([*ytdlp, "--ignore-config", "--no-cookies", "--no-cookies-from-browser",
                                    "--no-playlist", "--no-warnings", "--skip-download", "--dump-single-json",
                                    "--socket-timeout", "12", "--", url],
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   encoding="utf-8", errors="replace", env=extractor_env)
            if not session.attach(process):
                return
            try:
                output, error = process.communicate(timeout=40)
            except subprocess.TimeoutExpired:
                terminate(process)
                raise InputError("TikTok reageert te traag. Controleer de verbinding en probeer opnieuw.")
            if session.cancelled.is_set():
                return
            if process.returncode:
                raise InputError(extract_failure(error))
            metadata = json.loads(output)
            if metadata.get("is_live") is False:
                raise InputError("Geen openbare LIVE-videobron gevonden.")
            stream = stream_format(metadata)
            if not stream.get("http_headers") and metadata.get("http_headers"):
                stream = {**stream, "http_headers": metadata["http_headers"]}
            session.update(title=str(metadata.get("title") or "")[:180])
        session.update(message="Videospeler voorbereiden…")
        if session.cancelled.is_set():
            return
        process = subprocess.Popen(ffmpeg_args(ffmpeg, stream, session.folder),
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not session.attach(process):
            return
        playlist = session.folder / "index.m3u8"
        deadline = time.monotonic() + 40
        ready = False
        while not session.cancelled.is_set():
            if not ready and playlist.exists():
                ready = True
                session.update(state="ready", message="Videostream beschikbaar voor je TikTok-account." if account else "Openbare videostream beschikbaar.")
            exit_code = process.poll()
            if exit_code is not None:
                if ready:
                    session.update(state="ended", message="De verbinding met de LIVE is beëindigd.")
                else:
                    session.update(state="error", message="De videobron kon niet worden afgespeeld. Probeer opnieuw.")
                return
            if not ready and time.monotonic() > deadline:
                raise InputError("De speler ontving niet tijdig video. Probeer de LIVE opnieuw te openen.")
            with session.lock:
                inactive = time.monotonic() - session.last_seen > 90
            if inactive:
                session.update(state="ended", message="De speler is gestopt wegens inactiviteit.")
                return
            session.cancelled.wait(0.35)
    except (InputError, AccountError) as error:
        session.update(state="error", message=str(error))
    except (OSError, ValueError, TypeError):
        session.update(state="error", message="De lokale speler kon deze videobron niet verwerken.")
    finally:
        if process is not None:
            terminate(process)
        shutil.rmtree(session.folder, ignore_errors=True)


class ViewerServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def server_bind(self):
        # Windows can otherwise permit multiple helpers on the same TCP port.
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def __init__(self, address, origins):
        super().__init__(address, Handler)
        self.origins = origins
        self.sessions: dict[str, Session] = {}
        self.session_lock = threading.RLock()
        self.temp = tempfile.TemporaryDirectory(prefix="public-live-viewer-")
        self.account = AccountSession()

    def start_stream(self, value, mode="public"):
        # Validate before stopping the active stream. Share URLs are resolved in
        # the worker thread so the HTTP request returns quickly.
        url, _ = parse_tiktok_url(value)
        if not isinstance(mode, str) or mode not in {"public", "authenticated"}:
            raise InputError("Deze kijkmodus is ongeldig.")
        account = self.account if mode == "authenticated" else None
        if account and account.status().get("state") != "ready":
            raise InputError("Verbind eerst je TikTok-account via de officiële aanmeldpagina.")
        yt_dlp, extractor_env = extractor_command()
        ffmpeg = command_path("ffmpeg")
        if not ffmpeg or (not account and not yt_dlp):
            raise InputError("Installeer yt-dlp en FFmpeg of plaats de programma's naast server.py.")
        with self.session_lock:
            for old in self.sessions.values():
                old.stop()
            identifier = uuid.uuid4().hex
            folder = Path(self.temp.name) / identifier
            folder.mkdir()
            session = Session(identifier, url, folder, mode=mode)
            self.sessions[identifier] = session
            # Keep recent status entries for open tabs; delete their video buffers.
            for previous, old in list(self.sessions.items()):
                if previous != identifier:
                    shutil.rmtree(old.folder, ignore_errors=True)
            while len(self.sessions) > 5:
                self.sessions.pop(next(iter(self.sessions)))
            threading.Thread(target=run_session, args=(session, yt_dlp, extractor_env, ffmpeg, account), daemon=True).start()
            return identifier

    def get_session(self, identifier):
        with self.session_lock:
            return self.sessions.get(identifier) if ID_RE.fullmatch(identifier) else None

    def stop_stream(self, identifier):
        with self.session_lock:
            session = self.get_session(identifier)
            if session:
                session.stop()
                shutil.rmtree(session.folder, ignore_errors=True)
            return bool(session)

    def cleanup(self):
        with self.session_lock:
            for session in self.sessions.values():
                session.stop()
            self.temp.cleanup()
        self.account.close()

    def logout_account(self):
        with self.session_lock:
            for session in self.sessions.values():
                if session.mode == "authenticated":
                    session.stop()
                    shutil.rmtree(session.folder, ignore_errors=True)
        return self.account.logout()


class Handler(BaseHTTPRequestHandler):
    server: ViewerServer

    def log_message(self, _format, *args):
        # Do not log stream IDs, URLs, or playback requests.
        pass

    def allowed(self):
        host = self.headers.get("Host", "").lower()
        if host not in {f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}"}:
            return False
        origin = self.headers.get("Origin")
        return origin is None or origin in self.server.origins

    def send_bytes(self, status, data, content_type):
        self.send_response(status)
        origin = self.headers.get("Origin")
        if origin in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", content_type)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def send_json(self, status, payload):
        self.send_bytes(status, json.dumps(payload, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def do_OPTIONS(self):
        if not self.allowed():
            return self.send_json(403, {"message": "Deze website is niet gekoppeld aan de lokale speler."})
        self.send_response(204)
        origin = self.headers.get("Origin")
        if origin in self.server.origins:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        if not self.allowed():
            return self.send_json(403, {"message": "Deze website is niet gekoppeld aan de lokale speler."})
        path = urlsplit(self.path).path
        if path == "/api/health":
            return self.send_json(200, {"ok": True, "yt_dlp": bool(extractor_command()[0]),
                                        "ffmpeg": bool(command_path("ffmpeg"))})
        if path == "/api/account/status":
            return self.send_json(200, self.server.account.status())
        if path.startswith("/api/status/"):
            identifier = path.removeprefix("/api/status/")
            session = self.server.get_session(identifier)
            if not session:
                return self.send_json(404, {"state": "error", "message": "Deze sessie bestaat niet meer."})
            return self.send_json(200, session.snapshot())
        if path.startswith("/media/"):
            parts = path.split("/")
            if len(parts) != 4 or not MEDIA_RE.fullmatch(parts[3]):
                return self.send_json(404, {"message": "Bestand niet gevonden."})
            session = self.server.get_session(parts[2])
            if not session:
                return self.send_json(404, {"message": "Sessie niet gevonden."})
            session.touch()
            try:
                data = (session.folder / parts[3]).read_bytes()
            except OSError:
                return self.send_json(404, {"message": "Videosegment is niet beschikbaar."})
            return self.send_bytes(200, data, "application/vnd.apple.mpegurl" if parts[3].endswith(".m3u8") else "video/mp2t")
        files = {"/": "local.html", "/local.html": "local.html", "/index.html": "index.html", "/browser.js": "browser.js", "/browser.css": "browser.css", "/app.js": "app.js",
                 "/public-live.js": "public-live.js", "/playback.js": "playback.js",
                 "/account.js": "account.js", "/styles.css": "styles.css"}
        if path in files:
            filename = ROOT / files[path]
            try:
                data = filename.read_bytes()
            except OSError:
                return self.send_json(404, {"message": "Websitebestand niet gevonden."})
            mime = mimetypes.guess_type(filename)[0] or "text/plain"
            return self.send_bytes(200, data, mime + "; charset=utf-8")
        return self.send_json(404, {"message": "Pagina niet gevonden."})

    def do_POST(self):
        if not self.allowed():
            return self.send_json(403, {"message": "Deze website is niet gekoppeld aan de lokale speler."})
        if self.headers.get_content_type() != "application/json":
            return self.send_json(415, {"message": "Ongeldig verzoek."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_BODY:
                raise ValueError()
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError()
        except (ValueError, UnicodeError):
            return self.send_json(400, {"message": "Ongeldig verzoek."})
        if self.path == "/api/start":
            value = payload.get("url")
            if not isinstance(value, str):
                return self.send_json(400, {"message": "Voer een TikTok LIVE-link in."})
            try:
                identifier = self.server.start_stream(value, payload.get("mode", "public"))
            except InputError as error:
                return self.send_json(400, {"message": str(error)})
            return self.send_json(202, {"id": identifier})
        if self.path == "/api/account/login":
            email = payload.get("email")
            if email is not None and (not isinstance(email, str) or len(email) > 254 or
                                      not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip())):
                return self.send_json(400, {"message": "Voer een geldig TikTok-e-mailadres in of laat het veld leeg."})
            try:
                return self.send_json(200, self.server.account.start_login(email.strip() if email else None))
            except AccountError as error:
                return self.send_json(400, {"message": str(error)})
        if self.path == "/api/account/logout":
            return self.send_json(200, self.server.logout_account())
        if self.path == "/api/stop":
            identifier = payload.get("id")
            if not isinstance(identifier, str) or not self.server.stop_stream(identifier):
                return self.send_json(404, {"message": "Sessie niet gevonden."})
            return self.send_json(200, {"ok": True})
        return self.send_json(404, {"message": "Pagina niet gevonden."})


def site_origin(value: str) -> str:
    parsed = urlsplit(value.rstrip("/"))
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username is not None or
            parsed.password is not None or parsed.path or parsed.query or parsed.fragment):
        raise argparse.ArgumentTypeError("Gebruik alleen het HTTPS-domein, bijvoorbeeld https://jouwnaam.github.io")
    return f"https://{parsed.netloc}"


def main():
    parser = argparse.ArgumentParser(description="Lokale videospeler voor openbare TikTok LIVE-streams.")
    parser.add_argument("--open", action="store_true", help="Open de lokale pagina in je browser.")
    parser.add_argument("--site-origin", type=site_origin, action="append", default=[],
                        help="Optioneel: exacte HTTPS-origin van je eigen GitHub Pages-site.")
    args = parser.parse_args()
    origins = {f"http://{HOST}:{PORT}", f"http://localhost:{PORT}", *args.site_origin}
    server = ViewerServer((HOST, PORT), origins)
    print(f"Live Viewer is klaar: http://{HOST}:{PORT}/", flush=True)
    print("Sluit dit venster om de lokale speler te stoppen.", flush=True)
    if not extractor_command()[0] or not command_path("ffmpeg"):
        print("Let op: yt-dlp en/of FFmpeg ontbreken.", flush=True)
    try:
        if args.open:
            threading.Timer(0.5, lambda: webbrowser.open(f"http://{HOST}:{PORT}/")).start()
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.cleanup()
        server.server_close()


if __name__ == "__main__":
    main()
