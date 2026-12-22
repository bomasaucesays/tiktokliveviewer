"use strict";
function classifySource(raw, chosen = "auto", allowLoopback = false) {
  const text = raw.trim();
  if (text.length > 8192 || /[\\\u0000-\u001f]/.test(text) || (/^[a-z][a-z\d+.-]*:/i.test(text) && !/^https?:\/\//i.test(text))) throw new Error("Ongeldige link.");
  if (/^@?[A-Za-z0-9._]{1,24}$/.test(text) && !text.endsWith(".") && !text.includes("..")) {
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
    if (!parsed.port && match && !match[1].endsWith(".") && !match[1].includes("..")) return {type: "tiktok", name: match[1], url: "https://www.tiktok.com/@" + match[1] + "/live"};
    if ((["vt.tiktok.com", "vm.tiktok.com"].includes(host) && /^\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname)) || /^\/t\/[A-Za-z0-9_-]+\/?$/.test(parsed.pathname)) throw new Error("Bij deze deellink ontbreekt de naam. Vul de @naam of de volledige profiellink in.");
    throw new Error("Gebruik een TikTok-profiel of LIVE-link.");
  }
  if (!host.includes(".") && !loopback) throw new Error("Gebruik een gebruikersnaam of een geldige link.");
  let type = chosen;
  if (type === "auto") {
    const pathname = parsed.pathname.toLowerCase();
    type = pathname.endsWith(".m3u8") ? "hls" : pathname.endsWith(".mpd") ? "dash" : /\.(mp4|webm|m4v|ogv)$/.test(pathname) ? "file" : "";
  }
  if (!["hls", "dash", "file"].includes(type)) throw new LiveError("format", "Kies het formaat van deze directe videolink.");
  return {type, url: parsed.href};
}
// Only use a media URL actually released by TikTok for this request. Do not
// reinterpret access denials, forward cookies, or try alternate endpoints.
class LiveError extends Error {
  constructor(code,message) { super(message); this.code = code; }
}
function variants(stream) {
  if (!stream || typeof stream !== "object") return [];
  const mediaDomains = ["tiktokcdn.com", "tiktokcdn-us.com", "tiktokcdn-eu.com", "tiktokcdn.net", "tiktokv.com", "tiktokv.us","tiktokcdn-us.net","tiktokcdn-eu.net"];
  const candidates = [];
  const add = (value, type, key = "") => {
    if (typeof value !== "string") return;
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || url.username || url.password || url.port || url.hash) return;
      if (!mediaDomains.some(domain => url.hostname === domain || url.hostname.endsWith("." + domain))) return;
      const extension = type === "hls" ? ".m3u8" : ".mpd";
      if (!url.pathname.toLowerCase().endsWith(extension)) return;
      if (candidates.some(v => v.url === url.href)) return;
      const labels = {origin:"Origineel", uhd:"Ultra HD", fhd:"Full HD", hd:"HD", sd:"SD", ld:"Laag", md:"Middel"};
      const label = Object.hasOwn(labels, key.toLowerCase()) ? labels[key.toLowerCase()] : /^[A-Za-z0-9_ -]{1,20}$/.test(key) ? key.toUpperCase() : "";
      candidates.push({type, url: url.href, label});
    } catch { /* Invalid media source. */ }
  };
  for (const [field, type] of [["hls_pull_url", "hls"], ["hls_pull_url_map", "hls"], ["dash_pull_url", "dash"], ["dash_pull_url_map", "dash"], ["hls","hls"], ["dash","dash"]]) {
    const values = stream[field];
    if (values && typeof values === "object" && !Array.isArray(values)) Object.entries(values).forEach(([key,value]) => add(value, type, key));
    else add(values, type);
  }
  try {
    let details = stream.live_core_sdk_data?.pull_data?.stream_data;
    if (typeof details === "string") details = JSON.parse(details);
    for (const [key, variant] of Object.entries(details?.data || {})) {
      add(variant?.main?.hls, "hls", key);
      add(variant?.main?.dash, "dash", key);
    }
  } catch { /* Unsupported metadata. */ }
  const first = candidates.some(item => item.type === "hls") ? "hls" : "dash";
  return candidates.filter(item => item.type === first).slice(0,12);
}

async function lookupTikTokLive(name, signal, request = fetch) {
  if (!/^[A-Za-z0-9._]{1,24}$/.test(name)) throw new Error("Gebruik de volledige TikTok LIVE-link met gebruikersnaam.");
  const endpoint = new URL("https://webcast.tiktok.com/webcast/room/info_by_user/");
  endpoint.searchParams.set("aid", "1988");
  endpoint.searchParams.set("unique_id", name);
  let response;
  try {
    response = await request(endpoint.href, {method: "GET", mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer", signal});
  } catch {
    if (signal?.aborted) throw new Error("De LIVE-aanvraag is gestopt of heeft te lang geduurd.");
    throw new Error("De browser kon TikToks LIVE-informatie niet lezen. TikTok staat deze externe aanvraag mogelijk niet toe.");
  }
  if (!response.ok) throw new LiveError("denied", response.status === 429 ? "TikTok vraagt om even te wachten. Probeer het later opnieuw." : "TikTok heeft de openbare aanvraag geweigerd.");
  let payload;
  try { payload = await response.json(); }
  catch { throw new Error("TikTok gaf geen geldige LIVE-informatie terug."); }
  return parseRoom(payload, name);
}


function publicRoom(room, name, source) {
  function flag(...keys) {
    const values = keys.map(k=>room[k]);
    if (values.some(v=>[true,1,"1","true"].includes(v))) return true;
    if (values.some(v=>[false,0,"0","false"].includes(v))) return false;
    return null;
  }
  const age = flag("age_restricted","is_age_restricted","ageRestricted","isAgeRestricted");
  if (age || flag("is_private","private","isPrivate","is_restricted","isRestricted","login_required","subscriber_only","sub_only")) {
    throw new LiveError("restricted",age ? "Voor deze LIVE geldt een leeftijdsgrens." : "Deze uitzending is niet vrij toegankelijk.");
  }
  if ([4,"4"].includes(room.status)) throw new LiveError("ended","Deze LIVE is afgelopen.");
  if ((source==="TikTok" || room.status != null) && ![2,"2","live","LIVE"].includes(room.status) ||
      flag("isLive")===false || flag("alive")===false) throw new LiveError("unknown","Er is geen actieve LIVE bevestigd.");
  const who = room.owner?.display_id || room.owner?.unique_id || room.owner?.uniqueId;
  if (who && String(who).toLowerCase() !== name.toLowerCase()) throw new LiveError("unknown","De LIVE-gegevens horen bij een andere naam.");
  const start = Number(room.create_time ?? room.startTime ?? room.start_time);
  const started = start < 1e12 ? start*1000 : start;
  const viewers = room.user_count ?? room.viewerCount ?? room.liveRoomStats?.userCount;
  const clean = v => typeof v === "string" ? v.trim().slice(0,200) : "";
  return {name, source, age, title:clean(room.title), displayName:clean(room.owner?.nickname || room.displayName),
    viewers:Number.isSafeInteger(viewers) && viewers>=0 ? viewers : null, region:clean(room.region),
    startTime:started>Date.UTC(2016,0,1) && started<Date.now()+60000 ? started : null,
    sources:variants(source === "TikTok" ? room.stream_url : room.streamUrls)};
}
function parseRoom(payload,name) {
  if (!Number.isInteger(payload?.status_code)) throw new LiveError("invalid","TikTok gaf geen leesbare LIVE-gegevens terug.");
  if (payload.status_code!==0) throw new LiveError("denied","TikTok heeft voor dit profiel geen openbare LIVE vrijgegeven.");
  if (!payload.data || typeof payload.data!=="object") throw new LiveError("unknown","Er zijn geen bevestigde LIVE-gegevens voor deze naam.");
  return publicRoom(payload.data,name,"TikTok");
}
function parseTicker(payload,now=Date.now()) {
  if (!Array.isArray(payload?.channels)) return [];
  const ts=payload.generatedAt;
  const generated = /^\d{10,13}$/.test(ts) ? (Number(ts)<1e12 ? Number(ts)*1000 : Number(ts)) : Date.parse(ts);
  if (!Number.isFinite(generated) || now-generated>600000 || generated-now>60000) return [];
  const rows=[];
  for (const item of payload.channels) {
    const name=item?.uniqueId;
    if (typeof name !== "string" || !/^[a-z0-9._]{1,24}$/i.test(name) || name.includes("..") || name.endsWith(".")) continue;
    if (rows.some(row=>row.name.toLowerCase()===name.toLowerCase())) continue;
    try {
      const room = publicRoom(item,name,"Tik.Tools");
      if (room.sources.length) rows.push(room);
    } catch { /* Skip non-public or unavailable channels. */ }
    if (rows.length === 10) break;
  }
  return rows.sort((a,b)=>Number(b.region==="BE")-Number(a.region==="BE"));
}
// Small global selection. Never send the search term to this service.
function directory(request=fetch,now=Date.now) {
  let pending=null, next=0, rows=[], expires=0;
  async function load() {
    if (pending) return pending;
    if (now()<next) return now()<expires ? rows : [];
    next=now()+300000;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),9000);
    pending=(async()=>{
      const res=await request("https://api.tik.tools/api/live/top-channels",{
        credentials:"omit",mode:"cors",referrerPolicy:"no-referrer",redirect:"error",cache:"no-store",signal:controller.signal});
      if (!res.ok) {
        const wait=Number(res.headers?.get?.("Retry-After"));
        if (Number.isFinite(wait) && wait>0) next=Math.max(next,now()+wait*1000);
        return [];
      }
      rows=parseTicker(await res.json(),now());
      expires=next;
      return rows;
    })().catch(()=>[]).finally(()=>{clearTimeout(timer); pending=null;});
    return pending;
  }
  return {load,match:name=>now()<expires?rows.find(row=>row.name.toLowerCase()===name.toLowerCase()):undefined,
    get fresh(){return now()<expires;}};
}
const LiveSource={classifySource,parseRoom,variants,lookupTikTokLive,parseTicker,directory};
if (typeof module!=="undefined") module.exports=LiveSource;
if (typeof window!=="undefined") window.LiveSource=LiveSource;
