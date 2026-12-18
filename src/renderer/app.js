// Wires the board, the toolbar, the board list and Claude Code's actions together.
// Claude Code drives the board through the local control interface (main/control.js);
// talking happens in the Claude desktop app.
(async function () {
  const { color, USER_COLORS, sleep, union, isTyping } = BoardUtil;
  const $ = (id) => document.getElementById(id);

  // Load the math fonts up front so text is measured with the right glyphs.
  const warm = document.getElementById("measure");
  warm.innerHTML = `<div class="rt">${richTextToHtml("Aa $\\displaystyle \\frac{d}{dx}\\sum_{n=1}^{\\infty}\\int_0^1 \\left(\\mathbb{R}\\mathcal{L}\\mathbf{v}\\right)^2 \\sqrt{x} \\Big|$")}</div>`;
  await document.fonts.ready;
  warm.replaceChildren();

  // Esc stops whatever Claude Code still has queued.
  let epoch = 0;
  let actionChain = Promise.resolve();
  function interrupt() {
    epoch++;
    window.api.interrupt();
    actionChain = Promise.resolve();
  }

  let panel = null, sliderBars = null;
  let current = null; // { id, name } of the open board
  // Serializing and sending the whole board on every tick makes sliders laggy: wait a moment.
  let saveTimer = 0;
  const saveNow = () => { clearTimeout(saveTimer); saveTimer = 0; if (current) window.api.saveBoard(current.id, board.serialize()); };
  const board = (window.__board = new Board($("board"), {
    onChange: () => { sliderBars?.sync(); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250); },
    onSelectionChange: (ids, opts = {}) => {
      const it = ids.length === 1 ? board.items.get(ids[0]) : null;
      // The panel opens only via the button next to "move" (or when a new graph is drawn).
      if (it?.type === "graph") {
        if (panel.id === it.id && !panel.el.classList.contains("hidden")) { if (opts.refresh) panel.refresh(); }
        else if (opts.focus) panel.open(it.id, { focus: true });
        else panel?.close();
      } else panel?.close();
      sliderBars?.sync();
    },
    onToolChange: (t) => {
      document.querySelectorAll("#toolbar .tool").forEach((b) => b.classList.toggle("active", b.dataset.tool === t));
      $("shape-kind").classList.toggle("hidden", t !== "shape");
    },
    onViewChange: () => { panel?.position(); sliderBars?.sync(); },
    onOpenPanel: (id) => { if (panel.id === id && !panel.el.classList.contains("hidden")) panel.close(); else panel.open(id); },
  }));
  window.dispatchEvent(new Event("board-ready"));
  panel = new GraphPanel(board, $("board-wrap"));
  sliderBars = new SliderBars(board, $("board-wrap"), () => panel);

  // ---------------- boards (several named whiteboards) ----------------
  window.addEventListener("beforeunload", () => { if (saveTimer) saveNow(); });
  function showBoard({ meta, board: data }) {
    if (saveTimer) saveNow(); // the last changes of the board that is being left
    interrupt();
    board.load(data);
    sliderBars?.sync();
    current = meta;
    $("board-name").textContent = meta.name;
    document.title = `${meta.name} – Claude4Study`;
  }
  window.api.onBoardLoaded((d) => showBoard(d));
  showBoard(await window.api.currentBoard());

  // A small picture of the whole board for the board list.
  async function thumbnail() {
    const b = board.contentBounds();
    if (!b) return null;
    const cam = { ...board.cam };
    board.cam = board.cameraFor(b, 40, 1.5);
    board.applyCamera();
    try {
      const r = $("board").getBoundingClientRect();
      document.body.classList.add("capturing");
      await sleep(80);
      return await window.api.capture({ x: r.left, y: r.top, width: r.width, height: r.height }, 360);
    } finally {
      document.body.classList.remove("capturing");
      board.cam = cam;
      board.applyCamera();
    }
  }
  async function saveThumbnail() {
    if (!current) return;
    try { await window.api.saveThumbnail(current.id, await thumbnail()); } catch (e) { console.error(e); }
  }

  const fmtDate = (t) => new Date(t).toLocaleString(undefined, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  async function openBrowser() {
    await saveThumbnail();
    const list = await window.api.listBoards();
    const grid = $("boards-grid");
    grid.replaceChildren();
    for (const b of list) {
      const card = document.createElement("div");
      card.className = "board-card" + (b.id === current?.id ? " current" : "");
      const img = document.createElement("div");
      img.className = "board-thumb";
      if (b.thumb) img.style.backgroundImage = `url(${b.thumb})`;
      else img.textContent = b.items ? "" : "empty";
      const name = document.createElement("input");
      name.className = "board-title";
      name.value = b.name;
      name.title = "Rename";
      name.onchange = async () => {
        const n = name.value.trim() || b.name;
        await window.api.renameBoard(b.id, n);
        if (b.id === current?.id) showName(n);
      };
      name.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") name.blur(); };
      const info = document.createElement("div");
      info.className = "board-info";
      info.textContent = `${fmtDate(b.updated)} · ${b.items} item${b.items === 1 ? "" : "s"}${b.id === current?.id ? " · open" : ""}`;
      const actions = document.createElement("div");
      actions.className = "board-actions";
      const open = document.createElement("button");
      open.className = "primary";
      open.textContent = b.id === current?.id ? "Back" : "Open";
      open.onclick = async () => { closeBrowser(); if (b.id !== current?.id) await window.api.openBoard(b.id); };
      const del = document.createElement("button");
      del.textContent = "🗑";
      del.title = "Move to the Recycle Bin";
      del.onclick = async () => {
        if (!confirm(`Move "${b.name}" to the Recycle Bin?`)) return;
        await window.api.deleteBoard(b.id);
        openBrowser();
      };
      actions.append(open, del);
      img.onclick = open.onclick;
      card.append(img, name, info, actions);
      grid.appendChild(card);
    }
    $("boards").classList.remove("hidden");
  }
  function closeBrowser() { $("boards").classList.add("hidden"); }
  function showName(n) {
    current.name = n;
    $("board-name").textContent = n;
    document.title = `${n} – Claude4Study`;
  }
  $("boards-button").onclick = openBrowser;
  $("board-name").onclick = openBrowser;
  $("boards-close").onclick = closeBrowser;
  $("boards").onclick = (e) => { if (e.target.id === "boards") closeBrowser(); };
  $("boards-new").onclick = async () => { closeBrowser(); await window.api.newBoard(); };

  // ---------------- study / teach mode ----------------
  // Study: Claude explains. Teach: the user tutors someone; Claude only draws
  // what is asked for, without comments.
  function setMode(m) {
    window.__mode = m;
    document.body.classList.toggle("teach", m === "teach");
    $("mode-toggle").checked = m === "teach";
    localStorage.setItem("mode", m);
  }
  $("mode-toggle").onchange = (e) => setMode(e.target.checked ? "teach" : "study");
  setMode(localStorage.getItem("mode") === "teach" ? "teach" : "study");

  // ---------------- toolbar ----------------
  const colorsEl = $("colors");
  USER_COLORS.forEach((c, i) => {
    const s = document.createElement("div");
    s.className = "swatch" + (i === 0 ? " active" : "");
    s.style.background = c;
    s.onclick = () => {
      board.penColor = c;
      colorsEl.querySelectorAll(".swatch").forEach((x) => x.classList.toggle("active", x === s));
      if (board.tool === "eraser" || board.tool === "pan") selectTool("pen");
    };
    colorsEl.appendChild(s);
  });
  function selectTool(t) {
    board.setTool(t);
  }
  $("shape-kind").onchange = (e) => (board.shapeKind = e.target.value);
  document.querySelectorAll("#toolbar .tool").forEach((b) => (b.onclick = () => selectTool(b.dataset.tool)));
  $("width").oninput = (e) => (board.penWidth = +e.target.value);
  $("undo").onclick = () => board.undo();
  $("undo-claude").onclick = () => undoClaudeAnswer();
  $("fit").onclick = () => board.fitAll();
  $("new-board").onclick = async () => { await saveThumbnail(); await window.api.newBoard(); };

  window.addEventListener("keydown", (e) => {
    if (isTyping(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); board.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") { e.preventDefault(); openBrowser(); return; }
    if (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); window.__openChat?.(); return; }
    if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); undoClaudeAnswer(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "p") selectTool("pen");
    else if (k === "v") selectTool("select");
    else if (k === "g") selectTool("graph");
    else if (k === "d") selectTool("graph3d");
    else if (k === "l") selectTool("shape");
    else if (k === "b") selectTool("table");
    else if (k === "q") selectTool("pin");
    else if (k === "h") selectTool("highlighter");
    else if (k === "e") selectTool("eraser");
    else if (k === "t") selectTool("text");
    else if (k === "f") board.fitAll();
    else if (e.key === "Escape") {
      if (!$("boards").classList.contains("hidden")) closeBrowser();
      else if (!board.selection.size) interrupt();
    }
  });

  // ---------------- screenshots ----------------
  async function captureView({ ui = false } = {}) {
    if (ui) {
      const w = document.body.getBoundingClientRect();
      await sleep(60);
      return window.api.capture({ x: w.left, y: w.top, width: w.width, height: w.height });
    }
    const r = $("board").getBoundingClientRect();
    document.body.classList.add("capturing");
    await sleep(60); // let the hidden toolbars disappear (works even when the window is in the background)
    try {
      return await window.api.capture({ x: r.left, y: r.top, width: r.width, height: r.height });
    } finally {
      document.body.classList.remove("capturing");
    }
  }

  // ---------------- Claude's actions on the board ----------------

  window.api.onBoardAction(({ id, action }) => {
    const myEpoch = epoch;
    actionChain = actionChain.then(async () => {
      if (myEpoch !== epoch) return window.api.actionResult(id, { interrupted: true });
      let result;
      try {
        result = await runAction(action);
      } catch (e) {
        console.error(e);
        result = { error: String(e?.message ?? e) };
      }
      window.api.actionResult(id, myEpoch === epoch ? result : { interrupted: true });
    });
  });

  const bboxOut = (b) => [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)];

  // ---------------- answers as groups ----------------
  // Every call of Claude's (one board_do) is a group "g<n>": the items it drew get
  // item.group, and the state of items it changed is kept, so the whole answer can
  // be taken back with one click (↶C, Alt+Z) and undone again with Ctrl+Z.
  const groupLog = []; // [{ id, added: Set<id>, before: Map<id, copy> }]
  let currentGroup = null;
  function beginGroup() {
    if (groupLog.length && !groupLog.at(-1).added.size && !groupLog.at(-1).before.size) groupLog.pop();
    board.seq.g = (board.seq.g ?? 0) + 1;
    currentGroup = `g${board.seq.g}`;
    groupLog.push({ id: currentGroup, added: new Set(), before: new Map() });
    if (groupLog.length > 50) groupLog.shift();
    window.dispatchEvent(new CustomEvent("claude-group", { detail: currentGroup }));
    return currentGroup;
  }
  // Chat: a click on an answer shows the items it drew.
  window.__showGroups = async (ids) => {
    const set = new Set(ids);
    const b = board.contentBounds((it) => set.has(it.group));
    if (!b) return false;
    await board.showRect(b, 80);
    board.laser({ x: b.x, y: b.y, width: b.w, height: b.h });
    return true;
  };

  // Keep the state of an existing item before Claude changes it.
  function remember(id) {
    const g = groupLog.at(-1);
    const it = board.items.get(id);
    if (g?.id === currentGroup && it && !g.added.has(id) && !g.before.has(id)) g.before.set(id, structuredClone(it));
  }
  function undoClaudeAnswer({ stop = true } = {}) {
    if (stop) interrupt(); // the button also stops what Claude is still drawing
    while (groupLog.length && !groupLog.at(-1).added.size && !groupLog.at(-1).before.size) groupLog.pop();
    let g = groupLog.pop();
    if (!g) {
      // After a restart: the newest group still on the board.
      let max = 0;
      for (const it of board.items.values()) max = Math.max(max, +(/^g(\d+)$/.exec(it.group ?? "")?.[1] ?? 0));
      if (!max) return null;
      const id = `g${max}`;
      g = { id, added: new Set([...board.items.values()].filter((it) => it.group === id).map((it) => it.id)), before: new Map() };
    }
    const ids = [...new Set([...g.added, ...g.before.keys()])];
    if (!ids.length) return null;
    board.select([]);
    board.pushSnapshot(ids);
    board.removeItems([...g.added], { record: false });
    board.restoreItems([...g.before.values()]);
    currentGroup = null;
    return g.id;
  }

  // ---------------- self-check of what Claude drew ----------------
  // A diagram's own sliders: "t = 0", "t = 0 [0..10]", "t = 0 [0..10..0.05]",
  // {name, value, min, max, step} or {text, slider: {min, max, step}}.
  function sliderRows(list) {
    if (typeof list === "string" && /^\s*\[/.test(list)) try { list = JSON.parse(list); } catch {}
    const rows = [];
    for (const r of Array.isArray(list) ? list : String(list).split(/[;\n]/)) {
      if (r == null || (typeof r === "string" && !r.trim())) continue;
      if (typeof r === "object") {
        if (r.text) { rows.push(r.slider ? { text: r.text, slider: r.slider } : { text: r.text }); continue; }
        if (!r.name) return { error: `sliders: give each as "name = value [min..max]" or {name, value, min, max, step}` };
        const sl = {};
        for (const k of ["min", "max", "step"]) if (Number.isFinite(r[k])) sl[k] = r[k];
        rows.push({ text: `${r.name} = ${r.value ?? 0}`, ...(Object.keys(sl).length ? { slider: sl } : {}) });
        continue;
      }
      const m = /^\s*([A-Za-z_]\w*)\s*=\s*([^\[]+?)\s*(?:\[\s*([^\]]*)\])?\s*$/.exec(r);
      if (!m) return { error: `sliders: "${r}" is not "name = value [min..max]"` };
      const row = { text: `${m[1]} = ${m[2]}` };
      if (m[3]) {
        const [min, max, step] = m[3].split("..").map((x) => parseFloat(x));
        const sl = {};
        if (Number.isFinite(min)) sl.min = min;
        if (Number.isFinite(max)) sl.max = max;
        sl.step = Number.isFinite(step) ? step : Number.isFinite(min) && Number.isFinite(max) ? +((max - min) / 200).toPrecision(2) : 0.1;
        row.slider = sl;
      }
      rows.push(row);
    }
    return rows;
  }
  const BLOCKS = ["text", "table", "graph", "diagram"];
  const shrink = (b, d) => ({ x: b.x + d, y: b.y + d, w: Math.max(0, b.w - 2 * d), h: Math.max(0, b.h - 2 * d) });
  const meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  function selfCheck(it, res) {
    const tex = it.type === "shape" ? it.label : it.type === "text" || it.type === "table" ? it.text
      : it.type === "diagram" ? Diagrams.info.get(it)?.texts.join(" ") : null;
    if (it.error) res.error = it.error;
    const errs = tex ? latexErrors(tex) : [];
    if (errs.length) res.latex_error = errs.join("; ");
    if (BLOCKS.includes(it.type)) {
      // Arrows and paths of Claude's are meant to point at things, so they don't count.
      const b = shrink(it.bbox, 4);
      const hits = [...board.items.values()]
        .filter((o) => o.id !== it.id && !(o.by === "claude" && (o.type === "shape" || o.type === "path")) && meets(b, o.bbox))
        .map((o) => o.id);
      if (hits.length) res.overlaps = hits.slice(0, 8);
    }
    return res;
  }

  // Drawing animations and camera moves run in this queue, one after the other,
  // while Claude's call returns at once: Claude can go on answering while the
  // student watches the answer being written. Esc (or a new board) skips the rest.
  let visualChain = Promise.resolve();
  function queueVisual(run, skip) {
    const my = epoch;
    visualChain = visualChain.then(() => (my === epoch ? run() : skip?.())).catch((e) => console.error(e));
    return visualChain;
  }

  async function draw(item, action) {
    item.id = board.nextId("claude");
    item.by = "claude";
    if (currentGroup) {
      item.group = currentGroup;
      groupLog.at(-1)?.added.add(item.id);
    }
    const step = action?.input?.step;
    if (Number.isFinite(step) && step > 0) { item.step = step; item.pending = true; }
    const animate = !item.pending && !action?.fast && window.__mode !== "teach";
    if (animate) board.held.add(item.id); // hidden until its turn in the animation queue
    board.addItem(item);
    board.lastClaudeId = item.id;
    if (item.pending) syncReveal();
    else if (animate) {
      const show = () => board.release(item.id);
      queueVisual(async () => {
        if (!show()) return;
        board.ensureVisible(item.bbox);
        await board.animateItem(item.id);
      }, show);
    } else queueVisual(() => { board.ensureVisible(item.bbox); });
    return selfCheck(item, { id: item.id, bbox: bboxOut(item.bbox) });
  }

  // x/y, or relative to another item: below / right_of / above / left_of (+ gap).
  // Without x/y or an anchor, the item goes into free space in the user's view.
  // The combined box of items or whole answers ("g4"); answers erased in this
  // session are remembered, so a new answer can take their place.
  const erasedBoxes = new Map();
  function boxOf(ids) {
    let b = null;
    for (const id of [ids].flat()) {
      let bb = null;
      if (/^g\d+$/.test(id)) {
        for (const it of board.items.values()) if (it.group === id) bb = bb ? union(bb, it.bbox) : { ...it.bbox };
        bb ??= erasedBoxes.get(id) ?? null;
      } else bb = board.items.get(id)?.bbox ?? null;
      if (!bb) throw new Error(`No item or answer with id ${id}`);
      b = b ? union(b, bb) : { ...bb };
    }
    return b;
  }
  function place(input, size) {
    if (input.at_group) {
      const b = boxOf(input.at_group);
      return { x: b.x, y: b.y };
    }
    const anchorId = input.below ?? input.right_of ?? input.above ?? input.left_of;
    if (!anchorId) {
      if (Number.isFinite(input.x) && Number.isFinite(input.y)) return { x: input.x, y: input.y };
      const s = size();
      const r = input.reserve; // room for a whole answer that starts with this item
      return board.findFreeSpot(Math.max(s.w, r?.w ?? 0), Math.max(s.h, r?.h ?? 0), input.gap ?? 40);
    }
    // An anchor can be one id or several (then their combined box, e.g. a whole column), or an answer (group id).
    const b = boxOf(anchorId);
    const gap = input.gap ?? 40;
    if (input.below) return { x: input.x ?? b.x, y: b.y + b.h + gap };
    if (input.right_of) return { x: b.x + b.w + gap, y: input.y ?? b.y };
    const s = size();
    if (input.above) return { x: input.x ?? b.x, y: b.y - gap - s.h };
    return { x: b.x - gap - s.w, y: input.y ?? b.y };
  }
  const rowsToTable = (rows) => rows.map((r) => (Array.isArray(r) ? r : [r]).map((c) => String(c ?? "")).join(" | ")).join("\n");
  const toExpr = (e) => (typeof e === "string" ? { text: e } : { ...e, text: String(e?.text ?? "") , color: e?.color ? color(e.color) : undefined });
  function graphResult(it) {
    return GraphEngine.analyze(it).filter((r) => r.kind !== "empty").map((r) => {
      const o = { i: r.index, text: r.text, kind: r.kind };
      if (r.error) o.error = r.error;
      if (r.value_text) o.value = r.value_text;
      else if (r.value !== undefined) o.value = r.value;
      return o;
    });
  }
  // ids plus every item of the given groups
  function withGroups(input) {
    const gs = new Set(input.groups ?? []);
    const ids = new Set(input.ids ?? []);
    if (gs.size) for (const it of board.items.values()) if (gs.has(it.group)) ids.add(it.id);
    return [...ids];
  }
  function refreshPanel(id) {
    if (panel.id === id) panel.refresh();
  }

  // ---------------- annotations: arrows and marks between existing items ----------------
  // Where the line from the centre of box b towards point q leaves b (padded).
  function edgePoint(b, q, pad = 10) {
    const c = [b.x + b.w / 2, b.y + b.h / 2];
    const d = [q[0] - c[0], q[1] - c[1]];
    const hw = b.w / 2 + pad, hh = b.h / 2 + pad;
    const t = Math.min(Math.abs(d[0]) > 1e-9 ? hw / Math.abs(d[0]) : Infinity, Math.abs(d[1]) > 1e-9 ? hh / Math.abs(d[1]) : Infinity, 1);
    return [c[0] + d[0] * t, c[1] + d[1] * t];
  }
  const MARK_COLORS = { arrow: "orange", double_arrow: "orange", line: "orange", box: "yellow", circle: "yellow", underline: "yellow", strike: "red", cross: "red", check: "green" };
  async function annotate(input, action) {
    const ink = color(input.color ?? MARK_COLORS[input.kind]);
    const from = boxOf(input.from);
    const out = [];
    const add = async (item) => { const r = await draw(item, action); out.push(r); return r; };
    const r1 = (v) => Math.round(v);
    let labelAt = null, labelDir = [1, 0];
    if (["arrow", "double_arrow", "line"].includes(input.kind)) {
      const to = boxOf(input.to);
      const ca = [from.x + from.w / 2, from.y + from.h / 2], cb = [to.x + to.w / 2, to.y + to.h / 2];
      let p = edgePoint(from, cb), q = edgePoint(to, ca);
      let d = [q[0] - p[0], q[1] - p[1]], L = Math.hypot(...d) || 1, n = [-d[1] / L, d[0] / L];
      let bend = input.bend ?? 0, m = null;
      // Items close above each other (e.g. two lines of a derivation): an arc on the right side.
      if (!bend && L < 60 && Math.abs(cb[1] - ca[1]) > Math.abs(cb[0] - ca[0])) {
        const right = Math.max(from.x + from.w, to.x + to.w) + 14;
        p = [right, ca[1]];
        q = [right, cb[1]];
        m = [right + 30 + 0.25 * Math.abs(q[1] - p[1]), (p[1] + q[1]) / 2];
        bend = 1;
      }
      if (bend) {
        // a curved arrow: quadratic Bézier, head drawn with the same path
        m ??= [(p[0] + q[0]) / 2 + n[0] * bend * L, (p[1] + q[1]) / 2 + n[1] * bend * L];
        const pts = [];
        for (let i = 0; i <= 24; i++) {
          const t = i / 24, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
          pts.push([r1(a * p[0] + b * m[0] + c * q[0]), r1(a * p[1] + b * m[1] + c * q[1])]);
        }
        const head = (tip, prev) => {
          const u = [tip[0] - prev[0], tip[1] - prev[1]], l = Math.hypot(...u) || 1, uu = [u[0] / l, u[1] / l];
          const hl = 16, hw = 7;
          return [[r1(tip[0] - uu[0] * hl - uu[1] * hw), r1(tip[1] - uu[1] * hl + uu[0] * hw)], tip, [r1(tip[0] - uu[0] * hl + uu[1] * hw), r1(tip[1] - uu[1] * hl - uu[0] * hw)]];
        };
        let all = pts;
        if (input.kind !== "line") all = [...all, ...head(pts.at(-1), pts.at(-3)).slice(0, 1), pts.at(-1), head(pts.at(-1), pts.at(-3))[2]];
        if (input.kind === "double_arrow") { const h = head(pts[0], pts[2]); all = [h[0], pts[0], h[2], ...all]; }
        await add({ type: "path", points: all, color: ink, width: 3, closed: false, smooth: false });
        labelAt = [(p[0] + 2 * m[0] + q[0]) / 4, (p[1] + 2 * m[1] + q[1]) / 4];
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], out = [labelAt[0] - mid[0], labelAt[1] - mid[1]], ol = Math.hypot(...out) || 1;
        labelDir = [out[0] / ol, out[1] / ol]; // away from the chord, on the bulge's side
      } else {
        await add({ type: "shape", kind: input.kind, x1: r1(p[0]), y1: r1(p[1]), x2: r1(q[0]), y2: r1(q[1]), color: ink, width: 3, fill: null, dashed: !!input.dashed });
        labelAt = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        labelDir = n[0] < 0 ? [-n[0], -n[1]] : n; // prefer the right-hand side
      }
    } else {
      const b = from, pad = 10;
      const shape = (kind, x1, y1, x2, y2) => add({ type: "shape", kind, x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), color: ink, width: 3, fill: null, dashed: !!input.dashed });
      if (input.kind === "box") await shape("rect", b.x - pad, b.y - pad, b.x + b.w + pad, b.y + b.h + pad);
      else if (input.kind === "circle") await shape("ellipse", b.x - pad * 2.5, b.y - pad * 2, b.x + b.w + pad * 2.5, b.y + b.h + pad * 2);
      else if (input.kind === "underline") await shape("line", b.x, b.y + b.h + 6, b.x + b.w, b.y + b.h + 6);
      else if (input.kind === "strike") await shape("line", b.x - 4, b.y + b.h * 0.75, b.x + b.w + 4, b.y + b.h * 0.25);
      else {
        // ✔ / ✘ right of the item
        const size = Math.max(28, Math.min(56, b.h));
        const t = { type: "text", text: input.kind === "check" ? "✔" : "✘", size, color: ink, maxWidth: 200 };
        const m = board.measureText(t);
        Object.assign(t, { x: r1(b.x + b.w + 14), y: r1(b.y + b.h / 2 - m.h / 2) });
        await add(t);
      }
      const last = out.at(-1).bbox; // [x, y, w, h]
      labelAt = [last[0] + last[2] + 8, last[1] + last[3] / 2];
      labelDir = [1, 0];
    }
    if (input.label) {
      const t = { type: "text", text: input.label, size: 22, color: ink, maxWidth: 360 };
      const m = board.measureText(t);
      const off = 10 + Math.abs(labelDir[0]) * m.w / 2 + Math.abs(labelDir[1]) * m.h / 2;
      Object.assign(t, { x: r1(labelAt[0] + labelDir[0] * off - m.w / 2), y: r1(labelAt[1] + labelDir[1] * off - m.h / 2) });
      if (labelDir[0] === 1 && labelDir[1] === 0) t.x = r1(labelAt[0]);
      await add(t);
    }
    const box = out.map((r) => ({ x: r.bbox[0], y: r.bbox[1], w: r.bbox[2], h: r.bbox[3] })).reduce((a, b) => union(a, b));
    return { id: out[0].id, ids: out.map((r) => r.id), bbox: bboxOut(box) };
  }

  // ---------------- the student's handwriting ----------------
  const meetsBox = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // One small picture of only the ink (dark on white, numbered clusters), instead of a screenshot.
  function inkPicture(clusters) {
    const PAD = 14, LABEL = 34, MAXW = 760, MAXH = 240;
    const parts = clusters.map((c) => {
      const s = Math.min(1.5, MAXW / Math.max(1, c.bbox.w), MAXH / Math.max(1, c.bbox.h));
      return { c, s, w: c.bbox.w * s, h: c.bbox.h * s };
    });
    const W = Math.ceil(Math.max(200, ...parts.map((p) => p.w)) + LABEL + 2 * PAD);
    const H = Math.ceil(parts.reduce((a, p) => a + p.h + 2 * PAD, 0));
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    g.lineCap = g.lineJoin = "round";
    let y = 0;
    parts.forEach((p, i) => {
      g.fillStyle = "#999"; g.font = "16px sans-serif"; g.fillText(`#${i + 1}`, 6, y + PAD + 16);
      if (i) { g.strokeStyle = "#ddd"; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      for (const id of p.c.ids) {
        const it = board.items.get(id);
        if (!it?.points?.length) continue;
        // light inks (white, yellow) would vanish on white paper
        const hex = /^#([0-9a-f]{6})$/i.exec(it.color ?? "")?.[1];
        const lum = hex ? (0.3 * parseInt(hex.slice(0, 2), 16) + 0.59 * parseInt(hex.slice(2, 4), 16) + 0.11 * parseInt(hex.slice(4, 6), 16)) / 255 : 1;
        g.strokeStyle = lum > 0.55 ? "#111" : it.color;
        g.globalAlpha = it.opacity ?? 1;
        g.lineWidth = Math.max(1.5, (it.width ?? 3) * p.s);
        g.beginPath();
        it.points.forEach((q, k) => {
          const X = LABEL + PAD + (q[0] - p.c.bbox.x) * p.s, Y = y + PAD + (q[1] - p.c.bbox.y) * p.s;
          k ? g.lineTo(X, Y) : g.moveTo(X, Y);
        });
        if (it.points.length === 1) g.lineTo(LABEL + PAD + (it.points[0][0] - p.c.bbox.x) * p.s + 0.1, y + PAD + (it.points[0][1] - p.c.bbox.y) * p.s);
        g.stroke();
        g.globalAlpha = 1;
      }
      y += p.h + 2 * PAD;
    });
    return cv.toDataURL("image/png").split(",")[1];
  }
  function handwriting(input) {
    if (input.text !== undefined) {
      const strokes = (input.ids ?? []).map((id) => board.items.get(id)).filter((it) => it?.type === "stroke");
      if (!strokes.length) return { error: "Give the stroke ids of the handwriting (ids)" };
      const key = strokes[0].id;
      strokes.forEach((it, i) => board.updateItem(it.id, { tx: key, transcript: i === 0 ? input.text : undefined }, { record: false, by: "claude" }));
      return { stored: strokes.length };
    }
    const v = board.viewRect();
    let clusters = board.inkClusters();
    if (input.ids?.length) clusters = clusters.filter((c) => c.ids.some((id) => input.ids.includes(id)));
    else clusters = clusters.filter((c) => meetsBox(c.bbox, v) && (input.all || c.unread));
    if (!clusters.length) return { error: input.ids?.length ? "No handwriting with those ids" : "No unread handwriting in view (all: true reads all)" };
    clusters = clusters.slice(0, 8);
    return {
      image: inkPicture(clusters),
      clusters: clusters.map((c, i) => ({ n: i + 1, ids: c.ids, bbox: bboxOut(c.bbox), ...(c.transcript ? { transcript: c.transcript } : {}) })),
      hint: "Store what you read: handwriting {ids, text}",
    };
  }

  // ---------------- tidy: answers apart, or lined up ----------------
  function tidy(input) {
    const gap = input.gap ?? 60;
    const num = (g) => +g.slice(1);
    let groups = input.groups?.length ? [...input.groups] : [...new Set([...board.items.values()].filter((it) => it.by === "claude" && it.group).map((it) => it.group))];
    groups = groups.filter((g) => [...board.items.values()].some((it) => it.group === g)).sort((a, b) => num(a) - num(b));
    if (!groups.length) return { error: "No answers to tidy" };
    const set = new Set(groups);
    const boxes = new Map(groups.map((g) => [g, boxOf(g)]));
    const moves = {};
    if (input.layout === "column" || input.layout === "row") {
      const first = boxes.get(groups[0]);
      let cur = input.layout === "column" ? first.y : first.x;
      for (const g of groups) {
        const b = boxes.get(g);
        const [dx, dy] = input.layout === "column" ? [first.x - b.x, cur - b.y] : [cur - b.x, first.y - b.y];
        if (dx || dy) moves[g] = [Math.round(dx), Math.round(dy)];
        cur += (input.layout === "column" ? b.h : b.w) + gap;
      }
    } else {
      const meets = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      const fixed = [...board.items.values()].filter((it) => !set.has(it.group)).map((it) => it.bbox);
      const placed = [];
      for (const g of groups) {
        const b = { ...boxes.get(g) };
        const y0 = b.y;
        for (let k = 0; k < 500; k++) {
          const hit = [...fixed, ...placed].find((o) => meets({ x: b.x - gap / 2, y: b.y - gap / 2, w: b.w + gap, h: b.h + gap }, o));
          if (!hit) break;
          b.y = hit.y + hit.h + gap;
        }
        placed.push(b);
        if (b.y !== y0) moves[g] = [0, Math.round(b.y - y0)];
      }
    }
    for (const [g, [dx, dy]] of Object.entries(moves)) {
      const ids = [...board.items.values()].filter((it) => it.group === g).map((it) => it.id);
      ids.forEach(remember);
      board.moveItems(ids, dx, dy);
    }
    return { moved: moves };
  }

  // ---------------- step-by-step reveal ----------------
  // A bar at the bottom while an answer has steps (items drawn with step):
  // ◀ hides the last shown step again, Next ▶ shows the next one, 🎥 lets the camera
  // follow the step, and once all are shown ✓ ends it (the steps become plain items).
  const revealBar = document.createElement("div");
  revealBar.id = "reveal-bar";
  revealBar.className = "hidden";
  const rbtn = (cls, title, onclick) => { const b = document.createElement("button"); b.className = cls; b.title = title; b.onclick = onclick; revealBar.appendChild(b); return b; };
  const backBtn = rbtn("rv-back", "One step back (Shift+N)", () => reveal("back"));
  const nextBtn = rbtn("rv-next", "Next step (N)", () => reveal("next"));
  const doneBtn = rbtn("rv-done", "Done: hide Next/Back", () => reveal("done"));
  const camBtn = rbtn("rv-cam", "Camera follows", () => {
    follow = !follow;
    try { localStorage.setItem("reveal-follow", follow ? "1" : "0"); } catch {}
    syncReveal();
  });
  let follow = localStorage.getItem("reveal-follow") !== "0";
  revealBar.addEventListener("pointerdown", (e) => e.stopPropagation());
  $("board-wrap").appendChild(revealBar);

  const stepKey = (it) => [+(/^g(\d+)$/.exec(it.group ?? "")?.[1] ?? 0), it.step];
  const byKey = (a, b) => a[0] - b[0] || a[1] - b[1];
  const sameKey = (k) => (it) => { const j = stepKey(it); return j[0] === k[0] && j[1] === k[1]; };
  const stepped = () => [...board.items.values()].filter((it) => it.step);
  function syncReveal() {
    const all = stepped();
    const hidden = all.filter((it) => it.pending);
    const shown = all.filter((it) => !it.pending);
    revealBar.classList.toggle("hidden", !all.length);
    const left = new Set(hidden.map((it) => stepKey(it).join(":"))).size;
    nextBtn.textContent = `Next ▶ (${left})`;
    nextBtn.classList.toggle("hidden", !left);
    doneBtn.textContent = "✓ Done";
    doneBtn.classList.toggle("hidden", !!left);
    backBtn.textContent = "◀";
    backBtn.disabled = !shown.length;
    camBtn.textContent = "🎥";
    camBtn.classList.toggle("on", follow);
    camBtn.title = follow ? "Camera follows (on)" : "Camera follows (off)";
  }
  // The camera goes to a step: centred at the current zoom, zoomed out only if it doesn't fit.
  function showStep(ids) {
    if (!follow || !ids.length) return;
    const boxes = ids.map((id) => board.items.get(id)?.bbox).filter(Boolean);
    if (!boxes.length) return;
    const b = boxes.reduce((u, x) => union(u, x));
    const v = board.viewRect(), m = 60 / board.cam.z;
    if (b.w + 2 * m <= v.w && b.h + 2 * m <= v.h) {
      const z = board.cam.z, { w, h } = board.viewSize;
      return board.animateCamera({ z, x: b.x + b.w / 2 - w / 2 / z, y: b.y + b.h / 2 - h / 2 / z }, 450);
    }
    return board.showRect(b, 60, 500);
  }
  function reveal(which) {
    const all = stepped();
    const pending = all.filter((it) => it.pending);
    const shown = all.filter((it) => !it.pending);
    let ids = [];
    if (which === "reset") {
      for (const it of shown) board.updateItem(it.id, { pending: true }, { record: false, by: "claude" });
      syncReveal();
      return [];
    }
    if (which === "done") {
      // only once everything is shown: the steps become ordinary items
      if (pending.length) return [];
      for (const it of shown) board.updateItem(it.id, { step: undefined }, { record: false, by: "claude" });
      syncReveal();
      return shown.map((it) => it.id);
    }
    if (which === "back") {
      if (!shown.length) return [];
      const last = shown.map(stepKey).sort(byKey).at(-1);
      ids = shown.filter(sameKey(last)).map((it) => it.id);
      for (const id of ids) { board.release(id); board.updateItem(id, { pending: true }, { record: false, by: "claude" }); }
      // the camera goes back to the step that is now the last one shown
      const rest = shown.filter((it) => !ids.includes(it.id));
      if (rest.length) {
        const prev = rest.map(stepKey).sort(byKey).at(-1);
        queueVisual(() => showStep(rest.filter(sameKey(prev)).map((it) => it.id)));
      }
      syncReveal();
      return ids;
    }
    if (which === "all") ids = pending.map((it) => it.id);
    else if (pending.length) ids = pending.filter(sameKey(pending.map(stepKey).sort(byKey)[0])).map((it) => it.id);
    // stay invisible until the camera is there and their animation starts
    for (const id of ids) { board.hold(id); board.updateItem(id, { pending: undefined }, { record: false, by: "claude" }); }
    if (ids.length) queueVisual(async () => {
      const live = ids.filter((id) => board.items.has(id));
      if (follow) await showStep(live);
      else for (const id of live) await board.ensureVisible(board.items.get(id).bbox);
      for (const id of live) { if (!board.items.get(id)?.pending && board.release(id)) await board.animateItem(id); }
    }, () => ids.forEach((id) => board.release(id)));
    syncReveal();
    return ids;
  }
  window.addEventListener("keydown", (e) => {
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || revealBar.classList.contains("hidden")) return;
    const k = e.key.toLowerCase();
    // N: next step, Shift+N: back (B is already the table tool)
    if (k !== "n") return;
    if (e.shiftKey) { if (!backBtn.disabled) { e.preventDefault(); reveal("back"); } }
    else if (!nextBtn.classList.contains("hidden")) { e.preventDefault(); reveal("next"); }
  });
  board.onLoaded = syncReveal;
  syncReveal(); // the first board was loaded before this existed

  // ---------------- copy items or whole answers ----------------
  function copyItems(input, action) {
    const want = new Set(input.ids ?? []);
    const groups = new Set(input.groups ?? []);
    const source = input.from_items ?? [...board.items.values()];
    const picked = source.filter((it) => want.has(it.id) || (it.group && groups.has(it.group)));
    if (!picked.length) return { error: "Nothing to copy: no items with those ids or groups" };
    const map = new Map();
    const copies = picked.map((it) => {
      const c = structuredClone(it);
      delete c.bbox; delete c.pending; delete c.tx; delete c.transcript;
      c.id = board.nextId("claude");
      map.set(it.id, c.id);
      c.by = "claude";
      if (currentGroup) { c.group = currentGroup; groupLog.at(-1)?.added.add(c.id); } else delete c.group;
      return c;
    });
    for (const c of copies) if (c.link) c.link = map.get(c.link) ?? (board.items.get(c.link)?.type === "graph" ? c.link : undefined);
    // graphs first, so linked diagrams find their sliders
    copies.sort((a, b) => (a.type === "graph" ? -1 : 0) - (b.type === "graph" ? -1 : 0));
    for (const c of copies) board.addItem(c);
    board.refreshLinked();
    const ids = copies.map((c) => c.id);
    const b = boxOf(ids);
    const { x, y } = place(input, () => ({ w: b.w, h: b.h }));
    board.moveItems(ids, x - b.x, y - b.y);
    board.lastClaudeId = ids.at(-1);
    const nb = boxOf(ids);
    queueVisual(() => board.ensureVisible(nb));
    const mine = new Set(ids), inner = { x: nb.x + 4, y: nb.y + 4, w: nb.w - 8, h: nb.h - 8 };
    const hits = [...board.items.values()].filter((o) => !mine.has(o.id) && meetsBox(inner, o.bbox)).map((o) => o.id);
    return { ids, bbox: bboxOut(nb), ...(hits.length ? { overlaps: hits.slice(0, 8) } : {}) };
  }

  async function runAction(action) {
    const { tool, input } = action;
    switch (tool) {
      case "begin_group":
        return { group: beginGroup() };
      case "undo_answer": {
        const undone = undoClaudeAnswer({ stop: false });
        return undone ? { undone } : { error: "Nothing of yours to undo." };
      }
      case "write": {
        const t = { type: "text", text: input.text, size: input.size ?? 28, color: color(input.color), maxWidth: input.max_width ?? 900 };
        Object.assign(t, place(input, () => board.measureText(t)));
        return draw(t, action);
      }
      case "table": {
        const t = { type: "table", text: rowsToTable(input.rows), size: input.size ?? 24, color: color(input.color), header: input.header !== false };
        Object.assign(t, place(input, () => board.measureText(t)));
        return draw(t, action);
      }
      case "draw_shape":
        return draw({
          type: "shape", kind: input.kind, x1: input.x1, y1: input.y1, x2: input.x2, y2: input.y2,
          color: color(input.color), width: input.stroke_width ?? 3, fill: input.fill ? color(input.fill) : null, dashed: !!input.dashed,
          label: input.label, label_size: input.label_size,
        }, action);
      case "graph": {
        const width = input.width ?? 640, height = input.height ?? 440;
        const g = {
          type: "graph", width, height, ...place(input, () => ({ w: width, h: height })),
          exprs: input.expressions.map(toExpr),
          view: { x_min: input.x_min ?? -10, x_max: input.x_max ?? 10, y_min: input.y_min ?? -7, y_max: input.y_max ?? 7 },
          equal_axes: !!input.equal_axes,
        };
        for (const k of ["x_label", "y_label", "z_label", "x_pi", "x_step", "y_step", "title", "legend", "sliders_below", "grid", "axes", "azimuth", "elevation", "box"]) if (input[k] !== undefined) g[k] = input[k];
        if (input.dim === 3) {
          g.dim = 3;
          const d = (k, def) => input[k] ?? def;
          g.view = { x_min: d("x_min", -5), x_max: d("x_max", 5), y_min: d("y_min", -5), y_max: d("y_max", 5), z_min: d("z_min", -5), z_max: d("z_max", 5) };
          if (input.z_min === undefined && input.z_max === undefined) GraphEngine.fitView(g);
        } else if (input.y_min === undefined && input.y_max === undefined && !input.equal_axes) {
          GraphEngine.fitView(g);
          if (input.x_min !== undefined) g.view.x_min = input.x_min;
          if (input.x_max !== undefined) g.view.x_max = input.x_max;
        }
        const r = await draw(g, action);
        return { ...r, expressions: graphResult(g) };
      }
      case "graph_update": {
        const it = board.items.get(input.id);
        if (it?.type !== "graph") return { error: `${input.id} is not a coordinate system` };
        remember(it.id);
        let exprs = it.exprs.map((e) => ({ ...e }));
        for (const s of input.set ?? []) {
          if (!exprs[s.index]) continue;
          const { index, ...patch } = s;
          if (patch.color) patch.color = color(patch.color);
          exprs[index] = { ...exprs[index], ...patch };
        }
        if (input.remove?.length) exprs = exprs.filter((_, i) => !input.remove.includes(i));
        for (const e of input.add ?? []) exprs.push(toExpr(e));
        const patch = { exprs };
        const view = { ...it.view };
        for (const k of ["x_min", "x_max", "y_min", "y_max", "z_min", "z_max"]) if (input[k] !== undefined) view[k] = input[k];
        patch.view = view;
        for (const k of ["equal_axes", "x_label", "y_label", "z_label", "title", "x_pi", "legend", "sliders_below", "grid", "axes", "azimuth", "elevation", "box"]) if (input[k] !== undefined) patch[k] = input[k];
        board.updateItem(it.id, patch, { by: "claude" });
        if (input.fit) {
          const copy = structuredClone(it);
          GraphEngine.fitView(copy);
          board.updateItem(it.id, { view: copy.view, equal_axes: copy.equal_axes }, { by: "claude" });
        }
        if (input.open_panel) { board.select([it.id]); panel.open(it.id); }
        refreshPanel(it.id);
        const an = input.animate;
        if (an?.variable === "azimuth" || an?.variable === "elevation") {
          // turn a 3D plot
          const key = an.variable, from = an.from ?? it[key] ?? (key === "azimuth" ? 30 : 22), to = an.to ?? from + 360, dur = an.duration_ms ?? 5000;
          const myEpoch = epoch;
          queueVisual(() => new Promise((resolve) => {
            const t0 = performance.now();
            const step = (now) => {
              if (myEpoch !== epoch) return resolve();
              const t = Math.min(1, (now - t0) / dur);
              board.updateItem(it.id, { [key]: from + (to - from) * t }, { by: "claude" });
              if (t < 1) BoardUtil.frame(step); else resolve();
            };
            BoardUtil.frame(step);
          }));
        } else if (an?.variable) {
          const re = new RegExp(`^\\s*${an.variable}\\s*=`);
          let idx = it.exprs.findIndex((e) => re.test(e.text));
          if (idx < 0) {
            board.updateItem(it.id, { exprs: [...it.exprs, { text: `${an.variable} = ${an.from}` }] }, { by: "claude" });
            idx = it.exprs.length - 1;
          }
          const from = an.from ?? parseFloat(it.exprs[idx].text.split("=")[1]), to = an.to, dur = an.duration_ms ?? 3000;
          const myEpoch = epoch;
          let t0;
          queueVisual(() => new Promise((resolve) => {
            t0 = performance.now();
            const step = (now) => {
              if (myEpoch !== epoch) return resolve();
              const t = Math.min(1, (now - t0) / dur);
              const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
              const v = +(from + (to - from) * e).toPrecision(6);
              board.updateItem(it.id, { exprs: it.exprs.map((x, i) => (i === idx ? { ...x, text: `${an.variable} = ${v}` } : x)) }, { by: "claude" });
              if (t < 1) BoardUtil.frame(step); else resolve();
            };
            BoardUtil.frame(step);
          }).then(() => refreshPanel(it.id)));
        }
        return { id: it.id, bbox: bboxOut(it.bbox), view: it.view, expressions: graphResult(it) };
      }
      case "edit_item": {
        const it = board.items.get(input.id);
        if (!it) return { error: `No item with id ${input.id}` };
        remember(it.id);
        const patch = {};
        if (input.text !== undefined) patch.text = input.text;
        if (input.rows) patch.text = rowsToTable(input.rows);
        if (input.color) patch.color = color(input.color);
        if (input.size) patch.size = input.size;
        if (input.max_width) patch.maxWidth = input.max_width;
        if (input.width) patch.width = input.width;
        if (input.height) patch.height = input.height;
        if (input.scale) patch.scale = input.scale;
        if (input.params && it.type === "diagram") patch.params = { ...it.params, ...input.params };
        if (input.sliders !== undefined && it.type === "diagram") {
          const rows = sliderRows(input.sliders);
          if (rows.error) return rows;
          patch.exprs = rows.length ? rows : undefined;
        }
        if (input.link !== undefined && it.type === "diagram") {
          if (input.link && board.items.get(input.link)?.type !== "graph") return { error: `link: ${input.link} is not a coordinate system` };
          patch.link = input.link || undefined;
        }
        if (input.x !== undefined || input.y !== undefined) {
          const b = it.bbox;
          board.moveItems([it.id], (input.x ?? b.x) - b.x, (input.y ?? b.y) - b.y);
        }
        if (Object.keys(patch).length) board.updateItem(it.id, patch, { by: "claude" });
        refreshPanel(it.id);
        return selfCheck(it, { id: it.id, bbox: bboxOut(it.bbox) });
      }
      case "diagram": {
        let rows = null;
        if (input.sliders) { rows = sliderRows(input.sliders); if (rows.error) return rows; }
        if (!Diagrams.KINDS.includes(input.kind)) return { error: `Unknown diagram kind "${input.kind}" (${Diagrams.KINDS.join(", ")})` };
        const { kind, scale, color: ink, link, sliders, x, y, below, right_of, above, left_of, gap, reserve, at_group, step, ...params } = input;
        if (link && board.items.get(link)?.type !== "graph") return { error: `link: ${link} is not a coordinate system` };
        const d = { type: "diagram", kind, scale: scale ?? 1, color: color(ink), params };
        if (link) d.link = link;
        else if (rows?.length) d.exprs = rows;
        Object.assign(d, place(input, () => board.sizeOf(d)));
        const r = await draw(d, action);
        const failed = Diagrams.info.get(d)?.error;
        if (failed) { board.removeItems([r.id], { record: false, by: "claude" }); return { error: `diagram ${kind}: ${failed}` }; }
        const values = { ...Diagrams.info.get(d)?.values };
        if (values.unresolved) { r.warning = `Could not compute ${values.unresolved.join(", ")} (unknown variables? give them as sliders, or link a coordinate system that has them)`; delete values.unresolved; }
        if (Object.keys(values).length) r.values = values;
        return r;
      }
      case "draw_path":
        return draw({
          type: "path", points: input.points.map((p) => [p[0], p[1]]), color: color(input.color),
          width: input.stroke_width ?? 3, closed: !!input.closed, smooth: input.smooth !== false,
        }, action);
      case "show": {
        let rect = null;
        if (input.ids?.length) {
          for (const id of input.ids) {
            const it = board.items.get(id);
            if (it) rect = rect ? union(rect, it.bbox) : { ...it.bbox };
          }
          if (!rect) return { error: "None of those ids exist on the board." };
        } else {
          rect = { x: input.x, y: input.y, w: input.width, h: input.height };
        }
        if (input.if_needed) {
          // Only if it doesn't fit in the view yet, and without zooming in.
          queueVisual(() => {
            if (performance.now() - board.lastUserInteraction < 2500) return;
            const v = board.viewRect();
            if (rect.x >= v.x && rect.y >= v.y && rect.x + rect.w <= v.x + v.w && rect.y + rect.h <= v.y + v.h) return;
            return board.animateCamera(board.cameraFor(rect, input.padding ?? 60, board.cam.z), 700);
          });
        } else queueVisual(() => board.showRect(rect, input.padding ?? 80));
        return { ok: true };
      }
      case "point": {
        const r = input.width && input.height
          ? { x: input.x, y: input.y, w: input.width, h: input.height }
          : { x: input.x - 20, y: input.y - 20, w: 40, h: 40 };
        queueVisual(async () => {
          await board.ensureVisible(r);
          board.laser(input);
          await sleep(action.fast ? 80 : 200);
        });
        return { ok: true };
      }
      case "look": {
        await visualChain;
        await board.showRect({ x: input.x, y: input.y, w: input.width, h: input.height }, 20, 600);
        await sleep(150);
        const image = await captureView();
        return { image, info: { view: bboxOut(board.viewRect()) } };
      }
      case "thumbnail":
        await saveThumbnail();
        return { ok: true };
      case "snapshot":
        await visualChain;
        return { image: await captureView({ ui: !!input.ui }), info: { view: bboxOut(board.viewRect()) } };
      case "erase": {
        for (const g of input.groups ?? []) { try { erasedBoxes.set(g, boxOf(g)); } catch {} }
        const ids = withGroups(input);
        ids.forEach(remember);
        const erased = board.removeItems(ids, { by: "claude" });
        board.select([...board.selection].filter((id) => board.items.has(id)));
        return { erased };
      }
      case "annotate":
        return annotate(input, action);
      case "handwriting":
        return handwriting(input);
      case "tidy":
        return tidy(input);
      case "reveal":
        return { revealed: reveal(input.which ?? "next") };
      case "copy_items":
        return copyItems(input, action);
      case "move_items": {
        const ids = withGroups(input);
        ids.forEach(remember);
        return { moved: board.moveItems(ids, input.dx, input.dy) };
      }
    }
    return { error: `Unknown tool ${tool}` };
  }

})();
