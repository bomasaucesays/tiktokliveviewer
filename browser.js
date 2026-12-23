(() => {
  "use strict";
  const el=id=>document.getElementById(id);
  const input=el("stream-url"), form=el("stream-form"), format=el("stream-format");
  const video=el("video"), screen=el("screen"), source=window.LiveSource;
  const provider=el("provider"), embed=el("embed");
  const directory=source.directory(), recent=source.recentRooms();
  const local=["127.0.0.1","localhost"].includes(location.hostname);
  const time=new Intl.DateTimeFormat("nl-BE",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Brussels"});
  const count=new Intl.NumberFormat("nl-BE");
  let current=null, controller, attempt=0;
  const text=(id,value)=>{el(id).textContent=value;};
  function field(id,value) {
    const empty=value==null || value==="";
    text(id,empty?"—":value);
    el(id).classList.toggle("empty",empty);
  }
  function status(label,tone="idle") {
    text("state",label);
    el("state").dataset.tone=tone;
  }
  function show(state,title,explanation,retry=false) {
    screen.dataset.state=state;
    el("placeholder").hidden=false;
    video.hidden=true;
    text("heading",title);
    text("message",explanation);
    el("again").hidden=!retry;
  }
  function details(room,label) {
    const name=room?.name;
    text("avatar",name?name[0].toUpperCase():"");
    text("name",room?.displayName || (name?"@"+name:"Geen profiel gekozen"));
    text("profile-name",name && room.displayName?"@"+name:room?.byline || "TikTok LIVE");
    field("stream-title",room?.title);
    field("live-status",label);
    field("viewers",room?.viewers==null?null:count.format(room.viewers));
    field("started",room?.startTime?time.format(room.startTime):null);
    field("resolution",null);
    field("age",room?.age==null?null:room.age?"18+":"Geen");
    el("origin").hidden=!room?.source;
    text("origin",room?.source?"Gegevens van "+room.source:"");
  }
  // A URL fragment can prefill one public handle, never submit it or save it.
  const link=/^#(multi|tools|woef)\/@([a-z0-9._]{1,24})$/i.exec(location.hash || "");
  const handle=link && !link[2].includes("..") && !link[2].endsWith(".") ? link[2].toLowerCase() : "";
  const externalLink=!!handle && link[1].toLowerCase()!=="tools";
  let suggested=externalLink?"":handle;
  if (handle) input.value="@"+handle;
  if (externalLink) provider.value=link[1].toLowerCase();
  const remember=el("remember-tools");
  const preferenceKey=name=>"livekamer.tools.v1."+name.toLowerCase();
  function stored(name) {
    try { return !!name && window.localStorage.getItem(preferenceKey(name))==="1"; }
    catch { return false; }
  }
  function inputName() {
    try { return source.classifySource(input.value,format.value,local).name?.toLowerCase() || ""; }
    catch { return ""; }
  }
  function playerFor(name) {
    if (provider.value!=="auto") return provider.value;
    return name && (stored(name) || name.toLowerCase()===suggested) ? "tools" : "multi";
  }
  function updateProvider() {
    const name=inputName(), saved=stored(name);
    const playing=current?.provider==="tools" && current.played && current.name.toLowerCase()===name;
    remember.hidden=provider.value==="woef" || (externalLink && provider.value==="multi") || (!saved && !playing);
    remember.textContent=saved?"Voorkeur wissen":"Onthoud Tik.Tools voor dit profiel";
    remember.title=saved?"Voorkeur voor @"+name+" uit deze browser verwijderen":
      "Tik.Tools voor @"+name+" in deze browser onthouden";
    const tools=playerFor(name)==="tools";
    const tag=provider.value==="auto" && saved ? "Opgeslagen · " : "";
    text("provider-hint",provider.value==="woef" ? "LIVE en chat · Hondje Woef kan sessies bijhouden" : tools ? tag+"Tik.Tools · Gratis opzoeklimiet" :
      provider.value==="multi" ? "Alleen MultiStream · Geen Tik.Tools-opzoeking" : "MultiStream · Gratis");
  }
  remember.onclick=()=>{
    const name=inputName();
    if (!name || remember.hidden) return;
    const remove=stored(name);
    if (!remove && !(current?.provider==="tools" && current.played && current.name.toLowerCase()===name)) return;
    try {
      if (remove) window.localStorage.removeItem(preferenceKey(name));
      else window.localStorage.setItem(preferenceKey(name),"1");
    } catch {
      hint("Deze browser kan je voorkeur niet bewaren. Je kunt de speler ook handmatig kiezen.");
      return;
    }
    suggested="";
    provider.value="auto";
    hint("");
    updateProvider();
  };
  function dropFrame() {
    embed.replaceChildren();
    embed.hidden=true;
    el("stage").classList.remove("embedded");
    el("wave").hidden=false;
    el("quality-wrap").hidden=false;
    el("enlarge").hidden=true;
    el("try-tools").hidden=true;
    el("retry-multi").hidden=true;
    el("multi-help").hidden=true;
    el("multi-help").open=false;
    el("open-player").hidden=true;
    el("open-player").removeAttribute("href");
  }
  function openExternal(target) {
    const woef=target.provider==="woef";
    const label=woef?"Hondje Woef":"MultiStream";
    const url=woef?"https://hondjewoef.com/live-connect/"+encodeURIComponent(target.name):source.multiStreamUrl(target.name);
    const frame=document.createElement("iframe");
    frame.title=label+" voor @"+target.name;
    frame.setAttribute("sandbox","allow-scripts allow-same-origin allow-presentation");
    frame.setAttribute("allow","fullscreen; picture-in-picture");
    frame.setAttribute("credentialless","");
    frame.allowFullscreen=true;
    frame.referrerPolicy="no-referrer";
    frame.src=url;
    el("placeholder").hidden=true;
    el("wave").hidden=true;
    el("stage").classList.add("embedded");
    el("quality-wrap").hidden=true;
    el("enlarge").hidden=!embed.requestFullscreen;
    el("try-tools").hidden=target.explicitExternal;
    el("retry-multi").hidden=false;
    el("multi-help").hidden=woef;
    el("try-tools").title="Open @"+target.name+" via Tik.Tools. Hiervoor geldt een gratis opzoeklimiet.";
    el("open-player").href=url;
    el("open-player").hidden=false;
    screen.dataset.state="frame";
    status(label+" laden","loading");
    frame.onload=()=>{
      // A third-party document loading does not confirm LIVE or playback.
      if (frame.parentNode===embed) status(label+" · @"+target.name);
    };
    embed.hidden=false;
    embed.replaceChildren(frame);
    screen.scrollIntoView({block:"nearest"});
  }
  function alternatives() {
    if (current?.type!=="tiktok") return;
    el("switch-player").hidden=current.provider!=="tools";
    text("options-name","@"+current.name);
    el("hondje").href="https://hondjewoef.com/live-connect/"+current.name;
    el("official").href=current.url;
    el("alternatives").hidden=false;
  }
  function playbackState(key,reason) {
    const byName=current?.type==="tiktok";
    if (key==="error" || key==="ended") {
      const ended=key==="ended";
      if (current) current.played=false;
      updateProvider();
      recent.forget(current?.name);
      el("stop").disabled=true;
      show(ended?"ended":"error",ended?"Uitzending afgelopen":"Geen beeld beschikbaar",
        ended?"De videobron heeft het afspelen beëindigd.":
        reason==="denied"?"De videoserver heeft de toegang geweigerd. De uitzending kan wel live zijn.":
        "De videobron is verlopen, niet bereikbaar of niet geschikt voor deze browser.",reason!=="denied");
      status(ended?"Afgelopen":"Afspelen mislukt",ended?"idle":"error");
      if (ended || !byName) field("live-status",ended?"Afgelopen":"Onbekend");
      field("resolution",null);
      playback.stop();
      if (!ended && reason!=="denied") alternatives();
      return;
    }
    if (key==="loading") {
      field("resolution",null);
      show("starting","Video laden","De speler maakt verbinding met de videobron.");
      status("Video laden","loading");
      return;
    }
    video.hidden=false;
    el("placeholder").hidden=true;
    screen.dataset.state="video";
    if (key==="playing") {
      if (current?.provider==="tools") {
        current.played=true;
        updateProvider();
      }
      status(byName?"LIVE":"Speelt af","success");
      field("live-status",byName?"LIVE":"Speelt af");
    } else if (key==="waiting") status("Bufferen","loading");
    else if (key==="blocked") status("Druk op afspelen");
    else if (key==="paused") status("Gepauzeerd");
  }
  const playback=window.createPlayback({video,quality:el("quality"),onState:playbackState,
    onResolution:(w,h)=>field("resolution",w+" × "+h)});
  function reset() {
    ++attempt;
    controller?.abort();
    controller=null;
    current=null;
    updateProvider();
    dropFrame();
    playback.stop();
    el("stop").disabled=true;
    el("alternatives").hidden=true;
    el("watch").disabled=false;
    details(null);
    show("idle","Klaar om te kijken","Vul hierboven een naam in om te beginnen.");
    status("Geen actieve stream");
  }
  function hint(value) {
    el("input-message").hidden=!value;
    text("input-message",value);
  }
  function edit() {
    if (controller) reset();
    el("clear").hidden=input.value.length===0;
    el("paste").hidden=!el("clear").hidden;
    el("format-row").hidden=true;
    format.value="auto";
    if (suggested && inputName()!==suggested) suggested="";
    updateProvider();
    hint("");
    el("again").hidden=true;
  }
  async function watch() {
    hint("");
    let target;
    try {target=source.classifySource(input.value,format.value,local);}
    catch (error) {
      if (error.code==="format") el("format-row").hidden=false;
      hint(error.message);
      return;
    }
    target.provider=target.type==="tiktok"?playerFor(target.name):"direct";
    target.explicitExternal=["multi","woef"].includes(provider.value);
    if (target.name && current?.provider===target.provider && current.name?.toLowerCase()===target.name.toLowerCase() && !el("stop").disabled) {
      if (!embed.hidden) {
        current.explicitExternal=target.explicitExternal;
        el("try-tools").hidden=target.explicitExternal;
        screen.scrollIntoView({block:"nearest"});
      }
      if (!video.hidden && video.paused) video.play().catch(()=>status("Druk op afspelen"));
      return;
    }
    reset();
    current=target;
    el("stop").disabled=false;
    video.muted=true;
    if (target.type!=="tiktok") {
      details({displayName:"Directe video",byline:new URL(target.url).hostname},"Laden");
      playback.open([target]);
      return;
    }
    if (target.provider==="multi" || target.provider==="woef") {
      openExternal(target);
      return;
    }
    const token=attempt, name=target.name;
    const abort=controller=new AbortController();
    const timer=setTimeout(()=>abort.abort(),22000);
    details({name},"Controleren");
    status("LIVE zoeken","loading");
    show("starting","LIVE zoeken","Tik.Tools zoekt de openbare uitzending van @"+name+".");
    el("watch").disabled=true;
    try {
      const listing=directory.match(name);
      // The listing can include a handle without current media URLs.
      const room=listing?.sources.length ? listing : await recent.get(name,abort.signal);
      if (token!==attempt) return;
      details(room,"LIVE");
      if (room.sources.length) playback.open(room.sources);
      else {
        show("error","LIVE gevonden","Voor deze uitzending is geen openbare videolink beschikbaar.",true);
        status("Geen videobron","error");
        el("stop").disabled=true;
        alternatives();
      }
    } catch (error) {
      if (token!==attempt) return;
      const closed=["ended","offline","notfound"].includes(error.code);
      const limited=error.code==="restricted";
      const label=({ended:"Afgelopen",offline:"Offline",restricted:"Beperkte toegang"})[error.code] || "Onbekend";
      const title=({ended:"Uitzending afgelopen",offline:"Momenteel offline",notfound:"Geen LIVE gevonden",
        limit:"Opzoeklimiet bereikt",restricted:"Beperkte toegang",unavailable:"Stream nog niet beschikbaar",
        timeout:"Zoeken duurde te lang",network:"Geen verbinding",denied:"Geen toegang",service:"Zoekdienst tijdelijk bezet"})[error.code] || "LIVE-status onbekend";
      field("live-status",label);
      show(closed?"ended":"error",title,error.message,!limited);
      status(closed || limited ? title : "Controle mislukt",closed?"idle":"error");
      el("stop").disabled=true;
      if (!limited && !closed && error.code!=="denied") alternatives();
    } finally {
      clearTimeout(timer);
      if (token===attempt) {controller=null;el("watch").disabled=false;}
    }
  }

  form.addEventListener("submit",event=>{event.preventDefault(); void watch();});
  input.addEventListener("input",edit);
  format.addEventListener("change",()=>hint(""));
  provider.addEventListener("change",updateProvider);
  // The embedded player cannot report success or failure to its parent.
  // Switch only on request, and keep the switch scoped to the displayed name.
  el("retry-multi").onclick=()=>{
    if (!["multi","woef"].includes(current?.provider) || embed.hidden) return;
    // A user-requested reload always targets the embedded creator. It never
    // re-submits the form, whose name or preferred provider may have changed.
    openExternal(current);
  };
  el("try-tools").onclick=()=>{
    if (current?.provider!=="multi" || embed.hidden || current.explicitExternal) return;
    input.value="@"+current.name;
    suggested=current.name.toLowerCase();
    provider.value="auto";
    edit();
    form.requestSubmit();
  };
  el("switch-player").onclick=()=>{
    if (current?.provider!=="tools" || el("alternatives").hidden) return;
    input.value="@"+current.name;
    provider.value="multi";
    suggested="";
    edit();
    form.requestSubmit();
  };
  el("enlarge").onclick=async()=>{
    try { await embed.requestFullscreen(); }
    catch { status("Volledig scherm niet beschikbaar"); }
  };
  el("stop").onclick=reset;
  el("again").onclick=()=>form.requestSubmit();
  el("clear").onclick=()=>{input.value=""; edit(); input.focus();};
  el("paste").onclick=async()=>{
    try {
      const clip=(await navigator.clipboard.readText()).trim();
      if (!clip || clip.length>input.maxLength) throw Error();
      input.value=clip;
      edit();
    } catch {hint("Plak de naam of link handmatig in het invoerveld.");}
    input.focus();
  };
  el("info").onclick=()=>el("guide").showModal();
  el("close").onclick=()=>el("guide").close();
  window.addEventListener("pagehide",()=>{recent.clear();reset();});
  reset();
  edit();

  function element(tag,style,value) {
    const node=document.createElement(tag);
    node.className=style;
    node.textContent=value;
    return node;
  }
  async function refresh() {
    recent.prune();
    // An external player bookmark must not contact Tik.Tools on load or refresh.
    if (externalLink || provider.value==="woef" || document.hidden || directory.fresh) return;
    el("selection").hidden=true;
    const rows=await directory.load();
    el("channels").replaceChildren(...rows.map(row=>{
      const button=element("button","channel","");
      const person=element("span","person","");
      const subtitle=!row.viewers ? "@"+row.name : count.format(row.viewers)+(row.viewers===1?" kijker":" kijkers");
      person.append(element("strong","",row.displayName || row.name),element("span","",subtitle));
      button.title="@"+row.name+(!row.viewers?"":" · "+count.format(row.viewers)+" kijkers");
      button.type="button";
      button.append(element("span","initial",row.name[0].toUpperCase()),person);
      button.onclick=()=>{
        input.value="@"+row.name;
        edit();
        form.requestSubmit();
        screen.scrollIntoView({block:"center"});
      };
      return button;
    }));
    el("selection").hidden=rows.length===0;
  }
  document.addEventListener("visibilitychange",refresh);
  void refresh();
  setInterval(refresh,30000);

  // The waves are a static illustration, redrawn only on resize.
  const canvas=el("wave");
  function paint() {
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(window.devicePixelRatio || 1,2);
    if (!w || !h) return;
    canvas.width=Math.round(w*dpr);
    canvas.height=Math.round(h*dpr);
    const ctx=canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr,dpr);
    const ink=ctx.createLinearGradient(0,0,w,0);
    for (const [pos,color] of [[0,"#43ddb381"],[.18,"#50ecd599"],[.39,"#4cb6c32c"],
      [.51,"#87a0f00c"],[.62,"#6675f127"],[.82,"#798cff9b"],[1,"#aa86f49a"]]) ink.addColorStop(pos,color);
    ctx.strokeStyle=ink;
    ctx.lineWidth=.85;
    for (let i=0;i<30;i++) {
      const p=i/29;
      ctx.globalAlpha=.36+.55*Math.sin(p*Math.PI);
      ctx.beginPath();
      ctx.moveTo(-2,h*(.42+.20*p));
      ctx.bezierCurveTo(w*.16,h*(-.01+.83*p),w*.26,h*(.85-.69*p),w*.5,h*(.38+.08*p));
      ctx.bezierCurveTo(w*.73,h*(.05+.87*p),w*.84,h*(.91-.95*p),w+2,h*(.45+.12*p));
      ctx.stroke();
    }
  }
  paint();
  if (window.ResizeObserver) new ResizeObserver(paint).observe(screen);
  else window.addEventListener("resize",paint);
})();
