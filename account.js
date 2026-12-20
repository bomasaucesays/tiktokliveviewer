"use strict";

(() => {
  const el = id => document.getElementById(id);
  const input = el("live-input");
  const source = el("account-source");
  const canvas = el("account-canvas");
  const ctx = canvas.getContext("2d", {alpha: false});
  const share = el("account-share");
  const stop = el("account-stop");
  const sound = el("account-sound");
  const reset = el("account-reset");
  const status = el("account-status");
  const display = el("account-display");
  const cropHelp = el("account-crop-help");
  const full = {x: 0, y: 0, w: 1, h: 1};
  let mode = "public";
  let stream = null;
  let crop = null;
  let drag = null;
  let animation = 0;
  let serial = 0;
  const supported = () => typeof navigator.mediaDevices?.getDisplayMedia === "function" && !!ctx;

  function setStatus(message, failed = false) {
    status.textContent = message;
    status.classList.toggle("error", failed);
  }

  function username(raw) {
    const text = raw.trim();
    if (/^@?[A-Za-z0-9._]{1,24}$/.test(text)) return text.replace(/^@/, "");
    let url;
    try { url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text); }
    catch { throw new Error("Gebruik een TikTok-profiel of LIVE-link met @gebruikersnaam."); }
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !["tiktok.com", "www.tiktok.com", "m.tiktok.com"].includes(url.hostname)) {
      throw new Error("Gebruik de volledige officiële TikTok-profiel- of LIVE-link.");
    }
    const match = url.pathname.match(/^\/@([A-Za-z0-9._]{1,24})(?:\/live)?\/?$/);
    if (!match) throw new Error("Gebruik een volledige TikTok-link met @gebruikersnaam.");
    return match[1];
  }

  function openProfile() {
    let name;
    try { name = username(input.value); }
    catch (error) { setStatus(error.message, true); input.focus(); return; }
    // The profile is opened in TikTok itself. Its normal browser session is used.
    window.open("https://www.tiktok.com/@" + name, "_blank", "noopener,noreferrer");
    setStatus("Laat de LIVE-voorvertoning op het profiel spelen. Keer terug en kies Deel TikTok-tab.");
  }

  function stopTracks(media) {
    if (media) for (const track of media.getTracks()) track.stop();
  }

  function clearCrop() {
    crop = null;
    drag = null;
    reset.disabled = true;
    cropHelp.textContent = "Sleep een kader rond de LIVE-video.";
  }

  function stopShare(message = "Delen gestopt.") {
    ++serial;
    if (animation) cancelAnimationFrame(animation);
    animation = 0;
    const old = stream;
    stream = null;
    stopTracks(old);
    source.pause();
    source.srcObject = null;
    source.muted = true;
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    clearCrop();
    display.hidden = true;
    stop.disabled = true;
    share.disabled = !supported();
    sound.disabled = true;
    sound.textContent = "Geluid aan";
    if (message) setStatus(message);
  }

  function setMode(next) {
    const account = next === "preview";
    if (mode === "account" && !account) stopShare("");
    mode = account ? "account" : "public";
  }

  function rect(start, end) {
    return {x: Math.min(start.x, end.x), y: Math.min(start.y, end.y),
      w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y)};
  }

  function draw() {
    if (!stream) { animation = 0; return; }
    if (source.readyState >= 2 && source.videoWidth && source.videoHeight) {
      const box = crop || full;
      const sw = source.videoWidth * box.w;
      const sh = source.videoHeight * box.h;
      const scale = Math.min(1, 1800 / sw, 1400 / sh);
      const w = Math.max(1, Math.round(sw * scale));
      const h = Math.max(1, Math.round(sh * scale));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      ctx.drawImage(source, source.videoWidth * box.x, source.videoHeight * box.y, sw, sh, 0, 0, w, h);
      if (drag && !crop) {
        const area = rect(drag.start, drag.end);
        const x = area.x * w, y = area.y * h, cw = area.w * w, ch = area.h * h;
        ctx.fillStyle = "rgba(0,0,0,0.52)";
        ctx.fillRect(0, 0, w, y); ctx.fillRect(0, y + ch, w, h - y - ch);
        ctx.fillRect(0, y, x, ch); ctx.fillRect(x + cw, y, w - x - cw, ch);
        ctx.strokeStyle = "#65e9c5"; ctx.lineWidth = Math.max(2, w / 300);
        ctx.strokeRect(x, y, cw, ch);
      }
    }
    animation = requestAnimationFrame(draw);
  }

  async function beginShare() {
    if (!supported()) { setStatus("Tabblad delen is hier niet beschikbaar. Open het TikTok-profiel in een gewone desktopbrowser en bekijk daar de voorvertoning.", true); return; }
    stopShare("");
    const token = ++serial;
    share.disabled = true;
    stop.disabled = false;
    setStatus("Kies uitsluitend het TikTok-tabblad in de browserdialoog.");
    let media;
    try {
      media = await navigator.mediaDevices.getDisplayMedia({
        video: {displaySurface: "browser", frameRate: {ideal: 30, max: 30}},
        audio: true,
        preferCurrentTab: false,
        selfBrowserSurface: "exclude",
        surfaceSwitching: "exclude",
        monitorTypeSurfaces: "exclude",
        systemAudio: "exclude",
        windowAudio: "exclude"
      });
      if (token !== serial || mode !== "account") { stopTracks(media); return; }
      const track = media.getVideoTracks()[0];
      if (!track) throw new Error("Er wordt geen beeld gedeeld.");
      const surface = track.getSettings().displaySurface;
      if (surface && surface !== "browser") throw new Error("Kies alleen een TikTok-tabblad. Een volledig scherm of venster wordt niet gebruikt.");
      stream = media;
      source.srcObject = media;
      for (const item of media.getVideoTracks()) item.addEventListener("ended", () => {
        if (stream === media) stopShare("Het delen is door de browser gestopt.");
      }, {once: true});
      source.muted = true;
      await source.play();
      if (token !== serial || stream !== media) return;
      display.hidden = false;
      sound.disabled = media.getAudioTracks().length === 0;
      sound.textContent = sound.disabled ? "Geen audio gedeeld" : "Geluid aan";
      setStatus("TikTok-tab wordt lokaal weergegeven. Sleep een kader rond de LIVE-video.");
      if (!animation) animation = requestAnimationFrame(draw);
    } catch (error) {
      if (token !== serial) { if (media && stream !== media) stopTracks(media); return; }
      if (media && stream !== media) stopTracks(media);
      stopShare("");
      const denied = ["NotAllowedError", "AbortError"].includes(error.name);
      setStatus(denied ? "Delen is niet toegestaan of geannuleerd. Kies opnieuw Deel TikTok-tab." :
        error.name === "NotSupportedError" ? "Deze browser kan geen tabblad delen. Bekijk de voorvertoning op het TikTok-profiel." :
        (error.message || "Tabblad delen mislukt."), true);
    } finally { if (token === serial && !stream) { share.disabled = false; stop.disabled = true; } }
  }

  function point(event) {
    const frame = canvas.getBoundingClientRect();
    return {x: Math.max(0, Math.min(1, (event.clientX - frame.left) / frame.width)),
      y: Math.max(0, Math.min(1, (event.clientY - frame.top) / frame.height))};
  }

  canvas.addEventListener("pointerdown", event => {
    if (!stream || crop || !source.videoWidth || event.button !== 0) return;
    const start = point(event);
    drag = {start, end: start, pointer: event.pointerId};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (drag?.pointer === event.pointerId) drag.end = point(event);
  });
  canvas.addEventListener("pointerup", event => {
    if (drag?.pointer !== event.pointerId) return;
    const area = rect(drag.start, point(event));
    drag = null;
    if (area.w >= 0.02 && area.h >= 0.02) {
      crop = area;
      reset.disabled = false;
      cropHelp.textContent = "LIVE-kader actief. Kies Kader wissen om opnieuw te selecteren.";
    }
  });
  canvas.addEventListener("pointercancel", () => { drag = null; });
  reset.addEventListener("click", clearCrop);
  sound.addEventListener("click", () => {
    if (!stream?.getAudioTracks().length) return;
    source.muted = !source.muted;
    sound.textContent = source.muted ? "Geluid aan" : "Geluid uit";
  });
  el("account-fullscreen").addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (el("account-canvas-wrap").requestFullscreen) await el("account-canvas-wrap").requestFullscreen();
    } catch { setStatus("Volledig scherm is niet beschikbaar.", true); }
  });
  el("account-open").addEventListener("click", openProfile);
  share.addEventListener("click", beginShare);
  stop.addEventListener("click", () => stopShare());
  document.addEventListener("livekamer:mode", event => setMode(event.detail?.mode));
  // Route the common LIVE form to the profile only in preview mode.
  document.addEventListener("submit", event => {
    if (mode === "account" && event.target === el("live-form")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      openProfile();
    }
  }, true);
  window.addEventListener("pagehide", () => stopShare(""));
  setMode("public");
  if (!supported()) {
    share.disabled = true;
    setStatus("Deze browser ondersteunt geen tabblad delen. Open het profiel en bekijk de LIVE-voorvertoning daar.", true);
  }
})();
