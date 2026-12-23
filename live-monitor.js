// Public status only. Keep pinned profiles, favorites and deduplication local.
(() => {
  "use strict";
  const interval=300000, freshness=interval+100000;
  function classify(name,payload) {
    const data=payload?.data;
    if (payload?.status_code!==0 || typeof data?.unique_id!=="string" ||
        data.unique_id.toLowerCase()!==name || data.restricted || data.is_private || data.login_required) {
      return {state:"unknown"};
    }
    if (data.is_live===true && data.live_status==="live") {
      const room=typeof data.room_id==="string" && /^\d{1,32}$/.test(data.room_id)?data.room_id:"";
      return {state:"live",room};
    }
    if (data.is_live===false && data.live_status==="offline") return {state:"unconfirmed"};
    return {state:"unknown"};
  }
  function advance(old={},result,now) {
    const next={...old,state:result.state,at:now};
    let notify=false;
    if (result.state==="live") {
      const recent=old.last && now-old.last<3*interval;
      notify=result.room ? (old.room ? result.room!==old.room : !recent) : !recent;
      if (result.room) next.room=result.room;
      next.last=now;
    }
    return {next,notify};
  }
  async function check(name,signal,request=fetch) {
    try {
      const res=await request("https://api.tik.tools/webcast/live_status?unique_id="+encodeURIComponent(name),
        {credentials:"omit",mode:"cors",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal});
      if (res.status===429) {
        const retry=res.headers?.get("Retry-After");
        const ms=Number(retry)*1000 || Date.parse(retry)-Date.now() || 0;
        return {state:"limited",delay:Math.max(ms,3*interval)};
      }
      if ([401,403].includes(res.status)) return {state:"denied"};
      if (!res.ok) return {state:"error"};
      const payload=await res.json();
      if (payload?.status_code===429) return {state:"limited",delay:3*interval};
      if ([401,403].includes(payload?.status_code)) return {state:"denied"};
      return classify(name,payload);
    } catch {return {state:"error"};}
  }
  // Preferences live in this browser, separately from the two pinned status indicators.
  const favKey="livekamer.favourites.v1", bellKey="livekamer.bells.v1", stateKey=bellKey+".status";
  function readJSON(k,fallback){
    try{return JSON.parse(localStorage.getItem(k))??fallback;}catch{return fallback;}
  }
  function writeJSON(k,value){
    try{localStorage.setItem(k,JSON.stringify(value));return true;}catch{return false;}
  }
  const choices=()=>new Map(readJSON(bellKey,[]));
  const muted=name=>choices().get(name)===false;
  let pinned=()=>null, refreshBells=()=>{}, clearPinned=()=>{};
  // Serialize status requests across tabs and honor a shared retry window.
  async function lookup(name,signal){
    const run=async()=>{
      const retryKey=bellKey+'.retry',remaining=readJSON(retryKey,0)-Date.now();
      if(remaining>0)return {state:'limited',delay:remaining};
      const result=await check(name,signal);
      if(result.delay) writeJSON(retryKey,Date.now()+result.delay);
      return result;
    };
    return navigator.locks?.request ? navigator.locks.request(bellKey+'.network',{signal},run).catch(()=>({state:'error'})) : run();
  }
  function firstNotice(name,room){
    if(!room) return true;
    const key=bellKey+'.seen.'+name;
    if(readJSON(key,'')===room) return false;
    writeJSON(key,room);return true;
  }
  function favorites(){
    const by=id=>document.getElementById(id), list=by('channels');
    if(!list || !by('fav-tab')) return;
    const help=document.createElement('div');
    help.style.cssText='padding:10px 15px;border-top:1px solid var(--edge);font-size:12px;color:var(--muted)';
    help.setAttribute('role','status');
    help.hidden=true;
    list.after(help);
    const style=document.createElement('style');
    style.textContent='.chat-open .bell-help{display:none}.bell{width:34px;height:36px;border-radius:9px;color:var(--muted);flex:none}.bell:hover{background:#ffffff12}.bell[aria-pressed=true]{color:var(--aqua);background:#63e4e616}.bell[aria-pressed=true] svg{fill:currentColor}.bell+button.star{flex:none}.row:has(.bell) .channel{min-width:0;padding-right:4px}';
    help.className='bell-help';document.head.append(style);
    const notices=new Map(),toasts=new Map();
    let busy=false,blocked=false,failed=false,storageError=false;
    const saved=()=>new Set(readJSON(favKey,[]).filter(n=>typeof n==='string' && /^[a-z0-9._]{1,24}$/.test(n) && !n.includes('..') && !n.endsWith('.')));
    const enabled=name=>choices().get(name)??!!pinned(name);
    const wanted=name=>saved().has(name) && choices().get(name)===true && !pinned(name);
    function clear(name){notices.get(name)?.remove();notices.delete(name);toasts.get(name)?.close();toasts.delete(name);}
    function alertLive(name){
      clear(name);
      const box=document.createElement('section'),go=document.createElement('button'),close=document.createElement('button');
      const title='@'+name+' is LIVE';
      box.className='live-notice';go.type=close.type='button';go.textContent=title+' · Kijken';
      go.style.fontWeight='650';close.textContent='×';close.className='dismiss';close.setAttribute('aria-label','Melding sluiten');
      close.onclick=()=>clear(name);
      go.onclick=()=>{
        window.focus();clear(name);
        const input=by('stream-url');input.value='@'+name;input.dispatchEvent(new Event('input',{bubbles:true}));
        by('stream-form').requestSubmit();
      };
      box.append(go,close);by('notifications').append(box);notices.set(name,box);
      if(window.Notification?.permission==='granted') try{
        const toast=new Notification(title,{body:'Klik om te kijken in Livekamer',tag:'livekamer-'+name,silent:true});
        toast.onclick=()=>go.click();toasts.set(name,toast);
        toast.onerror=()=>{failed=true;draw();};
      }catch{failed=true;}
    }
    function toggle(name){
      const next=!enabled(name),prefs=choices();
      prefs.set(name,next);
      storageError=!writeJSON(bellKey,[...prefs]);
      if(storageError){draw();return;}
      if(!next){clear(name);clearPinned(name);}
      if(next && window.Notification?.permission==='default'){
        try{Notification.requestPermission().then(draw,draw);}catch{failed=true;}
      }
      draw();tick();
    }
    function draw(){
      const favs=saved(),data=readJSON(stateKey,{});
      for(const name of notices.keys()) if(!wanted(name) || data[name]?.state!=='live' || data[name]?.at<Date.now()-freshness) clear(name);
      const visible=by('fav-tab').getAttribute('aria-pressed')==='true';
      help.hidden=!visible || !favs.size;
      const count=[...favs].filter(enabled).length;
      const desktop=window.Notification?.permission==='granted' && !failed;
      help.textContent=storageError?'Opslaan mislukt. Sta sitegegevens toe.':!count?'Klik op het belletje voor LIVE-meldingen.':
        (desktop?'Browsermeldingen aan. ':'Alleen in Livekamer. Sta meldingen toe in je browser. ')+'Laat dit tabblad open. Controle elke 5 min.';
      for(const row of list.querySelectorAll('.row[data-name]')){
        const name=row.dataset.name;
        let bell=row.querySelector('.bell');
        if(!favs.has(name)){bell?.remove();continue;}
        if(!bell){
          bell=document.createElement('button');bell.className='bell';bell.type='button';
          bell.innerHTML='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9a6 6 0 0 1 12 0c0 5 2.5 6 2.5 8H3.5C3.5 15 6 14 6 9Z"/><path d="M10 20a2.4 2.4 0 0 0 4 0"/></svg>';
          bell.onclick=()=>toggle(name);row.insertBefore(bell,row.querySelector('.star'));
        }
        const on=enabled(name),state=pinned(name)||data[name];
        bell.title='LIVE-meldingen voor @'+name+(on?' uitzetten':' aanzetten');
        bell.setAttribute('aria-label',bell.title);bell.setAttribute('aria-pressed',String(on));
        if(visible){
          const sub=row.querySelector('.who small'),fresh=state?.at>Date.now()-freshness;
          sub.textContent=!on?'Meldingen uit':fresh && state.state==='live'?'● LIVE':fresh && state.state==='unconfirmed'?'Meldingen aan · Offline':
            data.retryAt>Date.now()?'Opzoeklimiet · wacht':blocked?'Controle geblokkeerd':fresh?'Status onbekend':'Meldingen aan';
          sub.style.color=on && fresh && state.state==='live'?'var(--pink)':'';
        }
      }
    }
    function sync(){
      const favs=saved(),prefs=choices();
      for(const name of prefs.keys()) if(!favs.has(name)) prefs.delete(name);
      if(prefs.size!==choices().size) writeJSON(bellKey,[...prefs]);
      draw();tick();
    }
    async function poll(){
      for(const name of saved()){
        if(!wanted(name)) continue;
        const data=readJSON(stateKey,{});
        if(data.retryAt>Date.now() || blocked) break;
        if(data[name]?.at>Date.now()-interval) continue;
        const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),14000);
        let result;
        try{result=await lookup(name,ctrl.signal);}finally{clearTimeout(timer);}
        const now=Date.now();
        if(result.delay) data.retryAt=now+result.delay;
        if(result.state==='denied') blocked=true;
        const {next,notify}=advance(data[name],result,now);
        if(wanted(name)) data[name]=next;
        if(!writeJSON(stateKey,data)){storageError=true;draw();break;}
        if(wanted(name) && notify && firstNotice(name,result.room)) alertLive(name);
        draw();
        if(result.delay || blocked) break;
        await new Promise(resolve=>setTimeout(resolve,2000));
      }
    }
    async function tick(){
      if(busy || blocked || ![...saved()].some(wanted)) return;
      busy=true;
      try{
        if(navigator.locks?.request) await navigator.locks.request(stateKey,{ifAvailable:true},lock=>lock?poll():undefined);
        else await poll();
      }finally{busy=false;draw();}
    }
    refreshBells=draw;
    new MutationObserver(sync).observe(list,{childList:true});
    window.addEventListener('storage',e=>{if([favKey,bellKey,stateKey,null].includes(e.key)) sync();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
    setInterval(()=>{draw();tick();},20000);sync();
  }
  if(typeof document!=='undefined') document.addEventListener('DOMContentLoaded',favorites);
  function mount({bar,info,links,names,control,save,key}) {
    const by=id=>document.getElementById(id);
    const start=by("monitor-enable"),pause=by("monitor-pause"),native=by("native-enable");
    const note=by("monitor-permission"),stack=by("notifications");
    const title=document.title, pair=names.join(","), opt=key+".enabled", storageKey=key+".status."+pair;
    const time=t=>new Date(t).toLocaleTimeString("nl-BE",{hour:"2-digit",minute:"2-digit"});
    const get=k=>{try{return localStorage.getItem(k);}catch{return null;}};
    const set=(k,v)=>{try {localStorage.setItem(k,v);return true;}catch{return false;}};
    let enabled=get(opt)===pair && get(key)?.toLowerCase()===pair;
    let data={},busy=false,run=0,controller,extension,denied=false,temporary=false;
    let systemError=false;
    const notices=new Map(),toasts=new Map(),extLast=new Map();
    const allowed=()=>window.Notification?.permission==="granted";
    function read(){
      try {const saved=JSON.parse(get(storageKey));if (saved && typeof saved==="object") data=saved;}catch{}
    }
    function clear(id) {
      notices.get(id)?.remove();
      notices.delete(id);
      toasts.get(id)?.close();
      toasts.delete(id);
    }
    pinned=name=>{
      if(bar.hidden || !names.includes(name))return null;
      if(extension?.enabled){
        const row=extension.rows?.find?.(r=>r[0]===name);
        return {state:row?.[1],at:row?.[2]};
      }
      return enabled ? data[name]||{} : null;
    };
    clearPinned=clear;
    function clearAll() {
      for (const id of [...notices.keys()]) clear(id);
      document.title=title;
    }
    function show(i,test=false,desktop=true) {
      const id=test?"test":names[i];
      clear(id);
      if(!test && muted(id)) return;
      const headline=test?"Testmelding van Livekamer":"@"+id+" is LIVE";
      const message=test?"Zo ziet een melding eruit. Dit is geen uitzending.":"LIVE gemeld om "+time(Date.now())+".";
      const box=document.createElement("section"),body=document.createElement("div");
      box.className=test?"live-notice test":"live-notice";
      const heading=document.createElement("strong"),sub=document.createElement("span");
      heading.textContent=headline;sub.textContent=message;
      body.append(heading,sub);
      const focus=()=>{window.focus();if (!test) links[i].click();clear(id);};
      if (!test) {
        const action=document.createElement("button");
        action.type="button";action.textContent="Naam invullen";action.onclick=focus;body.append(action);
      }
      const close=document.createElement("button");
      close.type="button";close.className="dismiss";close.textContent="×";
      close.setAttribute("aria-label","Melding sluiten");close.onclick=()=>clear(id);
      box.append(body,close);stack.append(box);notices.set(id,box);
      if (test) setTimeout(()=>{if (notices.get(id)===box) clear(id);},15000);
      if (desktop && allowed()) {
        try {
          const toast=new Notification(headline,{body:message,tag:"livekamer-"+id,silent:true});
          toasts.set(id,toast);
          toast.onclick=focus;
          toast.onerror=()=>{systemError=true;draw();};
        } catch {systemError=true;}
      }
    }
    function draw(){
      refreshBells();
      if (bar.hidden) return;
      const useExt=!!extension?.enabled, active=enabled || useExt;
      control.hidden=!extension;
      control.textContent=useExt?"Uitbreiding stoppen":"Uitbreiding starten";
      start.hidden=active;
      pause.hidden=!enabled || useExt;
      native.hidden=useExt || !window.Notification || window.Notification.permission!=="default";
      note.textContent=useExt?"De uitbreiding verzorgt de systeemmeldingen.":
        allowed() && !systemError?"Meldingen in Livekamer en op je bureaublad zijn ingeschakeld.":
        "Meldingen verschijnen alleen in Livekamer. Voor bureaubladmeldingen moet je browser deze site toestaan.";
      let times=[],live=[],errors=0;
      names.forEach((name,i)=>{
        const ext=extension?.rows?.find?.(r=>r[0]===name);
        const row=useExt ? {state:ext?.[1],at:ext?.[2]}:data[name];
        const fresh=active && row?.at>Date.now()-freshness && row.at<=Date.now()+5000;
        const state=fresh?row.state:"unknown";
        if (fresh) times.push(row.at);
        if (state==="live") {
          live.push("@"+name);
          if (useExt) {
            if (row.at-(extLast.get(name)||0)>freshness) show(i,false,false);
            extLast.set(name,row.at);
          }
        } else {
          if (state!=="unconfirmed") errors++;
          clear(name);
        }
        const label=state==="live"?"is LIVE":!active?"Invullen":!fresh&&busy?"Controleren…":
          state==="unconfirmed"?"Geen LIVE bevestigd":"Onbekend";
        links[i].className=state==="live"?"onair":"";
        const value="@"+name+(state==="live"?" ":" · ")+label;
        if(links[i].textContent!==value) links[i].textContent=value;
        links[i].title="Naam invullen"+(fresh?" · Gecontroleerd om "+time(row.at):"");
      });
      document.title=live.length?live.join(" en ")+" LIVE · Livekamer":title;
      const wait=data.retryAt>Date.now();
      const last=times.length===names.length?" · "+time(Math.min(...times)):"";
      const label=useExt?"Uitbreiding actief":!enabled?"Controle uit":denied?"Geen toegang tot status":
        wait?"Opzoeklimiet · hervat om "+time(data.retryAt):busy?"Status controleren…":
        errors?"Status deels of volledig onbekend":"Controle elke 5 min";
      const status=label+last+(temporary?" · Alleen dit tabblad":"");
      if(info.textContent!==status) info.textContent=status;
    }
    function active(){return enabled && !extension?.enabled && !bar.hidden && !denied;}
    async function poll(){
      read();
      if(!active() || busy || data.retryAt>Date.now()) return;
      const due=names.filter(name=>!(data[name]?.at>Date.now()-interval));
      if (!due.length) return;
      const token=run;
      busy=true;draw();
      try{
        for(let i=0;i<due.length;i++){
          if (i) await new Promise(resolve=>setTimeout(resolve,1500));
          if (!active() || token!==run) return;
          const name=due[i], ctrl=controller=new AbortController();
          const timer=setTimeout(()=>ctrl.abort(),14000);
          let outcome;
          try {outcome=await lookup(name,ctrl.signal);}
          finally {clearTimeout(timer);}
          if (!active() || token!==run) return;
          read();
          const now=Date.now();
          const {next,notify}=advance(data[name],outcome,now);
          data[name]=next;
          if(outcome.delay) data.retryAt=now+outcome.delay;
          if(outcome.state==="denied") denied=true;
          if(!set(storageKey,JSON.stringify(data))) temporary=true;
          if(notify && firstNotice(name,outcome.room)) show(names.indexOf(name));
          draw();
          if(outcome.delay || denied) break;
        }
      } finally {busy=false;draw();}
    }
    function tick(){
      draw();
      if(!active() || busy) return;
      if (navigator.locks?.request) {
        navigator.locks.request(storageKey,{ifAvailable:true},lock=>lock?poll():undefined).catch(()=>poll());
      } else void poll();
    }
    function stop(){
      ++run;controller?.abort();enabled=false;
      clearAll();draw();
    }
    function permit(){
      if(window.Notification?.permission!=="default") return;
      try {Promise.resolve(Notification.requestPermission()).catch(()=>{}).finally(draw);}catch {draw();}
    }
    native.onclick=permit;
    by("monitor-test").onclick=()=>{show(0,true);draw();};
    start.onclick=()=>{
      denied=false;
      enabled=true;
      temporary=!set(key,pair) || !set(opt,pair);
      save.hidden=!temporary;
      permit();
      tick();
    };
    pause.onclick=()=>{set(opt,"");stop();};
    by("alert-stop").addEventListener("click",()=>{
      stop();
      try {localStorage.removeItem(opt);localStorage.removeItem(storageKey);}catch{}
      data={};
    });
    bar.addEventListener("livekamer-update",()=>{
      try{extension=JSON.parse(bar.dataset.monitor);}catch{return;}
      if(extension?.enabled){++run;controller?.abort();}
      tick();
    });
    window.addEventListener("storage",e=>{
      if(e.key===storageKey) {
        const old=data;read();
        if(active()) names.forEach((n,i)=>{
          const row=data[n];
          if (row?.state==="live" && row.at>Date.now()-freshness && advance(old[n],row,row.at).notify) show(i,false,false);
        });
        draw();
      } else if (e.key===opt || e.key===key || e.key===null) {
        if (get(opt)!==pair || get(key)?.toLowerCase()!==pair) stop();
        else {enabled=true;tick();}
      }
    });
    document.addEventListener("visibilitychange",()=>{if(!document.hidden) tick();});
    window.addEventListener("pagehide",()=>{++run;controller?.abort();});
    window.addEventListener("pageshow",()=>tick());
    read();draw();
    setInterval(tick,20000);
    setTimeout(tick,750);
  }
  if (typeof module!=="undefined") module.exports={classify,advance,check};
  if (typeof window!=="undefined") window.LiveMonitor={mount};
})();
