"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {classifySource,parseRoom,variants,lookupTikTokLive,parseTicker,directory}=require("./public-live.js");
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
    assert.equal(new URL(url).hostname,"webcast.tiktok.com");
    assert.equal(new URL(url).searchParams.get("unique_id"),"demo");
    assert.equal(options.credentials,"omit");
    assert.equal(options.mode,"cors");
    assert.equal(options.redirect,"error");
    assert.equal(options.headers,undefined);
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
test("De lijst verwerpt oude, afgeschermde of niet-afspeelbare resultaten",()=>{
  const now=Date.now();
  const channels=[channel,channel,{...channel,uniqueId:"other",isLive:0},{...channel,uniqueId:"hidden",sub_only:true},{uniqueId:"nourl"}];
  assert.equal(parseTicker({channels,generatedAt:new Date(now).toISOString()},now).length,1);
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
