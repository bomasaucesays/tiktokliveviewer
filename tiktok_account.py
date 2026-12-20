"""Opt-in local TikTok account session for authorized LIVE playback.

The browser is isolated from the user's existing browser profiles. The user
signs in and completes any verification directly on TikTok. Only TikTok room
metadata is requested. Cookies and other credentials stay in the temporary
browser context, and no live room or chat is opened by this module.
"""
from __future__ import annotations

import json
import os
import queue
import re
import shutil
import tempfile
import threading
from concurrent.futures import Future, TimeoutError as FutureTimeout
from pathlib import Path
from urllib.parse import urlsplit


LOGIN_URL = "https://www.tiktok.com/login"
EMAIL_LOGIN_URL = "https://www.tiktok.com/login/phone-or-email/email"
ROOM_INFO_URL = "https://webcast.tiktok.com/webcast/room/info_by_user/"
USERNAME = re.compile(r"[A-Za-z0-9._]{1,24}")
EMAIL = re.compile(r"[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+")
MEDIA_DOMAINS = (
    "tiktokcdn.com",
    "tiktokcdn-us.com",
    "tiktokcdn-eu.com",
    "tiktokcdn.net",
    "tiktokv.com",
    "tiktokv.us",
)


class AccountError(RuntimeError):
    """A safe, user-facing error which contains no authentication data."""


def _media_url(value: object, kind: str) -> str | None:
    if not isinstance(value, str) or not value or any(ch.isspace() for ch in value):
        return None
    try:
        parsed = urlsplit(value)
        hostname = (parsed.hostname or "").lower()
        if (
            parsed.scheme != "https"
            or parsed.username is not None
            or parsed.password is not None
            or parsed.port is not None
            or parsed.fragment
            or not any(hostname == d or hostname.endswith("." + d) for d in MEDIA_DOMAINS)
        ):
            return None
        extension = ".m3u8" if kind == "hls" else ".flv"
        if not parsed.path.lower().endswith(extension):
            return None
    except ValueError:
        return None
    return value


def _stream_candidates(stream: dict, kind: str) -> list[str]:
    candidates: list[str] = []
    direct = stream.get(kind + "_pull_url")
    if isinstance(direct, dict):
        values = list(direct.values())
    else:
        values = [direct]
    for candidate in values:
        checked = _media_url(candidate, kind)
        if checked:
            candidates.append(checked)
    if kind == "hls":
        extra = stream.get("hls_pull_url_map")
        if isinstance(extra, dict):
            candidates.extend(
                checked
                for value in extra.values()
                if (checked := _media_url(value, kind))
            )
    # TikTok may include the transcodes in a JSON string in the room metadata.
    sdk = stream.get("live_core_sdk_data")
    if isinstance(sdk, dict):
        pull = sdk.get("pull_data")
        if isinstance(pull, dict):
            details = pull.get("stream_data")
            if isinstance(details, str):
                try:
                    details = json.loads(details)
                except ValueError:
                    details = None
            if isinstance(details, dict):
                variants = details.get("data")
                if isinstance(variants, dict):
                    for variant in variants.values():
                        if isinstance(variant, dict):
                            main = variant.get("main")
                            if isinstance(main, dict):
                                checked = _media_url(main.get(kind), kind)
                                if checked:
                                    candidates.append(checked)
    return candidates


def select_authorized_stream(payload: object) -> dict:
    """Accept only a LIVE and HTTPS media URL supplied in authorized room info."""
    if not isinstance(payload, dict) or type(payload.get("status_code")) is not int:
        raise AccountError("TikTok heeft geen geldige LIVE-informatie teruggestuurd.")
    if payload["status_code"] != 0:
        raise AccountError(
            "TikTok geeft deze LIVE niet vrij voor deze sessie. "
            "Controleer je aanmelding en eventuele leeftijdsverificatie op TikTok zelf."
        )
    room = payload.get("data")
    if not isinstance(room, dict) or not room:
        raise AccountError("TikTok geeft geen toegankelijke informatie voor deze LIVE vrij.")
    if type(room.get("status")) is not int or room["status"] != 2:
        raise AccountError("TikTok bevestigt niet dat deze uitzending nu LIVE is.")
    stream = room.get("stream_url")
    if not isinstance(stream, dict):
        raise AccountError("TikTok geeft geen afspeelbare videobron vrij voor deze sessie.")
    urls = _stream_candidates(stream, "hls") or _stream_candidates(stream, "flv")
    if not urls:
        raise AccountError("TikTok geeft geen ondersteunde, beveiligde videobron vrij.")
    result = {"url": urls[0]}
    title = room.get("title")
    if isinstance(title, str):
        result["title"] = title[:250].strip()
    return result


def _browser_executables() -> list[str]:
    """Find executables only, never inspect existing browser profile directories."""
    paths: list[Path] = []
    roots = [
        Path(value)
        for key in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA")
        if (value := os.environ.get(key))
    ]
    for root in roots:
        for program in (
            "BraveSoftware/Brave-Browser/Application/brave.exe",
            "Google/Chrome/Application/chrome.exe",
            "Microsoft/Edge/Application/msedge.exe",
        ):
            paths.append(root / program)
    for path in (
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ):
        paths.append(Path(path))
    for name in ("brave", "brave-browser", "google-chrome", "chrome", "msedge", "chromium"):
        if executable := shutil.which(name):
            paths.append(Path(executable))
    # Preserve order and avoid retaining duplicates.
    return list(dict.fromkeys(str(path) for path in paths if path.is_file()))


def _open_isolated_browser(playwright, profile: Path):
    """Open a browser in a unique, temporary user-data directory."""
    options = {
        "headless": False,
        "args": ["--no-first-run", "--no-default-browser-check"],
        "viewport": None,
        "timeout": 8000,
    }
    for index, executable in enumerate([*_browser_executables()[:2], None]):
        try:
            kwargs = {**options}
            if executable:
                kwargs["executable_path"] = executable
            return playwright.chromium.launch_persistent_context(
                str(profile / f"browser-{index}"), **kwargs
            )
        except Exception:
            # Do not expose raw browser exceptions or profile/URL data.
            continue
    raise AccountError(
        "Er kon geen aparte Chromium-browser worden geopend. Installeer Brave, "
        "Chrome of Edge, of installeer Chromium met: py -m playwright install chromium."
    )


class AccountSession:
    """All Playwright objects are confined to one lazy, dedicated owner thread."""

    def __init__(self):
        self._lock = threading.RLock()
        self._queue: queue.Queue = queue.Queue()
        self._thread: threading.Thread | None = None
        self._closed = False
        self._generation = 0
        self._state = "idle"
        self._message = "Geen afzonderlijke TikTok-sessie geopend."
        # These fields belong exclusively to the worker thread.
        self._playwright = None
        self._profile = None
        self._context = None

    def _set_status(self, state: str, message: str, generation: int):
        with self._lock:
            if generation == self._generation:
                self._state, self._message = state, message

    def status(self) -> dict:
        with self._lock:
            return {"state": self._state, "message": self._message}

    def _ensure_worker(self):
        if self._thread is None:
            self._thread = threading.Thread(
                target=self._worker, name="livekamer-account", daemon=True
            )
            self._thread.start()

    def start_login(self, email: str | None = None) -> dict:
        """Request a visible login browser, returning without waiting for login."""
        if email is not None:
            if not isinstance(email, str) or len(email) > 254 or not EMAIL.fullmatch(email):
                raise AccountError("Dit e-mailadres is ongeldig.")
        with self._lock:
            if self._closed:
                return {"state": "error", "message": "De accounthelper is afgesloten."}
            self._ensure_worker()
            if self._state == "opening":
                return self.status()
            if self._state in {"ready", "login_required"}:
                self._queue.put(("focus", self._generation, email if self._state == "login_required" else None))
                return self.status()
            self._generation += 1
            self._state, self._message = "opening", "Aparte TikTok-browser openen…"
            self._queue.put(("login", self._generation, email))
            return self.status()

    def logout(self) -> dict:
        """Discard the local browser session; does not change the TikTok account."""
        with self._lock:
            self._generation += 1
            self._state, self._message = "idle", "De afzonderlijke TikTok-sessie is afgesloten."
            if self._thread is not None:
                self._queue.put(("logout", self._generation, None))
            return self.status()

    def resolve(self, username: str) -> dict:
        """Resolve authorized media; never accept an arbitrary URL or browser profile."""
        if not isinstance(username, str) or not USERNAME.fullmatch(username.removeprefix("@")):
            raise AccountError("Deze TikTok-gebruikersnaam is ongeldig.")
        name = username.removeprefix("@")
        with self._lock:
            if self._closed or self._state not in {"ready", "login_required"}:
                raise AccountError("Open eerst de aparte TikTok-browser en meld je aan.")
            future: Future = Future()
            self._queue.put(("resolve", self._generation, (name, future)))
        try:
            return future.result(timeout=25)
        except FutureTimeout:
            future.cancel()
            raise AccountError("TikTok reageert niet op tijd. Probeer het opnieuw.") from None

    def close(self):
        """Schedule cleanup and wait for worker-owned browser resources on shutdown."""
        with self._lock:
            if self._closed:
                return
            self._closed = True
            self._generation += 1
            self._state, self._message = "idle", "De accounthelper is afgesloten."
            thread = self._thread
            if thread is not None:
                self._queue.put(("close", self._generation, None))
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=45)

    def _cleanup(self):
        context, self._context = self._context, None
        if context is not None:
            try:
                context.close()
            except Exception:
                pass
        playwright, self._playwright = self._playwright, None
        if playwright is not None:
            try:
                playwright.stop()
            except Exception:
                pass
        profile, self._profile = self._profile, None
        if profile is not None:
            try:
                profile.cleanup()
            except OSError:
                pass

    @staticmethod
    def _prefill_email(page, email: str):
        """Fill only the official email-login input, without submitting."""
        try:
            parsed = urlsplit(page.url)
            if (
                parsed.scheme != "https"
                or parsed.hostname != "www.tiktok.com"
                or parsed.username is not None
                or parsed.password is not None
                or parsed.port is not None
                or parsed.path.rstrip("/") != "/login/phone-or-email/email"
            ):
                return
            field = page.locator(
                'input[autocomplete="username"], input[type="email"], input[name="username"]'
            ).first
            field.wait_for(state="visible", timeout=3500)
            field.fill(email, timeout=3500)
        except Exception:
            # The user can type the email directly if TikTok's UI has changed.
            pass

    def _login(self, generation: int, email: str | None = None):
        self._cleanup()
        # A helper launched by Codex may run in its network-disabled test
        # sandbox. Do not retry or try to circumvent that restriction.
        if os.environ.get("CODEX_SANDBOX_NETWORK_DISABLED") == "1":
            raise AccountError(
                "Deze testomgeving blokkeert de aanmeldbrowser en internettoegang. "
                "Start Livekamer zelf met Start-Live-Viewer.cmd en probeer opnieuw."
            )
        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            raise AccountError(
                "De optionele accounthelper ontbreekt. Installeer lokaal: py -m pip install playwright."
            ) from None
        try:
            self._profile = tempfile.TemporaryDirectory(prefix="livekamer-tiktok-account-")
            self._playwright = sync_playwright().start()
            self._context = _open_isolated_browser(self._playwright, Path(self._profile.name))
            with self._lock:
                cancelled = self._closed or self._generation != generation
            if cancelled:
                self._cleanup()
                return
            pages = self._context.pages
            page = pages[0] if pages else self._context.new_page()
            if email:
                try:
                    response = page.goto(EMAIL_LOGIN_URL, timeout=15000, wait_until="domcontentloaded")
                    if response is not None and response.status >= 400:
                        page.goto(LOGIN_URL, timeout=15000, wait_until="domcontentloaded")
                except Exception:
                    page.goto(LOGIN_URL, timeout=15000, wait_until="domcontentloaded")
            else:
                page.goto(LOGIN_URL, timeout=15000, wait_until="domcontentloaded")
            if email:
                self._prefill_email(page, email)
            self._set_status(
                "login_required",
                "Meld je zelf aan in de geopende TikTok-browser. Rond daar ook eventuele verificatie af.",
                generation,
            )
        except AccountError:
            self._cleanup()
            raise
        except Exception:
            self._cleanup()
            raise AccountError("De aparte TikTok-aanmeldpagina kon niet worden geopend.") from None

    def _refresh_status(self, generation: int):
        if self._context is None:
            return
        try:
            pages = self._context.pages
            if not pages:
                self._cleanup()
                self._set_status("idle", "De afzonderlijke TikTok-browser is gesloten.", generation)
                return
            # Pump Playwright browser events on its owning thread.
            pages[0].wait_for_timeout(50)
            for page in self._context.pages:
                parsed = urlsplit(page.url)
                if (
                    parsed.scheme == "https"
                    and parsed.hostname in {"www.tiktok.com", "tiktok.com"}
                    and not re.search(r"/(?:login|signup|verify|auth|passport)(?:/|$)", parsed.path, re.I)
                ):
                    # Navigation alone is not a proof of authentication. The
                    # successful authorized room request is the access check.
                    self._set_status(
                        "ready",
                        "TikTok-browser is geopend. TikTok controleert de toegang bij elke LIVE.",
                        generation,
                    )
                    return
            self._set_status(
                "login_required",
                "Meld je zelf aan en rond eventuele verificatie op TikTok af.",
                generation,
            )
        except Exception:
            self._cleanup()
            self._set_status("idle", "De afzonderlijke TikTok-browser is gesloten.", generation)

    def _resolve(self, name: str, generation: int) -> dict:
        self._refresh_status(generation)
        if self._context is None or self.status()["state"] != "ready":
            raise AccountError("Rond de aanmelding of verificatie af in de aparte TikTok-browser.")
        response = None
        try:
            response = self._context.request.get(
                ROOM_INFO_URL,
                params={"aid": "1988", "unique_id": name},
                headers={"Referer": "https://www.tiktok.com/"},
                timeout=12000,
                max_redirects=0,
            )
            if response.status != 200:
                raise AccountError(
                    "TikTok geeft deze LIVE niet vrij. Controleer je toegang op TikTok zelf."
                )
            return select_authorized_stream(response.json())
        except AccountError:
            raise
        except Exception:
            raise AccountError("De LIVE-informatie kon niet bij TikTok worden opgehaald.") from None
        finally:
            if response is not None:
                try:
                    response.dispose()
                except Exception:
                    pass

    def _worker(self):
        try:
            while True:
                try:
                    name, generation, argument = self._queue.get(timeout=0.5)
                except queue.Empty:
                    with self._lock:
                        generation = self._generation
                        active = not self._closed and self._state in {"ready", "login_required"}
                    if active:
                        self._refresh_status(generation)
                    continue
                if name == "close":
                    break
                with self._lock:
                    current = not self._closed and generation == self._generation
                if not current:
                    if name == "resolve":
                        _, future = argument
                        if future.set_running_or_notify_cancel():
                            future.set_exception(AccountError("De TikTok-sessie is veranderd."))
                    continue
                if name == "login":
                    try:
                        self._login(generation, argument)
                    except AccountError as error:
                        self._set_status("error", str(error), generation)
                    finally:
                        argument = None
                elif name == "focus":
                    try:
                        if self._context is not None and self._context.pages:
                            page = self._context.pages[0]
                            page.bring_to_front()
                            if argument:
                                self._prefill_email(page, argument)
                    except Exception:
                        self._refresh_status(generation)
                    finally:
                        argument = None
                elif name == "logout":
                    self._cleanup()
                elif name == "resolve":
                    username, future = argument
                    if future.set_running_or_notify_cancel():
                        try:
                            result = self._resolve(username, generation)
                            with self._lock:
                                if self._closed or generation != self._generation:
                                    raise AccountError("De TikTok-sessie is veranderd.")
                            future.set_result(result)
                        except AccountError as error:
                            future.set_exception(error)
                        except Exception:
                            future.set_exception(AccountError("De accounthelper kon de LIVE niet ophalen."))
        finally:
            self._cleanup()
