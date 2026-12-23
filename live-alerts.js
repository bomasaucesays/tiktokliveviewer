(() => {
"use strict";
const profile="// Observe only the explicitly opened monitoring tab, never a normal visit.\n(() => {\n  const name = location.pathname.slice(2).replace(/\\/$/,\"\").toLowerCase();\n  const here = () => names.includes(name) && location.pathname.toLowerCase().replace(/\\/$/,\"\") === \"/@\" + name && location.hash === \"#livekamer-check\";\n  if (!here()) return;\n  let sent = \"\", stopped = false;\n  function readBadge() {\n    if (!here() || stopped) return;\n    const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== \"hidden\";\n    const title = Array.from(document.querySelectorAll(\"h2\")).find(h=>visible(h) && h.innerText.trim().toLowerCase() === name);\n    const ready = title && Array.from(document.querySelectorAll(\"h3\")).some(visible);\n    const live = ready && Array.from(document.links).some(a => visible(a) && a.origin === location.origin &&\n      a.pathname.toLowerCase() === \"/@\" + name + \"/live\" && a.innerText.trim().toUpperCase() === \"LIVE\");\n    const status = live ? \"live\" : ready ? \"unconfirmed\" : \"unknown\";\n    if (status === sent) return;\n    sent = status;\n    chrome.runtime.sendMessage({type:\"profile\",name,status}).catch(()=>{stopped=true;});\n  }\n  setTimeout(readBadge,3500);\n  setTimeout(readBadge,12000);\n  setTimeout(readBadge,30000);\n  chrome.runtime.onMessage.addListener((msg, sender, reply)=>{\n    if (sender.id !== chrome.runtime.id || msg.type !== \"refresh\" || !here() || stopped) return;\n    reply(true);\n    location.reload();\n  });\n})();";
const worker="const root=\"https://www.tiktok.com/@\", site=\"https://verdanskio.github.io/tiktokliveviewer/\";\nconst watchURL=n=>root+n+\"#livekamer-check\";\nconst store=chrome.storage.local;\nconst slots=chrome.storage.session;\nconst latest=async()=> (await store.get(\"states\")).states || {};\nconst ids=async()=> (await slots.get(\"tabs\")).tabs || {};\nlet queue=Promise.resolve();\nfunction run(fn){queue=queue.then(fn).catch(err=>console.warn(err.message));return queue;}\nasync function badge(){\n  const states=await latest();\n  const count=names.filter(n=>states[n]?.status===\"live\" && Date.now()-states[n].at<390000).length;\n  await chrome.action.setBadgeText({text:count ? String(count) : \"\"});\n}\nasync function start(){\n  const tabs=await ids();\n  for(const n of names){\n    if(Number.isInteger(tabs[n])){\n      try{if(await chrome.tabs.sendMessage(tabs[n],{type:\"refresh\"})) continue;}catch{}\n    }\n    const t=await chrome.tabs.create({url:watchURL(n),active:false});\n    tabs[n]=t.id;\n    await slots.set({tabs});\n  }\n  await store.set({enabled:true});\n  await chrome.alarms.create(\"check\",{periodInMinutes:5});\n}\nasync function stop(){\n  await chrome.alarms.clear(\"check\");\n  await slots.clear();\n  await store.set({states:{},enabled:false});\n  await badge();\n  for(const n of names) await chrome.notifications.clear(n);\n}\nchrome.action.onClicked.addListener(()=>run(async()=>{\n  await chrome.tabs.create({url:site+\"#meldingen/\"+names.join(\",\")});\n}));\nchrome.runtime.onStartup.addListener(()=>run(async()=>{\n  if((await store.get(\"enabled\")).enabled) await start();\n}));\nchrome.alarms.onAlarm.addListener(alarm=>run(async()=>{\n  if(alarm.name!==\"check\" || !(await store.get(\"enabled\")).enabled)return;\n  const tabs=await ids();\n  for(const id of Object.values(tabs)){\n    try{await chrome.tabs.sendMessage(id,{type:\"refresh\"});}catch{}\n  }\n  await badge();\n}));\nchrome.tabs.onRemoved.addListener(id=>run(async()=>{\n  const tabs=await ids(), name=names.find(n=>tabs[n]===id);\n  if(!name)return;\n  delete tabs[name];await slots.set({tabs});\n  const states=await latest();delete states[name];await store.set({states});\n  if(!Object.keys(tabs).length)await stop();else await badge();\n}));\nchrome.runtime.onMessage.addListener((msg,sender,reply)=>{\n  if(sender.id!==chrome.runtime.id || sender.frameId!==0)return;\n  if(sender.url?.startsWith(site) && [\"start\",\"stop\"].includes(msg.type)){\n    run(msg.type===\"start\"?start:stop).then(()=>reply(true));return true;\n  }\n  const n=msg.name;\n  if(msg.type!==\"profile\" || !names.includes(n) || sender.url?.split(/[?#]/)[0].replace(/\\/$/,\"\")!==root+n ||\n    ![\"live\",\"unknown\",\"unconfirmed\"].includes(msg.status)) return;\n  run(async()=>{\n    if((await ids())[n]!==sender.tab?.id || !(await store.get(\"enabled\")).enabled)return;\n    const states=await latest(), old=states[n], now=Date.now();\n    const last=msg.status===\"live\"?now:(old?.last||0);\n    const notify=msg.status===\"live\" && (!old?.last || now-old.last>480000);\n    states[n]={status:msg.status,at:now,last};\n    await store.set({states});\n    await badge();\n    if(notify)await chrome.notifications.create(n,{type:\"basic\",iconUrl:\"icon.png\",title:\"@\"+n+\" is LIVE\",message:\"Open Livekamer om een speler te kiezen.\"});\n  }).then(()=>reply(true));return true;\n});\nchrome.notifications.onClicked.addListener(n=>{\n  if(names.includes(n)){chrome.tabs.create({url:site+\"#meldingen/\"+names.join(\",\")});chrome.notifications.clear(n);}\n});";
const bridge="// The site may display only these two statuses. No credentials leave TikTok.\nfunction connect() {\n  const box=document.getElementById(\"live-alerts\");\n  if(!box || box.dataset.pair!==names.join(\",\"))return;\n  const control=document.getElementById(\"watch-control\");\n  async function update(){\n    const {enabled,states={}}=await chrome.storage.local.get([\"enabled\",\"states\"]);\n    if(!chrome.runtime.id)return;\n    const rows=names.map(n=>[n,states[n]?.status||\"unknown\",states[n]?.at||0]);\n    box.dataset.monitor=JSON.stringify({enabled:!!enabled,rows});\n    box.dispatchEvent(new Event(\"livekamer-update\"));\n  }\n  function bind(el,off){\n    el.addEventListener(\"click\",async ev=>{\n      if(!ev.isTrusted || !chrome.runtime.id)return;\n      const {enabled}=await chrome.storage.local.get(\"enabled\");\n      if(off && !enabled)return;\n      if(!enabled && !confirm(\"Controleer \"+names.map(n=>\"@\"+n).join(\" en \")+\" in twee TikTok-tabbladen om de 5 minuten? De controle start ook wanneer je deze browser opnieuw opent. Je profielbezoek kan zichtbaar zijn.\"))return;\n      control.disabled=true;\n      try{await chrome.runtime.sendMessage({type:enabled?\"stop\":\"start\"});await update();}\n      finally{control.disabled=false;}\n    });\n  }\n  bind(control,false);\n  bind(document.getElementById(\"alert-stop\"),true);\n  chrome.storage.onChanged.addListener((changes,area)=>{if(area===\"local\")update();});\n  update();\n}\nif(document.readyState===\"loading\")document.addEventListener(\"DOMContentLoaded\",connect,{once:true});else connect();";
// Store the files without compression. No remote scripts or extension store required.
function makeZip(parts){
  const u16=n=>[n&255,n>>>8&255],u32=n=>[...u16(n),...u16(n>>>16)];
  const enc=new TextEncoder(),data=[],index=[];
  for(const [key,value] of Object.entries(parts)){
    const name=enc.encode(key),file=typeof value==="string"?enc.encode(value):value;
    let crc=-1;
    for(const b of file){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    const fields=[...u16(20),...u16(0),...u16(0),...u16(0),...u16(33),...u32(~crc),...u32(file.length),...u32(file.length),...u16(name.length),0,0];
    index.push(...u32(0x02014b50),...u16(20),...fields,...Array(10).fill(0),...u32(data.length),...name);
    data.push(...u32(0x04034b50),...fields,...name,...file);
  }
  const count=Object.keys(parts).length;
  return new Uint8Array([...data,...index,...u32(0x06054b50),0,0,0,0,...u16(count),...u16(count),...u32(index.length),...u32(data.length),0,0]);
}
function buildPackage(names,icon){
  const prefix="const names="+JSON.stringify(names)+";\n";
  const manifest={
    manifest_version:3, name:"Livekamer • LIVE-meldingen", version:"1.1.0",minimum_chrome_version:"120",
    description:"Meldingen voor twee TikTok-profielen in je eigen browser. Klik op de extensie voor Livekamer.",
    permissions:["storage","notifications","alarms"],
    icons:{"128":"icon.png"},action:{default_title:"Open Livekamer"},
    background:{service_worker:"watch.js"},
    content_scripts:[
      {matches:names.map(n=>"https://www.tiktok.com/@"+n+"*"),js:["profile.js"],run_at:"document_idle"},
      {matches:["https://verdanskio.github.io/tiktokliveviewer/*"],js:["bridge.js"],run_at:"document_idle"}
    ]
  };
  return makeZip({"manifest.json":JSON.stringify(manifest,null,2),"icon.png":icon,"watch.js":prefix+worker,"profile.js":prefix+profile,"bridge.js":prefix+bridge});
}
function download(names){
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=128;
  const c=canvas.getContext("2d");c.fillStyle="#151934";c.fillRect(0,0,128,128);
  c.fillStyle="#50efd0";c.beginPath();c.arc(64,64,51,0,Math.PI*2);c.fill();
  c.fillStyle="#151934";c.beginPath();c.moveTo(50,36);c.lineTo(93,64);c.lineTo(50,92);c.fill();
  const icon=Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]),ch=>ch.charCodeAt(0));
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([buildPackage(names,icon)],{type:"application/zip"}));
  a.download="Livekamer-meldingen.zip";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
const by=id=>document.getElementById(id);
by("switch-woef").onclick=()=>{
  by("stream-url").value=by("options-name").textContent;
  by("provider").value="woef";
  by("provider").dispatchEvent(new Event("change",{bubbles:true}));
  by("stream-form").requestSubmit();
};
const key="livekamer.alerts.v1",bar=by("live-alerts"),list=by("alert-list"),info=by("alert-info"),save=by("alert-save");
let saved="";
try{saved=localStorage.getItem(key)||"";}catch{}
const fromLink=location.hash.startsWith("#meldingen/"),raw=fromLink?location.hash.slice(11):saved;
if(!/^[a-z0-9._]{1,24},[a-z0-9._]{1,24}$/i.test(raw))return;
const names=[...new Set(raw.toLowerCase().split(","))];
if(names.length!==2||names.some(n=>n.includes("..")||n.endsWith(".")))return;
bar.dataset.pair=names.join(",");
bar.hidden=false;
save.hidden=saved===raw;
save.onclick=()=>{
  try{localStorage.setItem(key,raw);save.hidden=true;}
  catch{save.textContent="Opslaan geblokkeerd";}
};
by("alert-stop").onclick=()=>{
  bar.hidden=true;
  try{localStorage.removeItem(key);localStorage.removeItem(key+"."+raw);}catch{}
  if(fromLink)history.replaceState(null,"",location.pathname+location.search);
};
const control=by("watch-control"),guide=by("watch-guide");
by("download-watch").onclick=()=>download(names);
const links=names.map(n=>{
  const a=document.createElement("button");
  a.type="button";
  a.onclick=()=>{
    const input=by("stream-url");
    input.value="@"+n;
    input.dispatchEvent(new Event("input",{bubbles:true}));
    input.focus();
    input.scrollIntoView({block:"center"});
  };
  list.append(a);return a;
});
function draw(){
  if(bar.hidden)return;
  let state;
  try{state=JSON.parse(bar.dataset.monitor);}catch{}
  control.hidden=!state;
  control.textContent=state?.enabled?"Controle stoppen":"Controle starten";
  guide.hidden=!!state;
  let updates=0,ambiguous=0;
  names.forEach((name,i)=>{
    const row=state?.rows?.find?.(r=>r[0]===name);
    const fresh=state?.enabled&&row?.[2]>Date.now()-390000;
    const live=fresh&&row[1]==="live";
    if(fresh)updates++;
    if(fresh&&row[1]==="unknown")ambiguous++;
    const link=links[i];
    link.className=live?"onair":"";
    const text=(live?"● ":"")+"@"+name+(live?" is LIVE · Kies speler":" · Kies speler");
    if(link.textContent!==text)link.textContent=text;
    link.title=fresh?(live?"LIVE":row[1]==="unknown"?"Status onbekend":"Geen LIVE bevestigd")+" om "+new Date(row[2]).toLocaleTimeString("nl-BE",{hour:"2-digit",minute:"2-digit"}):"Gebruikersnaam invullen zonder de LIVE te openen";
  });
  const note=!state?"Automatische controle vereist de uitbreiding":!state.enabled?"Controle uit":updates<2?"Wachten op TikTok · "+updates+"/2 gecontroleerd":ambiguous?"Status deels of volledig onbekend":"Beide profielen gecontroleerd · elke 5 min";
  if(info.textContent!==note)info.textContent=note;
}
bar.addEventListener("livekamer-update",draw);
document.addEventListener("visibilitychange",draw);
setInterval(draw,30000);draw();
})();