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
if (typeof module !== "undefined") module.exports = {classifySource};
if (typeof document !== "undefined") (() => {
  const $ = id => document.getElementById(id);
  const video = $("browser-video");
  let player = null, serial = 0;
  const reset = () => {
    ++serial;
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
  $("stream-form").addEventListener("submit", event => {
    event.preventDefault(); reset(); $("tiktok-options").hidden = true;
    let source;
    try { source = classifySource($("stream-url").value, $("stream-format").value, ["localhost", "127.0.0.1"].includes(location.hostname)); }
    catch (error) { failed(error.message); return; }
    if (source.type === "tiktok") {
      $("tiktok-open").href = source.url; $("hondje-open").hidden = !source.name;
      if (source.name) $("hondje-open").href = "https://hondjewoef.com/live-connect/" + encodeURIComponent(source.name);
      $("tiktok-options").hidden = false; $("browser-title").textContent = source.name ? "@" + source.name : "TikTok LIVE";
      $("browser-heading").textContent = "Directe videolink nodig"; $("browser-description").textContent = "Open de LIVE via een van de links hierboven, of plak een toegankelijke videobron."; status("TikTok LIVE-link herkend; dit is geen directe videobron."); return;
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
