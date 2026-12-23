(() => {
  "use strict";
  const get = id => document.getElementById(id);
  const video = get("video"), button = get("record-live"), note = get("rec-note");
  const capture = video.captureStream || video.mozCaptureStream;
  const supported = !!(capture && window.MediaRecorder);
  let recorder, unsaved = 0;
  function enable() {
    button.disabled = recorder ? recorder.state === "inactive" :
      !supported || video.paused || video.ended || video.hidden || video.readyState < 2;
  }
  function finish() {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    enable();
  }
  function release(stream) {
    stream?.getTracks().forEach(track => track.stop());
  }
  function save(blob, name) {
    const row = document.createElement("div");
    row.className = "rec-row";
    const link = document.createElement("a"), remove = document.createElement("button");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.textContent = "Opslaan · " + name + " (" + (blob.size / 1048576).toFixed(1) + " MB)";
    let pending = true;
    unsaved++;
    link.onclick = () => { if (pending) unsaved--; pending = false; };
    remove.type = "button";
    remove.textContent = "Verwijder";
    remove.onclick = () => {
      if (!confirm("Deze opname uit het tabblad verwijderen?")) return;
      if (pending) unsaved--;
      URL.revokeObjectURL(link.href);
      row.remove();
    };
    row.append(link, remove);
    get("recordings").prepend(row);
  }
  button.onclick = () => {
    if (recorder) return finish();
    let stream;
    try {
      stream = capture.call(video);
      if (!stream.getVideoTracks().length) throw Error();
      const audio = stream.getAudioTracks().length > 0;
      const mimeType = ["video/webm","video/mp4"].find(m => MediaRecorder.isTypeSupported(m));
      const rec = new MediaRecorder(stream, mimeType ? {mimeType} : {});
      const chunks = [], start = Date.now();
      const label = get("name").textContent.replace(/[^a-z0-9._-]/gi,"") || "Livekamer";
      let failed = false, timer;
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onerror = () => { failed = true; finish(); };
      rec.onstop = () => {
        clearInterval(timer);
        release(stream);
        recorder = null;
        button.textContent = "Opnemen";
        button.setAttribute("aria-pressed","false");
        get("rec-time").textContent = "";
        enable();
        if (!chunks.length) { note.textContent = "Geen opname ontvangen."; return; }
        const type = chunks[0].type || rec.mimeType || mimeType;
        const ext = type.includes("mp4") ? ".mp4" : ".webm";
        save(new Blob(chunks,{type}),label + "-" + new Date(start).toISOString().slice(0,19).replace(/:/g,"-") + ext);
        note.textContent = failed ? "Opname onderbroken. Controleer het bestand." : "Bewaar je opname vóór je dit tabblad sluit.";
      };
      rec.start(1000);
      recorder = rec;
      button.textContent = "Opname stoppen";
      button.setAttribute("aria-pressed","true");
      note.textContent = audio ? "Met audiospoor" : "Zonder audiospoor";
      const tick = () => { get("rec-time").textContent = new Date(Date.now()-start).toISOString().slice(11,19); };
      tick();
      timer = setInterval(tick,1000);
    } catch {
      release(stream);
      note.textContent = "Opnemen lukt niet bij deze videobron of browser.";
    }
  };
  if (!supported) note.textContent = "Opnemen is hier niet beschikbaar. Probeer Chrome of Edge.";
  window.addEventListener("beforeunload", e => {
    if (recorder || unsaved) { e.preventDefault(); e.returnValue = ""; }
  });
  const tab = get("chat-tab"), panel = get("live-chat"), box = get("chat-body");
  const aside = tab.closest("aside");
  const head = get("chat-name"), footer = panel.querySelector("small");
  const refresh = document.createElement("button"), noteChat = document.createElement("span");
  refresh.type="button";
  refresh.textContent="Chat herladen";
  refresh.style.cssText="color:var(--aqua);padding:5px 0;font-weight:600;white-space:nowrap";
  footer.style.cssText="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap";
  footer.replaceChildren(noteChat,refresh);
  let channel="", selected=false, frame=null, last=0, manualAt=0, pending=false, retry=0;
  let wake, slow, cooldown, hiddenAt=0, interrupted=false;
  function clearFrame(){
    clearTimeout(wake);
    clearTimeout(slow);
    clearTimeout(cooldown);
    frame?.remove();
    frame=null;
    pending=false;
  }
  function availability(){
    const remaining=Math.max(0,manualAt+60000-Date.now());
    refresh.disabled=!channel || !navigator.onLine || remaining>0;
    refresh.textContent=remaining>0 && channel ? "Herladen ("+Math.ceil(remaining/1000)+" s)" : "Chat herladen";
    clearTimeout(cooldown);
    if(remaining>0 && channel) cooldown=setTimeout(availability,1000);
  }
  function connect(){
    pending=true;
    clearTimeout(wake);
    if(!channel || !selected || document.hidden) return;
    if(!navigator.onLine){ noteChat.textContent="Offline · wachten op verbinding"; return; }
    const wait=last+30000-Date.now();
    if(wait>0){
      noteChat.textContent="Opnieuw verbinden…";
      wake=setTimeout(connect,wait+10);
      return;
    }
    clearFrame();
    last=Date.now();
    availability();
    noteChat.textContent="Chat laden…";
    const next = document.createElement("iframe");
    frame=next;
    next.title="Livechat "+channel;
    next.referrerPolicy="no-referrer";
    next.setAttribute("sandbox","allow-scripts allow-same-origin");
    next.onload=()=>{
      if(frame!==next) return;
      clearTimeout(slow);
      if(!pending && navigator.onLine) noteChat.textContent="Colin Horn · Alleen lezen";
    };
    next.onerror=()=>{ if(frame===next) failed(); };
    function failed(){
      clearTimeout(slow);
      if(retry++===0) connect();
      else noteChat.textContent="Chat niet geladen";
    }
    slow=setTimeout(failed,25000);
    next.src="https://chatoverlay.colinhorn.co.uk/?tiktok="+encodeURIComponent(channel.slice(1))+"&badges=true&monochrome=false";
    box.replaceChildren(next);
  }
  function renderChat(){
    aside.classList.toggle("chat-open",selected);
    tab.setAttribute("aria-pressed",String(selected));
    panel.hidden=!selected;
    head.textContent=channel || "Livechat";
    refresh.hidden=!channel;
    if(!channel){
      clearFrame();
      box.textContent="Start een TikTok LIVE met een gebruikersnaam om de chat te bekijken.";
      noteChat.textContent="Alleen lezen";
    } else if(selected && (!frame || pending)) connect();
  }
  refresh.onclick=()=>{manualAt=Date.now();availability();retry=0;connect();};
  tab.onclick=()=>{selected=true;renderChat();};
  // Keep the existing connection while browsing channels.
  for(const id of ["live-tab","fav-tab"]) get(id).addEventListener("click",()=>{
    selected=false;
    renderChat();
  });
  window.addEventListener("offline",()=>{
    if(!channel) return;
    pending=true;
    noteChat.textContent="Offline · wachten op verbinding";
    availability();
  });
  window.addEventListener("online",()=>{
    if(channel && pending){retry=0;connect();}
  });
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){hiddenAt=Date.now();return;}
    if(channel && (pending || (hiddenAt && Date.now()-hiddenAt>300000))) connect();
    hiddenAt=0;
  });
  document.addEventListener("freeze",()=>{interrupted=true;});
  document.addEventListener("resume",()=>{
    if(interrupted && channel) connect();
    interrupted=false;
  });
  video.addEventListener("playing",()=>{
    enable();
    const name=get("name").textContent;
    if(/^@[a-z0-9._]+$/i.test(name) && name!==channel){
      clearFrame();
      channel=name;
      manualAt=last=retry=0;
      selected=true;
      renderChat();
    }
  });
  function closeStream(){
    finish();
    channel="";
    renderChat();
  }
  video.addEventListener("ended",closeStream);
  video.addEventListener("emptied",()=>{
    finish();
    if(get("stop").disabled || get("details").hidden || get("name").textContent!==channel) closeStream();
  });
  new MutationObserver(()=>{
    if(get("details").hidden && channel) closeStream();
  }).observe(get("details"),{attributes:true,attributeFilter:["hidden"]});
  for (const event of ["pause","loadeddata","canplay"]) video.addEventListener(event,enable);
  get("stop").addEventListener("click",closeStream,true);
  new MutationObserver(() => { if (get("stop").disabled) closeStream(); else enable(); })
    .observe(get("stop"),{attributes:true,attributeFilter:["disabled"]});
  enable();
})();