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

test("MultiStream ontvangt alleen de openbare naam uit een TikTok-link",()=>{
  const {multiStreamUrl}=require("./public-live.js");
  const creator=classifySource("https://www.tiktok.com/@demo.name/live?param=extra");
  assert.equal(multiStreamUrl(creator.name),"https://multistream.cc/tt:demo.name");
  for (const bad of ["","..","user/x","@demo","demo?x","one:two","https://example.com","name."]) {
    assert.throws(()=>multiStreamUrl(bad),{code:"invalid"});
  }
});

function boot({hash="",localStorage,lookup,visible=false}={}) {
  const fs=require("node:fs"),vm=require("node:vm");
  const html=fs.readFileSync(require.resolve("./index.html"),"utf8");
  const script=fs.readFileSync(require.resolve("./browser.js"),"utf8");
  class Node {
    constructor(){this.dataset={}; this.classList={toggle(){},add(){},remove(){}};this.events={};this.children=[];this.value="";}
    addEventListener(name,fn){this.events[name]=fn;}
    replaceChildren(...nodes){this.children=nodes;for(const node of nodes)node.parentNode=this;}
    removeAttribute(k){delete this[k];}
    setAttribute(k,v){this[k]=v;}
    requestSubmit(){this.events.submit({preventDefault(){}});}
    scrollIntoView(){}
  }
  const dom=Object.fromEntries(Array.from(html.matchAll(/\bid="([^"]+)"/g),v=>[v[1],new Node()]));
  dom.provider.value=html.match(/<option value="([^"]+)" selected>/)[1];
  const document={hidden:!visible,addEventListener(){},createElement:()=>new Node(),getElementById:id=>dom[id]};
  let queries=0,direct=[],state,listings=0,refresh;
  const LiveSource={...require("./public-live.js"),directory:()=>({match:()=>null,load:async()=>{listings++;return [];}}),
    recentRooms:()=>({get:async name=>{queries++;if(lookup) return lookup(name);throw Object.assign(new Error("Limit"),{code:"limit"});},prune(){},forget(){}})};
  const window={LiveSource,localStorage,addEventListener(){},createPlayback:({onState})=>{
    state=onState;return {stop(){},open(list){direct=list;}};
  }};
  vm.runInNewContext(script,{window,document,location:{hostname:"example.org",hash},URL,AbortController,setTimeout,clearTimeout,setInterval(fn){refresh=fn;}});
  function input(value){dom["stream-url"].value=value;dom["stream-url"].events.input();}
  function submit(value){if(value!==undefined)input(value);dom["stream-form"].requestSubmit();}
  return {dom,submit,input,state,refresh,get listings(){return listings;},get queries(){return queries;},get direct(){return direct;}};
}

test("De standaardspeler doet geen Tik.Tools-naamopzoeking en Stop sluit het externe frame",async()=>{
  const app=boot(), {dom,submit}=app;
  submit("@demo");
  const frame=dom.embed.children[0];
  assert.equal(frame.src,"https://multistream.cc/tt:demo");
  assert.equal(frame.referrerPolicy,"no-referrer");
  assert.equal(frame.sandbox.includes("allow-top-navigation"),false);
  submit("https://www.tiktok.com/@demo/live");
  assert.equal(dom.embed.children[0],frame);
  assert.equal(app.queries,0);
  dom.stop.onclick();
  assert.equal(dom.embed.children.length,0);
  submit("https://media.example/video.mp4");
  assert.equal(app.direct[0].type,"file");
  assert.equal(app.queries,0);
  dom.provider.value="tools";
  submit("demo");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(app.queries,1);
  assert.equal(dom["switch-player"].hidden,false);
  dom["switch-player"].onclick();
  assert.equal(dom.embed.children[0].src,frame.src);
  assert.equal(app.queries,1);
});

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const lookup=name=>({name,source:"Tik.Tools",sources:[{type:"hls",url:hls}]});
function storage() {
  const values=new Map();
  return {values,getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
}
test("Na een bewuste wissel blijft de actieve maker gekozen en kan alleen de werkende speler worden onthouden",async()=>{
  const localStorage=storage(),app=boot({localStorage,lookup}),{dom}=app;
  app.submit("@DeMo");
  assert.equal(dom["try-tools"].hidden,false);
  app.input("@someone_else");
  dom["try-tools"].onclick();
  await tick();
  assert.equal(dom["stream-url"].value,"@DeMo");
  assert.equal(dom["try-tools"].hidden,true);
  assert.equal(app.queries,1);
  assert.equal(app.direct[0].url,hls);
  assert.equal(dom.embed.children.length,0);
  assert.equal(dom["remember-tools"].hidden,true);
  dom["remember-tools"].onclick();
  assert.equal(localStorage.values.size,0);
  app.state("playing");
  assert.equal(dom["remember-tools"].hidden,false);
  assert.equal(localStorage.values.size,0);
  dom["remember-tools"].onclick();
  assert.deepEqual([...localStorage.values],[["livekamer.tools.v1.demo","1"]]);
  assert.match(dom["provider-hint"].textContent,/Opgeslagen/);
  app.submit("someone_else");
  assert.equal(app.queries,1);
  assert.equal(dom.embed.children[0].src,"https://multistream.cc/tt:someone_else");
  assert.equal(dom["remember-tools"].hidden,true);
});
test("Een opgeslagen speler werkt na herladen voor dezelfde naam en is handmatig te wijzigen of te wissen",async()=>{
  const localStorage=storage();
  localStorage.setItem("livekamer.tools.v1.demo","1");
  const app=boot({localStorage,lookup}),{dom}=app;
  app.submit("https://www.tiktok.com/@DEMO/live?share=skip");
  await tick();
  assert.equal(app.queries,1);
  assert.equal(app.direct[0].url,hls);
  assert.equal(dom["remember-tools"].textContent,"Voorkeur wissen");
  dom.provider.value="multi";
  app.submit("demo");
  assert.equal(dom.embed.children.length,1);
  dom["remember-tools"].onclick();
  assert.equal(localStorage.values.size,0);
  assert.equal(dom.provider.value,"auto");
  app.submit("demo");
  assert.equal(app.queries,1);
  assert.equal(dom.embed.children.length,1);
});
test("Een profiellink vult één naam in zonder automatisch opzoeken of opslaan",async()=>{
  const localStorage=storage();
  const app=boot({hash:"#tools/@DeMo",lookup,localStorage});
  assert.equal(app.dom["stream-url"].value,"@demo");
  assert.match(app.dom["provider-hint"].textContent,/Tik.Tools/);
  assert.equal(app.queries,0);
  app.submit();
  await tick();
  assert.equal(app.queries,1);
  app.state("playing");
  assert.equal(localStorage.values.size,0);
  app.submit("@demo2");
  assert.equal(app.queries,1);
  assert.equal(app.dom.embed.children.length,1);
  for(const hash of ["#tools/@demo.","#tools/@a..b","#tools/@demo?x=1","#tools/@demo/live","#tools/@demo%2e","#tools/@https://other.example/"]) {
    assert.equal(boot({hash}).dom["stream-url"].value,"");
  }
});
test("Zonder browseropslag blijft de keuze bruikbaar en stopt een afgeschermde LIVE",async()=>{
  const app=boot({hash:"#tools/@demo",lookup});
  app.submit();
  await tick();
  app.state("playing");
  app.dom["remember-tools"].onclick();
  assert.match(app.dom["input-message"].textContent,/niet bewaren/);
  assert.equal(app.queries,1);
  const closed=boot({lookup:async()=>{throw Object.assign(new Error("Beperkt"),{code:"restricted"});}});
  closed.submit("@demo");
  closed.dom["try-tools"].onclick();
  await tick();
  assert.equal(closed.queries,1);
  assert.equal(closed.dom.embed.children.length,0);
  assert.equal(closed.dom.alternatives.hidden,true);
  assert.equal(closed.dom["remember-tools"].hidden,true);
  assert.equal(closed.dom.heading.textContent,"Beperkte toegang");
});

test("Een MultiStream-link negeert de opgeslagen voorkeur en doet geen enkele Tik.Tools-aanvraag",async()=>{
  const localStorage=storage();
  localStorage.setItem("livekamer.tools.v1.demo","1");
  const app=boot({hash:"#multi/@Demo",localStorage,visible:true}),{dom}=app;
  assert.equal(dom.provider.value,"multi");
  assert.equal(dom["stream-url"].value,"@demo");
  assert.equal(dom.embed.children.length,0);
  assert.equal(dom["remember-tools"].hidden,true);
  assert.equal(app.listings,0);
  app.submit();
  assert.equal(dom.embed.children[0].src,"https://multistream.cc/tt:demo");
  assert.equal(dom["try-tools"].hidden,true);
  dom["try-tools"].onclick();
  await app.refresh();
  assert.equal(app.listings,0);
  assert.equal(app.queries,0);
  assert.equal(localStorage.values.get("livekamer.tools.v1.demo"),"1");
  const normal=boot({visible:true});
  assert.equal(normal.listings,1);
});
test("MultiStream opnieuw laden blijft bij de actieve naam en wordt door Stop uitgeschakeld",()=>{
  const app=boot({hash:"#multi/@demo"}),{dom}=app;
  app.submit();
  const original=dom.embed.children[0];
  assert.equal(dom["retry-multi"].hidden,false);
  assert.equal(dom["multi-help"].hidden,false);
  app.input("@someone_else");
  dom.provider.value="tools";
  dom["retry-multi"].onclick();
  const reload=dom.embed.children[0];
  assert.notEqual(reload,original);
  assert.equal(reload.src,original.src);
  assert.equal(dom["try-tools"].hidden,true);
  assert.equal(app.queries,0);
  dom.stop.onclick();
  dom["retry-multi"].onclick();
  assert.equal(dom.embed.children.length,0);
  assert.equal(dom["retry-multi"].hidden,true);
  assert.equal(dom["multi-help"].hidden,true);
});
test("Ongeldige MultiStream-links blijven leeg zonder ingebouwde speler",()=>{
  for(const hash of ["#multi/@demo.","#multi/@a..b","#multi/@demo?x=1","#multi/@demo/live","#multi/@a%2eb","#multi/@https://other.example/"]) {
    const {dom}=boot({hash});
    assert.equal(dom["stream-url"].value,"");
    assert.equal(dom.provider.value,"auto");
    assert.equal(dom.embed.children.length,0);
  }
});

test("Hondje Woef opent alleen de gevraagde maker zonder MultiStream of Tik.Tools",async()=>{
  const localStorage=storage();
  localStorage.setItem("livekamer.tools.v1.demo","1");
  const app=boot({hash:"#woef/@Demo",localStorage,visible:true}),{dom}=app;
  assert.equal(dom.provider.value,"woef");
  assert.equal(dom.embed.children.length,0);
  app.submit();
  const url="https://hondjewoef.com/live-connect/demo";
  assert.equal(dom.embed.children[0].src,url);
  assert.equal(dom["open-player"].href,url);
  assert.equal(dom["multi-help"].hidden,true);
  assert.equal(dom["try-tools"].hidden,true);
  app.input("other");
  dom["retry-multi"].onclick();
  assert.equal(dom.embed.children[0].src,url);
  app.submit("https://www.tiktok.com/@demo.name/live?secret=ignored");
  assert.equal(dom.embed.children[0].src,url+".name");
  await app.refresh();
  assert.equal(app.listings,0);
  assert.equal(app.queries,0);
  dom.stop.onclick();
  assert.equal(dom.embed.children.length,0);
});
