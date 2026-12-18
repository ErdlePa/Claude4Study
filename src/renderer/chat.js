// Chat panel for the embedded Claude Code (answers are drawn on the board by Claude itself;
// the chat only shows the short text reply).
(() => {
  const $ = (id) => document.getElementById(id);
  const log = $("chat-log"), input = $("chat-input"), form = $("chat-form");
  let current = null, busy = false;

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
    setBusy(true);
    window.api.chatAsk(text);
  };
  $("chat-stop").onclick = () => window.api.chatStop();
  $("chat-new").onclick = () => { window.api.chatNew(); log.textContent = ""; current = null; setBusy(false); };
  for (const ev of ["wheel", "pointerdown", "keydown"]) $("chat").addEventListener(ev, (e) => e.stopPropagation());

  $("chat-remote").onclick = () => window.api.remoteToggle();
  window.api.onRemoteEvent((m) => {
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
    } else if (m.type === "error") add("error", m.text);
    else if (m.type === "done") { setBusy(false); current = null; }
  });
})();
