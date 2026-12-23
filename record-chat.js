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
  let channel = "", selected = false;
  function renderChat() {
    aside.classList.toggle("chat-open",selected);
    tab.setAttribute("aria-pressed",String(selected));
    panel.hidden = !selected;
    box.replaceChildren();
    get("chat-name").textContent = channel || "Livechat";
    if (!selected) return;
    if (!channel) { box.textContent = "Start een TikTok LIVE met een gebruikersnaam om de chat te bekijken."; return; }
    const frame = document.createElement("iframe");
    frame.title = "Livechat " + channel;
    frame.referrerPolicy = "no-referrer";
    frame.setAttribute("sandbox","allow-scripts allow-same-origin");
    frame.src = "https://chatoverlay.colinhorn.co.uk/?tiktok=" + encodeURIComponent(channel.slice(1)) + "&badges=true&monochrome=false";
    box.append(frame);
  }
  tab.onclick = () => { if (!selected) { selected = true; renderChat(); } };
  for (const id of ["live-tab","fav-tab"]) get(id).addEventListener("click", () => {
    selected = false;
    renderChat();
  });
  video.addEventListener("playing", () => {
    enable();
    const name = get("name").textContent;
    if (/^@[a-z0-9._]+$/i.test(name) && name !== channel) {
      channel = name;
      selected = true;
      renderChat();
    }
  });
  function closeStream() {
    finish();
    channel = "";
    renderChat();
  }
  for (const event of ["emptied","ended"]) video.addEventListener(event,closeStream);
  for (const event of ["pause","loadeddata","canplay"]) video.addEventListener(event,enable);
  get("stop").addEventListener("click",closeStream,true);
  new MutationObserver(() => { if (get("stop").disabled) closeStream(); else enable(); })
    .observe(get("stop"),{attributes:true,attributeFilter:["disabled"]});
  enable();
})();