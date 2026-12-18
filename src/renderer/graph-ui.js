// The expression panel of a selected coordinate system, like
// Desmos' expression list: rows of expressions with colour, visibility,
// sliders, errors and values, plus templates, view settings and a symbol pad.
(function () {
  const { GRAPH_COLORS, fmt } = GraphEngine;
  const tex = (t) => {
    try { return katex.renderToString(t, { throwOnError: false, output: "html" }); } catch { return ""; }
  };
  const h = (tag, attrs = {}, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids) if (k !== null && k !== undefined) e.append(k);
    return e;
  };

  class GraphPanel {
    constructor(board, container) {
      this.board = board;
      this.id = null;
      this.el = h("div", { class: "floating gpanel hidden" });
      this.el.addEventListener("pointerdown", (e) => e.stopPropagation());
      this.el.addEventListener("wheel", (e) => e.stopPropagation());
      container.appendChild(this.el);
      this.recorded = false;
      this.playing = null;
    }
    get item() { return this.id ? this.board.items.get(this.id) : null; }

    open(id, { focus = false } = {}) {
      const same = this.id === id && !this.el.classList.contains("hidden");
      this.id = id;
      this.el.classList.remove("hidden");
      if (!same) this.settingsOpen = false;
      this.build();
      this.position();
      if (focus) setTimeout(() => this.focusRow(this.item.exprs.length - 1), 0);
    }
    close() {
      this.stopPlay();
      this.id = null;
      this.el.classList.add("hidden");
      this.el.replaceChildren();
    }
    // Called after the graph changed elsewhere (Claude, undo, dragging a point).
    refresh() {
      if (!this.item) return this.close();
      const active = document.activeElement;
      const row = active?.closest?.(".grow");
      const idx = row ? +row.dataset.i : -1;
      const caret = active?.selectionStart;
      if (row && active.classList.contains("gin") && this.item.exprs[idx]?.text === active.value) {
        this.updateStatus();
        return;
      }
      this.build();
      if (idx >= 0) this.focusRow(idx, caret);
    }
    position() {
      const it = this.item;
      if (!it || this.el.classList.contains("hidden")) return;
      const wrap = this.el.parentElement.getBoundingClientRect();
      const [sx, sy] = this.board.worldToScreen(it.x, it.y);
      const z = this.board.cam.z;
      const W = 330;
      let left = sx - W - 12;
      if (left < 8) left = sx + it.width * z + 12;
      if (left + W > wrap.width - 8) left = Math.max(8, Math.min(wrap.width - W - 8, sx + 8));
      const maxH = wrap.height - 70;
      this.el.style.maxHeight = `${maxH}px`;
      const top = Math.max(60, Math.min(sy, wrap.height - Math.min(this.el.offsetHeight, maxH) - 8));
      this.el.style.left = `${left}px`;
      this.el.style.top = `${top}px`;
    }

    // ---------- editing ----------
    commit(exprs, { record = true } = {}) {
      if (record && !this.recorded) { this.board.recordUpdate([this.id]); this.recorded = true; }
      this.board.updateItem(this.id, { exprs }, { record: false });
      this.updateStatus();
    }
    setRow(i, patch, opts) {
      const exprs = this.item.exprs.map((e, k) => (k === i ? { ...e, ...patch } : e));
      this.commit(exprs, opts);
    }
    insertRow(at, text = "", { focus = true } = {}) {
      const exprs = this.item.exprs.slice();
      exprs.splice(at, 0, { text });
      this.recorded = false;
      this.commit(exprs);
      this.recorded = false;
      this.build();
      if (focus) this.focusRow(at, text.length);
    }
    removeRow(i) {
      const exprs = this.item.exprs.filter((_, k) => k !== i);
      if (!exprs.length) exprs.push({ text: "" });
      this.recorded = false;
      this.commit(exprs);
      this.recorded = false;
      this.build();
      this.focusRow(Math.max(0, i - 1));
    }
    focusRow(i, caret) {
      const inp = this.el.querySelector(`.grow[data-i="${i}"] .gin`);
      if (!inp) return;
      inp.focus();
      const p = caret ?? inp.value.length;
      inp.setSelectionRange(p, p);
    }
    patchItem(patch) {
      this.board.updateItem(this.id, patch);
      this.updateStatus();
    }

    // ---------- building the panel ----------
    build() {
      const it = this.item;
      if (!it) return;
      this.stopPlay();
      const head = h("div", { class: "ghead" },
        h("span", { class: "gtitle", title: "Coordinate system" }, "📈 Coordinate system"),
        h("button", { title: "Add an expression", onclick: () => this.toggleMenu() }, "＋"),
        h("button", { title: "Reset the view (−10 … 10)", onclick: () => this.resetView() }, "⌂"),
        h("button", { title: "Fit the view to the curves", onclick: () => this.fit() }, "⤢"),
        h("button", { title: "Axes and display", onclick: () => { this.settingsOpen = !this.settingsOpen; this.build(); } }, "⚙"),
        h("button", { title: "Delete the coordinate system", onclick: () => this.deleteGraph() }, "🗑"),
        h("button", { title: "Close (Esc)", onclick: () => this.board.select([]) }, "✕"),
      );
      this.menu = this.buildMenu();
      const list = h("div", { class: "glist" });
      it.exprs.forEach((e, i) => list.appendChild(this.buildRow(e, i)));
      list.appendChild(h("div", { class: "grow gnew", onclick: () => this.insertRow(it.exprs.length) }, "＋ New expression …"));
      const pad = h("div", { class: "gpad" }, ...["π", "θ", "√(", "^", "²", "≤", "≥", "'", "|", "(", ")", "e^"].map((s) =>
        h("button", { onmousedown: (ev) => { ev.preventDefault(); this.typeIntoFocused(s); } }, s)));
      const hint = h("div", { class: "ghint" },
        "Inside the graph: wheel = zoom, drag = pan, points can be dragged. Examples: y=x^2 · f(x)=sin(a x) · a=2 · (1,2) · x^2+y^2=9 · y<x · f'(x) · tangent(f,1) · integral(f,0,2)");
      this.el.replaceChildren(head, this.menu, this.settingsOpen ? this.buildSettings() : "", list, pad, hint);
      this.updateStatus();
      this.position();
    }
    buildMenu() {
      const it = this.item;
      const fnName = (it.exprs.map((e) => /^\s*([A-Za-z]\w*)\s*\(\s*x\s*\)\s*=/.exec(e.text)?.[1]).find(Boolean)) ?? null;
      const f = fnName ?? "x^2";
      const next = GraphEngine.nextFunctionName(it);
      const items = [
        ["Function", `${next}(x) = x^2`],
        ["Line y = mx + b", "y = 2x + 1"],
        ["Point", "P = (1, 2)"],
        ["Slider", `${["a", "b", "c", "k", "m", "n"].find((v) => !it.exprs.some((e) => new RegExp(`^\\s*${v}\\s*=`).test(e.text))) ?? "s"} = 1`],
        ["Inequality", "y < x^2"],
        ["Circle / implicit equation", "x^2 + y^2 = 9"],
        ["Parametric curve", "(2cos(t), sin(t))"],
        ["Polar curve", "r = 2 + cos(3θ)"],
        ["Derivative", fnName ? `${fnName}'(x)` : "f'(x)"],
        ["Tangent", `tangent(${f}, 1)`],
        ["Area / integral", `integral(${f}, 0, 2)`],
        ["Riemann sum", `riemann(${f}, 0, 2, 6, "mid")`],
        ["Vector", "vector((3, 2))"],
        ["Segment", "segment((0, 0), (3, 2))"],
        ["Polygon", "polygon((0, 0), (4, 0), (2, 3))"],
        ["Slope field (ODE)", "y' = x - y"],
        ["Vector field", "(-y, x)"],
        ["Note", '"Note"'],
      ];
      const menu = h("div", { class: "gmenu hidden" });
      for (const [label, text] of items)
        menu.appendChild(h("button", { onclick: () => { menu.classList.add("hidden"); this.addExpression(text); } },
          h("span", {}, label), h("code", {}, text)));
      return menu;
    }
    toggleMenu() { this.menu.classList.toggle("hidden"); }
    addExpression(text) {
      const it = this.item;
      const last = it.exprs.length - 1;
      if (last >= 0 && !it.exprs[last].text.trim()) {
        this.recorded = false;
        this.setRow(last, { text });
        this.recorded = false;
        this.build();
        this.focusRow(last);
      } else this.insertRow(it.exprs.length, text);
    }
    buildSettings() {
      const it = this.item;
      const v = it.view;
      const numIn = (key) => h("input", {
        type: "number", value: +v[key].toPrecision(6), step: "any",
        onchange: (e) => { const val = parseFloat(e.target.value); if (Number.isFinite(val)) this.patchItem({ view: { ...it.view, [key]: val } }); },
      });
      const txtIn = (key, ph) => h("input", { type: "text", value: it[key] ?? "", placeholder: ph, onchange: (e) => this.patchItem({ [key]: e.target.value || undefined }) });
      const check = (key, label, def = false) => h("label", {}, h("input", {
        type: "checkbox", checked: (it[key] ?? def) ? true : null,
        onchange: (e) => this.patchItem({ [key]: e.target.checked }),
      }), " " + label);
      return h("div", { class: "gsettings" },
        h("div", { class: "grange" }, numIn("x_min"), h("span", {}, "≤ x ≤"), numIn("x_max")),
        h("div", { class: "grange" }, numIn("y_min"), h("span", {}, "≤ y ≤"), numIn("y_max")),
        h("div", { class: "grange" }, txtIn("x_label", "x axis, e.g. t in s"), txtIn("y_label", "y axis, e.g. v in m/s")),
        h("div", { class: "grange" }, txtIn("title", "Title (optional, $…$ allowed)")),
        h("div", { class: "gchecks" }, check("equal_axes", "Axes 1:1"), check("axes", "Axes", true), check("grid", "Grid", true), check("legend", "Show formulas in the graph"), check("sliders_below", "Sliders below the graph"), check("x_pi", "x in steps of π")),
      );
    }
    buildRow(e, i) {
      const color = e.color ?? GRAPH_COLORS[i % GRAPH_COLORS.length];
      const dot = h("button", {
        class: "gdot" + (e.hidden ? " off" : ""), style: `--c:${color}`,
        title: "Click: show/hide · Right-click: change colour",
        onclick: () => { this.recorded = false; this.setRow(i, { hidden: !e.hidden }); this.recorded = false; this.build(); },
        oncontextmenu: (ev) => {
          ev.preventDefault();
          const k = GRAPH_COLORS.indexOf(color);
          this.recorded = false;
          this.setRow(i, { color: GRAPH_COLORS[(k + 1) % GRAPH_COLORS.length] });
          this.recorded = false;
          this.build();
        },
      });
      const input = h("input", {
        class: "gin", value: e.text, spellcheck: "false", placeholder: "Expression, e.g. y = x^2",
        onfocus: () => { this.recorded = false; },
        oninput: (ev) => this.setRow(i, { text: ev.target.value }),
        onkeydown: (ev) => {
          if (ev.key === "Enter") { ev.preventDefault(); this.insertRow(i + 1); }
          else if (ev.key === "Backspace" && !ev.target.value && this.item.exprs.length > 1) { ev.preventDefault(); this.removeRow(i); }
          else if (ev.key === "ArrowUp" && i > 0) { ev.preventDefault(); this.focusRow(i - 1); }
          else if (ev.key === "ArrowDown") { ev.preventDefault(); if (i + 1 < this.item.exprs.length) this.focusRow(i + 1); else this.insertRow(i + 1); }
          else if (ev.key === "Escape") { ev.target.blur(); }
        },
      });
      const body = h("div", { class: "gbody" }, input, h("div", { class: "gtex" }), h("div", { class: "gstatus" }));
      const del = h("button", { class: "gdel", title: "Delete expression", onclick: () => this.removeRow(i) }, "×");
      return h("div", { class: "grow", "data-i": i }, dot, body, del);
    }

    // Errors, values, KaTeX previews and sliders, without touching the inputs.
    updateStatus() {
      const it = this.item;
      if (!it) return;
      const results = GraphEngine.analyze(it);
      for (const r of results) {
        const row = this.el.querySelector(`.grow[data-i="${r.index}"]`);
        if (!row) continue;
        const e = it.exprs[r.index];
        const t = GraphEngine.texOf(e.text);
        const texEl = row.querySelector(".gtex");
        const focused = document.activeElement === row.querySelector(".gin");
        texEl.innerHTML = t && !r.error ? tex(t) : "";
        texEl.classList.toggle("dim", focused);
        const st = row.querySelector(".gstatus");
        row.classList.toggle("err", !!r.error);
        // keep the slider being dragged: replacing it would drop the pointer capture
        const kept = !r.error && r.kind === "define_var" && GraphEngine.classify(e.text).slider && st.querySelector(".gslider");
        if (kept) {
          const range = kept.querySelector('input[type="range"]');
          if (range && +range.value !== r.value && document.activeElement !== range) range.value = r.value;
          continue;
        }
        st.replaceChildren();
        if (r.error) {
          st.append(h("span", { class: "gerr" }, "⚠ " + r.error));
          for (const name of r.missing ?? [])
            st.append(h("button", { class: "gadd", onclick: () => this.insertRow(it.exprs.length, `${name} = 1`, { focus: false }) }, `＋ Slider ${name}`));
          continue;
        }
        if (r.kind === "define_var" && GraphEngine.classify(e.text).slider) st.append(this.slider(r, e));
        else if (r.value_text) st.append(h("span", { class: "gval" }, r.value_text));
        else if (typeof r.value === "number" && r.kind !== "define_var") st.append(h("span", { class: "gval" }, `= ${fmt(r.value, 6)}`));
        else if (r.kind === "define_var") st.append(h("span", { class: "gval" }, `= ${fmt(r.value, 6)}`));
      }
    }
    slider(r, e) {
      const name = GraphEngine.classify(e.text).name;
      const val = r.value;
      const s = { min: Math.min(-10, val), max: Math.max(10, val), step: 0.1, ...(e.slider ?? {}) };
      const range = h("input", { type: "range", min: s.min, max: s.max, step: s.step, value: val });
      range.addEventListener("pointerdown", () => { this.recorded = false; });
      // at most one redraw per frame, however fast the input events come
      let raf = 0;
      range.addEventListener("input", () => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const v = +(+range.value).toFixed(6);
          const i = r.index;
          this.setRow(i, { text: `${name} = ${v}` });
          const inp = this.el.querySelector(`.grow[data-i="${i}"] .gin`);
          if (inp) inp.value = `${name} = ${v}`;
        });
      });
      const bound = (key) => h("input", {
        class: "gbound", type: "number", value: s[key], step: "any", title: key === "min" ? "Minimum" : key === "max" ? "Maximum" : "Step",
        onchange: (ev) => {
          const x = parseFloat(ev.target.value);
          if (!Number.isFinite(x)) return;
          this.recorded = false;
          this.setRow(r.index, { slider: { ...s, [key]: x } });
          this.recorded = false;
          this.build();
        },
      });
      const play = h("button", { class: "gplay", title: "Play", onclick: () => this.togglePlay(r.index, name, s, play) }, this.playing?.index === r.index ? "⏸" : "▶");
      return h("div", { class: "gslider" }, bound("min"), range, bound("max"), play);
    }
    togglePlay(index, name, s, btn) {
      if (this.playing?.index === index) { this.stopPlay(); btn.textContent = "▶"; return; }
      this.stopPlay();
      btn.textContent = "⏸";
      let dir = 1;
      const tick = () => {
        const it = this.item;
        if (!it || !this.playing) return;
        const cur = parseFloat(it.exprs[index].text.split("=")[1]);
        let v = (Number.isFinite(cur) ? cur : s.min) + dir * (s.max - s.min) / 150;
        if (v > s.max) { v = s.max; dir = -1; }
        if (v < s.min) { v = s.min; dir = 1; }
        v = +v.toFixed(4);
        const exprs = it.exprs.map((e, k) => (k === index ? { ...e, text: `${name} = ${v}` } : e));
        this.board.updateItem(this.id, { exprs }, { record: false });
        const row = this.el.querySelector(`.grow[data-i="${index}"]`);
        if (row) {
          row.querySelector(".gin").value = `${name} = ${v}`;
          const range = row.querySelector('input[type="range"]');
          if (range) range.value = v;
        }
        this.playing.timer = setTimeout(tick, 40);
      };
      this.board.recordUpdate([this.id]);
      this.playing = { index, timer: setTimeout(tick, 0) };
    }
    stopPlay() {
      if (this.playing) clearTimeout(this.playing.timer);
      this.playing = null;
    }
    typeIntoFocused(s) {
      const inp = document.activeElement;
      if (!inp?.classList?.contains("gin")) return;
      const a = inp.selectionStart, b = inp.selectionEnd;
      inp.value = inp.value.slice(0, a) + s + inp.value.slice(b);
      inp.setSelectionRange(a + s.length, a + s.length);
      inp.dispatchEvent(new Event("input"));
    }
    resetView() {
      const it = this.item;
      const yr = (10 * it.height) / it.width;
      this.patchItem({ view: { x_min: -10, x_max: 10, y_min: -yr, y_max: yr } });
      if (this.settingsOpen) this.build();
    }
    fit() {
      const it = this.item;
      this.board.recordUpdate([this.id]);
      const copy = structuredClone(it);
      GraphEngine.fitView(copy);
      this.board.updateItem(this.id, { view: copy.view, equal_axes: copy.equal_axes }, { record: false });
      if (this.settingsOpen) this.build();
    }
    deleteGraph() {
      const id = this.id;
      this.board.select([]);
      this.board.removeItems([id]);
    }
  }

  // Sliders as a bar below a graph (graph option sliders_below) or below a diagram with its
  // own sliders, usable without the panel: ▶ plays a slider, a click on the number types one in.
  class SliderBars {
    constructor(board, container, getPanel) {
      this.board = board;
      this.container = container;
      this.getPanel = getPanel;
      this.bars = new Map(); // item id -> { el, sig }
      this.playing = null; // { id, index, timer, btn }
      this.home = new Map(); // item id -> default bar offset [dx, dy] from the item's x, y (world units)
      this.rowCache = new Map(); // item id -> { key, rows }
    }
    // Where the bar sits, relative to the item's x, y: where the user dragged it (bar_offset),
    // else below the item as it was when the bar first appeared. Fixed, so a moving
    // diagram (a swinging pendulum) doesn't drag its bar along.
    offsetOf(it) {
      if (Array.isArray(it.bar_offset)) return it.bar_offset;
      let off = this.home.get(it.id);
      if (!off) {
        const box = it.type === "graph" ? { x: it.x, y: it.y, w: it.width, h: it.height } : it.bbox;
        // a diagram's box already holds the room for its bar below the drawing
        const room = it.type === "diagram" ? Diagrams.info.get(it)?.barSpace ?? 0 : 0;
        off = [box.x - it.x, box.y + box.h - room - it.y + (room ? Diagrams.BAR.gap : 6 / this.board.cam.z)];
        this.home.set(it.id, off);
      }
      return off;
    }
    // Drag the bar by its background or its grip; the place is saved with the item.
    makeDraggable(id, bar) {
      bar.el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.target.closest("input, button, .sval")) return;
        const it = this.board.items.get(id);
        if (!it) return;
        e.preventDefault();
        const start = [...this.offsetOf(it)], sx = e.clientX, sy = e.clientY;
        bar.el.setPointerCapture(e.pointerId);
        bar.el.classList.add("dragging");
        bar.drag = start;
        const move = (ev) => {
          const z = this.board.cam.z;
          bar.drag = [start[0] + (ev.clientX - sx) / z, start[1] + (ev.clientY - sy) / z];
          this.place(it, bar);
        };
        const up = () => {
          bar.el.removeEventListener("pointermove", move);
          bar.el.classList.remove("dragging");
          const off = bar.drag;
          bar.drag = null;
          if (off && (off[0] !== start[0] || off[1] !== start[1])) this.board.updateItem(id, { bar_offset: off.map((v) => +v.toFixed(1)) });
        };
        bar.el.addEventListener("pointermove", move);
        bar.el.addEventListener("pointerup", up, { once: true });
        bar.el.addEventListener("pointercancel", up, { once: true });
      });
    }
    place(it, bar) {
      const z = this.board.cam.z;
      const [dx, dy] = bar.drag ?? this.offsetOf(it);
      const [sx, sy] = this.board.worldToScreen(it.x + dx, it.y + dy);
      bar.el.style.left = `${sx}px`;
      bar.el.style.top = `${sy}px`;
      bar.el.style.width = `${it.type === "graph" ? Math.max(220, Math.min(it.width * z, 520)) : Diagrams.BAR.width}px`;
    }
    hasBar(it) {
      if (it.pending) return false; // a step not revealed yet: its sliders appear with it
      return (it.type === "graph" && it.sliders_below) || (it.type === "diagram" && !it.link && it.exprs?.length > 0);
    }
    rowsOf(it) {
      if (!this.hasBar(it)) return [];
      const key = JSON.stringify(it.exprs);
      const hit = this.rowCache.get(it.id);
      if (hit?.key === key) return hit.rows;
      const rows = this.#rows(it);
      this.rowCache.set(it.id, { key, rows });
      return rows;
    }
    #rows(it) {
      let results;
      try { results = GraphEngine.analyze(it); } catch { return []; }
      return results
        .filter((r) => r.kind === "define_var" && !r.error && !it.exprs[r.index].hidden && GraphEngine.classify(it.exprs[r.index].text).slider)
        .map((r) => {
          const e = it.exprs[r.index];
          const name = GraphEngine.classify(e.text).name;
          return { index: r.index, name, value: r.value, s: { min: Math.min(-10, r.value), max: Math.max(10, r.value), step: 0.1, ...(e.slider ?? {}) } };
        });
    }
    sync() {
      const seen = new Set();
      for (const it of this.board.items.values()) {
        const rows = this.rowsOf(it);
        if (!rows.length) continue;
        seen.add(it.id);
        let bar = this.bars.get(it.id);
        const sig = rows.map((r) => `${r.index}:${r.name}:${r.s.min}:${r.s.max}:${r.s.step}`).join("|");
        if (!bar || bar.sig !== sig) {
          if (bar && this.playing?.id === it.id) this.stop();
          bar?.el.remove();
          bar = { el: h("div", { class: "floating sbar" }), sig };
          bar.el.addEventListener("pointerdown", (e) => e.stopPropagation());
          bar.el.addEventListener("wheel", (e) => e.stopPropagation());
          bar.el.title = "Drag to move";
          this.makeDraggable(it.id, bar);
          for (const r of rows) bar.el.append(this.buildRow(it.id, r));
          this.container.appendChild(bar.el);
          this.bars.set(it.id, bar);
        }
        for (const r of rows) {
          const range = bar.el.querySelector(`input[data-i="${r.index}"]`);
          if (range && document.activeElement !== range && +range.value !== r.value) range.value = r.value;
          const val = bar.el.querySelector(`.sval[data-i="${r.index}"]`);
          if (val && !val.classList.contains("editing")) val.textContent = fmt(r.value, 3);
        }
        this.place(it, bar);
      }
      for (const [id, bar] of this.bars) if (!seen.has(id)) {
        if (this.playing?.id === id) this.stop();
        bar.el.remove(); this.bars.delete(id);
        if (!this.board.items.has(id)) { this.home.delete(id); this.rowCache.delete(id); }
      }
    }
    // Sets a slider's value; with grow the slider's range widens to take it.
    setValue(id, r, v, { grow = false } = {}) {
      const it = this.board.items.get(id);
      if (!it) return;
      v = +(+v).toFixed(6);
      const exprs = it.exprs.map((e, k) => {
        if (k !== r.index) return e;
        const out = { ...e, text: `${r.name} = ${v}` };
        if (grow && (v < r.s.min || v > r.s.max)) out.slider = { ...r.s, min: Math.min(r.s.min, v), max: Math.max(r.s.max, v) };
        return out;
      });
      this.board.updateItem(id, { exprs }, { record: false });
      const panel = this.getPanel();
      if (panel?.id === id) panel.refresh();
    }
    buildRow(id, r) {
      const range = h("input", { type: "range", "data-i": r.index, min: r.s.min, max: r.s.max, step: r.s.step, value: r.value });
      range.addEventListener("pointerdown", () => { if (this.playing?.id === id && this.playing.index === r.index) this.stop(); this.board.recordUpdate([id]); });
      let raf = 0;
      range.addEventListener("input", () => {
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; this.setValue(id, r, range.value); });
      });
      const val = h("span", { class: "sval", "data-i": r.index, title: "Click to enter a value" }, fmt(r.value, 3));
      val.addEventListener("click", () => this.editValue(id, r, val));
      const playing = this.playing?.id === id && this.playing.index === r.index;
      const play = h("button", { class: "splay", title: "Play" }, playing ? "⏸" : "▶");
      play.addEventListener("click", () => this.toggle(id, r, play));
      if (playing) this.playing.btn = play;
      return h("div", { class: "srow" }, h("span", { class: "sgrip", title: "Drag to move" }, "⠿"), h("span", { class: "sname" }, r.name), range, val, play);
    }
    // A click on the number turns it into an input: Enter or leaving it sets the value
    // (any expression, e.g. pi/4), Esc cancels.
    editValue(id, r, val) {
      if (val.classList.contains("editing")) return;
      const it = this.board.items.get(id);
      const cur = it ? GraphEngine.variables(it)[r.name] : r.value;
      val.classList.add("editing");
      const inp = h("input", { class: "sedit", type: "text", value: fmt(cur ?? r.value, 6) });
      val.replaceChildren(inp);
      inp.focus(); inp.select();
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        val.classList.remove("editing");
        let v = NaN;
        if (ok) try { v = +math.evaluate(inp.value.replace(/,/g, ".").replace(/π/g, "pi")); } catch {}
        val.textContent = fmt(Number.isFinite(v) ? v : cur ?? r.value, 3);
        if (!Number.isFinite(v)) return;
        if (this.playing?.id === id && this.playing.index === r.index) this.stop();
        this.board.recordUpdate([id]);
        this.setValue(id, r, v, { grow: true });
      };
      inp.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      });
      inp.addEventListener("blur", () => finish(true));
    }
    toggle(id, r, btn) {
      const same = this.playing?.id === id && this.playing.index === r.index;
      this.stop();
      if (same) return;
      btn.textContent = "⏸";
      this.board.recordUpdate([id]);
      let dir = 1;
      const tick = () => {
        const it = this.board.items.get(id);
        if (!it || !this.playing) return;
        const cur = GraphEngine.variables(it)[r.name];
        let v = (Number.isFinite(cur) ? cur : r.s.min) + dir * (r.s.max - r.s.min) / 150;
        if (v > r.s.max) { v = r.s.max; dir = -1; }
        if (v < r.s.min) { v = r.s.min; dir = 1; }
        this.setValue(id, r, +v.toFixed(4));
        this.playing.timer = setTimeout(tick, 40);
      };
      this.playing = { id, index: r.index, btn, timer: setTimeout(tick, 0) };
    }
    stop() {
      if (!this.playing) return;
      clearTimeout(this.playing.timer);
      if (this.playing.btn) this.playing.btn.textContent = "▶";
      this.playing = null;
    }
  }

  window.GraphPanel = GraphPanel;
  window.SliderBars = SliderBars;
})();
