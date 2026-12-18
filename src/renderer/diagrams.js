// Physics diagrams ("diagram" items): ready-made, correctly drawn sketches with
// LaTeX labels that Claude places with one call.
//
//   incline     block on an inclined plane, forces and their components, angle
//   block       free-body diagram: a box with any forces
//   pendulum    thread pendulum with angle, forces, swing
//   spring      mass on a spring (horizontal or vertical), displacement, restoring force
//   pulley      Atwood machine: two masses over a pulley
//   projectile  oblique throw: trajectory, v0 and its components, max height, range
//   circular    circular motion: radius, velocity, centripetal force, ω
//   circuit     a loop of elements (battery, resistor, capacitor, …), parallel groups
//   lens        thin lens: object, image (computed), the three principal rays
//   minkowski   spacetime diagram: x, ct, light lines, the moving frame (x', ct') for β = v/c, events
//
// Linked to a coordinate system (item.link = its id), numeric parameters may be
// expressions in its slider variables, e.g. angle: "phi0*cos(sqrt(g/l)*t)*180/pi",
// and labels may contain {{expr}} placeholders: moving a slider redraws the diagram.
//
// An item is { type: "diagram", kind, x, y, scale, color, params: {...} }.
// Geometry is built in local units (y down), then moved so that the drawing's
// top-left corner is at (x, y).
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
    return e;
  };
  const rad = (d) => (d * Math.PI) / 180;
  const add = (p, q) => [p[0] + q[0], p[1] + q[1]];
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1]];
  const mul = (p, k) => [p[0] * k, p[1] * k];
  const len = (p) => Math.hypot(p[0], p[1]);
  const unit = (p) => { const l = len(p) || 1; return [p[0] / l, p[1] / l]; };
  const perp = (p) => [-p[1], p[0]];
  // a direction given as an angle in degrees, counter-clockwise from "right" (y up)
  const dir = (deg) => [Math.cos(rad(deg)), -Math.sin(rad(deg))];
  const NAMED = { up: 90, down: 270, left: 180, right: 0 };

  const FORCE_COLORS = {
    gravity: "#ef5b5b", normal: "#5aa9f5", friction: "#f39c4a", applied: "#6ccf7f", tension: "#5ad6e0",
    component: "#f28fc4", velocity: "#f5d547", spring: "#6ccf7f", centripetal: "#ef5b5b", acceleration: "#b08cf0",
  };

  // Collects SVG parts and the points/boxes they cover, in local coordinates.
  class Sketch {
    constructor({ ink, s, measure, text, color, vars }) {
      this.ink = ink; this.s = s; this.measure = measure; this.textFn = text; this.color = color; this.vars = vars ?? {};
      this.g = el("g");
      this.pts = [];
      this.texts = [];
      this.lw = Math.max(1.5, 2.5 * Math.sqrt(s));
    }
    cover(...ps) { for (const p of ps) this.pts.push(p); }
    path(ps, { color, w, dash, close, fill, opacity } = {}) {
      const d = ps.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join("") + (close ? "Z" : "");
      this.g.appendChild(el("path", {
        d, fill: fill ?? "none", "fill-opacity": fill ? opacity ?? 0.25 : null, stroke: color ?? this.ink, "stroke-width": w ?? this.lw,
        "stroke-dasharray": dash ? `${this.lw * 3} ${this.lw * 2.5}` : null, "stroke-linecap": "round", "stroke-linejoin": "round",
      }));
      this.cover(...ps);
    }
    raw(d, attrs, coverPts) {
      this.g.appendChild(el("path", { d, fill: "none", stroke: this.ink, "stroke-width": this.lw, "stroke-linecap": "round", "stroke-linejoin": "round", ...attrs }));
      this.cover(...coverPts);
    }
    circle(c, r, { color, fill, w, opacity } = {}) {
      this.g.appendChild(el("circle", { cx: c[0], cy: c[1], r, fill: fill ?? "none", "fill-opacity": fill ? opacity ?? 1 : null, stroke: color ?? this.ink, "stroke-width": w ?? this.lw }));
      this.cover([c[0] - r, c[1] - r], [c[0] + r, c[1] + r]);
    }
    // arrow from p to q with a filled head
    arrow(p, q, { color, w, dash, label, labelSide = 1, double } = {}) {
      const col = color ?? this.ink;
      const d = sub(q, p), l = len(d);
      if (l < 1) return;
      const u = unit(d), hl = Math.min(l * 0.4, 9 + 4 * this.s), hw = hl * 0.45;
      const head = (tip, uu) => {
        const b = sub(tip, mul(uu, hl));
        this.path([tip, add(b, mul(perp(uu), hw)), add(b, mul(perp(uu), -hw))], { color: col, w: 1, close: true, fill: col, opacity: 1 });
      };
      this.path([double ? add(p, mul(u, hl * 0.8)) : p, sub(q, mul(u, hl * 0.8))], { color: col, w, dash });
      head(q, u);
      if (double) head(p, mul(u, -1));
      if (label) {
        // beside the tip, on the side given by labelSide (+1 = left of the direction)
        const side = mul(perp(u), labelSide);
        this.label(label, add(q, mul(side, 4)), unit(add(mul(u, 0.9), mul(side, 0.6))), { color: col });
      }
    }
    // a label just beyond point p in direction d (unit vector); d = [0,0] centres it on p
    label(text, p, d = [0, 0], { color, size } = {}) {
      if (!text) return;
      // live values: "$\varphi = {{phi0*cos(w*t)}}$"
      text = String(text).replace(/\{\{(.+?)\}\}/g, (_, e) => {
        try { const x = math.evaluate(e, { ...this.vars }); return typeof x === "number" ? String(+x.toPrecision(3)) : "?"; } catch { return "?"; }
      });
      const t = { type: "text", text, size: (size ?? 22) * Math.min(1.3, Math.max(0.8, this.s)), color: this.color(color, this.ink), maxWidth: 500 };
      const m = this.measure(t);
      const ext = Math.abs(d[0]) * m.w / 2 + Math.abs(d[1]) * m.h / 2;
      const c = add(p, mul(d, ext + 5));
      t.x = c[0] - m.w / 2; t.y = c[1] - m.h / 2; t.w = m.w; t.h = m.h;
      this.texts.push(text);
      this.g.appendChild(this.textFn(t).node);
      this.cover([t.x, t.y], [t.x + m.w, t.y + m.h]);
    }
    // circular arc around c with radius r from direction a to direction b (unit vectors, shorter way)
    arc(c, r, a, b, { color, label, labelColor } = {}) {
      const p = add(c, mul(a, r)), q = add(c, mul(b, r));
      const cross = a[0] * b[1] - a[1] * b[0];
      const sweep = cross > 0 ? 1 : 0;
      this.raw(`M${p[0]} ${p[1]}A${r} ${r} 0 0 ${sweep} ${q[0]} ${q[1]}`, { stroke: color ?? this.ink, "stroke-width": this.lw * 0.8 }, [p, q]);
      if (label) this.label(label, add(c, mul(unit(add(a, b)), r)), unit(add(a, b)), { color: labelColor ?? color, size: 20 });
    }
    // a line with short hatch strokes on one side (walls, ceilings, ground)
    hatch(p, q, side) {
      this.path([p, q]);
      const u = unit(sub(q, p)), n = mul(unit(side), 12 * Math.sqrt(this.s));
      const steps = Math.max(2, Math.floor(len(sub(q, p)) / 14));
      for (let i = 0; i <= steps; i++) {
        const a = add(p, mul(u, (len(sub(q, p)) * i) / steps));
        this.path([a, add(add(a, n), mul(u, -8 * Math.sqrt(this.s)))], { w: this.lw * 0.6 });
      }
    }
    zigzag(p, q, coils = 8, amp = 11) {
      const u = unit(sub(q, p)), n = perp(u), L = len(sub(q, p)), lead = Math.min(14, L * 0.12);
      const pts = [p, add(p, mul(u, lead))];
      const body = L - 2 * lead;
      for (let i = 0; i < coils * 2; i++) pts.push(add(add(p, mul(u, lead + (body * (i + 0.5)) / (coils * 2))), mul(n, (i % 2 ? -1 : 1) * amp)));
      pts.push(sub(q, mul(u, lead)), q);
      this.path(pts);
    }
    box(c, w, h, { u = [1, 0], fill, label } = {}) {
      const n = perp(u);
      const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(c, add(mul(u, (a * w) / 2), mul(n, (b * h) / 2))));
      this.path(pts, { close: true, fill: fill ?? "#3a3f48", opacity: 0.9 });
      if (label) this.label(label, c, [0, 0]);
    }
  }

  const L = (labels, key, def) => (labels && key in labels ? labels[key] : def);
  const has = (list, k) => (list ?? []).some((f) => (typeof f === "string" ? f : f.kind) === k);

  // ---------------- mechanics ----------------
  function incline(S, p) {
    const s = S.s, a = rad(p.angle ?? 30), lab = p.labels;
    const forces = p.forces ?? ["gravity", "normal", "components"];
    let Lb = 380 * s;
    if (Lb * Math.tan(a) > 260 * s) Lb = (260 * s) / Math.tan(a);
    const A = [0, 0], B = [Lb, 0], C = [Lb, -Lb * Math.tan(a)];
    S.path([A, B, C], { close: true, fill: "#5d6470", opacity: 0.25 });
    S.hatch([-20 * s, 0], [Lb + 30 * s, 0], [0, 1]);
    S.arc(A, 52 * s, [1, 0], unit(sub(C, A)), { label: L(lab, "angle", "$\\alpha$") });
    const u = unit(sub(C, A));
    const nn = [u[1], -u[0]]; // outward normal (up-left of the slope)
    const b = 58 * s, slope = len(sub(C, A));
    const center = add(add(A, mul(u, slope * 0.58)), mul(nn, b / 2));
    S.box(center, b, b, { u, label: L(lab, "mass", "$m$") });
    const Fg = Math.min(100 * s, -center[1] * 0.7); // keep the arrows above the ground
    if (has(forces, "gravity")) S.arrow(center, add(center, [0, Fg]), { color: FORCE_COLORS.gravity, label: L(lab, "gravity", "$\\vec F_G$"), labelSide: 1 });
    if (has(forces, "normal")) S.arrow(add(center, mul(nn, b / 2)), add(add(center, mul(nn, b / 2)), mul(nn, Fg * Math.cos(a))), { color: FORCE_COLORS.normal, label: L(lab, "normal", "$\\vec F_N$") });
    if (has(forces, "components")) {
      S.arrow(center, add(center, mul(u, -Fg * Math.sin(a))), { color: FORCE_COLORS.component, dash: true, label: L(lab, "parallel", "$\\vec F_{G,\\parallel}$"), labelSide: 1 });
      S.arrow(center, add(center, mul(nn, -Fg * Math.cos(a))), { color: FORCE_COLORS.component, dash: true, label: L(lab, "perpendicular", "$\\vec F_{G,\\perp}$"), labelSide: -1 });
      S.arc(center, 40 * s, [0, 1], mul(nn, -1), { color: FORCE_COLORS.component, label: L(lab, "angle2", "$\\alpha$") });
    }
    const contact = sub(center, mul(nn, b / 2));
    if (has(forces, "friction")) S.arrow(add(contact, mul(u, b / 2)), add(add(contact, mul(u, b / 2)), mul(u, Fg * Math.sin(a) * 0.8)), { color: FORCE_COLORS.friction, label: L(lab, "friction", "$\\vec F_R$"), labelSide: -1 });
    if (has(forces, "applied")) S.arrow(add(center, mul(u, b / 2)), add(add(center, mul(u, b / 2)), mul(u, Fg * 0.8)), { color: FORCE_COLORS.applied, label: L(lab, "applied", "$\\vec F$") });
    return { angle_deg: p.angle ?? 30 };
  }

  function block(S, p) {
    const s = S.s, lab = p.labels;
    const w = 90 * s, h = 70 * s;
    const c = [0, 0];
    if (p.ground !== false) S.hatch([-110 * s, h / 2], [110 * s, h / 2], [0, 1]);
    S.box(c, w, h, { label: L(lab, "mass", "$m$") });
    const preset = {
      gravity: { dir: "down", label: "$\\vec F_G$", color: FORCE_COLORS.gravity },
      normal: { dir: "up", label: "$\\vec F_N$", color: FORCE_COLORS.normal },
      friction: { dir: "left", label: "$\\vec F_R$", color: FORCE_COLORS.friction, length: 0.7 },
      applied: { dir: "right", label: "$\\vec F$", color: FORCE_COLORS.applied },
      tension: { dir: 30, label: "$\\vec F_S$", color: FORCE_COLORS.tension },
    };
    const forces = p.forces ?? ["gravity", "normal"];
    for (const f0 of forces) {
      const f = typeof f0 === "string" ? { ...preset[f0], kind: f0 } : { ...(preset[f0.kind] ?? {}), ...f0 };
      if (f.dir === undefined && f.angle === undefined) continue;
      const deg = typeof f.dir === "string" ? NAMED[f.dir] ?? 0 : f.angle ?? f.dir;
      const d = dir(deg);
      // start at the edge of the box in that direction
      const t = Math.min(Math.abs(d[0]) > 1e-6 ? w / 2 / Math.abs(d[0]) : Infinity, Math.abs(d[1]) > 1e-6 ? h / 2 / Math.abs(d[1]) : Infinity);
      const start = f.from === "center" ? c : add(c, mul(d, t));
      const l = (f.length ?? 1) * 110 * s;
      S.arrow(start, add(start, mul(d, l)), { color: S.color(f.color, FORCE_COLORS[f.kind] ?? S.ink), label: L(lab, f.kind, f.label), labelSide: d[1] > 0.5 ? -1 : 1 });
    }
    return {};
  }

  function pendulum(S, p) {
    const s = S.s, lab = p.labels, th = rad(p.angle ?? 30);
    const Lp = p.length > 0 ? Math.max(60, Math.min(700, p.length * (p.px_per_unit ?? 200) * s)) : 250 * s;
    const amp = rad(Math.abs(p.amplitude ?? p.angle ?? 30));
    const forces = p.forces ?? ["gravity", "tension"];
    const P = [0, 0];
    S.hatch([-80 * s, 0], [80 * s, 0], [0, -1]);
    S.path([P, [0, Lp * 1.08]], { dash: true, color: "#8a9099", w: S.lw * 0.7 });
    if (p.swing !== false) {
      const pts = [];
      for (let i = 0; i <= 40; i++) { const t = -amp + (2 * amp * i) / 40; pts.push(add(P, mul([Math.sin(t), Math.cos(t)], Lp))); }
      S.path(pts, { color: "#8a9099", w: S.lw * 0.7, dash: true });
    }
    const ds = [Math.sin(th), Math.cos(th)];
    const bob = add(P, mul(ds, Lp));
    S.path([P, bob]);
    S.label(L(lab, "length", "$l$"), add(mul(bob, 0.55), mul(perp(ds), 4)), perp(ds));
    if (Math.abs(th) > rad(25)) S.arc(P, 70 * s, [0, 1], ds, { label: L(lab, "angle", "$\\varphi$") });
    else {
      // small angle: the label goes beside the vertical, on the other side
      S.arc(P, 70 * s, [0, 1], ds);
      const side = th >= 0 ? -1 : 1;
      S.label(L(lab, "angle", "$\\varphi$"), [side * 6 * s, 62 * s], [side, 0], { size: 20 });
    }
    const r = 15 * s;
    S.circle(bob, r, { fill: "#6c727c" });
    const out = th >= 0 ? 1 : -1; // the side away from the thread
    S.label(L(lab, "mass", "$m$"), add(bob, [out * r, -r * 0.3]), unit([out, -0.3]), { size: 20 });
    const Fg = 120 * s;
    if (has(forces, "gravity")) S.arrow(bob, add(bob, [0, Fg]), { color: FORCE_COLORS.gravity, label: L(lab, "gravity", "$\\vec F_G$"), labelSide: -1 });
    if (has(forces, "tension")) S.arrow(bob, add(bob, mul(ds, -Fg * Math.cos(th))), { color: FORCE_COLORS.tension, label: L(lab, "tension", "$\\vec F_S$"), labelSide: out });
    if (has(forces, "components")) {
      const tang = [-Math.cos(th), Math.sin(th)]; // back towards the rest position
      S.arrow(bob, add(bob, mul(tang, Fg * Math.sin(th))), { color: FORCE_COLORS.component, dash: true, label: L(lab, "restoring", "$\\vec F_R$") });
      S.arrow(bob, add(bob, mul(ds, Fg * Math.cos(th))), { color: FORCE_COLORS.component, dash: true, label: L(lab, "radial", "$\\vec F_{G,\\parallel}$"), labelSide: 1 });
    }
    return {};
  }

  function spring(S, p) {
    const s = S.s, lab = p.labels, vertical = p.orientation === "vertical";
    const e = p.stretch ?? 0.3;
    // build horizontally, then map (vertical: x runs downward)
    const M = vertical ? (q) => [q[1], q[0]] : (q) => q;
    const L0 = 210 * s, m = 60 * s;
    const rest = L0, cur = L0 * (1 + e);
    const wall = (a, b, side) => S.hatch(M(a), M(b), M(side));
    wall([0, -50 * s], [0, 50 * s], [-1, 0]);
    if (!vertical && p.floor !== false) S.hatch([-10 * s, m / 2], [rest + L0 * 0.9 + m, m / 2], [0, 1]);
    // spring from the wall to the mass
    const z = (a, b) => S.zigzag(M(a), M(b), p.coils ?? 9, 11 * s);
    z([0, 0], [cur, 0]);
    S.label(L(lab, "k", "$k$"), M([cur / 2, -16 * s]), M([0, -1]));
    S.box(M([cur + m / 2, 0]), m, m, { label: L(lab, "mass", "$m$") });
    // rest position and displacement
    S.path([M([rest + m / 2, -m * 1.2]), M([rest + m / 2, m * 0.9])], { dash: true, color: "#8a9099", w: S.lw * 0.7 });
    S.path([M([rest + m / 2, -m * 1.5]), M([rest + m / 2, -m * 1.2])], { dash: true, color: "#8a9099", w: S.lw * 0.7 });
    S.label(L(lab, "rest", "$x=0$"), M([rest + m / 2, -m * 1.5]), M([0, -1]), { color: "#c3c8cf", size: 18 });
    if (Math.abs(e) > 0.02) S.arrow(M([rest + m / 2, -m * 1.25]), M([cur + m / 2, -m * 1.25]), { color: FORCE_COLORS.velocity, label: L(lab, "x", "$x$"), labelSide: vertical ? -1 : 1 });
    const forces = p.forces ?? ["spring"];
    if (has(forces, "spring") && Math.abs(e) > 0.02) {
      const y0 = -m / 2 - 12 * s, x0 = e > 0 ? cur + 8 * s : cur + m - 8 * s, d = e > 0 ? -1 : 1;
      S.arrow(M([x0, y0]), M([x0 + d * 100 * s * Math.min(1, Math.abs(e) * 2.5), y0]), { color: FORCE_COLORS.spring, label: L(lab, "spring", "$\\vec F = -k\\vec x$"), labelSide: vertical ? -1 : 1 });
    }
    if (has(forces, "gravity")) {
      const c = [cur + m / 2, 0];
      S.arrow(M([c[0] + m / 2, 0]), M([c[0] + m / 2 + 100 * s, 0]), { color: FORCE_COLORS.gravity, label: L(lab, "gravity", "$\\vec F_G$") });
    }
    return {};
  }

  function pulley(S, p) {
    const s = S.s, lab = p.labels, r = 38 * s;
    const forces = p.forces ?? [];
    S.hatch([-90 * s, -110 * s], [90 * s, -110 * s], [0, -1]);
    S.path([[0, -110 * s], [0, 0]]);
    S.raw(`M${-r} 0A${r} ${r} 0 0 1 ${r} 0`, {}, [[-r, -r], [r, 0]]);
    S.circle([0, 0], r, { fill: "#3a3f48" });
    S.circle([0, 0], 4 * s, { fill: S.ink });
    const h1 = (p.h1 ?? 170) * s, h2 = (p.h2 ?? 240) * s, m1 = 50 * s, m2 = 58 * s;
    S.path([[-r, 0], [-r, h1]]);
    S.path([[r, 0], [r, h2]]);
    const c1 = [-r, h1 + m1 / 2], c2 = [r, h2 + m2 / 2];
    S.box(c1, m1, m1, { label: L(lab, "m1", "$m_1$") });
    S.box(c2, m2, m2, { label: L(lab, "m2", "$m_2$") });
    if (has(forces, "gravity")) {
      S.arrow([c1[0], c1[1] + m1 / 2], [c1[0], c1[1] + m1 / 2 + 90 * s], { color: FORCE_COLORS.gravity, label: L(lab, "g1", "$m_1\\vec g$"), labelSide: -1 });
      S.arrow([c2[0], c2[1] + m2 / 2], [c2[0], c2[1] + m2 / 2 + 110 * s], { color: FORCE_COLORS.gravity, label: L(lab, "g2", "$m_2\\vec g$"), labelSide: 1 });
    }
    if (has(forces, "tension")) {
      S.arrow([c1[0], c1[1] - m1 / 2], [c1[0], c1[1] - m1 / 2 - 70 * s], { color: FORCE_COLORS.tension, label: L(lab, "tension", "$\\vec F_S$"), labelSide: 1 });
      S.arrow([c2[0], c2[1] - m2 / 2], [c2[0], c2[1] - m2 / 2 - 70 * s], { color: FORCE_COLORS.tension, label: L(lab, "tension", "$\\vec F_S$"), labelSide: -1 });
    }
    if (has(forces, "acceleration")) {
      S.arrow([c1[0] - m1, c1[1] + 30 * s], [c1[0] - m1, c1[1] - 40 * s], { color: FORCE_COLORS.acceleration, label: L(lab, "a", "$\\vec a$") });
      S.arrow([c2[0] + m2, c2[1] - 30 * s], [c2[0] + m2, c2[1] + 40 * s], { color: FORCE_COLORS.acceleration, label: L(lab, "a", "$\\vec a$"), labelSide: -1 });
    }
    return {};
  }

  function projectile(S, p) {
    const s = S.s, lab = p.labels;
    const a = rad(p.angle ?? 45), v0 = p.v0 ?? 10, g = p.g ?? 9.81;
    const R = (v0 * v0 * Math.sin(2 * a)) / g, H = (v0 * v0 * Math.sin(a) ** 2) / (2 * g);
    const k = p.px_per_unit ? p.px_per_unit * s : Math.min((460 * s) / R, (300 * s) / H);
    const W = R * k, Hk = H * k;
    S.arrow([-20 * s, 0], [W + 60 * s, 0], { label: L(lab, "xaxis", "$x$"), labelSide: -1 });
    S.arrow([0, 20 * s], [0, -Hk - 60 * s], { label: L(lab, "yaxis", "$y$") });
    const pts = [];
    for (let i = 0; i <= 80; i++) {
      const x = (R * i) / 80, y = x * Math.tan(a) - (g * x * x) / (2 * v0 * v0 * Math.cos(a) ** 2);
      pts.push([x * k, -y * k]);
    }
    S.path(pts, { color: S.color(p.path_color, "#f5d547") });
    const vl = 120 * s, v = mul(dir(p.angle ?? 45), vl);
    S.arrow([0, 0], v, { color: FORCE_COLORS.velocity, label: L(lab, "v0", "$\\vec v_0$") });
    S.arc([0, 0], 46 * s, [1, 0], unit(v), { label: L(lab, "angle", "$\\alpha$") });
    if (p.components !== false) {
      S.arrow([0, 0], [v[0], 0], { color: FORCE_COLORS.component, dash: true, label: L(lab, "v0x", "$v_0\\cos\\alpha$"), labelSide: -1 });
      S.arrow([0, 0], [0, v[1]], { color: FORCE_COLORS.component, dash: true, label: L(lab, "v0y", "$v_0\\sin\\alpha$"), labelSide: -1 });
    }
    const apex = [W / 2, -Hk];
    S.path([apex, [W / 2, 0]], { dash: true, color: "#8a9099", w: S.lw * 0.7 });
    S.label(L(lab, "h", "$h_{\\max}$"), [W / 2, -Hk / 2], [1, 0]);
    if (p.apex_velocity !== false) S.arrow(apex, add(apex, [vl * Math.cos(a), 0]), { color: FORCE_COLORS.velocity, label: L(lab, "v_apex", "$\\vec v_x$") });
    if (p.t !== undefined) {
      const T = (2 * v0 * Math.sin(a)) / g, t = Math.max(0, Math.min(T, p.t));
      const bx = v0 * Math.cos(a) * t, by = v0 * Math.sin(a) * t - (g * t * t) / 2;
      const ball = [bx * k, -by * k];
      S.circle(ball, 9 * s, { fill: "#f2f2f2" });
      const vv = [v0 * Math.cos(a), -(v0 * Math.sin(a) - g * t)];
      S.arrow(ball, add(ball, mul(vv, vl / v0)), { color: FORCE_COLORS.velocity, label: L(lab, "v", "$\\vec v$") });
    }
    S.arrow([0, 34 * s], [W, 34 * s], { double: true, color: "#c3c8cf", w: S.lw * 0.7 });
    S.label(L(lab, "range", "$x_w$"), [W / 2, 34 * s], [0, 1]);
    return { range: +R.toPrecision(5), max_height: +H.toPrecision(5), flight_time: +((2 * v0 * Math.sin(a)) / g).toPrecision(5) };
  }

  function circular(S, p) {
    const s = S.s, lab = p.labels, R = 140 * s, phi = rad(p.angle ?? 40);
    const forces = p.forces ?? ["velocity", "centripetal"];
    S.circle([0, 0], R, { color: "#8a9099", w: S.lw * 0.8 });
    S.circle([0, 0], 3.5 * s, { fill: S.ink });
    const b = [R * Math.cos(phi), -R * Math.sin(phi)];
    S.path([[0, 0], b]);
    S.label(L(lab, "r", "$r$"), mul(b, 0.3), mul(unit(perp(b)), -1));
    S.circle(b, 12 * s, { fill: "#6c727c" });
    const tang = [-Math.sin(phi), -Math.cos(phi)]; // counter-clockwise
    if (has(forces, "velocity")) S.arrow(b, add(b, mul(tang, 110 * s)), { color: FORCE_COLORS.velocity, label: L(lab, "v", "$\\vec v$") });
    if (has(forces, "centripetal")) S.arrow(add(b, mul(unit(b), -12 * s)), add(b, mul(unit(b), -75 * s)), { color: FORCE_COLORS.centripetal, label: L(lab, "F", "$\\vec F_Z$"), labelSide: 1 });
    if (p.omega !== false) {
      const deg = p.angle ?? 40, r0 = 40 * s, a0 = dir(deg + 150), a1 = dir(deg + 240);
      S.arc([0, 0], r0, a0, a1, { color: "#c3c8cf" });
      const tip = mul(a1, r0);
      S.arrow(add(tip, mul([a1[1], -a1[0]], -12 * s)), tip, { color: "#c3c8cf" });
      S.label(L(lab, "omega", "$\\omega$"), mul(dir(deg + 195), r0), dir(deg + 195), { size: 20 });
    }
    return {};
  }

  // ---------------- circuits ----------------
  // Element bodies are drawn in a local frame: along u from -30 to +30, v = outward.
  function element(S, e, at, u, nOut) {
    const s = S.s;
    const P = (a, b) => add(add(at, mul(u, a * s)), mul(nOut, b * s));
    const t = e.type ?? "resistor";
    const ink = S.color(e.color, S.ink);
    const line = (ps, o = {}) => S.path(ps, { color: ink, ...o });
    const wire = (a, b) => line([P(a, 0), P(b, 0)]);
    switch (t) {
      case "resistor": wire(-30, -24); wire(24, 30); line([P(-24, -9), P(24, -9), P(24, 9), P(-24, 9)], { close: true }); break;
      case "capacitor": wire(-30, -6); wire(6, 30); line([P(-6, -17), P(-6, 17)]); line([P(6, -17), P(6, 17)]); break;
      case "inductor": {
        wire(-30, -24); wire(24, 30);
        let d = `M${P(-24, 0).join(" ")}`;
        for (let i = 0; i < 4; i++) { const q = P(-24 + 12 * (i + 1), 0); d += `A${6 * s} ${6 * s} 0 0 1 ${q[0]} ${q[1]}`; }
        S.raw(d, { stroke: ink }, [P(-24, -8), P(24, 8)]);
        break;
      }
      case "battery": wire(-30, -4); wire(4, 30); line([P(-4, -18), P(-4, 18)]); line([P(4, -9), P(4, 9)], { w: S.lw * 2.2 }); S.label("+", P(-12, -14), mul(nOut, -1), { size: 16, color: ink }); break;
      case "source": wire(-30, -16); wire(16, 30); S.circle(P(0, 0), 16 * s, { color: ink }); line([P(-16, 0), P(16, 0)]); break;
      case "ac": {
        wire(-30, -16); wire(16, 30); S.circle(P(0, 0), 16 * s, { color: ink });
        const pts = [];
        for (let i = 0; i <= 16; i++) pts.push(P(-9 + (18 * i) / 16, -6 * Math.sin((2 * Math.PI * i) / 16)));
        line(pts, { w: S.lw * 0.8 });
        break;
      }
      case "lamp": wire(-30, -14); wire(14, 30); S.circle(P(0, 0), 14 * s, { color: ink }); line([P(-10, -10), P(10, 10)]); line([P(-10, 10), P(10, -10)]); break;
      case "switch": wire(-30, -18); wire(18, 30); S.circle(P(-18, 0), 2.5 * s, { fill: ink, color: ink }); S.circle(P(18, 0), 2.5 * s, { fill: ink, color: ink }); line([P(-18, 0), e.closed ? P(18, 0) : P(14, -16)]); break;
      case "ammeter": case "voltmeter": case "meter": {
        wire(-30, -15); wire(15, 30); S.circle(P(0, 0), 15 * s, { color: ink });
        S.label(e.symbol ?? (t === "ammeter" ? "A" : t === "voltmeter" ? "V" : "M"), P(0, 0), [0, 0], { size: 18, color: ink });
        break;
      }
      case "diode": wire(-30, -10); wire(10, 30); line([P(-10, -11), P(10, 0), P(-10, 11)], { close: true }); line([P(10, -11), P(10, 11)]); break;
      default: wire(-30, 30);
    }
    if (e.voltage) {
      S.arrow(P(-24, 30), P(24, 30), { color: FORCE_COLORS.velocity, w: S.lw * 0.8 });
      S.label(e.voltage, P(0, 34), nOut, { color: FORCE_COLORS.velocity, size: 20 });
    }
    const lab = e.label;
    if (lab) S.label(lab, e.voltage ? P(0, -20) : P(0, 20), e.voltage ? mul(nOut, -1) : nOut, { size: 20 });
  }

  function circuit(S, p) {
    const s = S.s;
    const els = (p.elements ?? [{ type: "battery", label: "$U_0$" }, { type: "resistor", label: "$R$" }]).map((e) => (typeof e === "string" ? { type: e } : e));
    const [src, ...rest] = els;
    const sides = { top: [], right: [], bottom: [] };
    const n = rest.length;
    if (n <= 2) sides.top = rest;
    else if (n <= 4) { sides.top = rest.slice(0, Math.ceil(n / 2)); sides.right = rest.slice(Math.ceil(n / 2)); }
    else { const a = Math.ceil(n / 3), b = Math.ceil((n - a) / 2); sides.top = rest.slice(0, a); sides.right = rest.slice(a, a + b); sides.bottom = rest.slice(a + b); }
    const span = (e) => (e.parallel ? 110 : 90) * s;
    const W = Math.max(360 * s, Math.max(...["top", "bottom"].map((k) => sides[k].reduce((t, e) => t + span(e) + 40 * s, 40 * s)))) ;
    const H = Math.max(240 * s, Math.max(span(src) + 80 * s, sides.right.reduce((t, e) => t + span(e) + 40 * s, 40 * s)));
    const corners = { tl: [0, 0], tr: [W, 0], br: [W, H], bl: [0, H] };
    const sideDefs = [
      { key: "left", from: corners.bl, to: corners.tl, out: [-1, 0], list: [src] },
      { key: "top", from: corners.tl, to: corners.tr, out: [0, -1], list: sides.top },
      { key: "right", from: corners.tr, to: corners.br, out: [1, 0], list: sides.right },
      { key: "bottom", from: corners.br, to: corners.bl, out: [0, 1], list: sides.bottom },
    ];
    for (const sd of sideDefs) {
      const Ls = len(sub(sd.to, sd.from)), u = unit(sub(sd.to, sd.from));
      const k = sd.list.length;
      let pos = 0;
      for (let i = 0; i < k; i++) {
        const e = sd.list[i];
        const c = (Ls * (i + 1)) / (k + 1);
        const half = e.parallel ? 45 * s : 30 * s;
        S.path([add(sd.from, mul(u, pos)), add(sd.from, mul(u, c - half))]);
        pos = c + half;
        const at = add(sd.from, mul(u, c));
        if (e.parallel) {
          const m = e.parallel.length, gap = 56 * s;
          const offs = e.parallel.map((_, j) => (j - (m - 1) / 2) * gap);
          for (const sgn of [-1, 1]) {
            const x = add(at, mul(u, sgn * 45 * s));
            S.path([add(x, mul(sd.out, offs[0])), add(x, mul(sd.out, offs[m - 1]))]);
            S.circle(x, 3 * s, { fill: S.ink });
          }
          e.parallel.forEach((b0, j) => {
            const b = typeof b0 === "string" ? { type: b0 } : b0;
            const o = add(at, mul(sd.out, offs[j]));
            S.path([add(o, mul(u, -45 * s)), add(o, mul(u, -30 * s))]);
            S.path([add(o, mul(u, 30 * s)), add(o, mul(u, 45 * s))]);
            element(S, b, o, u, j === m - 1 ? sd.out : mul(sd.out, -1));
          });
        } else element(S, e, at, u, sd.out);
      }
      S.path([add(sd.from, mul(u, pos)), sd.to]);
    }
    if (p.current) {
      const a = [W * 0.12, 0];
      S.arrow(add(a, [-14 * s, 0]), add(a, [16 * s, 0]), { color: FORCE_COLORS.velocity });
      S.label(p.current.includes("$") ? p.current : `$${p.current}$`, a, [0, -1], { color: FORCE_COLORS.velocity, size: 20 });
    }
    return {};
  }

  // ---------------- optics ----------------
  function lens(S, p) {
    const s = S.s, lab = p.labels;
    const f = p.f ?? 3, g = p.g ?? 5, G = p.G ?? 1.5;
    const conv = f > 0;
    const atF = Math.abs(g - f) < 1e-9;
    const b = atF ? Infinity : (f * g) / (g - f), B = atF ? Infinity : (-G * b) / g;
    const finite = Number.isFinite(b) && Math.abs(b) < 40 * Math.abs(f);
    const xmin = Math.min(-g, -Math.abs(f), finite ? b : 0) - 1;
    const xmax = Math.max(Math.abs(f), finite && b > 0 ? b : 0, 2) + 1.5;
    const k = Math.min((560 * s) / (xmax - xmin), 70 * s);
    const X = (x) => x * k, Y = (y) => -y * k;
    const Q = (x, y) => [X(x), Y(y)];
    // rays hit the lens at these heights
    const hits = [G, 0];
    if (Math.abs(g - f) > 1e-9) hits.push((G * f) / (f - g));
    let hmax = Math.max(Math.abs(G), finite ? Math.abs(B) : 0, ...hits.map(Math.abs)) + 0.6;
    hmax = Math.min(hmax, 4 * Math.abs(G) + 1);
    S.path([Q(xmin, 0), Q(xmax, 0)], { color: "#8a9099", w: S.lw * 0.7 });
    // the lens
    const top = Q(0, hmax), bot = Q(0, -hmax), hl = 10 * s;
    S.path([top, bot], { color: "#5ad6e0" });
    const tip = (pt, up) => {
      const d = conv ? (up ? 1 : -1) : up ? -1 : 1;
      S.path([[pt[0] - hl, pt[1] + d * hl], pt, [pt[0] + hl, pt[1] + d * hl]], { color: "#5ad6e0" });
    };
    tip(top, true); tip(bot, false);
    // focal points
    for (const [x, name] of [[-Math.abs(f), conv ? "F" : "F'"], [Math.abs(f), conv ? "F'" : "F"]]) {
      S.circle(Q(x, 0), 3.5 * s, { fill: S.ink });
      S.label(L(lab, name, `$${name}$`), Q(x, 0), [0, 1], { size: 18 });
    }
    // object
    const objCol = S.color(p.object_color, "#6ccf7f"), imgCol = S.color(p.image_color, "#f39c4a"), rayCol = S.color(p.ray_color, "#f5d547");
    S.arrow(Q(-g, 0), Q(-g, G), { color: objCol, label: L(lab, "G", "$G$"), labelSide: 1 });
    // rays: from the tip to the lens at height yh, then through (or away from) the image point
    const right = X(xmax);
    const rays = [G, 0];
    if (Math.abs(g - f) > 1e-9) rays.push((G * f) / (f - g));
    if (finite) {
      const real = b > 0;
      for (const yh of rays) {
        if (Math.abs(yh) > hmax) continue;
        S.path([Q(-g, G), Q(0, yh)], { color: rayCol, w: S.lw * 0.7 });
        const from = Q(0, yh), img = Q(b, B);
        const d = real ? unit(sub(img, from)) : unit(sub(from, img));
        const t = (right - from[0]) / (d[0] || 1e-9);
        S.path([from, add(from, mul(d, Math.max(0, t)))], { color: rayCol, w: S.lw * 0.7 });
        if (!real) S.path([from, img], { color: rayCol, w: S.lw * 0.6, dash: true });
      }
      S.arrow(Q(b, 0), Q(b, B), { color: imgCol, dash: b < 0, label: L(lab, "B", "$B$"), labelSide: 1 });
    } else {
      for (const yh of rays.slice(0, 2)) {
        S.path([Q(-g, G), Q(0, yh)], { color: rayCol, w: S.lw * 0.7 });
        const d = yh === G ? unit(sub(Q(f, 0), Q(0, yh))) : unit(sub(Q(0, 0), Q(-g, G)));
        S.path([Q(0, yh), add(Q(0, yh), mul(d, (right - X(0)) / (d[0] || 1e-9)))], { color: rayCol, w: S.lw * 0.7 });
      }
    }
    // distances g and b below the axis
    if (p.distances !== false) {
      const yd = Y(-Math.max(finite && B < 0 ? -B : 0, 0)) + 34 * s;
      S.arrow([X(-g), yd], [X(0), yd], { double: true, color: "#c3c8cf", w: S.lw * 0.6 });
      S.label(L(lab, "g", "$g$"), [X(-g / 2), yd], [0, 1], { size: 18 });
      if (finite) {
        S.arrow([X(Math.min(0, b)), yd + (b < 0 ? 34 * s : 0)], [X(Math.max(0, b)), yd + (b < 0 ? 34 * s : 0)], { double: true, color: "#c3c8cf", w: S.lw * 0.6 });
        S.label(L(lab, "b", "$b$"), [X(b / 2), yd + (b < 0 ? 34 * s : 0)], [0, 1], { size: 18 });
      }
    }
    const r = (v) => +v.toPrecision(4);
    return finite
      ? { image_distance_b: r(b), image_height_B: r(B), magnification: r(B / G), image: b > 0 ? "real, inverted" : "virtual, upright" }
      : { image: "none (object in the focal plane)" };
  }

  // ---------------- special relativity ----------------
  function minkowski(S, p) {
    const s = S.s, lab = p.labels;
    const b = Math.max(-0.99, Math.min(0.99, p.beta ?? 0.5)), gam = 1 / Math.sqrt(1 - b * b);
    const Lr = p.range ?? 4, k = (420 * s) / Lr;
    const Q = (x, ct) => [x * k, -ct * k];
    const lo = -0.15 * Lr;
    S.arrow(Q(lo, 0), Q(Lr, 0), { label: L(lab, "x", "$x$"), labelSide: -1 });
    S.arrow(Q(0, lo), Q(0, Lr), { label: L(lab, "ct", "$ct$") });
    for (let i = 1; i < Lr; i++) {
      S.path([Q(i, 0), add(Q(i, 0), [0, 5 * s])], { w: S.lw * 0.6 });
      S.path([Q(0, i), add(Q(0, i), [-5 * s, 0])], { w: S.lw * 0.6 });
    }
    // light lines
    S.path([Q(0, 0), Q(Lr * 0.95, Lr * 0.95)], { color: "#f5d547", dash: true, w: S.lw * 0.8 });
    S.path([Q(0, 0), Q(-Lr * 0.15, Lr * 0.15)], { color: "#f5d547", dash: true, w: S.lw * 0.8 });
    S.label(L(lab, "light", "$x = ct$"), Q(Lr * 0.95, Lr * 0.95), unit([1, -1]), { color: "#f5d547", size: 18 });
    // calibration hyperbolas ct² − x² = 1 and x² − ct² = 1
    if (p.hyperbolas !== false) {
      const h1 = [], h2 = [];
      for (let i = 0; i <= 40; i++) { const u = (Math.acosh(Lr) * i) / 40; h1.push(Q(Math.sinh(u), Math.cosh(u))); h2.push(Q(Math.cosh(u), Math.sinh(u))); }
      S.path(h1, { color: "#6c727c", dash: true, w: S.lw * 0.6 });
      S.path(h2, { color: "#6c727c", dash: true, w: S.lw * 0.6 });
    }
    // the moving frame
    const col = "#f39c4a";
    const ctEnd = Math.min(Lr, Lr / Math.max(Math.abs(b), 1e-9)), xEnd = ctEnd;
    S.arrow(Q(0, 0), Q(b * ctEnd, ctEnd), { color: col, label: L(lab, "ct'", "$ct'$") });
    S.arrow(Q(0, 0), Q(xEnd, b * xEnd), { color: col, label: L(lab, "x'", "$x'$"), labelSide: -1 });
    for (let i = 1; i * gam < Lr; i++) {
      const a = Q(gam * b * i, gam * i), c = Q(gam * i, gam * b * i);
      S.circle(a, 2.5 * s, { fill: col, color: col });
      S.circle(c, 2.5 * s, { fill: col, color: col });
    }
    S.label(L(lab, "beta", `$\\beta = ${+b.toFixed(3)},\\ \\gamma = ${+gam.toFixed(3)}$`), Q(lo, Lr), [1, 1], { size: 18 });
    // events, with their coordinates in both frames
    const values = { gamma: +gam.toPrecision(5), events: [] };
    for (const ev of p.events ?? []) {
      const x = ev.x ?? 0, ct = ev.ct ?? 0, E = Q(x, ct);
      const xp = gam * (x - b * ct), ctp = gam * (ct - b * x);
      values.events.push({ label: ev.label, x, ct, x_: +xp.toPrecision(4), ct_: +ctp.toPrecision(4) });
      // dashed lines parallel to the moving axes, to read off x' and ct'
      S.path([E, Q(x, 0)], { color: "#6c727c", dash: true, w: S.lw * 0.5 });
      S.path([E, Q(0, ct)], { color: "#6c727c", dash: true, w: S.lw * 0.5 });
      S.path([E, Q(gam * gam * (x - b * ct), gam * gam * b * (x - b * ct))], { color: col, dash: true, w: S.lw * 0.6 });
      S.path([E, Q(gam * gam * b * (ct - b * x), gam * gam * (ct - b * x))], { color: col, dash: true, w: S.lw * 0.6 });
      S.circle(E, 5 * s, { fill: S.color(ev.color, "#6ccf7f"), color: S.color(ev.color, "#6ccf7f") });
      if (ev.label) S.label(ev.label, E, unit([1, -1]), { color: S.color(ev.color, "#6ccf7f"), size: 20 });
    }
    return values;
  }

  // Parameters given as text are expressions in the linked graph's variables.
  const TEXT_PARAMS = new Set(["kind", "link", "orientation", "forces", "labels", "elements", "current", "events", "path_color", "object_color", "image_color", "ray_color"]);
  function resolveParams(params, vars) {
    const out = {};
    for (const [k, val] of Object.entries(params ?? {})) {
      if (typeof val === "string" && !TEXT_PARAMS.has(k)) {
        try {
          const x = math.evaluate(val, { ...vars });
          out[k] = typeof x === "number" && Number.isFinite(x) ? x : val;
        } catch { out[k] = val; }
      } else out[k] = val;
    }
    return out;
  }

  const KINDS = { incline, block, pendulum, spring, pulley, projectile, circular, circuit, lens, minkowski };
  const info = new WeakMap();

  function render(it, { text, measure, color, vars }) {
    const fn = KINDS[it.kind];
    if (!fn) throw new Error(`Unknown diagram kind "${it.kind}" (${Object.keys(KINDS).join(", ")})`);
    const S = new Sketch({ ink: it.color ?? "#f2f2f2", s: it.scale ?? 1, measure, text, color, vars });
    const params = resolveParams(it.params, vars);
    // expressions that could not be computed (unknown variable, no link)
    const bad = Object.entries(params).filter(([k, x]) => typeof x === "string" && !TEXT_PARAMS.has(k));
    for (const [k] of bad) delete params[k]; // drawn with the default instead
    const values = fn(S, params) ?? {};
    if (bad.length) values.unresolved = bad.map(([k]) => k);
    const xs = S.pts.map((q) => q[0]), ys = S.pts.map((q) => q[1]);
    const minX = Math.min(...xs), minY = Math.min(...ys), maxX = Math.max(...xs), maxY = Math.max(...ys);
    const pad = 6;
    // The drawing's top-left corner sits at (x, y). When slider values move parts of it
    // (bob, arrows, labels), that corner moves too, so keep the local origin where the
    // first drawing put it: the fixed parts (pivot, ground, axes) then stay in place.
    // A real change of the item (its params, kind, scale) places it afresh.
    const sig = JSON.stringify([it.kind, it.scale, it.params]);
    // kept in the item, so it survives saving, reloading and undo (which clone items)
    let anchor = it.anchor;
    if (!anchor || anchor.sig !== sig) anchor = it.anchor = { sig, x: minX, y: minY };
    const ox = it.x - anchor.x + pad, oy = it.y - anchor.y + pad;
    S.g.setAttribute("transform", `translate(${ox.toFixed(2)} ${oy.toFixed(2)})`);
    it.bbox = { x: ox + minX - pad, y: oy + minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad };
    info.set(it, { texts: S.texts, values });
    return S.g;
  }

  window.Diagrams = { render, info, KINDS: Object.keys(KINDS) };
})();
