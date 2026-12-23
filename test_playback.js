"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createPlayback}=require("./playback.js");
const file={type:"file",url:"https://media.example/demo.mp4"};
const live={type:"hls",url:"https://video.tiktokcdn.com/stream.m3u8"};
class Events {
  constructor() {this.events={};}
  on(name,callback){this.events[name]=callback;}
  off(name){delete this.events[name];}
  emit(name,...args){this.events[name]?.(...args);}
  addEventListener(name,fn){this.on(name,fn);}
  removeEventListener(name){this.off(name);}
}
function fixture(){
  const video=Object.assign(new Events(),{videoWidth:640,videoHeight:360,play(){this.emit("playing");return Promise.resolve();},
    pause(){},load(){},removeAttribute(name){delete this[name];}});
  const quality={ownerDocument:{createElement:()=>({})},replaceChildren(...items){this.items=items;}};
  const states=[],sizes=[];
  const player=createPlayback({video,quality,onState:s=>states.push(s),onResolution:(w,h)=>sizes.push(w+"x"+h)});
  return {player,quality,video,states,sizes};
}
test("MP4 toont de echte resolutie en laat na Stop geen callbacks achter",()=>{
  const {player,video,sizes,states,quality}=fixture();
  player.open([file]);
  assert.equal(quality.disabled,true);
  assert.equal(states.at(-1),"playing");
  assert.equal(sizes.at(-1),"640x360");
  const stale=video.events.playing;
  player.stop(); stale();
  assert.equal(sizes.length,1);
  assert.equal(video.src,undefined);
});
test("Ongeldige bron wordt geweigerd",()=>{
  const {player,states}=fixture();
  player.open([{type:"file",url:"javascript:alert(1)"}]);
  assert.equal(states.at(-1),"error");
});
test("HLS met twee resoluties schakelt automatisch en handmatig",()=>{
  let hls;
  class Hls extends Events{
    static isSupported(){return true;}
    static Events={ERROR:"error",MEDIA_ATTACHED:"attach",MANIFEST_PARSED:"parsed"};
    constructor(){super();hls=this;this.levels=[{width:360,height:640},{width:720,height:1280}];}
    attachMedia(){this.emit("attach");}
    loadSource(){this.emit("parsed");}
    destroy(){this.released=true;}
  }
  globalThis.Hls=Hls;
  const {player,quality,states}=fixture();
  try {
    player.open([live]);
    assert.equal(quality.items.length,3);
    assert.equal(quality.items[1].textContent,"720p");
    quality.value="1"; quality.onchange();
    assert.equal(hls.currentLevel,1);
    quality.value="-1"; quality.onchange();
    assert.equal(hls.currentLevel,-1);
    hls.emit("error",null,{fatal:true});
    assert.equal(states.at(-1),"error");
    assert.equal(hls.released,true);
  } finally {player.stop();delete globalThis.Hls;}
});
test("DASH gebruikt de kwaliteitsindex van de bron",()=>{
  const dash=Object.assign(new Events(),{
    initialize(){this.emit("ready");},reset(){this.stopped=true;},
    updateSettings(opts){this.settings=opts;},
    getBitrateInfoListFor(){return [{height:480,qualityIndex:4},{height:720,qualityIndex:7}];},
    setQualityFor(type,id){this.quality=id;}
  });
  const MediaPlayer=()=>({create:()=>dash});
  MediaPlayer.events={ERROR:"error",STREAM_INITIALIZED:"ready"};
  globalThis.dashjs={MediaPlayer};
  const {player,quality}=fixture();
  try {
    player.open([{type:"dash",url:"https://example.com/stream.mpd"}]);
    quality.value="7"; quality.onchange();
    assert.equal(dash.quality,7);
    quality.value="-1"; quality.onchange();
    assert.equal(dash.settings.streaming.abr.autoSwitchBitrate.video,true);
    player.stop();
    assert.equal(dash.stopped,true);
  } finally {player.stop();delete globalThis.dashjs;}
});

const flv={type:"flv",url:"https://video.tiktokcdn.com/stream.flv"};
const paired={...live,label:"HD",fallback:flv};
function engines(t) {
  const f=fixture(), hls=[], flvs=[];
  globalThis.Hls=class extends Events {
    static Events={ERROR:"error",MEDIA_ATTACHED:"attach",MANIFEST_PARSED:"parsed"};
    static isSupported(){return true;}
    constructor(){super();hls.push(this);}
    attachMedia(){this.emit("attach");}
    loadSource(url){this.url=url;}
    destroy(){this.released=true;}
  };
  globalThis.mpegts={
    isSupported:()=>true,Events:{ERROR:"error"},
    createPlayer(data) {
      const instance=Object.assign(new Events(),{
        data,attachMediaElement(video){this.video=video;},
        load(){this.loaded=true;},destroy(){this.released=true;}
      });
      flvs.push(instance);
      return instance;
    }
  };
  t.after(()=>{f.player.stop();delete globalThis.Hls;delete globalThis.mpegts;});
  return {...f,hls,flvs};
}
test("Een losse FLV speelt als openbare livevideo zonder cookies",t=>{
  const {player,video,states,flvs}=engines(t);
  player.open([flv]);
  assert.equal(flvs.length,1);
  assert.deepEqual(flvs[0].data,{...flv,isLive:true,cors:true,withCredentials:false});
  assert.equal(flvs[0].video,video);
  assert.equal(flvs[0].loaded,true);
  assert.equal(states.at(-1),"playing");
  player.stop();
  assert.equal(flvs[0].released,true);
});
test("Bij een HLS-fout blijft de gekozen kwaliteit behouden en volgt één FLV-poging",t=>{
  const {player,quality,states,hls,flvs}=engines(t);
  const sd={type:"flv",url:"https://video.tiktokcdn.com/sd.flv"};
  player.open([paired,{...live,url:"https://video.tiktokcdn.com/sd.m3u8",label:"SD",fallback:sd}]);
  const stale=hls[0].events.error;
  quality.value="1"; quality.onchange();
  stale(null,{fatal:true});
  assert.equal(flvs.length,0);
  hls[1].emit("error",null,{fatal:true,response:{code:502}});
  assert.equal(hls[1].released,true);
  assert.equal(flvs.length,1);
  assert.equal(flvs[0].data.url,sd.url);
  assert.equal(quality.value,"1");
  assert.equal(states.at(-1),"playing");
  flvs[0].emit("error","NetworkError");
  assert.equal(flvs[0].released,true);
  assert.equal(states.at(-1),"error");
  assert.equal(flvs.length,1);
  assert.equal(hls.length,2);
});
test("Een expliciete weigering van HLS sluit de speler zonder tweede aanvraag",t=>{
  const {player,states,hls,flvs}=engines(t);
  for (const reason of [{fatal:true,response:{code:401}},{fatal:false,response:{code:"403"}},{networkDetails:{status:403}}]){
    player.open([paired]);
    hls.at(-1).emit("error",null,reason);
    assert.equal(hls.at(-1).released,true);
    assert.equal(states.at(-1),"error");
    assert.equal(flvs.length,0);
  }
});
test("Bij een vastgelopen start schakelt de speler na twaalf seconden naar FLV",t=>{
  const {player,states,hls,flvs}=engines(t);
  t.mock.timers.enable({apis:["setTimeout"]});
  player.open([paired]);
  t.mock.timers.tick(11999);
  assert.equal(flvs.length,0);
  t.mock.timers.tick(1);
  assert.equal(hls[0].released,true);
  assert.equal(flvs.length,1);
  assert.equal(states.at(-1),"playing");
  t.mock.timers.tick(60000);
  assert.equal(states.at(-1),"playing");
  player.stop();
  player.open([paired]);
  player.stop();
  t.mock.timers.tick(60000);
  assert.equal(flvs.length,1);
});
test("Ongeldige FLV-reservebronnen worden geweigerd",t=>{
  const {player,states,hls,flvs}=engines(t);
  for (const url of ["https://user:pass@video.example/video.flv","http://video.example/video.flv","javascript:alert(1)",live.url]){
    player.open([{...paired,fallback:{...flv,url}}]);
    hls.at(-1).emit("error",null,{fatal:true});
    assert.equal(states.at(-1),"error");
    assert.equal(flvs.length,0);
  }
});
test("Een fout van het video-element kan geen eerdere stream hervatten",t=>{
  const {player,video,states,hls,flvs}=engines(t);
  player.open([paired]);
  hls[0].emit("parsed");
  video.error={code:3};
  video.emit("error");
  assert.equal(flvs.length,1);
  assert.equal(states.at(-1),"playing");
  const stale=flvs[0].events.error;
  player.open([file]);
  stale("MediaError");
  assert.equal(states.at(-1),"playing");
  assert.equal(flvs[0].released,true);
});

test("Een browser met live MSE gebruikt FLV en houdt HLS achter de hand",t=>{
  const {player,flvs,hls,states}=engines(t);
  globalThis.mpegts.getFeatureList=()=>({mseLivePlayback:true});
  player.open([paired]);
  assert.equal(flvs.length,1);
  assert.equal(hls.length,0);
  flvs[0].emit("error","NetworkError","EarlyEof",{code:502});
  assert.equal(hls.length,1);
  assert.equal(hls[0].url,live.url);
  hls[0].emit("error",null,{fatal:true});
  assert.equal(flvs.length,1);
  assert.equal(states.at(-1),"error");
});
test("FLV sluit bij een toegangsweigering zonder een nieuwe aanvraag",t=>{
  const {player,flvs,hls,states}=engines(t);
  globalThis.mpegts.getFeatureList=()=>({mseLivePlayback:true});
  player.open([paired]);
  flvs[0].emit("error","NetworkError","HttpStatusCodeInvalid",{code:403});
  assert.equal(flvs[0].released,true);
  assert.equal(hls.length,0);
  assert.equal(states.at(-1),"error");
});

test("Het testbeeld gebruikt een eindig FLV-bestand zonder audio",t=>{
  const {player,flvs}=engines(t);
  player.open([{...flv,testCard:true}]);
  assert.equal(flvs[0].data.hasAudio,false);
  assert.equal(flvs[0].data.isLive,false);
});
