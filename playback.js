"use strict";
function createPlayback({video, quality, onState, onResolution, onFormat}) {
  const host=typeof window==="undefined" ? globalThis : window;
  let current=null, sources=[];
  video.controls=true;
  video.playsInline=true;
  video.crossOrigin="anonymous";

  function menu(items,selected,change) {
    quality.onchange=null;
    quality.replaceChildren(...items.map(([value,label])=>{
      const option=quality.ownerDocument.createElement("option");
      option.value=String(value);
      option.textContent=label;
      return option;
    }));
    quality.value=String(selected);
    quality.disabled=items.length<2;
    const run=current;
    if (!quality.disabled) quality.onchange=()=>{
      if (run!==current || !items.some(([id])=>String(id)===quality.value)) return;
      try { change(Number(quality.value)); } catch { run.fail(); }
    };
  }
  function release() {
    const run=current;
    current=null;
    if (run) {
      clearTimeout(run.timer);
      for (const off of run.cleanup) { try {off();} catch {} }
      try {run.destroy?.();} catch {}
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    menu([[0,"Automatisch"]],0);
  }
  function stop() { sources=[]; release(); }
  function mediaUrl(item) {
    if (!["file","hls","dash","flv"].includes(item?.type) || typeof item.url!=="string") return null;
    let url;
    try {url=new URL(item.url);} catch {return null;}
    const local=["localhost","127.0.0.1"];
    const test=url.protocol==="http:" && local.includes(url.hostname) && local.includes(host.location?.hostname);
    if ((!test && url.protocol!=="https:") || url.username || url.password) return null;
    return url.href;
  }
  function open(list) {
    const seen=new Set();
    sources=(Array.isArray(list)?list:[]).filter(item=>{
      const url=mediaUrl(item);
      if (!url || seen.has(url)) return false;
      seen.add(url);
      return true;
    });
    start(0);
  }
  function start(index,usingFallback=false) {
    release();
    const selected=sources[index];
    if (!selected) return onState("error");
    // On browsers with streaming MSE, use the public low-latency FLV first.
    // Other browsers start with HLS. Never mix qualities or retry a refusal.
    const flvUrl=selected.fallback?.type==="flv" && mediaUrl(selected.fallback);
    const paired=selected.type==="hls" && flvUrl && flvUrl!==mediaUrl(selected) && !!host.mpegts;
    let preferFlv=false;
    try { preferFlv=Boolean(paired && host.mpegts.getFeatureList?.().mseLivePlayback); } catch {}
    const item=preferFlv!==usingFallback?selected.fallback:selected;
    const hasBackup=paired && !usingFallback;
    const run=current={cleanup:[]};
    const active=()=>current===run;
    const denied=error=>[error?.response?.code,error?.response?.status,error?.networkDetails?.status,
      error?.status,error?.code].some(value=>[401,403].includes(Number(value)));
    run.fail=(error)=>{
      if (!active()) return;
      if (hasBackup && !denied(error)) return start(index,true);
      stop();
      onState("error",denied(error)?"denied":error?.unsupported?"unsupported":"unavailable");
    };
    const state=key=>{
      if (!active() || key===run.state) return;
      run.state=key;
      clearTimeout(run.timer);
      if (key==="loading" || key==="waiting") run.timer=setTimeout(run.fail,hasBackup?12000:25000);
      onState(key);
    };
    const listen=(target,event,callback)=>{
      if (!event) return;
      const handler=(...args)=>{if (active()) callback(...args);};
      const native=target===video;
      target[native?"addEventListener":"on"](event,handler);
      run.cleanup.push(()=>target[native?"removeEventListener":"off"](event,handler));
    };
    const size=()=>{if (video.videoWidth && video.videoHeight) onResolution(video.videoWidth,video.videoHeight);};
    const play=async()=>{
      if (!active() || run.started) return;
      run.started=true;
      try {await video.play();}
      catch (error) {
        if (!active() || error?.name==="AbortError") return;
        if (error?.name==="NotAllowedError") state("blocked");
        else run.fail(error);
      }
    };
    menu(sources.map((source,i)=>[i,source.label || (sources.length===1?"Automatisch":"Bron "+(i+1))]),
      index, i=>{if(i!==index) start(i);});
    function levels(list,choose) {
      if (sources.length!==1 || !Array.isArray(list) || !list.length) return;
      const options=list.map((level,i)=>{
        const id=Number.isInteger(level.qualityIndex)?level.qualityIndex:i;
        const pixels=level.width && level.height?Math.min(level.width,level.height):level.height;
        const rate=Math.round(level.bitrate/1000);
        const title=pixels>0?pixels+"p":rate>0?rate+" kbps":"Niveau "+(i+1);
        return {id,title,rate,pixels};
      }).sort((a,b)=>b.pixels-a.pixels || b.rate-a.rate);
      const labels=options.map(o=>{
        const duplicate=options.some(v=>v.title===o.title && v.id!==o.id);
        return [o.id,o.title+(duplicate?" · "+(o.rate>0?o.rate+" kbps":"#"+(o.id+1)):"")];
      });
      if (labels.length===1) menu(labels,labels[0][0]);
      else menu([[-1,"Automatisch"],...labels],-1,choose);
    }
    listen(video,"resize",size);
    listen(video,"loadedmetadata",size);
    listen(video,"playing",()=>{size(); state("playing");});
    listen(video,"waiting",()=>{if (!video.paused) state("waiting");});
    listen(video,"pause",()=>{if (video.paused && !video.ended && run.started) state("paused");});
    listen(video,"ended",()=>state("ended"));
    listen(video,"error",()=>{if(video.error) run.fail(video.error);});
    onFormat?.(item.type);
    state("loading");
    if (!active()) return;
    try {
      if (item.type==="hls" && host.Hls?.isSupported()) {
        const Hls=host.Hls;
        const hls=new Hls({xhrSetup:xhr=>{xhr.withCredentials=false;}});
        run.destroy=()=>hls.destroy();
        listen(hls,Hls.Events.ERROR,(_,data)=>{
          if (data?.fatal || denied(data)) run.fail(data);
        });
        listen(hls,Hls.Events.MEDIA_ATTACHED,()=>hls.loadSource(item.url));
        listen(hls,Hls.Events.MANIFEST_PARSED,()=>{
          levels(hls.levels,level=>{hls.currentLevel=level;});
          void play();
        });
        hls.attachMedia(video);
      } else if (item.type==="flv" && host.mpegts?.isSupported()) {
        const api=host.mpegts;
        const player=api.createPlayer({
          type:"flv",url:item.url,isLive:!item.testCard,cors:true,withCredentials:false,
          ...(item.testCard ? {hasAudio:false,hasVideo:true} : {})
        },{enableWorker:false,enableStashBuffer:false,autoCleanupSourceBuffer:true,referrerPolicy:"no-referrer"});
        run.destroy=()=>player.destroy();
        listen(player,api.Events.ERROR,(type,detail,info)=>run.fail(info || detail || type));
        player.attachMediaElement(video);
        if (!active()) return;
        player.load();
        void play();
      } else if (item.type==="dash" && host.dashjs?.MediaPlayer) {
        const api=host.dashjs.MediaPlayer, dash=api().create();
        run.destroy=()=>dash.reset();
        dash.updateSettings({streaming:{retryAttempts:{MPD:0,MediaSegment:0,InitializationSegment:0}}});
        listen(dash,api.events.ERROR,run.fail);
        listen(dash,api.events.STREAM_INITIALIZED,()=>{
          try {
            levels(dash.getBitrateInfoListFor("video"),id=>{
              dash.updateSettings({streaming:{abr:{autoSwitchBitrate:{video:id<0}}}});
              if (id>=0) dash.setQualityFor("video",id,true);
            });
          } catch { /* Continue with automatic bitrate. */ }
          void play();
        });
        dash.initialize(video,item.url,false);
      } else if (item.type==="file" || (item.type==="hls" && video.canPlayType("application/vnd.apple.mpegurl"))) {
        video.src=item.url;
        void play();
      } else run.fail({unsupported:true});
    } catch (error) {run.fail(error);}
  }
  menu([[0,"Automatisch"]],0);
  return {open,stop};
}
if (typeof window!=="undefined") window.createPlayback=createPlayback;
if (typeof module!=="undefined") module.exports={createPlayback};
