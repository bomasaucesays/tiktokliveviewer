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
