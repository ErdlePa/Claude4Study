// 3D coordinate systems: graph items with dim: 3. The rows are parsed by graph.js
// (same panel, sliders and errors as in 2D) and drawn here as SVG with a rotatable
// projection and depth sorting.
//
//   z = x^2 - y^2            surface over the x-y plane (also f(x, y) = …)
//   x^2 + y^2 + z^2 = 9      implicit surface (spheres, cylinders, planes: 2x + y - z = 3)
//   (cos(t), sin(t), t/4)    curve; with one of s, t, u, v as parameter. Lines: (1, 0, 2) + t·(1, 1, 0)
//                            written as (1 + t, t, 2); the range comes from {0 <= t <= 1} or the box
//   (u, v, 2 - u - v)        surface with two parameters; plane in parametric form
//   P = (1, 2, 3)            point (with a dashed drop line to the x-y plane)
//   vector(P, Q), segment(P, Q), polygon(A, B, C)
//   revolve(f, 0, 2)         solid of revolution of y = f(x) around the x-axis, with its volume
//   sphere(M, 2)             sphere with centre M and radius 2, with its volume
// Settings: view {x_min … z_max}, azimuth, elevation (degrees), equal_axes, zoom3, x/y/z_label.
(function () {
  const { build, isNum, toNum, fmt, GRAPH_COLORS, el } = GraphEngine._;
  const rad = (d) => (d * Math.PI) / 180;

  function view3(it) {
    const v = { x_min: -5, x_max: 5, y_min: -5, y_max: 5, z_min: -5, z_max: 5, ...(it.view ?? {}) };
    for (const a of ["x", "y", "z"]) if (!(v[`${a}_max`] > v[`${a}_min`])) v[`${a}_max`] = v[`${a}_min`] + 1;
    it.view = v;
    return v;
  }

  function hexRgb(c) {
    const m = /^#([0-9a-f]{6})$/i.exec(c ?? "");
    if (!m) return [90, 169, 245];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const shade = (rgb, f) => `rgb(${rgb.map((c) => Math.round(Math.min(255, c * f))).join(",")})`;

  function render(it, { text }) {
    const { x: X, y: Y, width: W, height: H } = it;
    const v = view3(it);
    const { rows, scope } = build(it);
    const az = rad(it.azimuth ?? 30), elv = rad(it.elevation ?? 22);
    const span = [v.x_max - v.x_min, v.y_max - v.y_min, v.z_max - v.z_min];
    const ctr = [(v.x_max + v.x_min) / 2, (v.y_max + v.y_min) / 2, (v.z_max + v.z_min) / 2];
    const big = Math.max(...span);
    const kk = span.map((s) => 2 / (it.equal_axes ? big : s));
    const S = Math.min(W, H) * 0.3 * (it.zoom3 ?? 1);
    const cosA = Math.cos(az), sinA = Math.sin(az), cosE = Math.cos(elv), sinE = Math.sin(elv);
    // world point -> [screen x, screen y, depth (larger = farther)]
    const P = (p) => {
      const n0 = (p[0] - ctr[0]) * kk[0], n1 = (p[1] - ctr[1]) * kk[1], n2 = (p[2] - ctr[2]) * kk[2];
      const x1 = -n0 * sinA + n1 * cosA;
      const y1 = -(n0 * cosA + n1 * sinA); // into the screen
      const up = y1 * sinE + n2 * cosE;
      const depth = y1 * cosE - n2 * sinE;
      return [X + W / 2 + S * x1, Y + H / 2 - S * up, depth];
    };
    const inBox = (p, tol = 1e-6) =>
      p.every(isNum) && p[0] >= v.x_min - tol * span[0] && p[0] <= v.x_max + tol * span[0] && p[1] >= v.y_min - tol * span[1] &&
      p[1] <= v.y_max + tol * span[1] && p[2] >= v.z_min - tol * span[2] && p[2] <= v.z_max + tol * span[2];
    const fs = Math.max(10, Math.min(18, Math.min(W, H) / 32));
    const lw = Math.max(1.6, Math.min(3.5, Math.min(W, H) / 190));
    const prims = []; // { d: depth, node }
    const add = (depth, node) => prims.push({ d: depth, node });
    const poly = (pts3, attrs) => {
      const q = pts3.map(P);
      const depth = q.reduce((s, a) => s + a[2], 0) / q.length;
      add(depth, el("path", { d: "M" + q.map((a) => `${a[0].toFixed(1)} ${a[1].toFixed(1)}`).join("L") + (attrs.close ? "Z" : ""), ...attrs, close: null }));
    };
    // brightness of a face from its normal (both sides lit)
    const light = [0.35, -0.45, 0.82];
    const lum = (a, b, c) => {
      const u = [0, 1, 2].map((i) => (b[i] - a[i]) * kk[i]), w = [0, 1, 2].map((i) => (c[i] - a[i]) * kk[i]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const l = Math.hypot(...n) || 1;
      return 0.45 + 0.6 * Math.abs((n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / l);
    };
    const face = (pts3, rgb, opacity = 0.88, edges = true) => {
      const f = lum(pts3[0], pts3[1], pts3[2]);
      poly(pts3, edges
        ? { close: true, fill: shade(rgb, f), "fill-opacity": opacity, stroke: shade(rgb, f * 0.8), "stroke-width": 0.5, "stroke-opacity": 0.6 }
        : { close: true, fill: shade(rgb, f), "fill-opacity": opacity, stroke: shade(rgb, f), "stroke-width": 0.6, "stroke-opacity": opacity });
    };

    const g = el("g", { class: "graph graph3d" });
    g.appendChild(el("rect", { x: X, y: Y, width: W, height: H, rx: 6, fill: "#202329", stroke: "#3e434c", "stroke-width": 1.5 }));
    const clipId = `gclip-${it.id}`;
    const cp = el("clipPath", { id: clipId });
    cp.appendChild(el("rect", { x: X, y: Y, width: W, height: H, rx: 6 }));
    g.appendChild(cp);
    const inner = el("g", { "clip-path": `url(#${clipId})` });
    g.appendChild(inner);

    // ---- box and axes ----
    const C = (i, j, k) => [i ? v.x_max : v.x_min, j ? v.y_max : v.y_min, k ? v.z_max : v.z_min];
    if (it.box !== false) {
      const edges = [];
      for (const [a, b] of [[[0, 0, 0], [1, 0, 0]], [[0, 1, 0], [1, 1, 0]], [[0, 0, 1], [1, 0, 1]], [[0, 1, 1], [1, 1, 1]],
        [[0, 0, 0], [0, 1, 0]], [[1, 0, 0], [1, 1, 0]], [[0, 0, 1], [0, 1, 1]], [[1, 0, 1], [1, 1, 1]],
        [[0, 0, 0], [0, 0, 1]], [[1, 0, 0], [1, 0, 1]], [[0, 1, 0], [0, 1, 1]], [[1, 1, 0], [1, 1, 1]]]) edges.push([C(...a), C(...b)]);
      for (const [a, b] of edges) poly([a, b], { stroke: "#3a3f48", "stroke-width": 1, fill: "none" });
    }
    const o = [0, 1, 2].map((i) => Math.min(Math.max(0, [v.x_min, v.y_min, v.z_min][i]), [v.x_max, v.y_max, v.z_max][i]));
    const axisCol = "#aab0b8";
    const labels = el("g", { fill: "#c3c8cf", "font-size": fs, "font-family": "Segoe UI, sans-serif", stroke: "#202329", "stroke-width": 3, "paint-order": "stroke" });
    const names = [it.x_label ?? "x", it.y_label ?? "y", it.z_label ?? "z"];
    const mins = [v.x_min, v.y_min, v.z_min], maxs = [v.x_max, v.y_max, v.z_max];
    // axes: false hides the axes, their names and ticks (the box stays, see box)
    for (let a = 0; a < (it.axes === false ? 0 : 3); a++) {
      const p0 = o.slice(), p1 = o.slice();
      p0[a] = mins[a]; p1[a] = maxs[a];
      // split the axis so depth sorting works along it
      const N = 8;
      for (let k = 0; k < N; k++) {
        const q0 = o.slice(), q1 = o.slice();
        q0[a] = mins[a] + (span[a] * k) / N; q1[a] = mins[a] + (span[a] * (k + 1)) / N;
        poly([q0, q1], { stroke: axisCol, "stroke-width": 1.6, fill: "none" });
      }
      const s0 = P(p0), s1 = P(p1);
      const ux = s1[0] - s0[0], uy = s1[1] - s0[1], l = Math.hypot(ux, uy) || 1;
      const hx = (ux / l) * 9, hy = (uy / l) * 9;
      add(s1[2] - 1e-3, el("path", { d: `M${s1[0]} ${s1[1]}L${s1[0] - hx - hy * 0.5} ${s1[1] - hy + hx * 0.5}L${s1[0] - hx + hy * 0.5} ${s1[1] - hy - hx * 0.5}Z`, fill: axisCol }));
      const t = el("text", { x: s1[0] + (ux / l) * 14, y: s1[1] + (uy / l) * 14 + fs * 0.35, "text-anchor": "middle", "font-style": "italic", "font-size": fs * 1.1 });
      t.textContent = names[a];
      labels.appendChild(t);
      // ticks
      const step = nice(span[a] / 5);
      for (let val = Math.ceil(mins[a] / step) * step; val <= maxs[a] + 1e-9; val += step) {
        if (Math.abs(val) < step * 1e-6) continue;
        const q = o.slice(); q[a] = val;
        const s = P(q);
        const tk = el("text", { x: s[0] + (a === 2 ? -6 : 0), y: s[1] + (a === 2 ? fs * 0.35 : fs + 2), "text-anchor": a === 2 ? "end" : "middle", "font-size": fs * 0.8 });
        tk.textContent = +val.toPrecision(4);
        Object.entries({ fill: "#c3c8cf", "font-family": "Segoe UI, sans-serif", stroke: "#202329", "stroke-width": 3, "paint-order": "stroke" }).forEach(([k2, v2]) => tk.setAttribute(k2, v2));
        add(s[2] - 1e-4, tk); // hidden behind surfaces in front of it
        add(s[2], el("circle", { cx: s[0], cy: s[1], r: 1.6, fill: axisCol }));
      }
    }

    // ---- content ----
    const results = [];
    const colorOf = (r) => r.e.color ?? GRAPH_COLORS[r.i % GRAPH_COLORS.length];
    const ev = (c) => { try { return toNum(c.evaluate(scope)); } catch { return NaN; } };
    const surfaceGrid = (fn, [a0, a1], [b0, b1], n, m, rgb) => {
      const grid = [];
      for (let i = 0; i <= n; i++) {
        grid.push([]);
        for (let j = 0; j <= m; j++) grid[i].push(fn(a0 + ((a1 - a0) * i) / n, b0 + ((b1 - b0) * j) / m));
      }
      for (let i = 0; i < n; i++)
        for (let j = 0; j < m; j++) {
          const q = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
          if (q.every((p) => inBox(p, 0.01))) face(q, rgb);
        }
    };
    const curve = (fn, [t0, t1], col, width = lw, dash) => {
      let prev = null;
      const M = 300;
      for (let k = 0; k <= M; k++) {
        const p = fn(t0 + ((t1 - t0) * k) / M);
        const okp = inBox(p, 0.001) ? p : null;
        if (okp && prev) poly([prev, okp], { stroke: col, "stroke-width": width, fill: "none", "stroke-linecap": "round", "stroke-dasharray": dash ? `${width * 3} ${width * 2}` : null });
        prev = okp;
      }
    };
    const pointMark = (p, col, label) => {
      const s = P(p);
      add(s[2] - 1e-3, el("circle", { cx: s[0], cy: s[1], r: lw * 2.4, fill: col, stroke: "#202329", "stroke-width": 1.2 }));
      if (label) {
        const t = el("text", { x: s[0] + lw * 3.5, y: s[1] - lw * 3, fill: col, "font-size": fs, "font-family": "Segoe UI, sans-serif", stroke: "#202329", "stroke-width": 3, "paint-order": "stroke" });
        t.textContent = label;
        add(s[2] - 2e-3, t);
      }
      if (v.z_min <= 0 && v.z_max >= 0 && Math.abs(p[2]) > 1e-9) {
        const foot = [p[0], p[1], 0];
        curve((t) => [p[0], p[1], p[2] * (1 - t)], [0, 1], col, lw * 0.5, true);
        add(P(foot)[2], el("circle", { cx: P(foot)[0], cy: P(foot)[1], r: lw, fill: col, opacity: 0.6 }));
      }
    };
    const arrow3 = (p, q, col) => {
      curve((t) => p.map((a, i) => a + (q[i] - a) * t * 0.97), [0, 1], col, lw * 1.1);
      const a = P(p), b = P(q), ux = b[0] - a[0], uy = b[1] - a[1], l = Math.hypot(ux, uy) || 1;
      const hx = (ux / l) * lw * 5, hy = (uy / l) * lw * 5;
      add(b[2] - 1e-3, el("path", { d: `M${b[0]} ${b[1]}L${b[0] - hx - hy * 0.5} ${b[1] - hy + hx * 0.5}L${b[0] - hx + hy * 0.5} ${b[1] - hy - hx * 0.5}Z`, fill: col }));
    };
    // implicit surface F(x, y, z) = 0 by marching tetrahedra
    const implicit = (F, rgb) => {
      const n = it.resolution3 ?? 20;
      const gx = (i) => v.x_min + (span[0] * i) / n, gy = (j) => v.y_min + (span[1] * j) / n, gz = (k) => v.z_min + (span[2] * k) / n;
      const val = new Float64Array((n + 1) ** 3);
      const idx = (i, j, k) => (i * (n + 1) + j) * (n + 1) + k;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) val[idx(i, j, k)] = F(gx(i), gy(j), gz(k));
      const corner = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
      const tets = [[0, 5, 1, 6], [0, 1, 2, 6], [0, 2, 3, 6], [0, 3, 7, 6], [0, 7, 4, 6], [0, 4, 5, 6]];
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          for (let k = 0; k < n; k++) {
            const cp = corner.map(([a, b, c]) => [gx(i + a), gy(j + b), gz(k + c)]);
            const cv = corner.map(([a, b, c]) => val[idx(i + a, j + b, k + c)]);
            if (cv.every((x) => x > 0) || cv.every((x) => x <= 0) || !cv.every(isNum)) continue;
            for (const t of tets) {
              const ins = t.filter((q) => cv[q] > 0), outs = t.filter((q) => cv[q] <= 0);
              if (!ins.length || !outs.length) continue;
              const cut = (a, b) => { const f = cv[a] / (cv[a] - cv[b]); return cp[a].map((x, d) => x + (cp[b][d] - x) * f); };
              // planes and other implicit surfaces: see-through, so lines and points stay visible
              const op = it.surface_opacity ?? 0.55;
              if (ins.length === 1) face(outs.map((q) => cut(ins[0], q)), rgb, op, false);
              else if (outs.length === 1) face(ins.map((q) => cut(q, outs[0])), rgb, op, false);
              else face([cut(ins[0], outs[0]), cut(ins[0], outs[1]), cut(ins[1], outs[1]), cut(ins[1], outs[0])], rgb, op, false);
            }
          }
    };

    for (const r of rows) {
      const res = { index: r.i, text: r.e.text, kind: r.kind };
      if (r.error) res.error = r.error;
      if (r.value !== undefined) res.value = r.value;
      if (r.valueText) res.value_text = r.valueText;
      results.push(res);
      if (r.error || r.e.hidden) continue;
      const col = colorOf(r), rgb = hexRgb(col);
      try {
        switch (r.kind) {
          case "fn_xy":
          case "define_fn": {
            if (r.kind === "define_fn" && r.params.length !== 2) break;
            const f = r.kind === "define_fn" ? scope[r.name] : null;
            const n = it.resolution ?? 34;
            surfaceGrid((a, b) => {
              let z;
              if (f) { try { z = toNum(f(a, b)); } catch { z = NaN; } } else { scope.x = a; scope.y = b; z = ev(r.c); }
              return [a, b, z];
            }, [v.x_min, v.x_max], [v.y_min, v.y_max], n, n, rgb);
            break;
          }
          case "surface3": {
            const [p, q] = r.params;
            surfaceGrid((a, b) => { scope[p] = a; scope[q] = b; return r.cs.map(ev); }, r.ranges[0], r.ranges[1], 32, 24, rgb);
            break;
          }
          case "curve3": {
            const [p] = r.params;
            curve((t) => { scope[p] = t; return r.cs.map(ev); }, r.ranges[0], col, lw * 1.2);
            break;
          }
          case "implicit3":
            implicit((x, y, z) => { scope.x = x; scope.y = y; scope.z = z; return ev(r.c); }, rgb);
            break;
          case "point":
          case "define_point":
          case "points": {
            const list = r.kind === "points" ? r.value : [r.value];
            for (const p of list) if (p?.length === 3 && p.every(isNum))
              pointMark(p, col, r.e.show_label === false ? null : r.e.label ?? `${r.name ?? ""}(${p.map((x) => fmt(x, 3)).join(" | ")})`);
            break;
          }
          case "special": {
            if (r.fn === "vector") arrow3(r.pts[0], r.pts[1], col);
            else if (r.fn === "segment") curve((t) => r.pts[0].map((a, i) => a + (r.pts[1][i] - a) * t), [0, 1], col, lw * 1.2);
            else if (r.fn === "polygon") {
              face(r.pts, rgb, 0.45);
              r.pts.forEach((p, k) => { const q = r.pts[(k + 1) % r.pts.length]; curve((t) => p.map((a, i) => a + (q[i] - a) * t), [0, 1], col, lw); });
            } else if (r.fn === "revolve") {
              surfaceGrid((x, th) => { const y = r.f(x); return [x, y * Math.cos(th), y * Math.sin(th)]; }, [r.lo, r.hi], [0, 2 * Math.PI], 30, 36, rgb);
              curve((x) => [x, r.f(x), 0], [r.lo, r.hi], shade(rgb, 1.3), lw * 1.4);
            } else if (r.fn === "sphere") {
              const [mx, my, mz] = r.center, rr = r.radius;
              surfaceGrid((u, w) => [mx + rr * Math.cos(u) * Math.sin(w), my + rr * Math.sin(u) * Math.sin(w), mz + rr * Math.cos(w)], [0, 2 * Math.PI], [0, Math.PI], 36, 18, rgb);
            } else res.error = `${r.fn} is not available in 3D`;
            break;
          }
          case "define_var":
          case "empty":
          case "note":
            break;
          default:
            res.error = `This row is not drawn in 3D (kind ${r.kind})`;
        }
      } catch (err) {
        res.error = String(err?.message ?? err);
      }
    }

    prims.sort((a, b) => b.d - a.d);
    for (const p of prims) inner.appendChild(p.node);
    inner.appendChild(labels);

    // legend (as in 2D)
    if (it.legend === true || it.title) {
      let ly = Y + 8;
      const lx = X + 10, maxW = Math.max(120, W * 0.55);
      if (it.title) {
        const t = text({ type: "text", text: it.title, x: lx, y: ly, size: fs * 1.25, color: "#f2f2f2", maxWidth: W - 20 });
        g.appendChild(t.node);
        ly += t.h + 2;
      }
      if (it.legend === true) {
        for (const r of rows.filter((r) => !r.e.hidden && !["empty", "define_var"].includes(r.kind) && !r.error).slice(0, 8)) {
          const tex = r.kind === "note" ? null : GraphEngine.texOf(r.e.text);
          const extra = r.valueText ? `  ${r.valueText}` : "";
          const label = r.e.label ?? (tex ? `$${tex}$${extra}` : r.text ?? r.e.text);
          const t = text({ type: "text", text: label, x: lx, y: ly, size: fs * 0.95, color: r.kind === "note" ? "#c3c8cf" : colorOf(r), maxWidth: maxW });
          g.appendChild(el("rect", { x: lx - 4, y: ly - 1, width: t.w + 8, height: t.h + 2, rx: 4, fill: "#202329", opacity: 0.82 }));
          g.appendChild(t.node);
          ly += t.h + 2;
        }
        const sliders = rows.filter((r) => r.kind === "define_var" && r.slider && !r.e.hidden && !r.error);
        if (sliders.length) {
          const t = text({ type: "text", text: sliders.map((r) => `$${GraphEngine.texName(r.name)} = ${fmt(r.value, 3)}$`).join("   "), x: lx, y: ly, size: fs * 0.95, color: "#c3c8cf", maxWidth: maxW });
          g.appendChild(el("rect", { x: lx - 4, y: ly - 1, width: t.w + 8, height: t.h + 2, rx: 4, fill: "#202329", opacity: 0.82 }));
          g.appendChild(t.node);
        }
      }
    }
    const hint = el("text", { x: X + W - 8, y: Y + H - 8, "text-anchor": "end", fill: "#6c727c", "font-size": fs * 0.75, "font-family": "Segoe UI, sans-serif" });
    hint.textContent = "drag to rotate";
    g.appendChild(hint);
    it.bbox = { x: X, y: Y, w: W, h: H };
    return { node: g, info: { points: [], results, view: v } };
  }

  function nice(x) {
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    const m = x / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }

  // Fit the z range to the surfaces and curves (x and y stay).
  function fit(it) {
    const v = view3(it);
    const { rows, scope } = build(it);
    const zs = [];
    for (const r of rows) {
      if (r.error || r.e.hidden) continue;
      const ev = (c) => { try { return toNum(c.evaluate(scope)); } catch { return NaN; } };
      if (r.kind === "fn_xy" || (r.kind === "define_fn" && r.params.length === 2)) {
        for (let i = 0; i <= 20; i++)
          for (let j = 0; j <= 20; j++) {
            const a = v.x_min + ((v.x_max - v.x_min) * i) / 20, b = v.y_min + ((v.y_max - v.y_min) * j) / 20;
            let z;
            if (r.kind === "fn_xy") { scope.x = a; scope.y = b; z = ev(r.c); } else { try { z = toNum(scope[r.name](a, b)); } catch { z = NaN; } }
            if (isNum(z)) zs.push(z);
          }
      }
      if (r.kind === "point" || r.kind === "define_point") zs.push(r.value[2]);
      if (r.kind === "curve3") for (let k = 0; k <= 60; k++) { scope[r.params[0]] = r.ranges[0][0] + ((r.ranges[0][1] - r.ranges[0][0]) * k) / 60; const z = ev(r.cs[2]); if (isNum(z)) zs.push(z); }
    }
    if (!zs.length) return;
    zs.sort((a, b) => a - b);
    const lo = Math.min(zs[Math.floor(zs.length * 0.02)], 0), hi = Math.max(zs[Math.ceil(zs.length * 0.98) - 1], 0);
    const pad = (hi - lo || 2) * 0.1;
    v.z_min = lo - pad; v.z_max = hi + pad;
  }

  window.Graph3D = { render, fit, view3 };
})();
