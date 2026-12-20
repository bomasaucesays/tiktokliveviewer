"use strict";
function classifySource(raw, chosen = "auto", allowLoopback = false) {
  const text = raw.trim();
  if (/^@?[A-Za-z0-9._]{1,24}$/.test(text)) {
    const name = text.replace(/^@/, "");
    return {type: "tiktok", name, url: "https://www.tiktok.com/@" + name + "/live"};
  }
  let parsed;
  try { parsed = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text); }
  catch { throw new Error("Gebruik een geldige URL."); }
  const loopback = allowLoopback && ["localhost", "127.0.0.1"].includes(parsed.hostname);
  if ((parsed.protocol !== "https:" && !(loopback && parsed.protocol === "http:")) || parsed.username || parsed.password) throw new Error("Gebruik een HTTPS-link zonder inloggegevens in de URL.");
  const host = parsed.hostname.toLowerCase();
  if (["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vt.tiktok.com", "vm.tiktok.com"].includes(host)) {
    const match = parsed.pathname.match(/^\/@([A-Za-z0-9._]{1,24})(?:\/live)?\/?$/);
    if (match) return {type: "tiktok", name: match[1], url: "https://www.tiktok.com/@" + match[1] + "/live"};
    if ((["vt.tiktok.com", "vm.tiktok.com"].includes(host) && /^\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname)) || /^\/t\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname)) return {type: "tiktok", url: parsed.href};
    throw new Error("Gebruik een TikTok-profiel of LIVE-link.");
  }
  let type = chosen;
  if (type === "auto") {
    const pathname = parsed.pathname.toLowerCase();
    type = pathname.endsWith(".m3u8") ? "hls" : pathname.endsWith(".mpd") ? "dash" : /\.(mp4|webm|m4v|ogv)$/.test(pathname) ? "file" : "";
  }
  if (!["hls", "dash", "file"].includes(type)) throw new Error("Kies het videoformaat als de directe link geen herkenbare bestandsextensie heeft.");
  return {type, url: parsed.href};
}
// Only use a media URL actually released by TikTok for this request. Do not
// reinterpret access denials, forward cookies, or try alternate endpoints.
function selectLiveSource(payload) {
  if (!payload || !Number.isInteger(payload.status_code)) throw new Error("TikTok gaf geen geldige LIVE-informatie terug.");
  if (payload.status_code !== 0) throw new Error("TikTok geeft deze LIVE niet vrij voor je huidige browsersessie.");
  if (payload.data?.status !== 2) throw new Error("TikTok bevestigt niet dat deze uitzending nu LIVE is.");
  const stream = payload.data.stream_url;
  if (!stream || typeof stream !== "object") throw new Error("TikTok heeft geen afspeelbare bron vrijgegeven.");
  const mediaDomains = ["tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "tiktokcdn.net", "tiktokv.com", "tiktokv.us"];
  const candidates = [];
  const add = (value, type) => {
    if (typeof value !== "string") return;
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return;
      if (!mediaDomains.some(domain => url.hostname === domain || url.hostname.endsWith("." + domain))) return;
      const extension = type === "hls" ? ".m3u8" : ".mpd";
      if (!url.pathname.toLowerCase().endsWith(extension)) return;
      candidates.push({type, url: url.href});
    } catch { /* Invalid media source. */ }
  };
  for (const [field, type] of [["hls_pull_url", "hls"], ["hls_pull_url_map", "hls"], ["dash_pull_url", "dash"], ["dash_pull_url_map", "dash"]]) {
    const values = stream[field];
    if (values && typeof values === "object" && !Array.isArray(values)) Object.values(values).forEach(value => add(value, type));
    else add(values, type);
  }
  try {
    let details = stream.live_core_sdk_data?.pull_data?.stream_data;
    if (typeof details === "string") details = JSON.parse(details);
    for (const variant of Object.values(details?.data || {})) {
      add(variant?.main?.hls, "hls");
      add(variant?.main?.dash, "dash");
    }
  } catch { /* Unsupported metadata. */ }
  if (!candidates.length) throw new Error("TikTok heeft geen HTTPS HLS- of DASH-videobron voor je browsersessie vrijgegeven.");
  return candidates.find(item => item.type === "hls") || candidates[0];
}

async function lookupTikTokLive(name, signal, request = fetch) {
  if (!/^[A-Za-z0-9._]{1,24}$/.test(name)) throw new Error("Gebruik de volledige TikTok LIVE-link met gebruikersnaam.");
  const endpoint = new URL("https://webcast.tiktok.com/webcast/room/info_by_user/");
  endpoint.searchParams.set("aid", "1988");
  endpoint.searchParams.set("unique_id", name);
  let response;
  try {
    // Let the browser use only the cookies TikTok and the browser permit. A
    // rejected cross-origin request is a final result, not a reason to bypass it.
    response = await request(endpoint.href, {method: "GET", mode: "cors", credentials: "include", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer", signal});
  } catch {
    if (signal?.aborted) throw new Error("De LIVE-aanvraag is gestopt of heeft te lang geduurd.");
    throw new Error("De browser kon TikToks LIVE-informatie niet lezen. TikTok staat deze externe aanvraag mogelijk niet toe.");
  }
  if (!response.ok) throw new Error("TikTok heeft de LIVE-aanvraag geweigerd.");
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error("TikTok gaf geen geldige LIVE-informatie terug."); }
  return selectLiveSource(payload);
}

if (typeof module !== "undefined") module.exports = {classifySource, selectLiveSource, lookupTikTokLive};
if (typeof document !== "undefined") (() => {
  const $ = id => document.getElementById(id);
  const video = $("browser-video");
  let player = null, serial = 0, pendingLookup = null;
  const reset = () => {
    ++serial;
    if (pendingLookup) { pendingLookup.abort(); pendingLookup = null; }
    if (player) { try { player.destroy ? player.destroy() : player.reset(); } catch {} player = null; }
    video.pause(); video.removeAttribute("src"); video.load(); video.hidden = true;
    $("browser-placeholder").hidden = false; $("browser-stop").disabled = true;
    $("browser-screen").dataset.state = "idle";
  };
  const status = (message, error = false) => { $("browser-status").textContent = message; $("browser-status").classList.toggle("error", error); };
  const failed = message => { reset(); $("browser-heading").textContent = "Videobron niet beschikbaar"; $("browser-description").textContent = message; status(message,true); };
  const networkError = "De videobron is niet bereikbaar of staat afspelen vanaf deze website niet toe. Controleer de link en toegang bij de bron.";
  video.addEventListener("playing", () => { if (!video.hidden) status("Video wordt afgespeeld."); });
  video.addEventListener("waiting", () => { if (!video.hidden) status("Video buffert…"); });
  video.addEventListener("error", () => { if (!video.hidden) failed(networkError); });
  $("browser-stop").addEventListener("click", () => { reset(); $("browser-heading").textContent = "Klaar om te kijken"; $("browser-description").textContent = "Plak een toegankelijke videolink om te starten."; $("browser-title").textContent = "Geen actieve videobron"; status("Gestopt."); });
  $("stream-form").addEventListener("submit", async event => {
    event.preventDefault(); reset(); $("tiktok-options").hidden = true;
    let source;
    try { source = classifySource($("stream-url").value, $("stream-format").value, ["localhost", "127.0.0.1"].includes(location.hostname)); }
    catch (error) { failed(error.message); return; }
    if (source.type === "tiktok") {
      $("tiktok-open").href = source.url; $("hondje-open").hidden = !source.name;
      if (source.name) $("hondje-open").href = "https://hondjewoef.com/live-connect/" + encodeURIComponent(source.name);
      $("browser-title").textContent = source.name ? "@" + source.name : "TikTok LIVE";
      if (!source.name) { $("tiktok-options").hidden = false; failed("Gebruik de volledige TikTok LIVE-link met @gebruikersnaam."); return; }
      const lookupToken = serial;
      const controller = new AbortController();
      pendingLookup = controller;
      const timer = setTimeout(() => controller.abort(), 12000);
      $("browser-heading").textContent = "LIVE-videobron zoeken";
      $("browser-description").textContent = "De browser vraagt TikTok rechtstreeks om de videobron.";
      $("browser-screen").dataset.state = "starting";
      $("browser-stop").disabled = false;
      status("LIVE-informatie ophalen bij TikTok…");
      try {
        source = await lookupTikTokLive(source.name, controller.signal);
        if (serial !== lookupToken) return;
      } catch (error) {
        if (serial !== lookupToken) return;
        $("tiktok-options").hidden = false;
        failed(error.message);
        return;
      } finally {
        clearTimeout(timer);
        if (pendingLookup === controller) pendingLookup = null;
      }
    }
    const token = serial;
    const guardedFail = () => { if (serial === token) failed(networkError); };
    const play = () => { if (serial === token) video.play().catch(() => { if (serial === token) status("Druk op de afspeelknop om te starten."); }); };
    $("browser-title").textContent = source.type === "hls" ? "HLS livestream" : source.type === "dash" ? "DASH livestream" : "Directe video";
    $("browser-placeholder").hidden = true; video.hidden = false; $("browser-stop").disabled = false; status("Videobron openen…");
    try {
      if (source.type === "hls" && window.Hls?.isSupported()) {
        player = new window.Hls(); player.attachMedia(video); player.on(window.Hls.Events.MEDIA_ATTACHED, () => { if (serial === token) player.loadSource(source.url); });
        player.on(window.Hls.Events.MANIFEST_PARSED, play); player.on(window.Hls.Events.ERROR, (_, data) => { if (data.fatal) guardedFail(); });
      } else if (source.type === "dash") {
        if (!window.dashjs) return failed("De DASH-speler is niet beschikbaar.");
        player = window.dashjs.MediaPlayer().create(); player.on(window.dashjs.MediaPlayer.events.ERROR, guardedFail); player.initialize(video, source.url, true);
      } else if (source.type === "file" || video.canPlayType("application/vnd.apple.mpegurl")) { video.src = source.url; play(); }
      else failed("Deze browser ondersteunt dit videoformaat niet.");
    } catch { guardedFail(); }
  });
  window.addEventListener("pagehide", reset);
})();
