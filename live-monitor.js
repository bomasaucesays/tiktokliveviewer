// Public status only. Keep the two requested handles and deduplication local.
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
    function clearAll() {
      for (const id of [...notices.keys()]) clear(id);
      document.title=title;
    }
    function show(i,test=false,desktop=true) {
      const id=test?"test":names[i];
      clear(id);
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
          try {outcome=await check(name,ctrl.signal);}
          finally {clearTimeout(timer);}
          if (!active() || token!==run) return;
          read();
          const now=Date.now();
          const {next,notify}=advance(data[name],outcome,now);
          data[name]=next;
          if(outcome.delay) data.retryAt=now+outcome.delay;
          if(outcome.state==="denied") denied=true;
          if(!set(storageKey,JSON.stringify(data))) temporary=true;
          if(notify) show(names.indexOf(name));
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
