// Chat panel for the embedded Claude Code (answers are drawn on the board by Claude itself;
// the chat only shows the short text reply).
(() => {
  const $ = (id) => document.getElementById(id);
  const log = $("chat-log"), input = $("chat-input"), form = $("chat-form");
  let current = null, busy = false, lastAsk = "", retry = null, loginBox = null;

  // Collapsed by default; the choice is remembered.
  const chat = $("chat");
  const setCollapsed = (c, focus = true) => {
    chat.classList.toggle("collapsed", c);
    $("chat-toggle").textContent = c ? "▴" : "▾";
    if (!c) { $("chat-dot").classList.add("hidden"); log.scrollTop = log.scrollHeight; if (focus) input.focus(); }
    try { localStorage.setItem("chat-open", c ? "0" : "1"); } catch {}
  };
  $("chat-toggle").onclick = () => setCollapsed(!chat.classList.contains("collapsed"));
  $("chat-head").onclick = (e) => { if (e.target.id !== "chat-toggle") $("chat-toggle").click(); };
  setCollapsed(localStorage.getItem("chat-open") !== "1", false);

  const setBusy = (b) => {
    busy = b;
    $("chat-send").classList.toggle("hidden", b);
    $("chat-stop").classList.toggle("hidden", !b);
    $("chat").classList.toggle("busy", b);
  };
  const add = (cls, text) => {
    const d = document.createElement("div");
    d.className = "msg " + cls;
    d.textContent = text;
    log.appendChild(d);
    if (chat.classList.contains("collapsed") && cls !== "me") $("chat-dot").classList.remove("hidden");
    log.scrollTop = log.scrollHeight;
    return d;
  };

  form.onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || busy) return;
    input.value = "";
    add("me", text);
    current = null;
    lastAsk = text;
    setBusy(true);
    window.api.chatAsk(text);
  };
  $("chat-stop").onclick = () => window.api.chatStop();
  $("chat-new").onclick = () => { window.api.chatNew(); log.textContent = ""; current = null; setBusy(false); };
  for (const ev of ["wheel", "pointerdown", "keydown"]) $("chat").addEventListener(ev, (e) => e.stopPropagation());

  $("chat-remote").onclick = () => window.api.remoteToggle();

  // Not signed in: offer the claude.ai sign-in (opens the browser), then retry what failed.
  function offerLogin(after) {
    retry = after || retry;
    if (loginBox) return;
    setCollapsed(false);
    loginBox = add("error", "Du bist bei Claude nicht angemeldet.");
    const b = document.createElement("button");
    b.textContent = "Mit claude.ai anmelden";
    b.className = "login-btn";
    b.onclick = () => { b.disabled = true; window.api.chatLogin(); };
    loginBox.appendChild(document.createElement("br"));
    loginBox.appendChild(b);
  }
  window.api.onAuthEvent((m) => {
    if (m.state === "start") add("tool", "Anmeldung im Browser … bitte dort bestätigen.");
    else if (m.state === "output" && /https?:\/\//.test(m.text)) add("tool", m.text);
    else if (m.state === "failed") { add("error", "Anmeldung fehlgeschlagen."); loginBox?.remove(); loginBox = null; offerLogin(); }
    else if (m.state === "done") {
      loginBox?.remove(); loginBox = null;
      add("tool", "Angemeldet.");
      const r = retry; retry = null;
      if (r === "remote") window.api.remoteToggle();
      else if (r === "chat" && lastAsk) { setBusy(true); window.api.chatAsk(lastAsk); }
    }
  });
  window.api.onRemoteEvent((m) => {
    if (m.state === "login") { offerLogin("remote"); return; }
    $("chat-remote").classList.toggle("on", m.state !== "off");
    if (m.text) add("tool", "📡 " + m.text);
  });

  window.api.onChatEvent((m) => {
    if (m.type === "turn") current = null;
    else if (m.type === "text") {
      if (!current) current = add("claude", "");
      current.textContent += m.text;
      log.scrollTop = log.scrollHeight;
    } else if (m.type === "tool") {
      current = null;
      add("tool", "✎ " + m.name.replace(/^mcp__whiteboard__/, ""));
    } else if (m.type === "login") { setBusy(false); offerLogin(lastAsk ? "chat" : retry); }
    else if (m.type === "error") add("error", m.text);
    else if (m.type === "done") { setBusy(false); current = null; }
  });
})();
