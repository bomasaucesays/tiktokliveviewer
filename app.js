"use strict";

(() => {
  const el = (id) => document.getElementById(id);
  const form = el("live-form");
  const input = el("live-input");
  const video = el("video");
  const startButton = el("start-button");
  const stopButton = el("stop-button");
  const status = el("stream-status");
  const title = el("stream-title");
  const connection = el("connection");
  const helperOrigin = /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && location.port === "8765"
    ? location.origin
    : "http://127.0.0.1:8765";
  const storageKey = "livekamer-links-v1";
  let generation = 0;
  let currentId = null;
  let player = null;
  let pollTimer = null;
  let state = "idle";
  let fallbackUsername = null;
  let history = loadHistory();
  let viewMode = "public";
  let startPending = false;
  let authState = "idle";
  let authBusy = false;
  let authPollTimer = null;
  let authPollEpoch = 0;

  function loadHistory() {
    try {
      const entries = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(entries)
        ? entries.filter(x => x && typeof x.url === "string" && typeof x.name === "string").slice(0, 6)
        : [];
    } catch { return []; }
  }

  function saveHistory() {
    try { localStorage.setItem(storageKey, JSON.stringify(history)); } catch {}
  }

  function remember(url, username) {
    const name = username ? "@" + String(username).replace(/^@/, "") :
      (url.match(/\/@([A-Za-z0-9._]+)\//)?.[1] ? "@" + url.match(/\/@([A-Za-z0-9._]+)\//)[1] : "TikTok LIVE");
    history = [{url, name}, ...history.filter(x => x.url !== url)].slice(0, 6);
    saveHistory();
    renderHistory();
  }

  function renderHistory() {
    el("history-empty").hidden = history.length > 0;
    el("clear-history").hidden = history.length === 0;
    const list = el("history-list");
    list.replaceChildren();
    for (const item of history) {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "history-item";
      const avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = item.name.replace(/^@/, "").slice(0, 1).toUpperCase() || "@";
      const label = document.createElement("span");
      label.className = "history-name";
      label.textContent = item.name;
      const desc = document.createElement("small");
      desc.textContent = "Opnieuw bekijken";
      label.appendChild(desc);
      const arrow = document.createElement("span");
      arrow.className = "history-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "›";
      button.append(avatar, label, arrow);
      button.addEventListener("click", () => {
        input.value = item.url;
        input.dispatchEvent(new Event("input"));
        form.requestSubmit();
      });
      li.appendChild(button);
      list.appendChild(li);
    }
  }

  function normalizeInput(raw) {
    const value = raw.trim();
    if (/^@?[A-Za-z0-9._]{1,24}$/.test(value)) {
      return "https://www.tiktok.com/@" + value.replace(/^@/, "") + "/live";
    }
    let url;
    try {
      url = new URL(value.startsWith("http://") || value.startsWith("https://") ? value : "https://" + value);
    } catch { throw new Error("Vul een geldige TikTok LIVE-link of @gebruikersnaam in."); }
    if (url.protocol !== "https:" || url.port || url.username || url.password) {
      throw new Error("Gebruik een officiële HTTPS-link van TikTok.");
    }
    const host = url.hostname.toLowerCase();
    if (["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(host)) {
      const match = url.pathname.match(/^\/@([A-Za-z0-9._]{1,24})(?:\/live)?\/?$/);
      if (match) return "https://www.tiktok.com/@" + match[1] + "/live";
      if (/^\/t\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) {
        url.hash = "";
        return url.href;
      }
    }
    if (["vt.tiktok.com", "vm.tiktok.com"].includes(host) && /^\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) {
      url.hash = "";
      return url.href;
    }
    throw new Error("Gebruik een TikTok-profiel, LIVE-link of officiële korte deel-link.");
  }

  function hideFallback() {
    el("external-fallback").hidden = true;
    el("external-fallback-link").removeAttribute("href");
  }

  function showFallback() {
    if (viewMode !== "public") return;
    if (!fallbackUsername || !/^[A-Za-z0-9._]{1,24}$/.test(fallbackUsername)) return;
    const link = el("external-fallback-link");
    link.href = "https://hondjewoef.com/live-connect/" + encodeURIComponent(fallbackUsername);
    link.setAttribute("aria-label", "Open bij Hondje Woef voor @" + fallbackUsername + " (externe website, nieuw tabblad)");
    el("external-fallback").hidden = false;
  }

  function refreshFallback() {
    hideFallback();
    fallbackUsername = null;
    try {
      const url = normalizeInput(input.value);
      fallbackUsername = url.match(/^https:\/\/www\.tiktok\.com\/@([A-Za-z0-9._]{1,24})\/live$/)?.[1] || null;
      showFallback();
    } catch { /* Wait for a valid TikTok profile or LIVE link. */ }
  }

  async function api(path, body, timeout = 7000) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);
    try {
      const response = await fetch(helperOrigin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: body === undefined ? {} : {"Content-Type": "application/json"},
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
      });
      let data;
      try { data = await response.json(); } catch { throw new Error("De helper gaf een onverwacht antwoord."); }
      if (!response.ok) throw new Error(data.message || data.error || "De helper gaf een foutmelding.");
      return data;
    } catch (error) {
      if (error.name === "AbortError" || error instanceof TypeError) {
        throw new Error("Geen verbinding met de lokale helper. Start de helper of open 127.0.0.1:8765.");
      }
      throw error;
    } finally { clearTimeout(timeoutId); }
  }

  async function checkConnection(mode = viewMode) {
    connection.dataset.state = "checking";
    el("connection-text").textContent = "Lokale helper controleren…";
    el("check-connection").disabled = true;
    try {
      const result = await api("/api/health", undefined, 4000);
      if (!result.ok) throw new Error("De helper is niet beschikbaar.");
      if ((!result.yt_dlp && mode === "public") || !result.ffmpeg) {
        connection.dataset.state = "incomplete";
        const missing = [!result.yt_dlp && mode === "public" ? "yt-dlp" : "", !result.ffmpeg ? "FFmpeg" : ""].filter(Boolean).join(" en ");
        el("connection-text").textContent = missing + " ontbreekt";
        return false;
      }
      connection.dataset.state = "connected";
      el("connection-text").textContent = "Helper verbonden";
      return true;
    } catch {
      connection.dataset.state = "disconnected";
      el("connection-text").textContent = "Helper niet verbonden";
      return false;
    } finally { el("check-connection").disabled = false; }
  }

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.classList.toggle("error", isError);
  }

  function updateStartButton() {
    startButton.disabled = startPending || (viewMode === "authenticated" && (authBusy || authState !== "ready"));
  }

  const accountLabels = {
    idle: "Niet verbonden", checking: "Controleren", opening: "Inlogvenster openen",
    login_required: "Inloggen vereist", ready: "Verbonden", error: "Niet beschikbaar"
  };

  function renderAuthStatus(result) {
    const next = Object.hasOwn(accountLabels, result?.state) ? result.state : "error";
    authState = next;
    el("auth-state").dataset.state = next;
    el("auth-state-label").textContent = accountLabels[next];
    el("auth-status").textContent = typeof result?.message === "string" && result.message
      ? result.message : "De status van het TikTok-account is niet beschikbaar.";
    el("auth-status").classList.toggle("error", next === "error");
    const canLogin = !authBusy && (next === "idle" || next === "error");
    el("auth-login").disabled = !canLogin;
    el("auth-email").disabled = !canLogin;
    el("auth-logout").hidden = next === "idle" || next === "checking";
    el("auth-logout").disabled = authBusy;
    updateStartButton();
  }

  function stopAuthPolling() {
    ++authPollEpoch;
    if (authPollTimer !== null) clearTimeout(authPollTimer);
    authPollTimer = null;
  }

  function startAuthPolling() {
    stopAuthPolling();
    const epoch = authPollEpoch;
    const poll = async () => {
      if (epoch !== authPollEpoch || viewMode !== "authenticated") return;
      if (!authBusy) {
        try {
          const result = await api("/api/account/status", undefined, 5000);
          if (epoch === authPollEpoch && viewMode === "authenticated" && !authBusy) renderAuthStatus(result);
        } catch (error) {
          if (epoch === authPollEpoch && viewMode === "authenticated" && !authBusy) {
            renderAuthStatus({state: "error", message: "Accountverbinding niet beschikbaar. " + error.message});
          }
        }
      }
      if (epoch === authPollEpoch && viewMode === "authenticated") authPollTimer = setTimeout(poll, 2000);
    };
    void poll();
  }

  async function accountAction(kind) {
    if (viewMode !== "authenticated" || authBusy) return;
    let payload = {};
    if (kind === "login") {
      const email = el("auth-email").value.trim();
      if (email && (email.length > 254 || !/^[^\s@\x00-\x1f]+@[^\s@\x00-\x1f]+\.[^\s@\x00-\x1f]+$/.test(email))) {
        el("auth-status").textContent = "Vul een geldig e-mailadres in of laat dit veld leeg.";
        el("auth-status").classList.add("error");
        el("auth-email").focus();
        return;
      }
      if (email) payload = {email};
    }
    authBusy = true;
    stopAuthPolling();
    renderAuthStatus({state: kind === "login" ? "opening" : "checking", message: kind === "login"
      ? "Het lokale TikTok-inlogvenster wordt geopend." : "Verbinding met het account verbreken."});
    try {
      if (kind === "logout" && (currentId || startPending)) await stop();
      const result = await api("/api/account/" + kind, payload, 10000);
      authBusy = false;
      if (viewMode === "authenticated") renderAuthStatus(result);
    } catch (error) {
      authBusy = false;
      if (viewMode === "authenticated") renderAuthStatus({state: "error", message: error.message});
    } finally {
      // Do not retain the optionally supplied login address in the player.
      el("auth-email").value = "";
      authBusy = false;
      updateStartButton();
      if (viewMode === "authenticated") startAuthPolling();
    }
  }

  function setViewMode(next) {
    if (!["public", "authenticated", "preview"].includes(next)) return;
    const previous = viewMode;
    viewMode = next;
    const isAuth = next === "authenticated";
    const isPreview = next === "preview";
    form.dataset.mode = next;
    el("public-mode").setAttribute("aria-pressed", String(next === "public"));
    el("auth-mode").setAttribute("aria-pressed", String(isAuth));
    el("account-mode").setAttribute("aria-pressed", String(isPreview));
    el("auth-panel").hidden = !isAuth;
    el("auth-notice").hidden = !isAuth;
    el("account-open").hidden = !isPreview;
    startButton.hidden = isPreview;
    el("account-panel").hidden = !isPreview;
    el("account-notice").hidden = !isPreview;
    el("public-player").hidden = isPreview;
    el("public-notice").hidden = next !== "public";
    if (next !== previous && previous !== "preview" && (currentId || startPending || state !== "idle")) void stop();
    if (isAuth) {
      renderAuthStatus({state: "checking", message: "Lokale accountverbinding controleren."});
      startAuthPolling();
    } else {
      stopAuthPolling();
      el("auth-email").value = "";
    }
    refreshFallback();
    updateStartButton();
    document.dispatchEvent(new CustomEvent("livekamer:mode", {detail: {mode: next}}));
    if (next !== previous && next !== "preview") void checkConnection(next);
  }

  function setPlaceholder(kind, heading, message) {
    el("player-screen").dataset.state = kind;
    el("placeholder-title").textContent = heading;
    el("placeholder-text").textContent = message;
    el("placeholder").hidden = false;
    el("live-pill").hidden = true;
    video.hidden = true;
  }

  function destroyPlayer() {
    if (player) {
      player.destroy();
      player = null;
    }
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.hidden = true;
    el("live-pill").hidden = true;
  }

  function showError(message) {
    state = "error";
    destroyPlayer();
    setPlaceholder("error", "LIVE niet beschikbaar", message);
    setStatus(message, true);
    stopButton.disabled = !currentId;
    showFallback();
  }

  function clearPoll() {
    if (pollTimer !== null) clearTimeout(pollTimer);
    pollTimer = null;
  }

  async function stopId(id) {
    if (!id) return true;
    try { await api("/api/stop", {id}, 4000); return true; }
    catch { return false; }
  }

  function watchStatus(id, token, url, authenticated = false) {
    let failures = 0;
    let playbackStarted = false;
    let next = 800;
    const poll = async () => {
      if (token !== generation || currentId !== id) return;
      try {
        const info = await api("/api/status/" + encodeURIComponent(id));
        if (token !== generation || currentId !== id) return;
        failures = 0;
        if (!fallbackUsername && typeof info.username === "string" && /^[A-Za-z0-9._]{1,24}$/.test(info.username.replace(/^@/, ""))) {
          fallbackUsername = info.username.replace(/^@/, "");
        }
        if (info.title || info.username) {
          title.textContent = info.title || "@" + String(info.username).replace(/^@/, "");
        }
        switch (info.state) {
          case "starting":
            state = "starting";
            setStatus(info.message || "De videostream wordt opgehaald…");
            break;
          case "ready":
            next = 2500;
            if (!playbackStarted) {
              playbackStarted = true;
              if (!authenticated) remember(url, info.username);
              startPlayback(helperOrigin + "/media/" + encodeURIComponent(id) + "/index.m3u8", token);
            }
            break;
          case "ended":
            state = "ended";
            currentId = null;
            stopButton.disabled = true;
            destroyPlayer();
            setPlaceholder("idle", "LIVE afgelopen", info.message || "De livestream is beëindigd.");
            setStatus(info.message || "De livestream is beëindigd.");
            return;
          case "error":
            currentId = null;
            showError(info.message || "De livestream kon niet worden geopend.");
            void stopId(id);
            return;
          default:
            throw new Error("De helper gaf een onbekende streamstatus.");
        }
      } catch (error) {
        if (token !== generation || currentId !== id) return;
        failures += 1;
        if (failures >= 3) {
          showError(error.message);
          return;
        }
        setStatus("Verbinding met de helper wordt hersteld…");
      }
      if (token === generation && currentId === id) pollTimer = setTimeout(poll, next);
    };
    void poll();
  }

  async function tryPlay(token) {
    if (token !== generation || state !== "ready") return;
    try { await video.play(); }
    catch (error) {
      if (token !== generation || state !== "ready") return;
      if (error.name === "NotAllowedError") {
        setStatus("De LIVE is klaar. Druk op de afspeelknop om te beginnen.");
      }
    }
  }

  function startPlayback(manifest, token) {
    state = "ready";
    el("player-screen").dataset.state = "ready";
    el("placeholder").hidden = true;
    video.hidden = false;
    el("live-pill").hidden = false;
    setStatus("Videostream laden…");
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = manifest;
      void tryPlay(token);
      return;
    }
    if (!window.Hls || !window.Hls.isSupported()) {
      showError("De browser kon de HLS-speler niet starten. Controleer je internetverbinding en gebruik een recente browser.");
      return;
    }
    const hls = new window.Hls({
      liveSyncDurationCount: 3,
      liveMaxLatencyDurationCount: 8,
      maxLiveSyncPlaybackRate: 1.15,
    });
    player = hls;
    let networkRetries = 0;
    let mediaRetries = 0;
    hls.on(window.Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(manifest));
    hls.on(window.Hls.Events.MANIFEST_PARSED, () => void tryPlay(token));
    hls.on(window.Hls.Events.ERROR, (_event, data) => {
      if (token !== generation || player !== hls || !data.fatal) return;
      if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && networkRetries++ < 2) {
        setStatus("Videostream opnieuw verbinden…");
        setTimeout(() => { if (player === hls && token === generation) hls.startLoad(); }, 1000);
      } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRetries++ < 1) {
        hls.recoverMediaError();
      } else {
        showError("De videostream kon niet worden afgespeeld. Stop de stream en probeer het opnieuw.");
      }
    });
    hls.attachMedia(video);
  }

  async function start() {
    if (viewMode === "preview" || startPending) return;
    const authenticated = viewMode === "authenticated";
    if (authenticated && (authState !== "ready" || authBusy)) {
      setStatus("Verbind je TikTok-account voordat je de LIVE opent.", true);
      return;
    }
    hideFallback();
    fallbackUsername = null;
    let url;
    try { url = normalizeInput(input.value); }
    catch (error) { setStatus(error.message, true); input.focus(); return; }
    fallbackUsername = url.match(/^https:\/\/www\.tiktok\.com\/@([A-Za-z0-9._]{1,24})\/live$/)?.[1] || null;
    showFallback();
    const token = ++generation;
    const oldId = currentId;
    currentId = null;
    clearPoll();
    state = "starting";
    destroyPlayer();
    startPending = true;
    updateStartButton();
    stopButton.disabled = false;
    title.textContent = "LIVE ophalen";
    setPlaceholder("starting", "Verbinding wordt gemaakt", authenticated
      ? "De helper opent de LIVE in je lokale TikTok-sessie. Dit kan even duren."
      : "De helper zoekt de openbare videostream. Dit kan even duren.");
    setStatus("De lokale helper controleren…");
    try {
      if (oldId) await stopId(oldId);
      if (token !== generation) return;
      if (!(await checkConnection(authenticated ? "authenticated" : "public"))) throw new Error("De lokale helper is niet gereed. Controleer de verbinding en de geïnstalleerde hulpmiddelen.");
      if (token !== generation) return;
      setStatus("LIVE-link verwerken…");
      if (authenticated && (authState !== "ready" || authBusy)) throw new Error("Verbind je TikTok-account opnieuw.");
      const response = await api("/api/start", authenticated ? {url, mode: "authenticated"} : {url}, 10000);
      if (!response.id || typeof response.id !== "string") throw new Error("De helper gaf geen geldige stream-ID.");
      if (token !== generation) { void stopId(response.id); return; }
      currentId = response.id;
      watchStatus(currentId, token, url, authenticated);
    } catch (error) {
      if (token === generation) showError(error.message);
    } finally {
      if (token === generation) {
        startPending = false;
        updateStartButton();
      }
    }
  }

  async function stop() {
    const token = ++generation;
    const oldId = currentId;
    currentId = null;
    clearPoll();
    state = "idle";
    refreshFallback();
    destroyPlayer();
    startPending = false;
    updateStartButton();
    stopButton.disabled = true;
    title.textContent = "Geen actieve livestream";
    setPlaceholder("idle", "Klaar om te kijken", "Je livestream verschijnt hier zodra de verbinding tot stand komt.");
    setStatus(oldId ? "Stopverzoek versturen…" : "De afspeelopdracht is geannuleerd.");
    if (oldId) {
      const stopped = await stopId(oldId);
      if (token === generation) {
        setStatus(stopped
          ? "De livestream is gestopt."
          : "Speler gesloten. De helper kon niet bevestigen dat de videostream is gestopt. Sluit de helper indien nodig.",
          !stopped);
      }
    }
  }

  form.addEventListener("submit", event => { event.preventDefault(); void start(); });
  input.addEventListener("input", () => { el("clear-input").hidden = !input.value; refreshFallback(); });
  el("clear-input").addEventListener("click", () => { input.value = ""; input.focus(); el("clear-input").hidden = true; refreshFallback(); });
  el("clear-history").addEventListener("click", () => { history = []; saveHistory(); renderHistory(); });
  el("check-connection").addEventListener("click", () => void checkConnection());
  el("public-mode").addEventListener("click", () => setViewMode("public"));
  el("auth-mode").addEventListener("click", () => setViewMode("authenticated"));
  el("account-mode").addEventListener("click", () => setViewMode("preview"));
  el("auth-login").addEventListener("click", () => void accountAction("login"));
  el("auth-logout").addEventListener("click", () => void accountAction("logout"));
  el("auth-email").addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!el("auth-login").disabled) void accountAction("login");
    }
  });
  stopButton.addEventListener("click", stop);
  video.addEventListener("playing", () => { if (state === "ready") setStatus("Videostream wordt afgespeeld."); });
  video.addEventListener("waiting", () => { if (state === "ready") setStatus("De speler buffert…"); });
  video.addEventListener("pause", () => { if (state === "ready" && !video.hidden) setStatus("Gepauzeerd. Druk op afspelen om verder te kijken."); });
  video.addEventListener("error", () => {
    if (state === "ready" && !player && video.error) showError("De videostream kon niet worden afgespeeld.");
  });
  // Request a stop on normal navigation. Connection loss can prevent this request.
  window.addEventListener("pagehide", () => {
    stopAuthPolling();
    el("auth-email").value = "";
    if (currentId) {
      fetch(helperOrigin + "/api/stop", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({id: currentId}),
        credentials: "omit",
        keepalive: true
      }).catch(() => {});
    }
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      void stop();
      if (viewMode === "authenticated") startAuthPolling();
    }
  });
  setViewMode("public");
  renderHistory();
  void checkConnection();
})();
