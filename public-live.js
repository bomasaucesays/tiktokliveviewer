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
    type = pathname.endsWith(".m3u8") ? "hls" : pathname.endsWith(".mpd") ? "dash" : pathname.endsWith(".flv") ? "flv" : /\.(mp4|webm|m4v|ogv)$/.test(pathname) ? "file" : "";
  }
  if (!["hls", "dash", "flv", "file"].includes(type)) throw new LiveError("format", "Kies het formaat van deze directe videolink.");
  return {type, url: parsed.href};
}
// Only use a media URL actually released by TikTok for this request. Do not
// reinterpret access denials, forward cookies, or try alternate endpoints.
class LiveError extends Error {
  constructor(code,message) { super(message); this.code = code; }
}
const mediaDomains = ["tiktokcdn.com","tiktokcdn-us.com","tiktokcdn-eu.com","tiktokcdn.net","tiktokv.com","tiktokv.us","tiktokcdn-us.net","tiktokcdn-eu.net"];
function mediaUrl(value, type) {
  if (typeof value !== "string" || value.length>8192) return null;
  try {
    const url=new URL(value);
    if (url.protocol!=="https:" || url.username || url.password || url.port || url.hash) return null;
    if (!mediaDomains.some(base=>url.hostname===base || url.hostname.endsWith("."+base))) return null;
    if (!url.pathname.toLowerCase().endsWith({hls:".m3u8",flv:".flv",dash:".mpd"}[type])) return null;
    return url.href;
  } catch {return null;}
}
function variants(stream) {
  if (!stream || typeof stream!=="object") return [];
  const labels={origin:"Origineel",uhd_h:"Ultra HD+",uhd:"Ultra HD",fhd:"Full HD",hd_h:"HD+",hd:"HD",sd:"SD",ld:"Laag",sld:"Zeer laag",md:"Middel"};
  const entries = [];
  function add(raw,key="") {
    if (!raw || typeof raw!=="object" || /^(ao|audio|audio_only)$/i.test(key)) return;
    const hls=mediaUrl(raw.hls,"hls"), flv=mediaUrl(raw.flv,"flv"), dash=mediaUrl(raw.dash,"dash");
    if (!hls && !flv && !dash) return;
    const tier=key.toLowerCase();
    const label=Object.hasOwn(labels,tier)?labels[tier]:/^[a-z0-9_ -]{1,20}$/i.test(key)?key.toUpperCase().replaceAll("_"," "):"";
    const type=hls?"hls":dash?"dash":"flv";
    const item={type,url:hls || dash || flv,label};
    if (hls && flv) item.fallback={type:"flv",url:flv};
    const preferred=key===stream.default_quality || item.url===stream.hlsPullUrl;
    const codec=String(raw.codec || "").toLowerCase();
    const priority=(/hevc|h265|hvc1/.test(codec)?10:0)+(type==="flv"?4:0)+(preferred?0:tier==="origin"?1:2);
    entries.push({item,priority});
  }
  for(const [key,raw] of Object.entries(stream.stream_urls || {})) add(raw,key);
  const primaryHls=stream.hlsPullUrl || stream.hls_pull_url || stream.hls;
  const primaryFlv=stream.flvPullUrl || stream.flv_pull_url || stream.flv;
  const primaryDash=stream.dash_pull_url || stream.dash;
  add({hls:primaryHls,flv:primaryFlv,dash:primaryDash,codec:stream.codec});
  for (const [type,map] of [["hls",stream.hls_pull_url_map],["dash",stream.dash_pull_url_map],["hls",stream.hls],["flv",stream.flv],["dash",stream.dash]]) {
    if (map && typeof map==="object") for (const [label,url] of Object.entries(map)) add({[type]:url},label);
  }
  try {
    let details=stream.live_core_sdk_data?.pull_data?.stream_data;
    if (typeof details==="string") details=JSON.parse(details);
    for(const [key,value] of Object.entries(details?.data || {})) add(value?.main,key);
  } catch { /* Optional metadata. */ }
  const sources=[];
  for(const {item} of entries.sort((a,b)=>a.priority-b.priority)) {
    const previous=sources.find(s=>s.url===item.url || s.fallback?.url===item.url);
    if(previous) {
      if(!previous.fallback && item.fallback) previous.fallback=item.fallback;
      if(!previous.label && item.label) previous.label=item.label;
      continue;
    }
    sources.push(item);
  }
  // Prefer one consistent set of qualities to duplicate FLV-only aliases.
  const hls=sources.filter(s=>s.type==="hls");
  for (const candidate of hls) {
    if (candidate.fallback) continue;
    const match=sources.find(s=>s.type==="flv" && s.label===candidate.label);
    if (match) candidate.fallback={type:"flv",url:match.url};
  }
  return (hls.length?hls:sources).slice(0,12);
}

// Public, keyless lookup supported by the Tik.Tools recorder SDK. Only the
// validated public creator handle goes into the request, never a pasted URL.
async function lookupTikTokLive(name, signal, request = fetch) {
  if (!validHandle(name)) throw new LiveError("invalid","Vul een geldige TikTok-gebruikersnaam in.");
  let response;
  try {
    response = await request("https://api.tik.tools/webcast/room_video", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({unique_id:name}), credentials:"omit", mode:"cors",
      redirect:"error", cache:"no-store", referrerPolicy:"no-referrer", signal
    });
  } catch {
    if (signal?.aborted) throw new LiveError("timeout","De aanvraag duurde te lang. Probeer het later opnieuw.");
    throw new LiveError("network","Je browser kon Tik.Tools niet bereiken. Controleer je verbinding en probeer het opnieuw.");
  }
  if (response.status===429) {
    let data;
    try { data=await response.json(); } catch { /* The provider may send an empty body. */ }
    const header=response.headers?.get?.("Retry-After");
    const seconds=Number(header || data?.retry_after || data?.retryAfter || data?.retry_after_seconds);
    const wait=Number.isFinite(seconds) ? seconds : (Date.parse(header)-Date.now())/1000;
    throw rateLimit(wait);
  }
  if (response.status===404) throw new LiveError("notfound","Geen openbare LIVE gevonden voor @"+name+". Controleer de naam of probeer het later opnieuw.");
  if ([401,403].includes(response.status)) throw new LiveError("denied","Tik.Tools geeft deze uitzending niet vrij voor de openbare speler.");
  if (!response.ok) throw new LiveError("service","Tik.Tools is tijdelijk niet beschikbaar. Probeer het later opnieuw.");
  let payload;
  try { payload = await response.json(); }
  catch { throw new LiveError("invalid","De LIVE-gegevens zijn niet leesbaar. Probeer het opnieuw."); }
  return parseRoom(payload,name);
}

function rateLimit(wait) {
  const valid=Number.isFinite(wait) && wait>0;
  const hint=valid ? " Probeer het over "+Math.ceil(wait/60)+" min. opnieuw." : " Probeer het later opnieuw.";
  const error=new LiveError("limit","De gratis opzoeklimiet van Tik.Tools is bereikt."+hint);
  if (valid) error.retryAfter=wait;
  return error;
}

// Recent successful lookups stay in this tab's memory. A failed or ended
// video is evicted immediately. No local storage, background retries or log.
function recentRooms(lookup=lookupTikTokLive,now=Date.now) {
  const entries=new Map();
  let retryAt=0;
  function forget(name) { if (name) entries.delete(name.toLowerCase()); }
  function clear() { entries.clear(); }
  function prune() {
    for(const [key,item] of entries) if(now()>=item.expires) entries.delete(key);
  }
  async function get(name,signal) {
    if (!validHandle(name)) throw new LiveError("invalid","Ongeldige gebruikersnaam.");
    prune();
    const key=name.toLowerCase();
    const cached=entries.get(key);
    if(cached) return cached.room;
    if(now()<retryAt) throw rateLimit((retryAt-now())/1000);
    try {
      const room=await lookup(name,signal);
      if(!signal?.aborted && room?.sources?.length) {
        if(entries.size>=10) entries.delete(entries.keys().next().value);
        entries.set(key,{room,expires:now()+120000});
      }
      return room;
    } catch (error) {
      if(error.code==="limit" && error.retryAfter>0) retryAt=now()+error.retryAfter*1000;
      throw error;
    }
  }
  return {get,forget,clear,prune};
}

function validHandle(name) {
  return typeof name==="string" && /^[a-z0-9._]{1,24}$/i.test(name) && !name.includes("..") && !name.endsWith(".");
}

function publicRoom(room, name, listing=false) {
  function flag(...keys) {
    const values = keys.map(k=>room[k]);
    if (values.some(v=>[true,1,"1","true"].includes(v))) return true;
    if (values.some(v=>[false,0,"0","false"].includes(v))) return false;
    return null;
  }
  const age = flag("age_restricted","is_age_restricted","ageRestricted","isAgeRestricted");
  if (age || flag("is_private","private","isPrivate","is_restricted","isRestricted","login_required","subscriber_only","sub_only","requires_login","requiresLogin","subscribers_only","isPrivateRoom","restricted","isSubscriberOnly","isSubOnly")) {
    throw new LiveError("restricted",age ? "Voor deze LIVE geldt een leeftijdsgrens." : "Deze uitzending is niet vrij toegankelijk.");
  }
  if ([4,"4"].includes(room.status)) throw new LiveError("ended","Deze LIVE is afgelopen.");
  const signals = ["alive","isLive","is_live"].map(k=>flag(k));
  if (signals.includes(true) && signals.includes(false)) throw new LiveError("unknown","De bron geeft tegenstrijdige informatie.");
  if (signals.includes(false) && (room.status==null || room.status==="offline")) {
    throw new LiveError("offline","@"+name+" is volgens Tik.Tools momenteel niet live.");
  }
  if ((room.status!=null && ![2,"2","live","LIVE"].includes(room.status)) ||
      signals.includes(false) ||
      (!listing && room.status==null && !signals.includes(true))) {
    throw new LiveError("unknown","Er is geen actieve LIVE bevestigd.");
  }
  if (flag("stream_verified")===false) throw new LiveError("unavailable","Tik.Tools kon de stream niet bevestigen. Probeer het straks opnieuw.");
  const who = room.owner?.display_id || room.owner?.unique_id || room.owner?.uniqueId;
  if (who && String(who).toLowerCase() !== name.toLowerCase()) throw new LiveError("unknown","De LIVE-gegevens horen bij een andere naam.");
  const start = Number(room.create_time ?? room.startTime ?? room.start_time);
  const started = start < 1e12 ? start*1000 : start;
  const viewers = room.user_count ?? room.viewerCount ?? room.liveRoomStats?.userCount;
  const clean = v => typeof v === "string" ? v.trim().slice(0,200) : "";
  return {name, source:"Tik.Tools", age, title:clean(room.title), displayName:clean(room.owner?.nickname || room.displayName),
    viewers:Number.isSafeInteger(viewers) && viewers>=0 ? viewers : null, region:clean(room.region),
    startTime:started>Date.UTC(2016,0,1) && started<Date.now()+60000 ? started : null,
    sources:variants(listing ? room.streamUrls : (room.stream_url || room))};
}
function parseRoom(payload,name) {
  if (!Number.isInteger(payload?.status_code)) throw new LiveError("invalid","Tik.Tools gaf geen leesbare LIVE-gegevens terug.");
  if ([401,403].includes(payload.status_code)) throw new LiveError("denied","De zoekdienst geeft geen toegang tot deze LIVE.");
  if (payload.status_code===429) throw rateLimit(Number(payload.retry_after));
  if (payload.status_code!==0) throw new LiveError("unknown","De zoekdienst kon de LIVE-status niet vaststellen.");
  if (!payload.data || typeof payload.data!=="object") throw new LiveError("unknown","Er zijn geen bevestigde LIVE-gegevens voor deze naam.");
  return publicRoom(payload.data,name);
}
function parseTicker(payload,now=Date.now()) {
  if (!Array.isArray(payload?.channels)) return [];
  const ts=payload.generatedAt;
  const generated = /^\d{10,13}$/.test(ts) ? (Number(ts)<1e12 ? Number(ts)*1000 : Number(ts)) : Date.parse(ts);
  if (!Number.isFinite(generated) || now-generated>600000 || generated-now>60000) return [];
  const rows=[];
  for (const item of payload.channels) {
    const name=item?.uniqueId;
    if (!validHandle(name)) continue;
    if (rows.some(row=>row.name.toLowerCase()===name.toLowerCase())) continue;
    try {
      // The public ticker normally lists names and viewer counts only.
      rows.push(publicRoom(item,name,true));
    } catch { /* Skip non-public or unavailable channels. */ }
    if (rows.length === 10) break;
  }
  return rows.sort((a,b)=>Number(b.region==="BE")-Number(a.region==="BE"));
}
// Fetch the global selection once per five minutes. Resolve only on click.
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
const LiveSource={classifySource,parseRoom,variants,lookupTikTokLive,parseTicker,directory,recentRooms};
if (typeof module!=="undefined") module.exports=LiveSource;
if (typeof window!=="undefined") window.LiveSource=LiveSource;
