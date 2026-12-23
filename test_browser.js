"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {classifySource,parseRoom,variants,lookupTikTokLive,parseTicker,directory,recentRooms}=require("./public-live.js");
const hls="https://video.tiktokcdn.com/stream.m3u8?x=1";
const dash="https://video.tiktokcdn.com/stream.mpd";
const room=(more={})=>({status_code:0,data:{status:2,owner:{display_id:"demo",nickname:"Demo"},stream_url:{hls_pull_url:hls},...more}});
const channel={uniqueId:"demo",streamUrls:{hls}};
test("Handle, profiel en LIVE-link verwijzen naar dezelfde uitzending",()=>{
  for (const name of ["demo","@demo","tiktok.com/@demo","https://www.tiktok.com/@demo/live/?ref=share"]) {
    assert.equal(classifySource(name).name,"demo");
  }
  for (const bad of ["https://vt.tiktok.com/abc/","https://tiktok.com/@demo/video/1","https://x:y@video.example/video.mp4","javascript:alert(1)","http://example.org/a.m3u8","https://tiktok.com.evil.example/@demo/live"]) {
    assert.throws(()=>classifySource(bad));
  }
});
test("Directe video en handmatige formaatkeuze",()=>{
  assert.equal(classifySource(hls).type,"hls");
  assert.equal(classifySource(dash).type,"dash");
  assert.equal(classifySource("https://example.com/a.mp4").type,"file");
  assert.equal(classifySource("https://example.com/video","hls").type,"hls");
  assert.throws(()=>classifySource("https://example.com/video"),{code:"format"});
});
test("Geen TikTok-login, wel de gevraagde naam en beschikbare gegevens",async()=>{
  const result=await lookupTikTokLive("demo",undefined,async(url,options)=>{
    assert.equal(url,"https://api.tik.tools/webcast/room_video");
    assert.equal(options.method,"POST");
    assert.deepEqual(JSON.parse(options.body),{unique_id:"demo"});
    assert.equal(options.referrerPolicy,"no-referrer");
    assert.equal(options.credentials,"omit");
    assert.equal(options.mode,"cors");
    assert.equal(options.redirect,"error");
    assert.deepEqual(options.headers,{"Content-Type":"application/json"});
    return {ok:true,json:async()=>room({title:"Titel",user_count:0,create_time:1700000000})};
  });
  assert.equal(result.displayName,"Demo");
  assert.equal(result.title,"Titel");
  assert.equal(result.viewers,0);
  assert.equal(result.age,null);
  assert.equal(result.startTime,1700000000000);
  assert.equal(result.sources[0].url,hls);
});
test("Geen verzonnen stream of kijkersaantal bij ontbrekende gegevens",()=>{
  const result=parseRoom(room({stream_url:null}),"demo");
  assert.equal(result.viewers,null);
  assert.equal(result.sources.length,0);
});
test("Stop bij afgeschermde, afgelopen of tegenstrijdige uitzendingen",()=>{
  for(const key of ["is_private","login_required","sub_only","age_restricted","isAgeRestricted"]) {
    assert.throws(()=>parseRoom(room({[key]:true}),"demo"),{code:"restricted"});
  }
  assert.throws(()=>parseRoom(room({status:4}),"demo"),{code:"ended"});
  assert.throws(()=>parseRoom(room({isLive:false}),"demo"),{code:"unknown"});
  assert.throws(()=>parseRoom(room(),"elsewhere"),{code:"unknown"});
  assert.throws(()=>parseRoom({...room(),status_code:403},"demo"),{code:"denied"});
});
test("Browserfout is geen bewijs dat een LIVE afgelopen is",async()=>{
  await assert.rejects(lookupTikTokLive("demo",undefined,async()=>{throw new TypeError();}),/browser/);
  await assert.rejects(lookupTikTokLive("demo",undefined,async()=>({ok:false,status:403})),{code:"denied"});
  await assert.rejects(lookupTikTokLive("demo",undefined,async()=>({ok:true,json:async()=>null})),{code:"invalid"});
});
test("Unieke, vertrouwde kwaliteiten uit HLS- en SDK-informatie",()=>{
  const stream=variants({hls_pull_url_map:{hd:hls,ld:"https://cdn.tiktokcdn.com.evil.com/a.m3u8",duplicate:hls},
    live_core_sdk_data:{pull_data:{stream_data:JSON.stringify({data:{sd:{main:{hls:hls+"2"}}}})}}});
  assert.equal(stream.length,2);
  assert.equal(stream[0].label,"HD");
  assert.equal(stream[1].label,"SD");
  assert.equal(variants({dash_pull_url:dash})[0].type,"dash");
  assert.equal(variants({hls:"http://video.tiktokcdn.com/a.m3u8"}).length,0);
});
test("De lijst accepteert openbare namen zonder URL en verwerpt oude of afgeschermde resultaten",()=>{
  const now=Date.now();
  const channels=[channel,channel,{...channel,uniqueId:"other",isLive:0},{...channel,uniqueId:"hidden",sub_only:true},{uniqueId:"nourl"}];
  const result=parseTicker({channels,generatedAt:new Date(now).toISOString()},now);
  assert.equal(result.length,2);
  assert.equal(result[1].name,"nourl");
  assert.deepEqual(result[1].sources,[]);
  assert.equal(parseTicker({channels,generatedAt:now-601000},now).length,0);
  assert.equal(parseTicker({channels},now).length,0);
});
test("De selectie deelt één aanvraag, matcht exact en verloopt",async()=>{
  let now=Date.now(),calls=0;
  const dir=directory(async(url,opts)=>{
    assert.equal(opts.credentials,"omit");
    assert.equal(url,"https://api.tik.tools/api/live/top-channels");
    calls++;
    return {ok:true,json:async()=>({channels:[channel],generatedAt:now})};
  },()=>now);
  await Promise.all([dir.load(),dir.load()]);
  assert.equal(calls,1);
  assert.equal(dir.match("DEMO").name,"demo");
  assert.equal(dir.match("dem"),undefined);
  now+=300001;
  assert.equal(dir.match("demo"),undefined);
  await dir.load();
  assert.equal(calls,2);
});

test("Tik.Tools levert per kwaliteit een gekoppelde HLS- en FLV-bron",()=>{
  const flv="https://video.tiktokcdn.com/stream.flv";
  const data={alive:true,stream_verified:true,default_quality:"hd",owner:{display_id:"demo",nickname:"Demo"},
    user_count:15,stream_urls:{origin:{hls:hls+"2",flv:flv+"?origin",codec:"h264"},hd:{hls,flv,codec:"h264"},
    ao:{flv:flv+"?audio"},hd1:{flv}},hlsPullUrl:hls,flvPullUrl:flv};
  const r=parseRoom({status_code:0,data},"demo");
  assert.equal(r.source,"Tik.Tools");
  assert.equal(r.viewers,15);
  assert.equal(r.sources.length,2);
  assert.equal(r.sources[0].label,"HD");
  assert.deepEqual(r.sources[0].fallback,{type:"flv",url:flv});
  assert.equal(r.sources[1].fallback.url,flv+"?origin");
});
test("FLV werkt zonder HLS, een onbekend domein wordt nooit als reserve gebruikt",()=>{
  const flv="https://video.tiktokcdn.com/stream.flv";
  assert.equal(classifySource(flv).type,"flv");
  assert.equal(variants({flvPullUrl:flv})[0].type,"flv");
  assert.equal(variants({stream_urls:{hd:{flv}}})[0].type,"flv");
  assert.equal(variants({stream_urls:{hd:{hls,flv:"https://other.example/live.flv"}}})[0].fallback,undefined);
  assert.equal(variants({stream_urls:{ao:{flv}}}).length,0);
});
test("Alleen bevestigde openbare uitzendingen worden geopend",()=>{
  const sample={alive:true,stream_verified:true,stream_urls:{sd:{hls}}};
  for (const [changes,code] of [[{alive:false},"offline"],[{stream_verified:false},"unavailable"],[{isAgeRestricted:true},"restricted"],
    [{alive:undefined},"unknown"],[{status:4},"ended"],[{isLive:false},"unknown"],[{login_required:true},"restricted"]]) {
    assert.throws(()=>parseRoom({status_code:0,data:{...sample,...changes}},"demo"),{code});
  }
});
test("De speler herhaalt geen geweigerde of beperkte zoekopdracht",async()=>{
  for (const [status,code] of [[401,"denied"],[403,"denied"],[404,"notfound"],[429,"limit"],[503,"service"]]) {
    let calls=0;
    await assert.rejects(lookupTikTokLive("demo",undefined,async()=>{calls++;return {ok:false,status};}),{code});
    assert.equal(calls,1);
  }
  await assert.rejects(lookupTikTokLive("a@b.com",undefined,async()=>{throw new Error("Onverwachte aanvraag");}),{code:"invalid"});
});

test("Een recente werkende link wordt tijdelijk hergebruikt, nooit na een fout of na het verlopen",async()=>{
  let now=0,calls=0;
  const cached=recentRooms(async name=>{calls++;return {name,sources:[{url:hls}]};},()=>now);
  await cached.get("demo");
  now=119999;
  await cached.get("DEMO");
  assert.equal(calls,1);
  now=120000;
  await cached.get("demo");
  assert.equal(calls,2);
  cached.forget("demo");
  await cached.get("demo");
  assert.equal(calls,3);
  cached.clear();
  await cached.get("demo");
  assert.equal(calls,4);
});
test("Afgebroken of lege aanvragen worden niet bewaard",async()=>{
  let calls=0;
  const cached=recentRooms(async name=>{calls++;return {name,sources:calls===1?[]:[{url:hls}]};});
  await cached.get("demo");
  await cached.get("demo",{aborted:true});
  await cached.get("demo");
  assert.equal(calls,3);
});
test("Een door de aanbieder opgegeven wachttijd geldt ook bij een andere naam",async()=>{
  let now=0,calls=0;
  const cached=recentRooms((name,signal)=>lookupTikTokLive(name,signal,async()=>{
    calls++;
    return {ok:false,status:429,json:async()=>({retry_after:70})};
  }),()=>now);
  await assert.rejects(cached.get("demo"),{code:"limit",retryAfter:70});
  now=20000;
  await assert.rejects(cached.get("other"),{code:"limit",retryAfter:50});
  assert.equal(calls,1);
  now=70000;
  await assert.rejects(cached.get("demo"),{code:"limit"});
  assert.equal(calls,2);
});


test("Expliciet offline, onbekend en niet toegankelijk blijven verschillend",()=>{
  for (const data of [{isLive:false},{is_live:"0"},{alive:false}]) {
    assert.throws(()=>parseRoom({status_code:0,data},"demo"),{code:"offline"});
  }
  for(const [status_code,code] of [[401,"denied"],[403,"denied"],[429,"limit"],[503,"unknown"]]) {
    assert.throws(()=>parseRoom({status_code},"demo"),{code});
  }
  assert.throws(()=>parseRoom(room({is_live:false,alive:true}),"demo"),{code:"unknown"});
  assert.throws(()=>parseRoom(room({requiresLogin:true}),"demo"),{code:"restricted"});
});

function boot({hash="",lookup,localStorage,channels}={}) {
  const fs=require("node:fs"),vm=require("node:vm");
  const html=fs.readFileSync(require.resolve("./index.html"),"utf8");
  const script=fs.readFileSync(require.resolve("./browser.js"),"utf8");
  class Node {
    constructor(){this.dataset={}; this.classList={toggle(){}};this.style={setProperty(){}};this.events={};this.children=[];this.value="";}
    addEventListener(name,fn){this.events[name]=fn;}
    replaceChildren(...nodes){this.children=nodes;}
    append(...nodes){this.children.push(...nodes);}
    setAttribute(k,v){this[k]=v;}
    requestSubmit(){this.events.submit({preventDefault(){}});}
    scrollIntoView(){}
    focus(){}
  }
  const dom=Object.fromEntries(Array.from(html.matchAll(/\bid="([^"]+)"/g),v=>[v[1],new Node()]));
  const document={hidden:!channels,addEventListener(){},createElement:()=>new Node(),createElementNS:()=>new Node(),getElementById:id=>dom[id]};
  let queries=0,direct=[],state;
  const LiveSource={...require("./public-live.js"),directory:()=>({load:async()=>channels||[]}),
    recentRooms:()=>({get:async(name,signal)=>{queries++;return lookup(name,signal);},prune(){},forget(){},clear(){}})};
  const window={LiveSource,localStorage,addEventListener(){},createPlayback:({onState})=>{
    state=onState;return {stop(){direct=[];},open(list){direct=list;}};
  }};
  vm.runInNewContext(script,{window,document,location:{href:"https://example.org/viewer/",hostname:"example.org",hash},URL,AbortController,setTimeout,clearTimeout,setInterval(){}});
  function input(value){dom["stream-url"].value=value;dom["stream-url"].events.input();}
  function submit(value){if(value!==undefined)input(value);dom["stream-form"].requestSubmit();}
  return {dom,submit,input,state,get queries(){return queries;},get direct(){return direct;}};
}

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const lookup=name=>({name,source:"Tik.Tools",sources:[{type:"hls",url:hls}]});
test("Een profiel opent de eigen speler en wordt pas LIVE bij afspelen",async()=>{
  const app=boot({lookup});
  app.submit("https://www.tiktok.com/@demo/live?ref=x");
  await tick();
  assert.equal(app.queries,1);
  assert.equal(app.direct[0].url,hls);
  assert.equal(app.dom.name.textContent,"@demo");
  assert.notEqual(app.dom.state.textContent,"LIVE");
  app.state("playing");
  assert.equal(app.dom.state.textContent,"LIVE");
  app.submit("@demo");
  assert.equal(app.queries,1);
  app.dom.stop.onclick();
  assert.equal(app.direct.length,0);
  assert.equal(app.dom.state.textContent,"Geen stream");
});
test("Directe FLV en het ingebouwde testbeeld kosten geen profielaanvraag",async()=>{
  const app=boot();
  app.submit("https://media.example/live.flv?test");
  assert.equal(app.direct[0].type,"flv");
  await app.dom.sample.onclick();
  assert.equal(app.direct[0].url,"https://example.org/viewer/testbeeld.flv");
  assert.equal(app.direct[0].testCard,true);
  app.state("playing");
  assert.equal(app.dom.state.textContent,"Testbeeld");
  assert.equal(app.queries,0);
});
test("Een weigering stopt zonder uitwijkroute, een zoekfout heet niet offline",async()=>{
  for (const [code,title,hidden] of [["offline","Momenteel offline",false],["notfound","Geen LIVE gevonden",false],
    ["restricted","Beperkte toegang",true],["denied","Geen toegang",true],["limit","Opzoeklimiet bereikt",false],
    ["unknown","Status onbekend",false],["network","Geen verbinding",false]]){
    const app=boot({lookup:()=>{throw Object.assign(new Error("Controle"),{code});}});
    app.submit("@demo");
    await tick();
    assert.equal(app.dom.heading.textContent,title);
    assert.equal(app.dom.again.hidden,hidden);
    assert.equal(app.queries,1);
    assert.equal(app.direct.length,0);
  }
});
test("Stop annuleert en een laat antwoord start geen video",async()=>{
  let send,signal;
  const app=boot({lookup:(name,s)=>new Promise(resolve=>{send=resolve;signal=s;})});
  app.submit("demo");
  app.dom.stop.onclick();
  assert.equal(signal.aborted,true);
  send(lookup("demo"));
  await tick();
  assert.equal(app.direct.length,0);
  assert.equal(app.dom.state.textContent,"Geen stream");
});
test("Een nieuwe naam annuleert de oude zoekopdracht",async()=>{
  let send;
  const app=boot({lookup:name=>name==="old"?new Promise(resolve=>{send=resolve;}):lookup(name)});
  app.submit("old");app.submit("new");send(lookup("old"));
  await tick();
  assert.equal(app.dom.name.textContent,"@new");
  assert.equal(app.direct.length,1);
});
test("Oude bladwijzers vullen alleen een gevalideerde naam in",()=>{
  for (const hash of ["#multi/@demo","#tools/@demo","#woef/@demo","#@demo"]){
    const app=boot({hash});
    assert.equal(app.dom["stream-url"].value,"@demo");
    assert.equal(app.queries,0);
  }
  assert.equal(boot({hash:"#multi/@bad..name"}).dom["stream-url"].value,"");
});
test("Favorieten bewaren alleen namen en starten geen opzoekingen",()=>{
  const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
  const app=boot({localStorage:storage});
  app.input("https://www.tiktok.com/@Demo/live?tracking=value");
  app.dom.save.onclick();
  assert.deepEqual([...data.values()],['["demo"]']);
  const next=boot({localStorage:storage});
  next.dom["fav-tab"].onclick();
  assert.equal(next.dom.channels.children[0].dataset.name,"demo");
  next.dom.channels.children[0].children[1].onclick();
  assert.deepEqual([...data.values()],["[]"]);
  assert.equal(next.queries,0);
});

test("De lijst toont de gebruikersnaam bij een nulwaarde en de actuele teller bij afspelen",async()=>{
  const app=boot({channels:[{name:"demo",displayName:"Maker",viewers:0}],lookup:name=>({...lookup(name),viewers:41})});
  await tick();
  const subtitle=()=>app.dom.channels.children[0].children[0].children[1].children[1];
  assert.equal(subtitle().textContent,"@demo");
  app.submit("@demo");
  await tick();
  assert.equal(subtitle().children[1],"41 kijkers");
});
