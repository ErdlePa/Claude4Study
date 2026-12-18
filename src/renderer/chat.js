// Chat panel for the embedded Claude Code (answers are drawn on the board by Claude itself;
// the chat only shows the short text reply).
(() => {
  const $ = (id) => document.getElementById(id);
  const log = $("chat-log"), input = $("chat-input"), form = $("chat-form");
  let current = null, busy = false, lastAsk = "", retry = null, loginBox = null;
  let queue = [], toolLine = null, turnMsgs = [], turnGroups = [];
  const history = []; let histPos = 0;

  // Readable names for the board tools in the chat log.
  const TOOL_LABELS = {
    board_md: "schreibt Antwort", board_do: "zeichnet", write: "schreibt", table: "Tabelle", graph: "Graph",
    graph_update: "ändert Graph", diagram: "Skizze", draw_shape: "Form", draw_path: "zeichnet", edit_item: "bearbeitet",
    show: "zeigt", point: "zeigt", look: "schaut auf die Tafel", erase: "löscht", move_items: "verschiebt",
    undo_answer: "nimmt zurück", board_state: "liest Tafel", board_screenshot: "schaut auf die Tafel",
    board_calc: "rechnet", boards: "Boards", Read: "liest Datei", Skill: "lädt Anleitung", ToolSearch: "lädt Werkzeuge",
  };
  const toolLabel = (n) => TOOL_LABELS[n.replace(/^mcp__whiteboard__/, "")] ?? n.replace(/^mcp__\w+__/, "");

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
    setStatus(b ? "denkt …" : "");
  };
  const setStatus = (t) => { $("chat-status").textContent = t; };

  // "/" or Ctrl+K opens the chat with the cursor in the input; Esc goes back to the board.
  window.__openChat = () => { setCollapsed(false); input.focus(); };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { input.blur(); return; }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); return; }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && history.length && !input.value.includes("\n")) {
      e.preventDefault();
      histPos = Math.max(0, Math.min(history.length, histPos + (e.key === "ArrowUp" ? -1 : 1)));
      input.value = history[histPos] ?? ""; fitInput();
    }
  });
  // Thin while empty, grows with the text; a scrollbar only once it reaches its max height.
  function fitInput() {
    input.style.height = "auto";
    const h = input.value ? Math.min(input.scrollHeight + 2, 120) : 0;
    input.style.height = h ? h + "px" : "";
    input.style.overflowY = input.scrollHeight + 2 > 120 ? "auto" : "hidden";
  }
  input.addEventListener("input", fitInput);

  // Items Claude draws during a turn belong to that turn's chat messages.
  window.addEventListener("claude-group", (e) => { if (busy) turnGroups.push(e.detail); });
  function linkTurn() {
    if (!turnGroups.length) return;
    const groups = turnGroups.slice();
    for (const m of turnMsgs) {
      m.classList.add("linked");
      m.title = "Auf der Tafel zeigen";
      m.onclick = () => { if (!window.getSelection().toString()) window.__showGroups?.(groups); };
    }
  }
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
    if (!text) return;
    input.value = ""; fitInput();
    history.push(text); histPos = history.length;
    const m = add("me", text);
    if (busy) { m.classList.add("queued"); m.title = "Wird nach der laufenden Antwort gesendet"; queue.push({ text, m }); return; }
    send(text, m);
  };
  // Board state for Claude, attached by the app itself (the prompt hook skips the in-app chat):
  // only with the first question of a conversation, or when the user changed the board,
  // switched the mode or opened another board since the last question.
  let userEdited = false, sentOnce = false, lastCtx = "";
  // app.js creates the board only after the fonts have loaded, so hook in once it exists.
  function hookBoard(b) {
    const prev = b.onUserChange;
    b.onUserChange = (...a) => { userEdited = true; return prev?.(...a); };
  }
  if (window.__board) hookBoard(window.__board);
  else window.addEventListener("board-ready", () => hookBoard(window.__board), { once: true });
  function withBoardState(text) {
    const board = window.__board;
    if (!board) return text;
    const ctx = `${window.__mode}|${$("board-name").textContent}`;
    if (sentOnce && !userEdited && ctx === lastCtx) return text;
    sentOnce = true; userEdited = false; lastCtx = ctx;
    try {
      const b = board.summarize({ brief: true });
      const st = { mode: window.__mode, whiteboard: $("board-name").textContent, view: b.view, free_spot_600x400: b.free_spot_600x400, item_count: b.item_count, items_in_view: b.items_in_view };
      return `${text}\n\n<board-state note="from the app, no need to call board_state first">${JSON.stringify(st)}</board-state>`;
    } catch { return text; }
  }

  function send(text, m) {
    current = null; toolLine = null;
    turnMsgs = [m]; turnGroups = [];
    lastAsk = text;
    setBusy(true);
    window.api.chatAsk(withBoardState(text));
  }
  // Questions waiting behind a stopped or failed answer are not sent on their own.
  // The board state may not have reached the session either: send it again with the next question.
  function dropQueue() {
    sentOnce = false;
    for (const q of queue) { q.m.classList.remove("queued"); q.m.classList.add("dropped"); q.m.title = "Nicht gesendet"; }
    queue = [];
  }
  $("chat-stop").onclick = () => { dropQueue(); window.api.chatStop(); };
  $("chat-new").onclick = () => { dropQueue(); sentOnce = false; window.api.chatNew(); log.textContent = ""; current = null; setBusy(false); };
  for (const ev of ["wheel", "pointerdown", "keydown"]) $("chat").addEventListener(ev, (e) => e.stopPropagation());

  // Fast mode (remembered); the setting is sent before the process is prewarmed.
  let fast = localStorage.getItem("chat-fast") === "1";
  const showFast = () => $("chat-fast").classList.toggle("on", fast);
  $("chat-fast").onclick = () => {
    fast = !fast; showFast();
    try { localStorage.setItem("chat-fast", fast ? "1" : "0"); } catch {}
    window.api.chatFast(fast);
    if (!busy) window.api.chatWarm();
  };
  showFast();
  window.api.chatFast(fast);
  window.api.chatWarm();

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
      if (!current) { current = add("claude", ""); turnMsgs.push(current); toolLine = null; }
      current.textContent += m.text;
      log.scrollTop = log.scrollHeight;
    } else if (m.type === "tool") {
      current = null;
      const label = toolLabel(m.name);
      setStatus(label + " …");
      if (!toolLine) { toolLine = add("tool", "✎ " + label); toolLine.labels = [label]; }
      else if (toolLine.labels.at(-1) !== label) { toolLine.labels.push(label); toolLine.textContent = "✎ " + toolLine.labels.join(" · "); }
    } else if (m.type === "login") { setBusy(false); dropQueue(); offerLogin(lastAsk ? "chat" : retry); }
    else if (m.type === "error") { add("error", m.text); dropQueue(); }
    else if (m.type === "done") {
      setBusy(false); current = null; toolLine = null;
      linkTurn();
      const next = queue.shift();
      if (next) { next.m.classList.remove("queued"); next.m.title = ""; send(next.text, next.m); }
    }
  });
})();
