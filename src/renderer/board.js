// Infinite whiteboard: pan/zoom camera, user drawing tools, and animated
// drawing primitives that Claude uses.
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";
  const XHTMLNS = "http://www.w3.org/1999/xhtml";

  const PALETTE = {
    white: "#f2f2f2", yellow: "#f5d547", orange: "#f39c4a", red: "#ef5b5b", pink: "#f28fc4",
    purple: "#b08cf0", blue: "#5aa9f5", cyan: "#5ad6e0", green: "#6ccf7f", gray: "#9aa0a6", black: "#1d1f23",
  };
  const USER_COLORS = ["#f2f2f2", "#f5d547", "#ef5b5b", "#5aa9f5", "#6ccf7f", "#f39c4a", "#b08cf0"];
  const color = (c, fallback = PALETTE.white) => {
    if (!c) return fallback;
    const k = String(c).toLowerCase().trim();
    if (PALETTE[k]) return PALETTE[k];
    return /^#[0-9a-f]{3,8}$/i.test(k) || /^(rgb|hsl)a?\(/.test(k) ? k : fallback;
  };

  const el = (tag, attrs = {}, ns = SVGNS) => {
    const e = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
    return e;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // requestAnimationFrame stops while the window is minimized or hidden; fall
  // back to a timer so animations (and whoever awaits them) always finish.
  const frame = (cb) => {
    let done = false;
    const run = (t) => { if (!done) { done = true; cb(t ?? performance.now()); } };
    requestAnimationFrame(run);
    setTimeout(() => run(performance.now()), 50);
  };
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const r1 = (n) => Math.round(n);

  function smoothPath(pts, closed = false) {
    if (!pts.length) return "";
    if (pts.length === 1) return `M${pts[0][0]} ${pts[0][1]} l0.01 0`;
    if (pts.length === 2) return `M${pts[0][0]} ${pts[0][1]} L${pts[1][0]} ${pts[1][1]}`;
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ` Q${pts[i][0]} ${pts[i][1]} ${mx} ${my}`;
    }
    const l = pts[pts.length - 1];
    d += ` L${l[0]} ${l[1]}`;
    return closed ? d + " Z" : d;
  }
  const polyPath = (pts, closed) =>
    pts.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ") + (closed ? " Z" : "");

  // Ramer–Douglas–Peucker simplification for user strokes.
  function simplify(pts, eps) {
    if (pts.length < 3) return pts;
    const [a, b] = [pts[0], pts[pts.length - 1]];
    let idx = 0, max = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = segDist(pts[i], a, b);
      if (d > max) { max = d; idx = i; }
    }
    if (max <= eps) return [a, b];
    return [...simplify(pts.slice(0, idx + 1), eps).slice(0, -1), ...simplify(pts.slice(idx), eps)];
  }
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = dx * dx + dy * dy;
    let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
  }
  const finite = (...v) => v.every(Number.isFinite);
  const validCam = (c) => !!c && finite(c.x, c.y, c.z) && c.z > 0;
  const validRect = (r) => !!r && finite(r.x, r.y, r.w, r.h) && r.w >= 0 && r.h >= 0;
  function bboxOfPoints(pts, pad = 0) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  }
  const intersects = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const union = (a, b) => {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  };

  function niceStep(range, target = 8) {
    const raw = range / target;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  }
  const fmt = (v) => (Math.abs(v) < 1e-9 ? "0" : Math.abs(v) >= 1e4 || Math.abs(v) < 1e-3 ? v.toExponential(1) : +v.toPrecision(4) + "");

  class Board {
    constructor(svg, { onChange, onUserChange, onSelectionChange, onToolChange, onViewChange, onOpenPanel }) {
      this.svg = svg;
      this.world = svg.querySelector("#world");
      // Items waiting for their drawing animation stay invisible, also when they are
      // re-rendered in the meantime (font loads, moves, links); release() shows them.
      this.held = new Set();
      this.gridPattern = svg.querySelector("#grid");
      this.measure = document.getElementById("measure");
      this.editorLayer = document.getElementById("text-editor-layer");
      this.cam = { x: -100, y: -100, z: 1 };
      this.items = new Map();
      this.els = new Map();
      this.seq = { u: 0, c: 0 };
      this.tool = "pen";
      this.penColor = USER_COLORS[0];
      this.penWidth = 3;
      this.undoStack = [];
      this.onChange = onChange;
      this.onUserChange = onUserChange;
      this.lastUserInteraction = 0;
      this.userChangedSinceTurn = new Set();
      this.camAnim = null;
      this.onSelectionChange = onSelectionChange;
      this.onOpenPanel = onOpenPanel;
      this.onToolChange = onToolChange;
      this.onViewChange = onViewChange;
      this.selection = new Set();
      this.selLayer = document.getElementById("selection-layer");
      this.measureCache = new Map();
      this.graphInfo = new Map();
      this.shapeKind = "arrow";
      this.#bindInput();
      this.applyCamera();
      // Math fonts load lazily; re-measure text once they arrive so nothing gets clipped.
      let fontTimer = 0;
      document.fonts.addEventListener("loadingdone", () => { clearTimeout(fontTimer); fontTimer = setTimeout(() => this.remeasureText(), 60); });
      new ResizeObserver(() => this.applyCamera()).observe(svg);
    }

    // ---------------- camera ----------------
    get viewSize() {
      const r = this.svg.getBoundingClientRect();
      return { w: r.width, h: r.height, left: r.left, top: r.top };
    }
    viewRect() {
      const { w, h } = this.viewSize;
      return { x: this.cam.x, y: this.cam.y, w: w / this.cam.z, h: h / this.cam.z };
    }
    screenToWorld(cx, cy) {
      const { left, top } = this.viewSize;
      return [(cx - left) / this.cam.z + this.cam.x, (cy - top) / this.cam.z + this.cam.y];
    }
    applyCamera() {
      // A bad box (NaN, infinite) must never reach the camera: it would stick and be saved.
      if (!validCam(this.cam)) this.cam = this._goodCam ? { ...this._goodCam } : { x: -100, y: -100, z: 1 };
      this._goodCam = { ...this.cam };
      const { x, y, z } = this.cam;
      this.world.setAttribute("transform", `scale(${z}) translate(${-x} ${-y})`);
      let step = 40;
      while (step * z < 14) step *= 5;
      while (step * z > 120) step /= 5;
      const s = step * z;
      this.gridPattern.setAttribute("width", s);
      this.gridPattern.setAttribute("height", s);
      this.gridPattern.setAttribute("patternTransform", `translate(${-(x * z) % s} ${-(y * z) % s})`);
      const zi = document.getElementById("zoom-indicator");
      if (zi) zi.textContent = `${Math.round(z * 100)}%`;
      this.editing?.reposition();
      this.updateSelectionOverlay();
      this.onViewChange?.();
    }
    zoomAt(cx, cy, factor) {
      const [wx, wy] = this.screenToWorld(cx, cy);
      const z = Math.min(8, Math.max(0.02, this.cam.z * factor));
      const { left, top } = this.viewSize;
      this.cam = { z, x: wx - (cx - left) / z, y: wy - (cy - top) / z };
      this.applyCamera();
      this.#cameraChanged();
    }
    #cameraChanged() {
      clearTimeout(this._camSave);
      this._camSave = setTimeout(() => this.onChange?.(), 500);
    }
    animateCamera(target, ms = 800) {
      if (!validCam(target)) return Promise.resolve();
      if (this.camAnim) this.camAnim.cancel = true;
      const from = { ...this.cam };
      const anim = { cancel: false };
      this.camAnim = anim;
      // Zoom in log space so big zoom changes feel smooth.
      const lz0 = Math.log(from.z), lz1 = Math.log(target.z);
      const { w, h } = this.viewSize;
      const c0 = [from.x + w / 2 / from.z, from.y + h / 2 / from.z];
      const c1 = [target.x + w / 2 / target.z, target.y + h / 2 / target.z];
      return new Promise((resolve) => {
        const t0 = performance.now();
        const step = (now) => {
          if (anim.cancel) return resolve();
          const t = Math.min(1, (now - t0) / ms);
          const e = ease(t);
          const z = Math.exp(lz0 + (lz1 - lz0) * e);
          const cx = c0[0] + (c1[0] - c0[0]) * e, cy = c0[1] + (c1[1] - c0[1]) * e;
          this.cam = { z, x: cx - w / 2 / z, y: cy - h / 2 / z };
          this.applyCamera();
          if (t < 1) frame(step);
          else { this.camAnim = null; this.#cameraChanged(); resolve(); }
        };
        frame(step);
      });
    }
    cameraFor(rect, padding = 80, maxZoom = 2.5) {
      const { w, h } = this.viewSize;
      const rw = rect.w + 2 * padding, rh = rect.h + 2 * padding;
      const z = Math.min(maxZoom, Math.max(0.02, Math.min(w / rw, h / rh)));
      return { z, x: rect.x + rect.w / 2 - w / 2 / z, y: rect.y + rect.h / 2 - h / 2 / z };
    }
    showRect(rect, padding = 80, ms) {
      if (!validRect(rect)) return Promise.resolve();
      const target = this.cameraFor(rect, padding);
      const dist = Math.hypot(target.x - this.cam.x, target.y - this.cam.y) * this.cam.z;
      return this.animateCamera(target, ms ?? Math.min(900, 350 + dist / 5));
    }
    // Keep Claude's new drawing in view, unless the student is busy elsewhere.
    async ensureVisible(b) {
      if (!validRect(b)) return;
      if (performance.now() - this.lastUserInteraction < 2500) return;
      const v = this.viewRect();
      const m = 40 / this.cam.z;
      const inside = b.x >= v.x + m && b.y >= v.y + m && b.x + b.w <= v.x + v.w - m && b.y + b.h <= v.y + v.h - m;
      if (inside) return;
      if (b.w + 2 * m < v.w && b.h + 2 * m < v.h) {
        // Pan only, keep zoom.
        const nx = Math.min(Math.max(v.x, b.x + b.w + m - v.w), b.x - m);
        const ny = Math.min(Math.max(v.y, b.y + b.h + m - v.h), b.y - m);
        await this.animateCamera({ z: this.cam.z, x: nx, y: ny }, 400);
      } else {
        await this.showRect(union(b, v), 40, 450);
      }
    }
    fitAll() {
      const b = this.contentBounds();
      if (b) this.showRect(b, 80);
    }
    contentBounds(filter) {
      let b = null;
      for (const it of this.items.values()) if (!filter || filter(it)) b = b ? union(b, it.bbox) : { ...it.bbox };
      return b;
    }

    // ---------------- items ----------------
    nextId(by) { return by === "claude" ? `c${++this.seq.c}` : `u${++this.seq.u}`; }

    addItem(item, { animate = false, record = true } = {}) {
      const node = this.#render(item);
      node.dataset.id = item.id;
      if (item.pending) node.classList.add("pending");
      if (this.held.has(item.id)) node.style.visibility = "hidden";
      this.world.appendChild(node);
      this.items.set(item.id, item);
      this.els.set(item.id, node);
      if (item.by === "user" && record) {
        this.undoStack.push({ type: "add", items: [item] });
        this.userChangedSinceTurn.add(item.id);
        this.onUserChange?.();
      }
      this.onChange?.();
      return animate ? this.#animateIn(node, item) : Promise.resolve();
    }
    removeItems(ids, { record = true, by = "user" } = {}) {
      const removed = [];
      for (const id of ids) {
        const it = this.items.get(id);
        if (!it) continue;
        removed.push(it);
        this.els.get(id)?.remove();
        this.items.delete(id);
        this.els.delete(id);
      }
      if (removed.length && by === "user" && record) {
        this.undoStack.push({ type: "remove", items: removed });
        removed.forEach((it) => this.userChangedSinceTurn.add(it.id));
        this.onUserChange?.();
      }
      if (removed.length) this.onChange?.();
      return removed.map((r) => r.id);
    }
    moveItems(ids, dx, dy) {
      const moved = [];
      for (const id of ids) {
        const it = this.items.get(id);
        if (!it) continue;
        const shift = (pts) => pts.map((p) => [p[0] + dx, p[1] + dy, ...p.slice(2)]);
        if (it.points) it.points = shift(it.points);
        if ("x" in it) { it.x += dx; it.y += dy; }
        if ("x1" in it) { it.x1 += dx; it.y1 += dy; it.x2 += dx; it.y2 += dy; }
        this.#rerender(it);
        moved.push(id);
      }
      this.onChange?.();
      this.updateSelectionOverlay();
      return moved;
    }
    // Change fields of an item and draw it again. User edits can be undone.
    updateItem(id, patch, { record = true, by = "user" } = {}) {
      const it = this.items.get(id);
      if (!it) return null;
      if (record && by === "user") this.recordUpdate([id]);
      Object.assign(it, patch);
      if ("text" in patch || "size" in patch || "maxWidth" in patch) { delete it.w; delete it.h; }
      this.#rerender(it);
      if (by === "user") { this.userChangedSinceTurn.add(id); this.onUserChange?.(); }
      this.onChange?.();
      this.updateSelectionOverlay();
      return it;
    }
    // Remember the current state of items (and which ones don't exist yet), so a
    // change to several of them can be undone in one step.
    pushSnapshot(ids) {
      const items = ids.map((id) => this.items.get(id)).filter(Boolean).map((it) => structuredClone(it));
      this.undoStack.push({ type: "snapshot", items, absent: ids.filter((id) => !this.items.has(id)) });
    }
    // Redraw the diagrams linked to a coordinate system, once all items are there.
    refreshLinked() {
      for (const d of this.items.values()) if (d.type === "diagram" && d.link && this.items.has(d.link)) this.#rerender(d);
    }
    // Put saved copies of items back (replacing the current version, or adding it again).
    restoreItems(saved) {
      for (const s of saved) {
        const it = structuredClone(s);
        if (this.items.has(it.id)) {
          this.items.set(it.id, it);
          this.#rerender(it);
        } else this.addItem(it, { record: false });
      }
      this.refreshLinked();
      this.onChange?.();
      this.updateSelectionOverlay();
    }
    // Remember the current state of items, so the next change to them can be undone.
    recordUpdate(ids) {
      const items = ids.map((id) => this.items.get(id)).filter(Boolean).map((it) => structuredClone(it));
      if (items.length) this.undoStack.push({ type: "update", items });
    }
    #rerender(it) {
      const old = this.els.get(it.id);
      const node = this.#render(it);
      node.dataset.id = it.id;
      if (it.pending) node.classList.add("pending");
      if (this.held.has(it.id)) node.style.visibility = "hidden";
      if (old) old.replaceWith(node);
      else this.world.appendChild(node);
      this.els.set(it.id, node);
      // diagrams linked to this coordinate system follow its sliders
      if (it.type === "graph") for (const d of this.items.values()) if (d.type === "diagram" && d.link === it.id) this.#rerender(d);
    }
    remeasureText() {
      this.measureCache.clear();
      for (const it of this.items.values()) {
        if (!["text", "plot", "graph", "table", "diagram"].includes(it.type) && !(it.type === "shape" && it.label)) continue;
        if (it.type === "text" || it.type === "table") {
          const { w, h } = this.#measure(it);
          if (w === it.w && h === it.h) continue;
          Object.assign(it, { w, h });
        }
        this.#rerender(it);
      }
      this.updateSelectionOverlay();
    }
    undo() {
      const op = this.undoStack.pop();
      if (!op) return;
      if (op.type === "add") this.removeItems(op.items.map((i) => i.id), { record: false });
      else if (op.type === "snapshot") {
        this.removeItems(op.absent, { record: false });
        this.restoreItems(op.items);
        this.onSelectionChange?.([...this.selection]);
      } else if (op.type === "update") {
        for (const saved of op.items) {
          this.items.set(saved.id, saved);
          this.#rerender(saved);
        }
        this.onChange?.();
        this.updateSelectionOverlay();
        this.onSelectionChange?.([...this.selection]);
      } else op.items.forEach((it) => this.addItem(it, { record: false }));
      op.items.forEach((it) => this.userChangedSinceTurn.add(it.id));
      this.onUserChange?.();
    }
    clear() {
      this.select([]);
      this.world.replaceChildren();
      this.items.clear();
      this.els.clear();
      this.held.clear();
      this.userChangedSinceTurn.clear();
      this.undoStack = [];
      this.seq = { u: 0, c: 0, g: 0 };
      this.cam = { x: -100, y: -100, z: 1 };
      this.applyCamera();
      this.onChange?.();
    }
    serialize() {
      return { cam: this.cam, seq: this.seq, items: [...this.items.values()] };
    }
    load(data) {
      const onChange = this.onChange;
      this.onChange = null; // don't save half-loaded boards
      try {
        this.clear();
        if (!data) return;
        for (const it of data.items ?? []) this.addItem(it, { record: false });
        this.refreshLinked(); // diagrams may come before the graph whose sliders drive them
        // Continue numbering after the highest existing id, so new items never reuse an id.
        const seq = { u: 0, c: 0, g: 0, ...(data.seq ?? {}) };
        for (const it of this.items.values()) {
          const m = /^([uc])(\d+)$/.exec(it.id);
          if (m) seq[m[1]] = Math.max(seq[m[1]], +m[2]);
          const g = /^g(\d+)$/.exec(it.group ?? "");
          if (g) seq.g = Math.max(seq.g, +g[1]);
        }
        this.seq = seq;
        if (validCam(data.cam)) { this.cam = data.cam; this.applyCamera(); }
      } finally {
        this.onChange = onChange;
        this.onLoaded?.();
      }
    }

    // ---------------- rendering ----------------
    #html(it) {
      return it.type === "table" ? tableToHtml(it.text, it.header !== false) : richTextToHtml(it.text);
    }
    #measure(it) {
      const key = `${it.type}|${it.size}|${it.maxWidth}|${it.text}`;
      const hit = this.measureCache.get(key);
      if (hit) return { ...hit };
      const div = document.createElement("div");
      div.className = "rt";
      div.style.fontSize = `${it.size}px`;
      div.style.maxWidth = `${it.maxWidth ?? 2400}px`;
      div.innerHTML = this.#html(it);
      this.measure.replaceChildren(div);
      const r = div.getBoundingClientRect();
      const out = { w: Math.ceil(r.width) + 4, h: Math.ceil(r.height) + 4 };
      if (this.measureCache.size > 2000) this.measureCache.clear();
      this.measureCache.set(key, out);
      return { ...out };
    }
    measureText(it) { return this.#measure({ type: "text", ...it }); }
    // Size of an item that is not on the board yet (renders a copy off-board).
    sizeOf(it) {
      const copy = structuredClone({ x: 0, y: 0, ...it });
      this.#render(copy);
      return { w: copy.bbox.w, h: copy.bbox.h };
    }

    #textNode(it) {
      if (!it.w) Object.assign(it, this.#measure(it));
      const fo = el("foreignObject", { x: it.x, y: it.y, width: it.w, height: it.h });
      const div = document.createElementNS(XHTMLNS, "div");
      div.className = "rt";
      div.style.fontSize = `${it.size}px`;
      if (it.maxWidth) div.style.maxWidth = `${it.maxWidth}px`;
      div.style.color = it.color;
      div.innerHTML = this.#html(it);
      fo.appendChild(div);
      it.bbox = { x: it.x, y: it.y, w: it.w, h: it.h };
      return fo;
    }

    #render(it) {
      switch (it.type) {
        case "stroke": {
          const p = el("path", {
            d: smoothPath(it.points), fill: "none", stroke: it.color, "stroke-width": it.width,
            "stroke-linecap": "round", "stroke-linejoin": "round", opacity: it.opacity ?? 1,
          });
          it.bbox = bboxOfPoints(it.points, it.width / 2);
          return p;
        }
        case "text":
        case "table":
          return this.#textNode(it);
        case "graph": {
          let out;
          try {
            out = GraphEngine.render(it, {
              text: (t) => { const node = this.#textNode(t); return { node, w: t.w, h: t.h }; },
            });
          } catch (e) {
            console.error("graph render", e);
            it.bbox = { x: it.x, y: it.y, w: it.width, h: it.height };
            return el("rect", { x: it.x, y: it.y, width: it.width, height: it.height, fill: "none", stroke: "#ef5b5b" });
          }
          this.graphInfo.set(it.id, out.info);
          return out.node;
        }
        case "pin": {
          const g = el("g", { class: "pin" });
          const r = it.r ?? 16;
          g.appendChild(el("path", { d: `M${it.x} ${it.y} l${-r * 0.55} ${-r * 1.1} a${r} ${r} 0 1 1 ${r * 1.1} 0 z`, fill: it.color ?? "#f39c4a", stroke: "#1d1f23", "stroke-width": 2 }));
          const t = el("text", { x: it.x, y: it.y - r * 1.45, "text-anchor": "middle", "font-size": r * 1.1, "font-weight": 700, fill: "#1d1f23", "font-family": "Segoe UI, sans-serif" });
          t.textContent = it.n;
          g.appendChild(t);
          it.bbox = { x: it.x - r, y: it.y - r * 2.7, w: r * 2, h: r * 2.7 };
          return g;
        }
        case "shape": {
          const common = {
            stroke: it.color, "stroke-width": it.width, fill: "none",
            "stroke-dasharray": it.dashed ? `${it.width * 4} ${it.width * 3}` : null,
            "stroke-linecap": "round", "stroke-linejoin": "round",
          };
          const [x0, x1] = [Math.min(it.x1, it.x2), Math.max(it.x1, it.x2)];
          const [y0, y1] = [Math.min(it.y1, it.y2), Math.max(it.y1, it.y2)];
          let node;
          if (it.kind === "rect") node = el("rect", { ...common, x: x0, y: y0, width: x1 - x0, height: y1 - y0, rx: 6 });
          else if (it.kind === "ellipse")
            node = el("ellipse", { ...common, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, rx: (x1 - x0) / 2, ry: (y1 - y0) / 2 });
          else {
            node = el("path", { ...common, d: `M${it.x1} ${it.y1} L${it.x2} ${it.y2}` });
            if (it.kind === "arrow" || it.kind === "double_arrow") node.setAttribute("marker-end", "url(#arrowhead)");
            if (it.kind === "double_arrow") node.setAttribute("marker-start", "url(#arrowhead)");
          }
          if (it.fill && (it.kind === "rect" || it.kind === "ellipse")) {
            node.setAttribute("fill", it.fill);
            node.setAttribute("fill-opacity", "0.18");
          }
          it.bbox = { x: x0 - it.width * 3, y: y0 - it.width * 3, w: x1 - x0 + it.width * 6, h: y1 - y0 + it.width * 6 };
          if (!it.label) return node;
          // A label at the end point (or in the middle of a rectangle/ellipse).
          const g = el("g");
          g.appendChild(node);
          const size = it.label_size ?? 26;
          const t = { type: "text", text: it.label, size, color: it.color, maxWidth: 600 };
          Object.assign(t, this.#measure(t));
          const closed = it.kind === "rect" || it.kind === "ellipse";
          if (closed) { t.x = (x0 + x1) / 2 - t.w / 2; t.y = (y0 + y1) / 2 - t.h / 2; }
          else {
            const dx = it.x2 - it.x1, dy = it.y2 - it.y1, l = Math.hypot(dx, dy) || 1;
            const ox = (dx / l) * 10, oy = (dy / l) * 10;
            t.x = it.x2 + ox + (dx < 0 ? -t.w : 0) - (Math.abs(dx) < Math.abs(dy) ? t.w / 2 : 0) * (dx < 0 ? -1 : 1);
            t.y = it.y2 + oy + (dy < 0 ? -t.h : 0) - (Math.abs(dy) <= Math.abs(dx) ? t.h / 2 : 0) * (dy < 0 ? -1 : 1);
          }
          g.appendChild(this.#textNode(t));
          it.bbox = union(it.bbox, t.bbox);
          return g;
        }
        case "path": {
          const node = el("path", {
            d: it.smooth === false ? polyPath(it.points, it.closed) : smoothPath(it.points, it.closed),
            fill: "none", stroke: it.color, "stroke-width": it.width, "stroke-linecap": "round", "stroke-linejoin": "round",
          });
          it.bbox = bboxOfPoints(it.points, it.width);
          return node;
        }
        case "plot":
          return this.#plotNode(it);
        case "diagram": {
          // the outer group stays free for the move transform while dragging
          const outer = el("g");
          try {
            outer.appendChild(Diagrams.render(it, {
              text: (t) => ({ node: this.#textNode(t), w: t.w, h: t.h }),
              measure: (t) => this.#measure(t),
              color,
              // driven by a linked coordinate system, or by the diagram's own sliders
              vars: it.link ? GraphEngine.variables(this.items.get(it.link)) : it.exprs?.length ? GraphEngine.variables(it) : null,
            }));
          } catch (e) {
            console.error("diagram render", e);
            it.bbox = { x: it.x, y: it.y, w: 200, h: 120 };
            outer.appendChild(el("rect", { x: it.x, y: it.y, width: 200, height: 120, fill: "none", stroke: "#ef5b5b" }));
            it.error = String(e?.message ?? e);
          }
          return outer;
        }
      }
      return el("g");
    }

    #plotNode(it) {
      const g = el("g");
      const { x, y, width: W, height: H, x_min, x_max } = it;
      const fns = it.functions.map((f, i) => {
        let compiled = null;
        try { compiled = math.compile(f.expr); } catch { /* reported below */ }
        return { ...f, compiled, color: color(f.color, USER_COLORS[(i + 1) % USER_COLORS.length]) };
      });
      const N = 500;
      const samples = fns.map((f) => {
        const pts = [];
        for (let i = 0; i <= N; i++) {
          const xv = x_min + ((x_max - x_min) * i) / N;
          let yv = NaN;
          try { yv = f.compiled ? Number(f.compiled.evaluate({ x: xv, e: Math.E, pi: Math.PI })) : NaN; } catch {}
          pts.push([xv, yv]);
        }
        return pts;
      });
      let { y_min, y_max } = it;
      if (y_min === undefined || y_max === undefined) {
        const ys = samples.flat().map((p) => p[1]).filter(Number.isFinite).sort((a, b) => a - b);
        const lo = ys.length ? ys[Math.floor(ys.length * 0.02)] : -1;
        const hi = ys.length ? ys[Math.floor(ys.length * 0.98)] : 1;
        const pad = (hi - lo || 2) * 0.12;
        y_min ??= lo - pad;
        y_max ??= hi + pad;
      }
      if (y_max <= y_min) y_max = y_min + 1;
      const top = it.title ? 40 : 10;
      const px = (xv) => x + ((xv - x_min) / (x_max - x_min)) * W;
      const py = (yv) => y + top + (1 - (yv - y_min) / (y_max - y_min)) * (H - top);
      const axisC = "#9aa0a6";

      const xs = niceStep(x_max - x_min), ysStep = niceStep(y_max - y_min, 6);
      const grid = el("g", { stroke: "#353941", "stroke-width": 1 });
      for (let v = Math.ceil(x_min / xs) * xs; v <= x_max + 1e-9; v += xs) grid.appendChild(el("line", { x1: px(v), y1: py(y_min), x2: px(v), y2: py(y_max) }));
      for (let v = Math.ceil(y_min / ysStep) * ysStep; v <= y_max + 1e-9; v += ysStep) grid.appendChild(el("line", { x1: px(x_min), y1: py(v), x2: px(x_max), y2: py(v) }));
      g.appendChild(grid);

      const ax = y_min <= 0 && y_max >= 0 ? py(0) : py(y_min);
      const ay = x_min <= 0 && x_max >= 0 ? px(0) : px(x_min);
      const axes = el("g", { stroke: axisC, "stroke-width": 2, fill: "none" });
      axes.appendChild(el("path", { d: `M${px(x_min)} ${ax} L${px(x_max) + 12} ${ax}`, "marker-end": "url(#arrowhead)" }));
      axes.appendChild(el("path", { d: `M${ay} ${py(y_min)} L${ay} ${py(y_max) - 12}`, "marker-end": "url(#arrowhead)" }));
      g.appendChild(axes);

      const labels = el("g", { fill: axisC, "font-size": 14, "font-family": "Segoe UI, sans-serif" });
      for (let v = Math.ceil(x_min / xs) * xs; v <= x_max + 1e-9; v += xs) {
        if (Math.abs(v) < xs / 2 && ay === px(0)) continue;
        const t = el("text", { x: px(v), y: ax + 18, "text-anchor": "middle" });
        t.textContent = fmt(v);
        labels.appendChild(t);
      }
      for (let v = Math.ceil(y_min / ysStep) * ysStep; v <= y_max + 1e-9; v += ysStep) {
        if (Math.abs(v) < ysStep / 2 && ax === py(0)) continue;
        const t = el("text", { x: ay - 6, y: py(v) + 5, "text-anchor": "end" });
        t.textContent = fmt(v);
        labels.appendChild(t);
      }
      const xl = el("text", { x: px(x_max) + 14, y: ax + 18 }); xl.textContent = "x"; labels.appendChild(xl);
      const yl = el("text", { x: ay + 8, y: py(y_max) - 6 }); yl.textContent = "y"; labels.appendChild(yl);
      g.appendChild(labels);

      const curves = el("g", { fill: "none", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round", class: "curves" });
      const span = y_max - y_min;
      samples.forEach((pts, i) => {
        let d = "", pen = false, prev = null;
        for (const [xv, yv] of pts) {
          const ok = Number.isFinite(yv) && yv > y_min - span * 2 && yv < y_max + span * 2;
          const jump = prev !== null && Number.isFinite(prev) && ok && Math.abs(yv - prev) > span * 1.5;
          if (!ok || jump) { pen = false; prev = ok ? yv : null; if (!ok) continue; }
          d += `${pen ? "L" : "M"}${px(xv).toFixed(2)} ${py(Math.max(y_min - span, Math.min(y_max + span, yv))).toFixed(2)} `;
          pen = true;
          prev = yv;
        }
        if (d) curves.appendChild(el("path", { d, stroke: fns[i].color }));
      });
      const clip = `clip-${it.id}`;
      const cp = el("clipPath", { id: clip });
      cp.appendChild(el("rect", { x: x - 2, y: y + top - 2, width: W + 4, height: H - top + 4 }));
      g.appendChild(cp);
      curves.setAttribute("clip-path", `url(#${clip})`);
      g.appendChild(curves);

      const header = [];
      if (it.title) header.push({ text: it.title, color: PALETTE.white, x: x, y: y, size: 22 });
      let ly = y + top + 4;
      fns.forEach((f) => {
        const label = f.label ?? (f.compiled ? `$y = ${safeTex(f.expr)}$` : `${f.expr} (could not parse)`);
        header.push({ text: label, color: f.color, x: x + W - 10, y: ly, size: 18, alignRight: true });
        ly += 28;
      });
      for (const h of header) {
        const t = { type: "text", text: h.text, x: h.x, y: h.y, size: h.size, color: h.color, maxWidth: W };
        Object.assign(t, this.#measure(t));
        if (h.alignRight) t.x = h.x - t.w;
        g.appendChild(this.#textNode(t));
      }
      it.bbox = { x: Math.min(x, ay - 40), y, w: W + 60, h: H + 30 };
      return g;
    }

    // Play the drawing animation of an item that is already on the board.
    hold(id) { this.held.add(id); const n = this.els.get(id); if (n) n.style.visibility = "hidden"; }
    release(id) { this.held.delete(id); const n = this.els.get(id); if (n) n.style.visibility = ""; return n; }
    animateItem(id) {
      const node = this.els.get(id), it = this.items.get(id);
      return node && it ? this.#animateIn(node, it) : Promise.resolve();
    }
    async #animateIn(node, it) {
      if (it.type === "text" || it.type === "table") {
        const div = node.firstChild;
        const dur = Math.min(650, 120 + it.text.length * 6);
        div.style.setProperty("--dur", `${dur}ms`);
        div.classList.add("reveal");
        await sleep(dur);
        return;
      }
      if (it.type === "graph") {
        node.classList.add("fade-in");
        const curves = [...node.querySelectorAll(".curves path")].filter((p) => !p.getAttribute("fill") || p.getAttribute("fill") === "none");
        let maxDur = 250;
        for (const p of curves) {
          let len = 0;
          try { len = p.getTotalLength(); } catch {}
          if (!len || len > 50000) continue;
          const dur = Math.min(550, 150 + len * 0.3);
          maxDur = Math.max(maxDur, dur);
          p.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: dur, easing: "ease-in-out" });
        }
        await sleep(maxDur);
        return;
      }
      const paths = node.tagName === "g" ? [...node.querySelectorAll(".curves path, path, line")] : [node];
      const drawable = paths.filter((p) => typeof p.getTotalLength === "function");
      if (node.tagName === "g") node.classList.add("fade-in");
      let maxDur = 0;
      for (const p of drawable) {
        let len = 0;
        try { len = p.getTotalLength(); } catch {}
        if (!len) continue;
        const dur = Math.min(550, 100 + len * 0.5);
        maxDur = Math.max(maxDur, dur);
        p.style.strokeDasharray = `${len} ${len}`;
        p.style.strokeDashoffset = `${len}`;
        p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: dur, easing: "ease-in-out", fill: "forwards" })
          .finished.then(() => {
            p.style.strokeDasharray = it.dashed ? "" : "";
            p.style.strokeDashoffset = "";
            p.getAnimations().forEach((a) => a.cancel());
          });
      }
      await sleep(maxDur);
    }

    // ---------------- Claude's laser pointer ----------------
    async laser({ x, y, width, height }) {
      const g = el("g", { filter: "url(#glow)", "pointer-events": "none" });
      const region = width && height;
      const shape = region
        ? el("ellipse", { cx: x + width / 2, cy: y + height / 2, rx: width / 2 + 18, ry: height / 2 + 14, fill: "none", stroke: "#ff5a3c" })
        : el("circle", { cx: x, cy: y, fill: "#ff5a3c" });
      g.appendChild(shape);
      this.world.appendChild(g);
      const t0 = performance.now();
      const life = region ? 3200 : 2600;
      await new Promise((resolve) => {
        const step = (now) => {
          const t = now - t0;
          const z = this.cam.z;
          const fade = t > life - 500 ? Math.max(0, (life - t) / 500) : 1;
          g.setAttribute("opacity", fade);
          if (region) shape.setAttribute("stroke-width", 4 / z);
          else shape.setAttribute("r", (7 + 2 * Math.sin(t / 120)) / z);
          if (t < life) frame(step);
          else { g.remove(); resolve(); }
        };
        frame(step);
      });
    }

    // A free spot of w×h world units, preferably in the user's view and close to
    // what Claude drew last (below it, then to its right).
    findFreeSpot(w, h, margin = 40) {
      const v = this.viewRect();
      const boxes = [...this.items.values()].map((i) => i.bbox);
      const free = (x, y) => !boxes.some((b) => intersects({ x: x - margin, y: y - margin, w: w + 2 * margin, h: h + 2 * margin }, b));
      const fits = (x, y) => x >= v.x && y >= v.y && x + w <= v.x + v.w && y + h <= v.y + v.h;
      const last = this.lastClaudeId && this.items.get(this.lastClaudeId);
      if (last && intersects(last.bbox, v)) {
        const b = last.bbox;
        for (const [x, y] of [[b.x, b.y + b.h + margin], [b.x + b.w + margin, b.y]]) if (free(x, y) && fits(x, y)) return { x, y };
      }
      const step = Math.max(30, Math.min(v.w, v.h) / 40);
      for (let y = v.y + margin; y + h <= v.y + v.h - margin / 2; y += step)
        for (let x = v.x + margin; x + w <= v.x + v.w - margin / 2; x += step) if (free(x, y)) return { x: r1(x), y: r1(y) };
      const all = this.contentBounds();
      if (!all) return { x: r1(v.x + margin), y: r1(v.y + margin) };
      // Nothing free in view: next to everything, level with the view.
      const y = Math.max(all.y, Math.min(v.y + margin, all.y + all.h));
      for (let x = all.x + all.w + margin * 3; ; x += step * 4) if (free(x, y)) return { x: r1(x), y: r1(y) };
    }

    // The student's pen strokes, grouped into clusters of nearby ink, with what
    // Claude has read in them (tool "handwriting": strokes carry tx = the key of
    // their transcription, the first one the text).
    inkClusters() {
      const strokes = [...this.items.values()].filter((i) => i.by === "user" && i.type === "stroke");
      const clusters = [];
      for (const s of strokes) {
        const grown = { x: s.bbox.x - 40, y: s.bbox.y - 40, w: s.bbox.w + 80, h: s.bbox.h + 80 };
        let hit = clusters.filter((c) => intersects(c.bbox, grown));
        if (!hit.length) { clusters.push({ ids: [s.id], bbox: { ...s.bbox } }); continue; }
        const base = hit[0];
        base.ids.push(s.id); base.bbox = union(base.bbox, s.bbox);
        for (const other of hit.slice(1)) {
          base.ids.push(...other.ids); base.bbox = union(base.bbox, other.bbox);
          clusters.splice(clusters.indexOf(other), 1);
        }
      }
      for (const c of clusters) {
        const its = c.ids.map((id) => this.items.get(id));
        const keys = [...new Set(its.map((it) => it.tx).filter(Boolean))];
        const texts = keys.map((k) => this.items.get(k)?.transcript).filter(Boolean);
        if (texts.length) c.transcript = texts.join(" ");
        c.unread = its.filter((it) => !it.tx || !this.items.get(it.tx)?.transcript).length;
      }
      return clusters;
    }

    // ---------------- summary for Claude ----------------
    summarize({ brief = false } = {}) {
      const v = this.viewRect();
      const rb = (b) => [r1(b.x), r1(b.y), r1(b.w), r1(b.h)];
      const entries = [];
      // The brief state lists only what is in view, new or selected: skip the work for the rest.
      let skipped = 0;
      for (const c of this.inkClusters()) {
        const fresh = c.ids.some((id) => this.userChangedSinceTurn.has(id));
        const e = { by: "student", type: "handwriting", strokes: c.ids.length, ids: c.ids.length <= 12 ? c.ids : `${c.ids[0]}…(${c.ids.length})`, bbox: rb(c.bbox), new: fresh || undefined };
        if (c.transcript) e.text = c.transcript;
        if (c.unread && c.transcript) e.unread_strokes = c.unread; // written on since it was read
        else if (c.unread) e.unread = true;
        entries.push(e);
      }
      for (const it of this.items.values()) {
        if (it.by === "user" && it.type === "stroke") continue;
        if (brief && !intersects(it.bbox, v) && !this.selection.has(it.id) && !(it.by === "user" && this.userChangedSinceTurn.has(it.id))) { skipped++; continue; }
        const e = { id: it.id, by: it.by === "user" ? "student" : "you", type: it.type === "shape" ? it.kind : it.type, bbox: rb(it.bbox) };
        if (it.text) e.text = it.text.length > 120 ? it.text.slice(0, 117) + "…" : it.text;
        if (it.type === "plot") e.functions = it.functions.map((f) => f.expr);
        if (it.type === "graph") {
          e.view = ["x_min", "x_max", "y_min", "y_max"].map((k) => +it.view[k].toPrecision(4));
          e.expressions = GraphEngine.analyze(it).filter((r) => r.kind !== "empty").map((r) => {
            const o = { i: r.index, text: r.text };
            if (r.error) o.error = r.error;
            if (r.hidden) o.hidden = true;
            if (r.value_text) o.value = r.value_text;
            else if (typeof r.value === "number") o.value = +r.value.toPrecision(6);
            return o;
          });
          if (it.title) e.title = it.title;
        }
        if (it.type === "pin") e.n = it.n;
        if (it.type === "diagram") {
          e.kind = it.kind;
          if (it.link) e.link = it.link;
          if (it.exprs?.length) e.sliders = Object.entries(GraphEngine.variables(it)).map(([k, v]) => `${k} = ${+v.toPrecision(6)}`);
        }
        if (it.group) e.group = it.group;
        if (it.pending) e.hidden_step = it.step;
        if (this.selection.has(it.id)) e.selected = true;
        if (it.by === "user" && this.userChangedSinceTurn.has(it.id)) e.new = true;
        entries.push(e);
      }
      const all = this.contentBounds();
      if (brief) {
        // Only what matters for a quick answer: things in view, new or selected.
        const inView = (e) => { const [x, y, w, h] = e.bbox; return intersects({ x, y, w, h }, v); };
        const short = entries.filter((e) => e.new || e.selected || inView(e)).slice(-40).map((e) => {
          const o = { ...e };
          if (o.text?.length > 60) o.text = o.text.slice(0, 57) + "…";
          if (o.expressions) o.expressions = o.expressions.map((x) => x.text + (x.error ? `  ⚠ ${x.error}` : ""));
          return o;
        });
        // "new" means new since Claude last looked: the brief state goes with each question.
        this.userChangedSinceTurn.clear();
        return { view: rb(v), zoom: +this.cam.z.toFixed(3), free_spot_600x400: this.findFreeSpot(600, 400), item_count: entries.length + skipped, items_in_view: short };
      }
      // Keep the payload small: prefer things in view and newest items.
      let list = entries;
      if (list.length > 150) {
        const inView = (e) => { const [x, y, w, h] = e.bbox; return intersects({ x, y, w, h }, v); };
        list = [...entries.filter(inView), ...entries.filter((e) => !inView(e)).slice(-60)].slice(0, 150);
      }
      return {
        view: rb(v),
        zoom: +this.cam.z.toFixed(3),
        content_bounds: all ? rb(all) : null,
        free_space: all
          ? { right_of_everything: [r1(all.x + all.w + 120), r1(all.y)], below_everything: [r1(all.x), r1(all.y + all.h + 120)] }
          : { anywhere_near: [r1(v.x + 80), r1(v.y + 80)] },
        items: list,
        item_count: entries.length,
      };
    }

    // ---------------- user input ----------------
    setTool(t) {
      this.tool = t;
      this.svg.className.baseVal = `tool-${t}`;
      this.editing?.commit();
      if (t !== "select" && t !== "graph") this.select([]);
      this.onToolChange?.(t);
    }

    // ---------------- selection ----------------
    select(ids) {
      const next = new Set(ids.filter((id) => this.items.has(id)));
      const same = next.size === this.selection.size && [...next].every((id) => this.selection.has(id));
      this.selection = next;
      this.updateSelectionOverlay();
      if (!same) this.onSelectionChange?.([...next]);
    }
    worldToScreen(wx, wy) {
      return [(wx - this.cam.x) * this.cam.z, (wy - this.cam.y) * this.cam.z];
    }
    updateSelectionOverlay() {
      const layer = this.selLayer;
      if (!layer) return;
      for (const id of [...this.selection]) if (!this.items.has(id)) this.selection.delete(id);
      layer.replaceChildren();
      const z = this.cam.z;
      const single = this.selection.size === 1 ? this.items.get([...this.selection][0]) : null;
      for (const id of this.selection) {
        const b = this.items.get(id).bbox;
        const [sx, sy] = this.worldToScreen(b.x, b.y);
        const f = document.createElement("div");
        f.className = "sel-frame" + (single?.type === "graph" ? " graph" : "");
        Object.assign(f.style, { left: `${sx - 4}px`, top: `${sy - 4}px`, width: `${b.w * z + 8}px`, height: `${b.h * z + 8}px` });
        layer.appendChild(f);
      }
      if (!single) return;
      const b = single.bbox;
      const [sx, sy] = this.worldToScreen(b.x, b.y);
      if (["graph", "text", "table", "diagram"].includes(single.type)) {
        const h = document.createElement("div");
        h.className = "sel-handle resize";
        h.title = "Resize";
        Object.assign(h.style, { left: `${sx + b.w * z - 4}px`, top: `${sy + b.h * z - 4}px` });
        h.addEventListener("pointerdown", (e) => this.#startHandleDrag(e, single, "resize"));
        layer.appendChild(h);
      }
      if (single.type === "graph") {
        const bar = document.createElement("div");
        bar.className = "sel-handle move";
        bar.textContent = "⠿ move";
        bar.title = "Move the coordinate system";
        bar.addEventListener("pointerdown", (e) => this.#startHandleDrag(e, single, "move"));
        const bars = document.createElement("div");
        bars.className = "sel-bars";
        Object.assign(bars.style, { left: `${sx}px`, top: `${sy - 28}px` });
        bars.appendChild(bar);
        const rows = document.createElement("div");
        rows.className = "sel-handle move rows";
        rows.textContent = "☰ rows";
        rows.title = "Show or hide the expression panel (formulas, sliders, settings)";
        rows.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); this.onOpenPanel?.(single.id); });
        bars.appendChild(rows);
        layer.appendChild(bars);
      }
    }
    #startHandleDrag(e, it, kind) {
      e.preventDefault();
      e.stopPropagation();
      const start = { x: e.clientX, y: e.clientY, it: structuredClone(it) };
      let changed = false;
      const node = this.els.get(it.id);
      const move = (ev) => {
        const dx = (ev.clientX - start.x) / this.cam.z, dy = (ev.clientY - start.y) / this.cam.z;
        if (!changed && Math.hypot(dx, dy) * this.cam.z < 2) return;
        if (!changed) { this.recordUpdate([it.id]); changed = true; }
        if (kind === "move") {
          node.setAttribute("transform", `translate(${dx} ${dy})`);
          start.dx = dx; start.dy = dy;
          return;
        }
        const o = start.it;
        if (it.type === "graph") {
          it.width = Math.max(160, o.width + dx);
          it.height = Math.max(120, o.height + dy);
          if (!it.equal_axes) {
            // keep the scale: extend the visible range with the box
            const sxs = o.width / (o.view.x_max - o.view.x_min), sys = o.height / (o.view.y_max - o.view.y_min);
            it.view = { ...o.view, x_max: o.view.x_min + it.width / sxs, y_min: o.view.y_max - it.height / sys };
          }
        } else if (it.type === "diagram") {
          it.scale = +Math.max(0.3, Math.min(4, (o.scale ?? 1) * ((o.bbox.w + dx) / o.bbox.w))).toFixed(3);
        } else {
          const f = Math.max(0.2, (o.bbox.w + dx) / o.bbox.w);
          it.size = Math.max(8, Math.round(o.size * f));
          if (o.maxWidth) it.maxWidth = Math.round(o.maxWidth * f);
          delete it.w; delete it.h;
        }
        this.#scheduleRerender(it);
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        if (!changed) return;
        if (kind === "move") {
          node.removeAttribute("transform");
          this.moveItems([it.id], start.dx ?? 0, start.dy ?? 0);
        } else this.#rerender(it);
        this.userChangedSinceTurn.add(it.id);
        this.onUserChange?.();
        this.onChange?.();
        this.updateSelectionOverlay();
        this.onSelectionChange?.([...this.selection]);
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    }
    // Redraw at most once per frame while dragging or zooming.
    #scheduleRerender(it, after) {
      this._pending ??= new Map();
      this._pending.set(it.id, after);
      if (this._rerenderQueued) return;
      this._rerenderQueued = true;
      frame(() => {
        this._rerenderQueued = false;
        const list = [...this._pending];
        this._pending.clear();
        for (const [id, cb] of list) {
          const item = this.items.get(id);
          if (!item) continue;
          this.#rerender(item);
          cb?.();
        }
        this.updateSelectionOverlay();
        this.onViewChange?.();
      });
    }
    // Topmost item under a world point.
    hitTest(wx, wy, filter) {
      const r = 8 / this.cam.z;
      const list = [...this.els.keys()].reverse();
      for (const id of list) {
        const it = this.items.get(id);
        if (!it || (filter && !filter(it))) continue;
        const b = it.bbox;
        if (wx < b.x - r || wx > b.x + b.w + r || wy < b.y - r || wy > b.y + b.h + r) continue;
        if (it.type === "stroke" || it.type === "path") {
          const pts = it.points, tol = r + it.width / 2;
          if (pts.length === 1 ? Math.hypot(pts[0][0] - wx, pts[0][1] - wy) < tol : pts.some((p, i) => i && segDist([wx, wy], pts[i - 1], p) < tol)) return it;
          continue;
        }
        if (it.type === "shape" && !it.fill && !it.label && ["line", "arrow", "double_arrow"].includes(it.kind)) {
          if (segDist([wx, wy], [it.x1, it.y1], [it.x2, it.y2]) < r + it.width) return it;
          continue;
        }
        return it;
      }
      return null;
    }
    // Graph coordinates of a world point inside a graph item.
    graphCoords(it, wx, wy) {
      const v = it.view;
      return [v.x_min + ((wx - it.x) / it.width) * (v.x_max - v.x_min), v.y_max - ((wy - it.y) / it.height) * (v.y_max - v.y_min)];
    }
    zoomGraph(it, wx, wy, factor) {
      if (it.dim === 3) {
        it.zoom3 = Math.max(0.3, Math.min(5, (it.zoom3 ?? 1) / factor));
        this.#scheduleRerender(it);
        clearTimeout(this._graphSave);
        this._graphSave = setTimeout(() => this.onChange?.(), 400);
        return;
      }
      const [gx, gy] = this.graphCoords(it, wx, wy);
      const v = it.view;
      it.view = {
        x_min: gx - (gx - v.x_min) * factor, x_max: gx + (v.x_max - gx) * factor,
        y_min: gy - (gy - v.y_min) * factor, y_max: gy + (v.y_max - gy) * factor,
      };
      this.#scheduleRerender(it);
      clearTimeout(this._graphSave);
      this._graphSave = setTimeout(() => this.onChange?.(), 400);
    }

    #bindInput() {
      const svg = this.svg;
      const pointers = new Map();
      let mode = null; // 'draw' | 'pan' | 'erase' | 'pinch' | 'move' | 'marquee' | 'gpan' | 'gpoint' | 'newgraph' | 'shape'
      let current = null;
      let panStart = null;
      let pinch = null;
      let spaceDown = false;
      let drag = null;

      window.addEventListener("keydown", (e) => {
        if (isTyping(e)) return;
        if (e.code === "Space") { spaceDown = true; svg.classList.add("panning"); e.preventDefault(); }
        if ((e.key === "Delete" || e.key === "Backspace") && this.selection.size) {
          e.preventDefault();
          const ids = [...this.selection];
          this.select([]);
          this.removeItems(ids);
        }
        if (e.key === "Escape" && this.selection.size) this.select([]);
      });
      window.addEventListener("keyup", (e) => {
        if (e.code === "Space") { spaceDown = false; svg.classList.remove("panning"); }
      });

      svg.addEventListener("contextmenu", (e) => e.preventDefault());
      svg.addEventListener("dblclick", (e) => {
        if (this.tool !== "select" && this.tool !== "text") return;
        const [wx, wy] = this.screenToWorld(e.clientX, e.clientY);
        const hit = this.hitTest(wx, wy, (it) => it.type === "text" || it.type === "table");
        if (hit) { this.select([]); this.#openTextEditor(hit.x, hit.y, { item: hit }); }
      });

      svg.addEventListener("pointerdown", (e) => {
        this.lastUserInteraction = performance.now();
        if (this.camAnim) this.camAnim.cancel = true;
        svg.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (pointers.size === 2 && e.pointerType === "touch") {
          if (current) { current.node.remove(); current = null; }
          const [a, b] = [...pointers.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
          mode = "pinch";
          return;
        }
        if (e.button === 1 || e.button === 2 || spaceDown || this.tool === "pan") {
          mode = "pan";
          panStart = { x: e.clientX, y: e.clientY, cam: { ...this.cam } };
          return;
        }
        if (e.button !== 0) return;
        const [wx, wy] = this.screenToWorld(e.clientX, e.clientY);
        if (this.tool === "eraser") { mode = "erase"; this.#eraseAt(wx, wy, true); return; }
        if (this.tool === "text" || this.tool === "table") { this.#openTextEditor(wx, wy, { kind: this.tool }); mode = null; return; }
        if (this.tool === "pin") {
          const n = 1 + Math.max(0, ...[...this.items.values()].filter((i) => i.type === "pin").map((i) => i.n));
          this.addItem({ id: this.nextId("user"), by: "user", type: "pin", x: wx, y: wy, n, r: 16 / this.cam.z, color: "#f39c4a" });
          mode = null;
          return;
        }
        if (this.tool === "select" || this.tool === "graph" || this.tool === "graph3d") {
          const hit = this.hitTest(wx, wy);
          const z = this.cam.z;
          if (hit?.type === "graph" && this.selection.size === 1 && this.selection.has(hit.id)) {
            const edge = Math.min(wx - hit.x, hit.x + hit.width - wx, wy - hit.y, hit.y + hit.height - wy) * z;
            if (edge > 10) {
              const info = this.graphInfo.get(hit.id);
              const pt = info?.points.find((p) => p.draggable && Math.hypot(p.x - wx, p.y - wy) * z < 12);
              if (pt) {
                this.recordUpdate([hit.id]);
                drag = { it: hit, pt };
                mode = "gpoint";
              } else {
                drag = { it: hit, x: e.clientX, y: e.clientY, view: { ...hit.view }, az: hit.azimuth, el: hit.elevation };
                mode = "gpan";
              }
              return;
            }
          }
          if (hit) {
            if (e.shiftKey) this.select(this.selection.has(hit.id) ? [...this.selection].filter((i) => i !== hit.id) : [...this.selection, hit.id]);
            else if (!this.selection.has(hit.id)) this.select([hit.id]);
            drag = { x: e.clientX, y: e.clientY, ids: [...this.selection], moved: false };
            mode = "move";
            return;
          }
          if (!e.shiftKey) this.select([]);
          drag = { wx, wy, node: el("rect", { class: this.tool === "graph" ? "new-graph-preview" : "marquee", x: wx, y: wy, width: 0, height: 0 }) };
          this.world.appendChild(drag.node);
          mode = this.tool === "graph" || this.tool === "graph3d" ? "newgraph" : "marquee";
          return;
        }
        if (this.tool === "shape") {
          const width = this.penWidth / this.cam.z;
          current = { kind: this.shapeKind, x1: wx, y1: wy, x2: wx, y2: wy, width, color: this.penColor };
          current.node = el("g");
          this.world.appendChild(current.node);
          mode = "shape";
          return;
        }
        mode = "draw";
        const hl = this.tool === "highlighter";
        const width = hl ? this.penWidth * 5 : this.penWidth;
        const scaledWidth = width / this.cam.z; // stroke width stays constant on screen while drawing
        current = {
          points: [[wx, wy]],
          width: scaledWidth,
          color: this.penColor,
          opacity: hl ? 0.35 : 1,
          node: el("path", { fill: "none", stroke: this.penColor, "stroke-width": scaledWidth, "stroke-linecap": "round", "stroke-linejoin": "round", opacity: hl ? 0.35 : 1 }),
        };
        current.node.setAttribute("d", smoothPath(current.points));
        this.world.appendChild(current.node);
      });

      const rectOf = (a, b) => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });

      svg.addEventListener("pointermove", (e) => {
        if (!pointers.has(e.pointerId)) return;
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        this.lastUserInteraction = performance.now();
        if (mode === "pinch" && pointers.size === 2) {
          const [a, b] = [...pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
          this.cam.x -= (cx - pinch.cx) / this.cam.z;
          this.cam.y -= (cy - pinch.cy) / this.cam.z;
          this.zoomAt(cx, cy, d / pinch.d);
          pinch = { d, cx, cy };
          return;
        }
        if (mode === "pan") {
          const z = panStart.cam.z;
          this.cam = { z, x: panStart.cam.x - (e.clientX - panStart.x) / z, y: panStart.cam.y - (e.clientY - panStart.y) / z };
          this.applyCamera();
          this.#cameraChanged();
          return;
        }
        const [wx, wy] = this.screenToWorld(e.clientX, e.clientY);
        if (mode === "move") {
          const dx = (e.clientX - drag.x) / this.cam.z, dy = (e.clientY - drag.y) / this.cam.z;
          if (!drag.moved && Math.hypot(dx, dy) * this.cam.z < 3) return;
          if (!drag.moved) { this.recordUpdate(drag.ids); drag.moved = true; }
          drag.dx = dx; drag.dy = dy;
          for (const id of drag.ids) this.els.get(id)?.setAttribute("transform", `translate(${dx} ${dy})`);
          this.selLayer.style.transform = `translate(${dx * this.cam.z}px, ${dy * this.cam.z}px)`;
          return;
        }
        if (mode === "gpan" && drag.it.dim === 3) {
          const it = drag.it;
          it.azimuth = Math.round(((drag.az ?? 30) - (e.clientX - drag.x) * 0.4) % 360);
          it.elevation = Math.round(Math.max(-89, Math.min(89, (drag.el ?? 22) + (e.clientY - drag.y) * 0.4)));
          this.#scheduleRerender(it);
          return;
        }
        if (mode === "gpan") {
          const it = drag.it, v = drag.view;
          const gx = ((e.clientX - drag.x) / this.cam.z / it.width) * (v.x_max - v.x_min);
          const gy = ((e.clientY - drag.y) / this.cam.z / it.height) * (v.y_max - v.y_min);
          it.view = { x_min: v.x_min - gx, x_max: v.x_max - gx, y_min: v.y_min + gy, y_max: v.y_max + gy };
          this.#scheduleRerender(it);
          return;
        }
        if (mode === "gpoint") {
          const it = drag.it;
          const [gx, gy] = this.graphCoords(it, wx, wy);
          const span = it.view.x_max - it.view.x_min;
          const step = Math.pow(10, Math.floor(Math.log10(span / 40)));
          const ex = it.exprs[drag.pt.index];
          it.exprs = it.exprs.map((x, i) => (i === drag.pt.index ? { ...ex, text: GraphEngine.movePointText(ex.text, drag.pt.k, gx, gy, step) } : x));
          this.#scheduleRerender(it, () => this.onSelectionChange?.([...this.selection], { refresh: true }));
          return;
        }
        if (mode === "marquee" || mode === "newgraph") {
          const r = rectOf([drag.wx, drag.wy], [wx, wy]);
          Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h }).forEach(([k, val]) => drag.node.setAttribute(k, val));
          drag.node.setAttribute("stroke-width", 1.5 / this.cam.z);
          return;
        }
        if (mode === "shape" && current) {
          let [x2, y2] = [wx, wy];
          if (e.shiftKey) {
            const dx = x2 - current.x1, dy = y2 - current.y1;
            if (current.kind === "rect" || current.kind === "ellipse") {
              const m = Math.max(Math.abs(dx), Math.abs(dy));
              x2 = current.x1 + Math.sign(dx || 1) * m; y2 = current.y1 + Math.sign(dy || 1) * m;
            } else {
              const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12), l = Math.hypot(dx, dy);
              x2 = current.x1 + Math.cos(a) * l; y2 = current.y1 + Math.sin(a) * l;
            }
          }
          current.x2 = x2; current.y2 = y2;
          const preview = this.#render({ type: "shape", ...current, node: undefined });
          current.node.replaceChildren(preview);
          return;
        }
        const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        if (mode === "erase") {
          for (const ev of evs) this.#eraseAt(...this.screenToWorld(ev.clientX, ev.clientY));
          return;
        }
        if (mode === "draw" && current) {
          for (const ev of evs) current.points.push(this.screenToWorld(ev.clientX, ev.clientY));
          current.node.setAttribute("d", smoothPath(current.points));
        }
      });

      const end = (e) => {
        pointers.delete(e.pointerId);
        const [wx, wy] = this.screenToWorld(e.clientX, e.clientY);
        if (mode === "draw" && current) {
          current.node.remove();
          const pts = simplify(current.points, 0.6 / this.cam.z).map((p) => [+p[0].toFixed(1), +p[1].toFixed(1)]);
          this.addItem({ id: this.nextId("user"), by: "user", type: "stroke", points: pts, color: current.color, width: +current.width.toFixed(2), opacity: current.opacity });
          current = null;
        }
        if (mode === "shape" && current) {
          current.node.remove();
          const { node, ...shape } = current;
          if (Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1) * this.cam.z > 4)
            this.addItem({ id: this.nextId("user"), by: "user", type: "shape", ...shape, width: +shape.width.toFixed(2), fill: null, dashed: false });
          current = null;
        }
        if (mode === "move" && drag) {
          this.selLayer.style.transform = "";
          if (drag.moved) {
            for (const id of drag.ids) this.els.get(id)?.removeAttribute("transform");
            this.moveItems(drag.ids, drag.dx, drag.dy);
            drag.ids.forEach((id) => this.userChangedSinceTurn.add(id));
            this.onUserChange?.();
          }
        }
        if (mode === "gpan" && drag) this.onChange?.();
        if (mode === "gpoint" && drag) {
          this.userChangedSinceTurn.add(drag.it.id);
          this.onUserChange?.();
          this.onChange?.();
        }
        if (mode === "marquee" && drag) {
          drag.node.remove();
          const r = rectOf([drag.wx, drag.wy], [wx, wy]);
          if (r.w * this.cam.z > 4 || r.h * this.cam.z > 4) {
            const inside = [...this.items.values()].filter((it) => it.bbox.x >= r.x && it.bbox.y >= r.y && it.bbox.x + it.bbox.w <= r.x + r.w && it.bbox.y + it.bbox.h <= r.y + r.h);
            this.select([...this.selection, ...inside.map((i) => i.id)]);
          }
        }
        if (mode === "newgraph" && drag) {
          drag.node.remove();
          let r = rectOf([drag.wx, drag.wy], [wx, wy]);
          const z = this.cam.z;
          if (r.w * z < 60 || r.h * z < 40) r = { x: drag.wx, y: drag.wy, w: 560 / z, h: 400 / z };
          const xr = 10, yr = (xr * r.h) / r.w;
          const item = this.tool === "graph3d"
            ? { id: this.nextId("user"), by: "user", type: "graph", dim: 3, x: r.x, y: r.y, width: r.w, height: r.h, view: { x_min: -5, x_max: 5, y_min: -5, y_max: 5, z_min: -5, z_max: 5 }, legend: false, exprs: [{ text: "" }] }
            : {
              id: this.nextId("user"), by: "user", type: "graph", x: r.x, y: r.y, width: r.w, height: r.h,
              view: { x_min: -xr, x_max: xr, y_min: -yr, y_max: yr }, equal_axes: true, legend: false, exprs: [{ text: "" }],
            };
          this.addItem(item);
          this.setTool("select");
          this.select([item.id]);
          this.onSelectionChange?.([item.id], { focus: true });
        }
        drag = null;
        if (pointers.size === 0) mode = null;
      };
      svg.addEventListener("pointerup", end);
      svg.addEventListener("pointercancel", end);

      svg.addEventListener("wheel", (e) => {
        e.preventDefault();
        this.lastUserInteraction = performance.now();
        if (this.camAnim) this.camAnim.cancel = true;
        // Over a selected coordinate system the wheel zooms the graph, not the board.
        if (this.selection.size === 1 && !e.ctrlKey) {
          const it = this.items.get([...this.selection][0]);
          const [wx, wy] = this.screenToWorld(e.clientX, e.clientY);
          if (it?.type === "graph" && wx > it.x && wx < it.x + it.width && wy > it.y && wy < it.y + it.height) {
            const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
            this.zoomGraph(it, wx, wy, Math.exp(delta * 0.0015));
            return;
          }
        }
        const isTouchpadScroll = e.deltaMode === 0 && !e.ctrlKey && (Math.abs(e.deltaX) > 0 || Math.abs(e.deltaY) < 40);
        if (e.shiftKey || isTouchpadScroll) {
          const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
          const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY;
          this.cam.x += dx / this.cam.z;
          this.cam.y += dy / this.cam.z;
          this.applyCamera();
          this.#cameraChanged();
        } else {
          const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
          this.zoomAt(e.clientX, e.clientY, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015)));
        }
      }, { passive: false });
    }

    // Ink is erased first; a graph, text or table under the eraser only when no ink is there.
    #eraseAt(wx, wy, first = false) {
      const r = 10 / this.cam.z;
      const ink = [], other = [];
      for (const it of this.items.values()) {
        const b = it.bbox;
        if (wx < b.x - r || wx > b.x + b.w + r || wy < b.y - r || wy > b.y + b.h + r) continue;
        if (it.type === "stroke" || it.type === "path") {
          const pts = it.points;
          const tol = r + it.width / 2;
          let hit = pts.length === 1 && Math.hypot(pts[0][0] - wx, pts[0][1] - wy) < tol;
          for (let i = 1; i < pts.length && !hit; i++) hit = segDist([wx, wy], pts[i - 1], pts[i]) < tol;
          if (hit) ink.push(it.id);
        } else if (it.type === "shape" && !it.label && (it.kind === "line" || it.kind === "arrow" || it.kind === "double_arrow")) {
          if (segDist([wx, wy], [it.x1, it.y1], [it.x2, it.y2]) < r + it.width) ink.push(it.id);
        } else if (it.type === "shape" || it.type === "pin") {
          ink.push(it.id);
        } else {
          other.push(it.id);
        }
      }
      if (ink.length) this.removeItems(ink);
      else if (other.length && first) this.removeItems(other.slice(-1)); // whole objects only on a click, not while wiping
    }

    #openTextEditor(wx, wy, { item = null, kind = "text" } = {}) {
      this.editing?.commit();
      const type = item?.type ?? kind;
      const ta = document.createElement("textarea");
      const preview = document.createElement("div");
      preview.className = "rt editor-preview";
      const size = item?.size ?? 28;
      const color = item?.color ?? this.penColor;
      const board = this;
      if (item) this.els.get(item.id)?.setAttribute("opacity", "0.25");
      const ed = {
        reposition() {
          const z = board.cam.z;
          for (const n of [ta, preview]) {
            n.style.left = `${(wx - board.cam.x) * z}px`;
            n.style.fontSize = `${size}px`;
            n.style.transform = `scale(${z})`;
          }
          ta.style.top = `${(wy - board.cam.y) * z}px`;
          preview.style.top = `${(wy - board.cam.y) * z + (ta.offsetHeight + 6) * z}px`;
        },
        update() {
          ta.style.height = "auto";
          ta.style.height = `${ta.scrollHeight + 4}px`;
          const v = ta.value;
          const show = type === "table" || v.includes("$");
          preview.classList.toggle("hidden", !show || !v.trim());
          if (show) preview.innerHTML = type === "table" ? tableToHtml(v, true) : richTextToHtml(v);
          ed.reposition();
        },
        commit() {
          if (board.editing !== ed) return;
          board.editing = null;
          const text = ta.value.replace(/\s+$/, "");
          ta.remove();
          preview.remove();
          if (item) {
            board.els.get(item.id)?.removeAttribute("opacity");
            if (!text.trim()) board.removeItems([item.id]);
            else if (text !== item.text) board.updateItem(item.id, { text });
            return;
          }
          if (text.trim()) board.addItem({ id: board.nextId("user"), by: "user", type, text, x: wx, y: wy, size, color, maxWidth: type === "table" ? undefined : 900 });
        },
      };
      ta.rows = type === "table" ? 3 : 2;
      ta.value = item?.text ?? "";
      ta.placeholder = type === "table" ? "Column 1 | Column 2\n$x$ | $x^2$\n1 | 1" : "Text … ($x^2$ for math, Ctrl+Enter to finish)";
      ta.style.color = color;
      ta.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); ed.commit(); }
      });
      ta.addEventListener("input", () => ed.update());
      ta.addEventListener("blur", () => ed.commit());
      this.editorLayer.append(ta, preview);
      this.editing = ed;
      ed.update();
      setTimeout(() => ta.focus(), 0);
    }
  }

  // "a | b | c" rows -> HTML table (cells may contain $math$; "|" inside $...$ stays).
  function splitCells(line) {
    const cells = [];
    let cur = "", math = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === "$" && line[i - 1] !== "\\") math = !math;
      if (c === "|" && !math) { cells.push(cur); cur = ""; continue; }
      cur += c;
    }
    cells.push(cur);
    if (cells.length > 1 && !cells[0].trim()) cells.shift();
    if (cells.length > 1 && !cells[cells.length - 1].trim()) cells.pop();
    return cells.map((c) => c.trim());
  }
  function tableToHtml(text, header = true) {
    const rows = String(text ?? "").split("\n").filter((l) => l.trim() && !/^\s*\|?\s*:?-{2,}/.test(l)).map(splitCells);
    const n = Math.max(1, ...rows.map((r) => r.length));
    const html = rows.map((r, i) => {
      const tag = header && i === 0 ? "th" : "td";
      return `<tr>${Array.from({ length: n }, (_, k) => `<${tag}>${richTextToHtml(r[k] ?? "")}</${tag}>`).join("")}</tr>`;
    }).join("");
    return `<table class="rt-table">${html}</table>`;
  }

  function isTyping(e) {
    const t = e.target;
    return t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT");
  }
  function safeTex(expr) {
    return expr.replace(/\*/g, " \\cdot ").replace(/sqrt\(([^()]*)\)/g, "\\sqrt{$1}").replace(/\b(sin|cos|tan|log|exp|ln)\b/g, "\\$1");
  }

  window.Board = Board;
  window.BoardUtil = { color, PALETTE, USER_COLORS, sleep, union, isTyping, tableToHtml, frame };
})();
