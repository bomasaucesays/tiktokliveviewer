(() => {
  "use strict";
  const el=id=>document.getElementById(id);
  const input=el("stream-url"), form=el("stream-form"), format=el("stream-format");
  const source=window.LiveSource, recent=source.recentRooms(), directory=source.directory();
  const local=["localhost","127.0.0.1"].includes(location.hostname);
  const screen=el("screen"), video=el("video"), list=el("channels");
  const count=new Intl.NumberFormat("nl-BE");
  const clock=new Intl.DateTimeFormat("nl-BE",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Brussels"});
  const text=(id,value)=>{el(id).textContent=value??"";};
  const hide=(id,hidden)=>{el(id).hidden=hidden;};
  const key="livekamer.favourites.v1";
  let active=null, pending=null, version=0, favourites=false, rows=[], busy=false, updated=0;
  let saved=[];
  function isName(name) {
    return typeof name==="string" && /^[a-z0-9._]{1,24}$/i.test(name) && !name.includes("..") && !name.endsWith(".");
  }
  try {
    const names=JSON.parse(window.localStorage.getItem(key));
    if (Array.isArray(names)) saved=[...new Set(names.filter(isName).map(n=>n.toLowerCase()))];
  } catch { /* Private browsing can disable storage. */ }
  function inputName(){
    try { return source.classifySource(input.value,format.value,local).name?.toLowerCase() || ""; }
    catch {return "";}
  }
  function hint(value="") {
    hide("input-message",!value);
    text("input-message",value);
  }
  function status(label,tone="idle") {
    text("state",label);
    el("state").dataset.tone=tone;
  }
  function show(state,title,explanation,retry=false) {
    screen.dataset.state=state;
    hide("placeholder",false);
    video.hidden=true;
    hide("spinner",state!=="loading");
    hide("go",state!=="idle");
    hide("again",!retry);
    text("heading",title);
    text("message",explanation);
  }
  function details(room) {
    hide("details",!room);
    if (!room) return;
    text("name",room.name?"@"+room.name:room.displayName);
    text("title",room.title);
    text("viewers",room.viewers==null?"":count.format(room.viewers)+(room.viewers===1?" kijker":" kijkers"));
    text("start",room.startTime?"Sinds "+clock.format(room.startTime):"");
    text("resolution","");
  }
  function updateStar(btn,name) {
    const chosen=saved.includes(name);
    btn.setAttribute("aria-pressed",String(chosen));
    btn.title=chosen?"@"+name+" uit favorieten verwijderen":"@"+name+" als favoriet bewaren";
    btn.setAttribute("aria-label",btn.title);
  }
  function mark() {
    const name=inputName();
    hide("save",!name);
    if (name) updateStar(el("save"),name);
  }
  function toggle(name) {
    if (!isName(name)) return;
    const id=name.toLowerCase();
    saved=saved.includes(id)?saved.filter(n=>n!==id):[id,...saved];
    try {window.localStorage.setItem(key,JSON.stringify(saved));hint();}
    catch {hint("Je browser kan favorieten alleen in dit tabblad bewaren.");}
    mark();
    render();
  }
  function fail(code,message) {
    const titles={
      ended:"Uitzending afgelopen",offline:"Momenteel offline",restricted:"Beperkte toegang",
      denied:"Geen toegang",notfound:"Geen LIVE gevonden",limit:"Opzoeklimiet bereikt",
      unavailable:"Geen videobron",network:"Geen verbinding",timeout:"Zoeken duurt te lang",
      service:"Zoekdienst niet beschikbaar",unknown:"Status onbekend",unsupported:"Formaat niet ondersteund",
      playback:"Afspelen mislukt",finished:"Video afgelopen"
    };
    const refusal=["denied","restricted"].includes(code);
    const title=titles[code] || titles.unknown;
    const closed=["offline","ended","finished"].includes(code);
    show(closed?"ended":"error",title,message,!refusal);
    status(code==="offline"?"Offline":refusal?"Geen toegang":title,closed?"idle":"error");
    el("stop").disabled=true;
    el("full").disabled=true;
    hide("type",true);
    text("resolution","");
    text("again",code==="finished"?"Opnieuw afspelen":"Opnieuw proberen");
  }
  function playbackState(state,reason) {
    if (!active) return;
    if (state==="ended" || state==="error") {
      recent.forget(active.name);
      playback.stop();
      if (state==="ended") {
        if (active.testCard) fail("finished","Het FLV-testbeeld is afgespeeld.");
        else if (active.name) fail("ended","De videobron heeft de uitzending beëindigd.");
        else fail("finished","De videobron heeft het afspelen beëindigd.");
      } else if (reason==="denied") fail("denied","De videoserver heeft de toegang geweigerd.");
      else if (reason==="unsupported") fail("unsupported","De benodigde speler kon niet laden of je browser ondersteunt dit formaat niet.");
      else fail("playback","De videolink kan verlopen zijn of de videoserver staat afspelen in deze browser niet toe.");
      return;
    }
    if (state==="loading") {
      text("resolution","");
      show("loading","Video laden","Verbinding maken met de videobron…");
      status("Laden","loading");
      return;
    }
    video.hidden=false;
    hide("placeholder",true);
    screen.dataset.state="video";
    el("full").disabled=!(video.requestFullscreen || video.webkitEnterFullscreen);
    if (state==="playing") {
      if (active.name) status("LIVE","live");
      else status(active.testCard?"Testbeeld":"Speelt af","ok");
    } else if (state==="waiting") status("Bufferen","loading");
    else if (state==="paused") status("Gepauzeerd");
    else if (state==="blocked") status("Druk op afspelen");
  }
  const playback=window.createPlayback({video,quality:el("quality"),onState:playbackState,
    onResolution:(w,h)=>text("resolution",w+" × "+h),
    onFormat:type=>{text("type",type==="file"?"Video":type.toUpperCase());hide("type",false);}});
  function reset() {
    ++version;
    pending?.abort();
    pending=null;
    active=null;
    playback.stop();
    el("watch").disabled=false;
    el("stop").disabled=true;
    el("full").disabled=true;
    hide("type",true);
    details(null);
    show("idle","Klaar om te kijken","Vul een naam in of kies een uitzending.");
    status("Geen stream");
    highlight();
  }
  function edit() {
    if (pending || (active && el("stop").disabled)) reset();
    const empty=!input.value, link=/^(https?:\/\/|(?:www\.|m\.)?tiktok\.com\/)/i.test(input.value.trim());
    hide("clear",empty);
    hide("paste",!empty);
    hide("chain",!link);
    hide("at",link || input.value.trim().startsWith("@"));
    hide("format-row",true);
    format.value="auto";
    text("action",link && !inputName()?"Afspelen":"Bekijk LIVE");
    mark();
    hint();
  }
  async function watch(sample=false) {
    hint();
    let target;
    try {
      target=sample ? {type:"flv",url:new URL("./testbeeld.flv",location.href).href,testCard:true}
        :source.classifySource(input.value,format.value,local);
    } catch (error) {
      if (error.code==="format") hide("format-row",false);
      hint(error.message);
      return;
    }
    if (target.name && target.name.toLowerCase()===active?.name?.toLowerCase() && !el("stop").disabled) {
      if (!video.hidden && video.paused) video.play().catch(()=>{if(!video.hidden) status("Druk op afspelen");});
      screen.scrollIntoView({block:"nearest"});
      return;
    }
    reset();
    const token=version;
    active=target;
    highlight();
    el("stop").disabled=false;
    video.muted=true;
    screen.parentElement?.scrollIntoView({block:"nearest"});
    if (!target.name) {
      details({displayName:sample?"FLV-testbeeld":"Directe video",title:sample?"12 seconden · Zonder geluid":new URL(target.url).hostname});
      playback.open([target]);
      return;
    }
    const name=target.name, controller=pending=new AbortController();
    const timer=setTimeout(()=>controller.abort(),22000);
    details({name});
    show("loading","LIVE zoeken","Openbare uitzending van @"+name+" controleren…");
    status("Controleren","loading");
    el("watch").disabled=true;
    try {
      const room=await recent.get(name,controller.signal);
      if (version!==token) return;
      if (controller.signal.aborted) return fail("timeout","Probeer het later opnieuw.");
      details(room);
      const entry=rows.find(item=>item.name.toLowerCase()===name.toLowerCase());
      if (entry && room.viewers>0) {entry.viewers=room.viewers;render();}
      if (room.sources.length) playback.open(room.sources);
      else fail("unavailable","De maker is live, maar er is geen openbare videolink beschikbaar.");
    } catch(error) {
      if (version!==token) return;
      if (["offline","ended","denied","restricted"].includes(error.code)) {
        rows=rows.filter(item=>item.name.toLowerCase()!==name.toLowerCase());
        render();
      }
      if (controller.signal.aborted) fail("timeout","De zoekdienst reageert niet op tijd.");
      else fail(error.code,error.code?error.message:"De status van deze LIVE kon niet worden vastgesteld.");
    } finally {
      clearTimeout(timer);
      if (version===token) {
        pending=null;
        el("watch").disabled=false;
      }
    }
  }

  function node(tag,cls,value) {
    const n=document.createElement(tag);
    n.className=cls;
    if (value) n.textContent=value;
    return n;
  }
  function symbol(id) {
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    const ref=document.createElementNS("http://www.w3.org/2000/svg","use");
    ref.setAttribute("href","#i-"+id);
    svg.setAttribute("class","icon");
    svg.setAttribute("aria-hidden","true");
    svg.append(ref);
    return svg;
  }
  function channel(item) {
    const {name,viewers,displayName}=item, id=name.toLowerCase();
    const row=node("div","row"), btn=node("button","channel");
    row.dataset.name=id;
    btn.type="button";
    btn.title="Bekijk @"+name;
    const initials=name.replace(/[._]/g,"").slice(0,2).toUpperCase() || "@";
    const avatar=node("span","avatar",initials);
    avatar.setAttribute("aria-hidden","true");
    avatar.style.setProperty("--h",String([...id].reduce((v,c)=>(v*31+c.charCodeAt(0))%360,11)));
    const who=node("span","who"), sub=node("small");
    who.append(node("b","",displayName || "@"+name));
    if (viewers>0) sub.append(symbol("eye"),count.format(viewers)+(viewers===1?" kijker":" kijkers"));
    else sub.textContent=displayName && displayName!=="@"+name?"@"+name:favourites?"Status controleren":"Bekijk LIVE";
    who.append(sub);
    btn.append(avatar,who);
    btn.onclick=()=>{input.value="@"+name; edit(); form.requestSubmit();};
    const star=node("button","star");
    star.type="button";
    star.append(symbol("star"));
    updateStar(star,id);
    star.onclick=()=>toggle(id);
    row.append(btn,star);
    return row;
  }
  function highlight() {
    for (const row of list.children) row.classList.toggle("active",!!active?.name && row.dataset.name===active.name.toLowerCase());
  }
  function render() {
    el("live-tab").setAttribute("aria-pressed",String(!favourites));
    el("fav-tab").setAttribute("aria-pressed",String(favourites));
    const items=favourites?saved.map(name=>({name})):rows;
    hide("reload",favourites);
    el("reload").disabled=busy;
    if (items.length) list.replaceChildren(...items.map(channel));
    else {
      const box=node("div","blank");
      box.append(symbol(favourites?"star":"radio"),
        node("b","",favourites?"Nog geen favorieten":busy?"Kanalen ophalen…":"Lijst niet beschikbaar"),
        node("span","",favourites?"Klik op de ster naast een naam om die hier te bewaren.":busy?"":"Je kunt wel zelf een naam of link invullen."));
      list.replaceChildren(box);
    }
    highlight();
    text("list-note",favourites?"Bewaard op dit apparaat":busy?"Lijst laden…":updated?"Tik.Tools · "+clock.format(updated):"Tik.Tools");
  }
  async function refresh(manual=false) {
    recent.prune();
    if (busy || document.hidden || favourites) return;
    if (updated && directory.fresh) {
      if (manual) text("list-note","Volgende update om "+clock.format(updated+300000));
      return;
    }
    busy=true;render();
    try {rows=await directory.load();}
    catch {rows=[];}
    updated=rows.length?Date.now():0;
    busy=false;render();
    if (manual && !rows.length && !favourites) text("list-note","Probeer het straks opnieuw");
  }
  function selectList(fav) {
    favourites=fav;
    list.scrollTop=0;
    render();
    if (!fav) void refresh();
  }
  el("live-tab").onclick=()=>selectList(false);
  el("fav-tab").onclick=()=>selectList(true);
  el("reload").onclick=()=>refresh(true);
  el("save").onclick=()=>toggle(inputName());
  form.addEventListener("submit",event=>{event.preventDefault();void watch();});
  input.addEventListener("input",edit);
  format.addEventListener("change",()=>hint());
  el("clear").onclick=()=>{input.value="";edit();input.focus();};
  el("paste").onclick=async()=>{
    try {
      const pasted=(await navigator.clipboard.readText()).trim();
      if (!pasted || pasted.length>input.maxLength) throw Error();
      input.value=pasted;edit();
    } catch {hint("Plak de naam of link zelf in het invoerveld.");}
    input.focus();
  };
  el("stop").onclick=reset;
  el("again").onclick=()=>{if (active?.testCard) void watch(true); else form.requestSubmit();};
  el("sample").onclick=()=>watch(true);
  el("go").onclick=()=>{if (input.value.trim()) form.requestSubmit();else input.focus();};
  el("full").onclick=async()=>{
    try { if (video.requestFullscreen) await video.requestFullscreen(); else video.webkitEnterFullscreen(); }
    catch {hint("Volledig scherm is niet beschikbaar in deze browser.");}
  };
  el("info").onclick=()=>el("guide").showModal();
  el("close").onclick=()=>el("guide").close();
  window.addEventListener("pagehide",()=>{recent.clear();reset();});
  document.addEventListener("visibilitychange",()=>refresh());
  setInterval(()=>refresh(),60000);
  const match=/^#(?:(?:multi|tools|woef)\/)?@([a-z0-9._]{1,24})$/i.exec(location.hash);
  if (match && isName(match[1])) input.value="@"+match[1];
  reset();edit();render();void refresh();

  // Two ribbons form the backdrop of the idle player. No animation loop.
  const canvas=el("wave");
  function paint() {
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(window.devicePixelRatio || 1,2);
    if (!w || !h) return;
    canvas.width=w*dpr;canvas.height=h*dpr;
    const ctx=canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr*w/800,dpr*h/450);
    const gradient=ctx.createLinearGradient(0,0,800,0);
    for (const [pos,color] of [[0,"#27e4ef"],[.17,"#45baf3"],[.32,"#817fff77"],[.49,"#865afe22"],
      [.64,"#b359fc55"],[.81,"#f444a6"],[1,"#ff395d"]]) gradient.addColorStop(pos,color);
    ctx.strokeStyle=gradient;
    for(let i=0;i<46;i++){
      const t=i/45;
      ctx.globalAlpha=.14+.46*Math.pow(Math.sin(Math.PI*(t+.1)),2);
      ctx.lineWidth=.85;
      ctx.beginPath();
      ctx.moveTo(-5,150+154*t);
      ctx.bezierCurveTo(95,375-265*t,144,6+290*t,266,171+40*t);
      ctx.bezierCurveTo(390,323-144*t,483,68+170*t,584,190+12*t);
      ctx.bezierCurveTo(685,330-276*t,739,47+295*t,806,195+66*t);
      ctx.stroke();
    }
  }
  paint();
  if (window.ResizeObserver) new ResizeObserver(paint).observe(screen);
  else window.addEventListener("resize",paint);
})();
