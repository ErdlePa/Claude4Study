// Desmos-style coordinate systems ("graph" items): parsing expressions,
// evaluating them with mathjs and drawing them as SVG in world coordinates.
//
// Expression rows (one per line in the graph's panel), e.g.
//   y = x^2 - 2          f(x) = sin(a x)        a = 1  (slider)
//   x = y^2              r = 1 + cos(θ)          (cos(t), sin(t))   (parametric, t from 0 to 2π)
//   P = (1, 2)           (1, 2), (3, 4)          x^2 + y^2 = 4      y < x + 1
//   f'(x)                y' = x - y   (slope field)                (-y, x)   (vector field)
//   tangent(f, 1)        integral(f, 0, 2)       riemann(f, 0, 2, 6, "mid")
//   vector((2, 1))       segment(P, Q)           polygon((0,0), (2,0), (1,2))
//   y = x^2 {0 <= x <= 2}   (restriction)        "Note text"
//   ode("x'' = -w^2 x - 2 d x'", 1, 0)   ODE solution x(t) through x(0)=1, x'(0)=0 (RK4)
//   ode("y' = x - y", 2, 1)              first order, through y(1)=2  ("phase": plot x' against x)
//   ode("x' = a x - b x y", "y' = c x y - d y", 2, 1, 30)   system: trajectory (x(t), y(t)), t from 0 to 30
//   (0, 1.1), (1, 2.9), (2, 5.2)   fit("linear")    regression through the data points (linear, proportional,
//                                                     quadratic, cubic, exp, power, log), with R²
//   efield((-2, 0, 1), (2, 0, -1), "equipotential")   field lines of point charges (x, y, q)
//   bfield((-2, 0, 1), (2, 0, 1))                     magnetic field lines of straight wires (x, y, I)
//   qwell("box", 1, 4, "prob")   qwell("oscillator", 4)   energy levels and wave functions
// With dim: 3 the same rows describe a 3D plot (see graph3d.js).
// log = log10, ln = natural log (as in Desmos).
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
    return e;
  };
  const GRAPH_COLORS = ["#ef5b5b", "#5aa9f5", "#6ccf7f", "#b08cf0", "#f39c4a", "#f5d547", "#5ad6e0", "#f28fc4"];
  const SPECIALS = new Set(["tangent", "integral", "riemann", "vector", "segment", "polygon", "ode", "fit", "efield", "bfield", "qwell", "revolve", "sphere"]);
  const VARS2 = new Set(["x", "y", "t", "r", "theta"]);
  const VARS3 = new Set(["x", "y", "z", "s", "t", "u", "v"]);
  // 2D or 3D: set at the start of build(); the parser and compiler read it.
  let DIM = 2;
  let VARS = VARS2;
  function setDim(it) {
    DIM = it?.dim === 3 ? 3 : 2;
    VARS = DIM === 3 ? VARS3 : VARS2;
  }
  const FIT_MODELS = ["linear", "proportional", "quadratic", "cubic", "exp", "power", "log"];

  const isNum = (v) => typeof v === "number" && Number.isFinite(v);
  const toNum = (v) => {
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    if (v && typeof v === "object" && typeof v.re === "number") return Math.abs(v.im) < 1e-12 ? v.re : NaN;
    return NaN;
  };
  const fmt = (v, digits = 4) => {
    if (!isNum(v)) return "undefined";
    if (Math.abs(v) < 1e-10) return "0";
    if (Math.abs(v) >= 1e6 || Math.abs(v) < 1e-4) return v.toExponential(3);
    return String(+v.toPrecision(digits + 2));
  };

  // ---------- text helpers ----------
  function normalize(raw) {
    return String(raw ?? "")
      .replace(/π/g, "pi").replace(/[θϑ]/g, "theta").replace(/√/g, "sqrt").replace(/[·×]/g, "*")
      .replace(/[−–]/g, "-").replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/²/g, "^2").replace(/³/g, "^3")
      .replace(/∞/g, "Infinity").replace(/\bln\s*\(/g, "__ln(").replace(/\blg\s*\(/g, "log10(")
      .replace(/\blog\s*\(/g, "log10(").replace(/__ln\(/g, "log(")
      .replace(/\b([A-Za-z]\w*)('+)\s*\(/g, (_, n, q) => `${n}__d${q.length}(`)
      .trim();
  }
  // Index of the bracket matching the one at i (forward for openers).
  function matchClose(s, i) {
    const open = s[i], close = { "(": ")", "[": "]", "{": "}" }[open];
    let d = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === open) d++;
      else if (s[j] === close && --d === 0) return j;
    }
    return -1;
  }
  function matchOpen(s, i) {
    const close = s[i], open = { ")": "(", "]": "[", "}": "{" }[close];
    let d = 0;
    for (let j = i; j >= 0; j--) {
      if (s[j] === close) d++;
      else if (s[j] === open && --d === 0) return j;
    }
    return -1;
  }
  function topSplit(s, sep = ",") {
    const parts = [];
    let d = 0, last = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if ("([{".includes(c)) d++;
      else if (")]}".includes(c)) d--;
      else if (c === sep && d === 0) { parts.push(s.slice(last, i).trim()); last = i + 1; }
    }
    parts.push(s.slice(last).trim());
    return parts;
  }
  function findRelation(s) {
    let d = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if ("([{".includes(c)) d++;
      else if (")]}".includes(c)) d--;
      else if (d === 0 && "<>=".includes(c)) {
        if (c === "=" && (s[i + 1] === "=" || "!<>".includes(s[i - 1] ?? ""))) continue;
        const op = s[i + 1] === "=" && c !== "=" ? c + "=" : c;
        return { index: i, op };
      }
    }
    return null;
  }
  function asTuple(s) {
    s = s.trim();
    if (!s.startsWith("(") || matchClose(s, 0) !== s.length - 1) return null;
    const parts = topSplit(s.slice(1, -1));
    return parts.length === 2 || parts.length === 3 ? parts : null; // 3 parts: 3D points, charges (x, y, q)
  }
  const isNumberLiteral = (s) => /^-?\s*(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(s.trim());

  // ---------- classification of one row ----------
  function classify(raw) {
    let s = normalize(raw);
    if (!s) return { kind: "empty" };
    if (/^["„“']/.test(s) || s.startsWith("//")) return { kind: "note", text: s.replace(/^\/\/\s*|^["„“']|["“']$/g, "").trim() };
    let restrict = null;
    if (s.endsWith("}")) {
      const o = matchOpen(s, s.length - 1);
      if (o > 0) { restrict = s.slice(o + 1, -1).trim(); s = s.slice(0, o).trim(); }
    }
    const rel = findRelation(s);
    if (!rel) {
      const call = /^([a-z]+)\s*\(/i.exec(s);
      if (call && SPECIALS.has(call[1]) && matchClose(s, call[0].length - 1) === s.length - 1)
        return { kind: "special", fn: call[1], args: topSplit(s.slice(call[0].length, -1)), restrict };
      const tuple = asTuple(s);
      if (tuple) return { kind: "tuple", parts: tuple, restrict };
      const list = topSplit(s);
      if (list.length > 1 && list.every(asTuple)) return { kind: "points", items: list.map(asTuple) };
      return { kind: "expr", body: s, restrict };
    }
    const lhs = s.slice(0, rel.index).trim(), rhs = s.slice(rel.index + rel.op.length).trim(), op = rel.op;
    if (!lhs || !rhs) return { kind: "error", error: "Incomplete expression" };
    if (op === "=" && DIM === 3 && /^[xyz]$/.test(lhs)) {
      // z = f(x, y) is a surface; x = …, y = … and anything else with = an implicit surface
      if (lhs === "z" && !/\bz\b/.test(rhs)) return { kind: "fn_xy", body: rhs, restrict };
      return { kind: "relation", lhs, rhs, op, restrict };
    }
    if (op === "=") {
      if (/^(y'|dy\/dx)$/.test(lhs)) return { kind: "slopefield", body: rhs };
      let m;
      // Physics style x(t) = …, y(t) = …, v(t) = …: a function of one variable, drawn with it
      // on the horizontal axis (the variable is renamed to x for plotting).
      if ((m = /^([xyr])\s*\(\s*([A-Za-z]\w*)\s*\)$/.exec(lhs)) && m[2] !== m[1] && m[2] !== "x" && m[2] !== "y")
        return { kind: "fn_x", body: rhs.replace(new RegExp(`\\b${m[2]}\\b`, "g"), "x"), restrict, display: `${m[1]}(${m[2]})`, param: m[2], origBody: rhs };
      if ((m = /^([A-Za-z]\w*)\s*\(([^()]*)\)$/.exec(lhs)) && !VARS.has(m[1]))
        return { kind: "define_fn", name: m[1], params: m[2].split(",").map((p) => p.trim()).filter(Boolean), body: rhs, restrict };
      if (/^[A-Za-z]\w*$/.test(lhs) && !/^[xyr]{2,}$/.test(lhs)) {
        if (lhs === "y") return { kind: "fn_x", body: rhs, restrict, eq: true };
        if (lhs === "x") return { kind: "fn_y", body: rhs, restrict };
        if (lhs === "r") return { kind: "polar", body: rhs, restrict };
        const tuple = asTuple(rhs);
        if (tuple) return { kind: "define_point", name: lhs, parts: tuple };
        return { kind: "define_var", name: lhs, body: rhs, slider: isNumberLiteral(rhs) };
      }
    }
    return { kind: "relation", lhs, rhs, op, restrict };
  }

  // Split products of single-letter variables written without "*" (e.g. "ax" -> "a*x").
  function splitSymbols(s, known) {
    return s.replace(/\b([A-Za-z]{2,})\b(?!\s*\()/g, (w) => {
      if (known.has(w) || w in math || VARS.has(w)) return w;
      const letters = [...w];
      return letters.every((c) => known.has(c) || VARS.has(c) || c === "e") ? `(${letters.join("*")})` : w;
    });
  }
  function freeSymbols(node) {
    const out = new Set();
    node.traverse((n, path, parent) => {
      if (n.isSymbolNode && !(parent?.isFunctionNode && path === "fn")) out.add(n.name);
    });
    return out;
  }

  // ---------- model: classify, define, compile ----------
  function build(it) {
    setDim(it);
    const scope = { e: Math.E, pi: Math.PI };
    const rows = (it.exprs ?? []).map((e, i) => ({ i, e, ...classify(e.text) }));
    const defined = new Set(["e", "pi"]);
    for (const r of rows) if (r.name) defined.add(r.name);
    for (const r of rows) {
      for (const k of ["body", "lhs", "rhs", "restrict"]) if (r[k]) r[k] = splitSymbols(r[k], defined);
      if (r.parts) r.parts = r.parts.map((p) => splitSymbols(p, defined));
      if (r.args) r.args = r.args.map((p) => (/^".*"$/.test(p) ? p : splitSymbols(p, defined)));
      if (r.items) r.items = r.items.map((t) => t.map((p) => splitSymbols(p, defined)));
    }
    const evalIn = (expr, extra) => toValue(math.evaluate(expr, extra ? Object.assign(scope, extra) : scope));
    const toValue = (v) => (v && typeof v.toArray === "function" ? v.toArray() : v);

    // Definitions can refer to each other in any order: evaluate in passes.
    const defs = rows.filter((r) => ["define_var", "define_fn", "define_point"].includes(r.kind));
    let pending = defs.slice();
    for (let pass = 0; pass <= defs.length && pending.length; pass++) {
      const next = [];
      for (const r of pending) {
        try {
          delete r.error; delete r.missing; // from an earlier pass
          if (r.kind === "define_fn") {
            if (r.params.some((p) => !/^[A-Za-z]\w*$/.test(p))) throw new Error("Invalid parameters");
            math.evaluate(`${r.name}(${r.params.join(",")}) = ${r.body}`, scope);
            const node = math.parse(r.body);
            const unknown = [...freeSymbols(node)].filter((n) => !r.params.includes(n) && !(n in scope) && !(n in math) && !defined.has(n));
            if (unknown.length) throw Object.assign(new Error(`Unknown: ${unknown.join(", ")}`), { missing: unknown });
            defineDerivatives(r, node, scope);
            r.ok = true;
          } else if (r.kind === "define_point") {
            const p = r.parts.map((x) => toNum(evalIn(x)));
            if (!p.every(isNum)) throw new Error("Coordinates cannot be computed");
            scope[r.name] = p;
            r.value = p;
            r.ok = true;
          } else {
            const node = math.parse(r.body);
            const syms = [...freeSymbols(node)];
            if (syms.some((n) => n === "x" || n === "y")) throw new Error("A variable cannot depend on x or y");
            const v = toNum(evalIn(r.body));
            if (!isNum(v)) throw new Error("Value cannot be computed");
            scope[r.name] = v;
            r.value = v;
            r.ok = true;
          }
        } catch (err) {
          r.error = err.missing ? `Unknown variable: ${err.missing.join(", ")}` : cleanErr(err);
          r.missing = err.missing ?? missingOf(r, scope);
          next.push(r);
        }
      }
      if (next.length === pending.length) break;
      pending = next;
    }
    for (const r of pending) r.ok = false;

    // Compile everything that gets drawn.
    for (const r of rows) {
      if (r.ok !== undefined || ["empty", "note", "error"].includes(r.kind)) continue;
      try {
        compileRow(r, scope);
      } catch (err) {
        r.error = r.error ?? cleanErr(err);
        r.missing = r.missing ?? missingOf(r, scope);
      }
    }
    // Fits need the data rows, so they come last.
    for (const r of rows) {
      if (r.kind !== "special" || r.fn !== "fit" || r.error) continue;
      try { computeFit(r, rows, scope); } catch (err) { r.error = cleanErr(err); }
    }
    return { rows, scope };
  }
  function cleanErr(err) {
    const m = String(err?.message ?? err);
    if (/Undefined symbol (\w+)/.test(m)) return `Unknown variable: ${RegExp.$1}`;
    if (/Undefined function (\w+)/.test(m)) return `Unknown function: ${RegExp.$1}`;
    return m.replace(/\(char \d+\)/, "").trim();
  }
  function missingOf(r, scope) {
    const out = new Set();
    for (const s of [r.body, r.lhs, r.rhs, ...(r.parts ?? []), ...(r.args ?? [])]) {
      if (!s || /^".*"$/.test(s)) continue;
      try {
        for (const n of freeSymbols(math.parse(s)))
          if (!(n in scope) && !(n in math) && !VARS.has(n) && !(r.params ?? []).includes(n) && /^[A-Za-z]$|^[A-Za-z]_?\d*$/.test(n)) out.add(n);
      } catch {}
    }
    return [...out];
  }
  function defineDerivatives(r, node, scope) {
    if (r.params.length !== 1) return;
    const p = r.params[0];
    const f = scope[r.name];
    let d1 = null, d2 = null;
    try {
      const n1 = math.derivative(node, p);
      d1 = math.compile(n1.toString());
      const n2 = math.derivative(n1, p);
      d2 = math.compile(n2.toString());
    } catch {}
    const num = (fn, k) => (v) => {
      const h = 1e-4 * Math.max(1, Math.abs(v));
      return k === 1 ? (fn(v + h) - fn(v - h)) / (2 * h) : (fn(v + h) - 2 * fn(v) + fn(v - h)) / (h * h);
    };
    const sym = (c) => (v) => toNum(c.evaluate({ ...scope, [p]: v }));
    scope[`${r.name}__d1`] = d1 ? sym(d1) : num((v) => toNum(f(v)), 1);
    scope[`${r.name}__d2`] = d2 ? sym(d2) : num((v) => toNum(f(v)), 2);
  }

  function compileRow(r, scope) {
    const c = (s) => math.compile(s);
    const vars = (s) => [...freeSymbols(math.parse(s))].filter((n) => VARS.has(n) && !(n in scope));
    const unknown = (...ss) => {
      const out = [];
      for (const s of ss)
        for (const n of freeSymbols(math.parse(s))) if (!VARS.has(n) && !(n in scope) && !(n in math)) out.push(n);
      if (out.length) throw Object.assign(new Error(`Unknown variable: ${[...new Set(out)].join(", ")}`), { missing: [...new Set(out)] });
    };
    try {
      if (r.restrict) r.restrictC = topSplit(r.restrict).map(c);
      switch (r.kind) {
        case "expr": {
          unknown(r.body);
          const v = vars(r.body);
          if (v.includes("y") && v.includes("x")) throw new Error("Incomplete equation: = or < is missing");
          if (v.includes("x")) { r.kind = "fn_x"; r.c = c(r.body); }
          else if (v.length) throw new Error(`Depends on ${v.join(", ")}`);
          else { r.kind = "value"; r.value = toNum(math.evaluate(r.body, scope)); }
          break;
        }
        case "fn_xy":
          unknown(r.body);
          r.c = c(r.body);
          break;
        case "fn_x":
          unknown(r.body);
          if (vars(r.body).includes("y")) { Object.assign(r, { kind: "relation", lhs: "y", rhs: r.body, op: "=" }); return compileRow(r, scope); }
          r.c = c(r.body);
          break;
        case "fn_y":
          unknown(r.body);
          if (vars(r.body).includes("x")) { Object.assign(r, { kind: "relation", lhs: "x", rhs: r.body, op: "=" }); return compileRow(r, scope); }
          r.c = c(r.body);
          break;
        case "polar":
          unknown(r.body);
          r.c = c(r.body);
          r.range = rangeOf(r, "theta", scope) ?? [0, 2 * Math.PI];
          break;
        case "relation":
          unknown(r.lhs, r.rhs);
          r.c = c(`(${r.lhs}) - (${r.rhs})`);
          if (DIM === 3) {
            if (r.op !== "=") throw new Error("Inequalities are only drawn in 2D");
            r.kind = "implicit3";
          }
          break;
        case "slopefield":
          unknown(r.body);
          r.c = c(r.body);
          break;
        case "tuple": {
          unknown(...r.parts);
          if (DIM === 2 && r.parts.length !== 2) throw new Error("Points need two coordinates here (three in a 3D coordinate system)");
          if (DIM === 3) {
            if (r.parts.length !== 3) throw new Error("In 3D, points and curves need three coordinates (x, y, z)");
            r.cs = r.parts.map(c);
            const ps = ["s", "t", "u", "v"].filter((n) => r.parts.some((p) => vars(p).includes(n)));
            if (ps.length === 0) {
              r.kind = "point";
              r.value = r.parts.map((p) => toNum(math.evaluate(p, scope)));
            } else {
              r.params = ps.slice(0, 2);
              r.kind = ps.length === 1 ? "curve3" : "surface3";
              const trig = /sin|cos|tan/.test(r.parts.join(" "));
              r.ranges = r.params.map((n, k) => rangeOf({ restrict: r.restrict ? topSplit(r.restrict).find((q) => new RegExp(`\\b${n}\\b`).test(q)) : null }, n, scope)
                ?? (trig ? (k === 0 ? [0, 2 * Math.PI] : [0, Math.PI]) : [-10, 10]));
              r.restrictC = null;
            }
            break;
          }
          const v = new Set(r.parts.flatMap(vars));
          r.cs = r.parts.map(c);
          if (v.has("t")) { r.kind = "parametric"; r.range = rangeOf(r, "t", scope) ?? [0, 2 * Math.PI]; }
          else if (v.has("x") || v.has("y")) r.kind = "vectorfield";
          else {
            r.kind = "point";
            r.value = r.parts.map((p) => toNum(math.evaluate(p, scope)));
            r.draggable = r.parts.every(isNumberLiteral);
          }
          break;
        }
        case "points":
          r.value = r.items.map((t) => t.map((p) => toNum(math.evaluate(p, scope))));
          break;
        case "special":
          compileSpecial(r, scope);
          break;
      }
    } catch (err) {
      if (err.missing) r.missing = err.missing;
      throw err;
    }
  }
  function rangeOf(r, v, scope) {
    if (!r.restrict) return null;
    const m = new RegExp(`^(.+?)<=?\\s*${v}\\s*<=?(.+)$`).exec(r.restrict.replace(/\s+/g, ""));
    if (!m) return null;
    const a = toNum(math.evaluate(m[1], scope)), b = toNum(math.evaluate(m[2], scope));
    if (!isNum(a) || !isNum(b)) return null;
    r.restrictC = null;
    return [a, b];
  }

  // A function of x given as a name ("f") or an expression ("x^2").
  function fnArg(arg, scope) {
    if (/^[A-Za-z]\w*$/.test(arg) && typeof scope[arg] === "function") return (v) => toNum(scope[arg](v));
    const code = math.compile(arg);
    return (v) => { scope.x = v; return toNum(code.evaluate(scope)); };
  }
  function pointArg(arg, scope) {
    const t = asTuple(arg);
    const v = t ? t.map((p) => math.evaluate(p, scope)) : math.evaluate(arg, scope);
    const arr = v && typeof v.toArray === "function" ? v.toArray() : v;
    if (!Array.isArray(arr) || arr.length !== DIM) throw new Error(`Not a point: ${arg}`);
    const p = arr.map(toNum);
    if (!p.every(isNum)) throw new Error(`Point cannot be computed: ${arg}`);
    return p;
  }
  const numArg = (arg, scope) => {
    const v = toNum(math.evaluate(arg, scope));
    if (!isNum(v)) throw new Error(`Not a number: ${arg}`);
    return v;
  };
  function simpson(f, a, b, n = 1000) {
    const h = (b - a) / n;
    let s = f(a) + f(b);
    for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
    return (s * h) / 3;
  }
  function compileSpecial(r, scope) {
    const a = r.args;
    const need = (n) => { if (a.length < n) throw new Error(`${r.fn} needs ${n} arguments`); };
    switch (r.fn) {
      case "tangent": {
        need(2);
        const f = fnArg(a[0], scope), x0 = numArg(a[1], scope);
        const h = 1e-5 * Math.max(1, Math.abs(x0));
        const m = (f(x0 + h) - f(x0 - h)) / (2 * h), y0 = f(x0);
        if (!isNum(m) || !isNum(y0)) throw new Error("Not differentiable at this point");
        const b = y0 - m * x0;
        Object.assign(r, { x0, y0, m, b, value: { m, b } });
        r.valueText = `slope m = ${fmt(m)},  t(x) = ${fmt(m)}·x ${b < 0 ? "−" : "+"} ${fmt(Math.abs(b))}`;
        break;
      }
      case "integral": {
        need(3);
        const f = fnArg(a[0], scope), lo = numArg(a[1], scope), hi = numArg(a[2], scope);
        const v = simpson(f, lo, hi);
        Object.assign(r, { f, lo, hi, value: v, valueText: `= ${fmt(v, 6)}` });
        break;
      }
      case "riemann": {
        need(4);
        const f = fnArg(a[0], scope), lo = numArg(a[1], scope), hi = numArg(a[2], scope);
        const n = Math.max(1, Math.min(500, Math.round(numArg(a[3], scope))));
        const mode = (a[4] ?? '"mid"').replace(/"/g, "").toLowerCase();
        const w = (hi - lo) / n;
        const rects = [];
        let sum = 0;
        for (let k = 0; k < n; k++) {
          const xs = lo + k * w;
          const at = mode.startsWith("l") ? xs : mode.startsWith("r") ? xs + w : xs + w / 2;
          const h = f(at);
          rects.push([xs, h]);
          if (isNum(h)) sum += h * w;
        }
        Object.assign(r, { f, lo, hi, w, rects, mode, value: sum, valueText: `sum = ${fmt(sum, 6)} (n = ${n}, ${mode})` });
        break;
      }
      case "vector": {
        need(1);
        const [p, q] = a.length > 1 ? [pointArg(a[0], scope), pointArg(a[1], scope)] : [Array(DIM).fill(0), pointArg(a[0], scope)];
        const d = q.map((x, i) => x - p[i]), len = Math.hypot(...d);
        Object.assign(r, { pts: [p, q], value: d, valueText: `(${d.map((x) => fmt(x)).join(", ")}),  length ${fmt(len)}` });
        break;
      }
      case "segment": {
        need(2);
        const p = pointArg(a[0], scope), q = pointArg(a[1], scope);
        Object.assign(r, { pts: [p, q], value: Math.hypot(...q.map((x, i) => x - p[i])) });
        r.valueText = `length ${fmt(r.value)}`;
        break;
      }
      case "ode":
        compileOde(r, scope);
        break;
      case "fit": {
        const q = a.find((s) => /^".*"$/.test(s));
        r.model = q ? q.slice(1, -1).toLowerCase() : "linear";
        if (!FIT_MODELS.includes(r.model)) throw new Error(`Unknown model "${r.model}" (${FIT_MODELS.join(", ")})`);
        r.dataArgs = a.filter((s) => !/^".*"$/.test(s));
        break;
      }
      case "efield":
      case "bfield": {
        r.charges = a.filter((s) => !/^".*"$/.test(s)).map((s) => {
          const t = asTuple(s);
          if (!t || t.length !== 3) throw new Error(`${r.fn}: give each ${r.fn === "efield" ? "charge as (x, y, q)" : "wire as (x, y, I)"}`);
          return t.map((p) => numArg(p, scope));
        });
        if (!r.charges.length) throw new Error(`${r.fn} needs at least one ${r.fn === "efield" ? "charge" : "wire"}`);
        r.equi = a.some((s) => /^"(equipotential|potential)"$/.test(s));
        break;
      }
      case "qwell": {
        const kind = (a[0] ?? '"box"').replace(/"/g, "").toLowerCase();
        const nums = a.slice(1).filter((s) => !/^".*"$/.test(s)).map((s) => numArg(s, scope));
        r.prob = a.some((s) => s === '"prob"');
        if (kind === "box") r.well = { kind, L: nums[0] ?? 1, n: Math.max(1, Math.min(10, Math.round(nums[1] ?? 4))) };
        else if (kind === "oscillator") r.well = { kind, n: Math.max(1, Math.min(10, Math.round(nums[0] ?? 4))) };
        else throw new Error('qwell: "box" or "oscillator"');
        if (!(r.well.L > 0) && kind === "box") throw new Error("The box width must be positive");
        r.valueText = kind === "box" ? "Eₙ = n²·E₁" : "Eₙ = (n + ½)·ħω";
        break;
      }
      case "revolve": {
        need(3);
        const f = fnArg(a[0], scope), lo = numArg(a[1], scope), hi = numArg(a[2], scope);
        const vol = Math.PI * simpson((x) => f(x) ** 2, lo, hi);
        Object.assign(r, { f, lo, hi, value: vol, valueText: `V = ${fmt(vol, 6)}` });
        break;
      }
      case "sphere": {
        need(2);
        const m = pointArg(a[0], scope), rad = numArg(a[1], scope);
        Object.assign(r, { center: m, radius: rad, value: (4 / 3) * Math.PI * rad ** 3, valueText: `V = ${fmt((4 / 3) * Math.PI * rad ** 3, 6)}` });
        break;
      }
      case "polygon": {
        need(3);
        const pts = a.map((x) => pointArg(x, scope));
        // area from the sum of cross products (works in 2D and 3D)
        const P3 = pts.map((p) => [p[0], p[1], p[2] ?? 0]);
        const n = [0, 0, 0];
        for (let i = 0; i < P3.length; i++) {
          const [x1, y1, z1] = P3[i], [x2, y2, z2] = P3[(i + 1) % P3.length];
          n[0] += y1 * z2 - z1 * y2; n[1] += z1 * x2 - x1 * z2; n[2] += x1 * y2 - y1 * x2;
        }
        const area = Math.hypot(...n) / 2;
        Object.assign(r, { pts, value: area, valueText: `area ${fmt(area)}` });
        break;
      }
    }
  }

  // ---------- differential equations: ode("x'' = …", x0, v0, t0) ----------
  function compileOde(r, scope) {
    const quoted = r.args.filter((s) => /^".*"$/.test(s)).map((s) => s.slice(1, -1).trim());
    const nums = r.args.filter((s) => !/^".*"$/.test(s)).map((s) => numArg(s, scope));
    const phase = quoted.includes("phase");
    const eqs = quoted.filter((s) => s !== "phase").map((s) => {
      const i = s.indexOf("=");
      const m = /^([A-Za-z]\w*)('+)$/.exec(s.slice(0, i).replace(/\s+/g, ""));
      if (i < 0 || !m) throw new Error(`Write the equation as x'' = … or y' = …, not "${s}"`);
      return { u: m[1], n: m[2].length, rhs: s.slice(i + 1) };
    });
    if (!eqs.length) throw new Error(`ode needs an equation in quotes, e.g. ode("x'' = -x", 1, 0)`);
    const sc = { ...scope };
    // u' on the right-hand side becomes the variable u__v (mathjs names can't contain ')
    const prep = (rhs, names) => {
      let s = rhs;
      for (const u of names) s = s.replace(new RegExp(`\\b${u}'(?!')`, "g"), `${u}__v`);
      if (/'/.test(s)) throw new Error("Only first derivatives may appear on the right-hand side");
      return math.compile(splitSymbols(s, new Set(Object.keys(scope))));
    };
    const ev = (c) => toNum(c.evaluate(sc));
    if (eqs.length === 1) {
      const { u, n, rhs } = eqs[0];
      if (n > 2) throw new Error("Only first and second order equations");
      const t = u === "y" ? "x" : "t";
      if (nums.length < n) throw new Error(n === 2 ? `Give ${u}(0) and ${u}'(0): ode("${u}'' = …", ${u}0, v0)` : `Give the start value: ode("${u}' = …", ${u}0)`);
      const c = prep(rhs, [u]);
      const f = (tv, s) => {
        sc[t] = tv; sc[u] = s[0];
        if (n === 2) sc[`${u}__v`] = s[1];
        return n === 2 ? [s[1], ev(c)] : [ev(c)];
      };
      r.ode = { f, y0: nums.slice(0, n), t0: nums[n] ?? 0, n, phase: phase && n === 2, T: nums[n + 1] };
    } else {
      if (eqs.length > 2 || eqs.some((e) => e.n !== 1)) throw new Error("A system needs two first-order equations");
      if (nums.length < 2) throw new Error(`Give both start values: ode("${eqs[0].u}' = …", "${eqs[1].u}' = …", ${eqs[0].u}0, ${eqs[1].u}0, T)`);
      const names = eqs.map((e) => e.u);
      const cs = eqs.map((e) => prep(e.rhs, names));
      const f = (tv, s) => { sc.t = tv; sc[names[0]] = s[0]; sc[names[1]] = s[1]; return cs.map(ev); };
      r.ode = { f, y0: nums.slice(0, 2), t0: 0, n: 2, phase: true, T: nums[2] ?? 20 };
    }
    // check that it can be evaluated at the start
    const k = r.ode.f(r.ode.t0, r.ode.y0);
    if (!k.every(isNum)) throw new Error("The right-hand side cannot be computed at the start");
  }
  // Runge–Kutta 4 from t0 to t1 in m steps; returns [[t, state], ...]
  function rk4(f, t0, y0, t1, m) {
    const h = (t1 - t0) / m, out = [[t0, y0]];
    let t = t0, y = y0;
    for (let i = 0; i < m; i++) {
      const k1 = f(t, y);
      const k2 = f(t + h / 2, y.map((v, j) => v + (h / 2) * k1[j]));
      const k3 = f(t + h / 2, y.map((v, j) => v + (h / 2) * k2[j]));
      const k4 = f(t + h, y.map((v, j) => v + h * k3[j]));
      y = y.map((v, j) => v + (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]));
      t += h;
      if (!y.every((v) => isNum(v) && Math.abs(v) < 1e8)) break;
      out.push([t, y]);
    }
    return out;
  }
  // Points of an ODE row in graph coordinates for the current view.
  function odePoints(r, v) {
    const o = r.ode;
    if (o.phase) {
      const T = o.T ?? 20;
      return rk4(o.f, o.t0, o.y0, o.t0 + T, 3000).map(([, s]) => [s[0], s[1]]);
    }
    const span = v.x_max - v.x_min;
    const fwd = o.t0 < v.x_max ? rk4(o.f, o.t0, o.y0, v.x_max, Math.max(50, Math.round((1500 * (v.x_max - o.t0)) / span))) : [];
    const back = o.t0 > v.x_min ? rk4(o.f, o.t0, o.y0, v.x_min, Math.max(50, Math.round((1500 * (o.t0 - v.x_min)) / span))) : [];
    return [...back.reverse(), ...fwd].map(([t, s]) => [t, s[0]]);
  }

  // ---------- regression: fit("linear") through the graph's data points ----------
  function solveLinear(A, b) {
    const n = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      if (Math.abs(M[c][c]) < 1e-14) throw new Error("Not enough different data points for this model");
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }
  function polyfit(xs, ys, deg) {
    const A = [], b = [];
    for (let i = 0; i <= deg; i++) {
      A.push([]);
      for (let j = 0; j <= deg; j++) A[i].push(xs.reduce((s, x) => s + x ** (i + j), 0));
      b.push(xs.reduce((s, x, k) => s + ys[k] * x ** i, 0));
    }
    return solveLinear(A, b); // c0 + c1 x + …
  }
  function computeFit(r, rows, scope) {
    let pts = [];
    for (const s of r.dataArgs) {
      const t = asTuple(s);
      if (t) pts.push(t.map((p) => numArg(p, scope)));
      else {
        const src = rows.find((o) => o.name === s);
        if (src?.value) pts.push(...(Array.isArray(src.value[0]) ? src.value : [src.value]));
      }
    }
    if (!r.dataArgs.length)
      for (const o of rows)
        if (!o.error && !o.e.hidden && ["points", "point", "define_point"].includes(o.kind) && Array.isArray(o.value))
          pts.push(...(o.kind === "points" ? o.value : [o.value]));
    pts = pts.filter((p) => isNum(p[0]) && isNum(p[1]));
    const m = r.model;
    const need = { quadratic: 3, cubic: 4, proportional: 1 }[m] ?? 2;
    if (pts.length < need) throw new Error(`fit("${m}") needs at least ${need} data points, e.g. a row (0, 1), (1, 3), (2, 5)`);
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    let f, coef, eq;
    const F = (v) => fmt(v, 4);
    const sgn = (v) => (v < 0 ? " − " : " + ") + F(Math.abs(v));
    if (m === "linear" || m === "quadratic" || m === "cubic") {
      const c = polyfit(xs, ys, { linear: 1, quadratic: 2, cubic: 3 }[m]);
      f = (x) => c.reduce((s, ck, k) => s + ck * x ** k, 0);
      const names = ["a", "b", "c", "d"];
      coef = Object.fromEntries(c.slice().reverse().map((v, k) => [names[k], v]));
      eq = m === "linear" ? `y = ${F(c[1])}·x${sgn(c[0])}`
        : m === "quadratic" ? `y = ${F(c[2])}·x²${sgn(c[1])}·x${sgn(c[0])}`
        : `y = ${F(c[3])}·x³${sgn(c[2])}·x²${sgn(c[1])}·x${sgn(c[0])}`;
    } else if (m === "proportional") {
      const a = xs.reduce((s, x, k) => s + x * ys[k], 0) / xs.reduce((s, x) => s + x * x, 0);
      f = (x) => a * x; coef = { a }; eq = `y = ${F(a)}·x`;
    } else if (m === "exp") {
      if (ys.some((y) => y <= 0)) throw new Error('fit("exp") needs positive y values');
      const c = polyfit(xs, ys.map(Math.log), 1);
      const a = Math.exp(c[0]), b = c[1];
      f = (x) => a * Math.exp(b * x); coef = { a, b }; eq = `y = ${F(a)}·e^(${F(b)}·x)`;
    } else if (m === "power") {
      if (pts.some(([x, y]) => x <= 0 || y <= 0)) throw new Error('fit("power") needs positive x and y values');
      const c = polyfit(xs.map(Math.log), ys.map(Math.log), 1);
      const a = Math.exp(c[0]), b = c[1];
      f = (x) => a * x ** b; coef = { a, b }; eq = `y = ${F(a)}·x^${F(b)}`;
    } else {
      if (xs.some((x) => x <= 0)) throw new Error('fit("log") needs positive x values');
      const c = polyfit(xs.map(Math.log), ys, 1);
      f = (x) => c[1] * Math.log(x) + c[0]; coef = { a: c[1], b: c[0] }; eq = `y = ${F(c[1])}·ln(x)${sgn(c[0])}`;
    }
    const mean = ys.reduce((s, y) => s + y, 0) / ys.length;
    const ssTot = ys.reduce((s, y) => s + (y - mean) ** 2, 0), ssRes = ys.reduce((s, y, k) => s + (y - f(xs[k])) ** 2, 0);
    const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 1;
    Object.assign(r, { fitFn: f, value: { ...Object.fromEntries(Object.entries(coef).map(([k, v]) => [k, +v.toPrecision(6)])), r2: +r2.toFixed(5), n: pts.length } });
    r.valueText = `${eq},  R² = ${r2.toFixed(4)}`;
  }

  // ---------- fields of point charges and wires ----------
  // Line segments where f(x, y) = level, on an nx × ny grid over the view (marching squares).
  function contourSegments(f, level, v, nx, ny) {
    const vals = [];
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) vals.push(f(v.x_min + ((v.x_max - v.x_min) * i) / nx, v.y_max - ((v.y_max - v.y_min) * j) / ny) - level);
    const segs = [];
    const at = (i, j) => vals[j * (nx + 1) + i];
    const gx = (i) => v.x_min + ((v.x_max - v.x_min) * i) / nx, gy = (j) => v.y_max - ((v.y_max - v.y_min) * j) / ny;
    const lerp = (a, b) => a / (a - b);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1);
        if (![a, b, c, d].every(isNum)) continue;
        if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d)) > 1e5) continue;
        const p = [];
        if ((a > 0) !== (b > 0)) p.push([gx(i + lerp(a, b)), gy(j)]);
        if ((b > 0) !== (c > 0)) p.push([gx(i + 1), gy(j + lerp(b, c))]);
        if ((d > 0) !== (c > 0)) p.push([gx(i + lerp(d, c)), gy(j + 1)]);
        if ((a > 0) !== (d > 0)) p.push([gx(i), gy(j + lerp(a, d))]);
        for (let k = 0; k + 1 < p.length; k += 2) segs.push([p[k], p[k + 1]]);
      }
    return segs;
  }
  const arrowHead = (x, y, ux, uy, size) =>
    `M${x + ux * size} ${y + uy * size}L${x - ux * size * 0.6 - uy * size * 0.6} ${y - uy * size * 0.6 + ux * size * 0.6}L${x - ux * size * 0.6 + uy * size * 0.6} ${y - uy * size * 0.6 - ux * size * 0.6}Z`;

  function hermite(n, x) {
    let h0 = 1, h1 = 2 * x;
    if (n === 0) return h0;
    for (let k = 1; k < n; k++) [h0, h1] = [h1, 2 * x * h1 - 2 * k * h0];
    return h1;
  }

  // Variable names in LaTeX: phi0 -> \varphi_{0}, v0 -> v_{0}, omega -> \omega
  const GREEK = new Set(["alpha", "beta", "gamma", "delta", "epsilon", "eta", "theta", "kappa", "lambda", "mu", "nu", "rho", "sigma", "tau", "phi", "chi", "psi", "omega", "Delta", "Omega", "Phi"]);
  function texName(n) {
    const m = /^([A-Za-z]+?)_?(\d*)$/.exec(n);
    if (!m) return n.replace(/_/g, "\\_");
    const base = GREEK.has(m[1]) ? `\\${m[1] === "phi" ? "varphi" : m[1] === "epsilon" ? "varepsilon" : m[1]}` : m[1].length > 1 ? `\\mathrm{${m[1]}}` : m[1];
    return m[2] ? `${base}_{${m[2]}}` : base;
  }

  // ---------- LaTeX for the legend and the panel ----------
  function texOf(text) {
    const r = classify(text);
    const T = (s) => {
      try {
        return math.parse(s).toTex({ parenthesis: "auto", implicit: "hide" })
          .replace(/\\mathrm\{(\w+?)\\?_\\?_d(\d)\}/g, (_, n, k) => n + "'".repeat(+k))
          .replace(/(\w+?)__d(\d)/g, (_, n, k) => n + "'".repeat(+k))
          .replace(/\\mathrm\{log10\}|\\log_\{10\}/g, "\\log")
          .replace(/\\mathrm\{([A-Za-z])\}/g, "$1")
          .replace(/\b([A-Za-z])\\_(\w+)/g, "$1_{$2}")
          .replace(/\\mathrm\{([A-Za-z]+\d+)\}/g, (_, n) => texName(n))
          .replace(/(^|[^\\A-Za-z])([A-Za-z]{2,}\d+|(?:alpha|beta|gamma|delta|lambda|mu|rho|sigma|tau|phi|omega)\d*)(?![A-Za-z({])/g, (w, pre, n) => pre + texName(n))
          .replace(/\\mathrm\{([A-Za-z]+)\}/g, (w, n) => (GREEK.has(n) ? texName(n) : w));
      } catch { return `\\text{${s.replace(/[\\{}$&#^_%~]/g, "")}}`; }
    };
    const R = { "=": "=", "<": "<", ">": ">", "<=": "\\le", ">=": "\\ge" };
    const restr = r.restrict ? `\\;\\{${T(r.restrict.split(",")[0])}\\}` : "";
    switch (r.kind) {
      case "empty": return "";
      case "note": return null;
      case "error": return null;
      case "special": {
        const a = r.args.map((x) => (/^[A-Za-z]\w*$/.test(x) ? x : asTuple(x) ? `(${asTuple(x).map(T).join(",")})` : T(x)));
        if (r.fn === "tangent") return `\\text{tangent to }${a[0]}\\text{ at }x=${a[1]}`;
        if (r.fn === "integral") return `\\int_{${a[1]}}^{${a[2]}} ${/^[A-Za-z]\w*$/.test(r.args[0]) ? a[0] + "(x)" : a[0]}\\,dx`;
        if (r.fn === "riemann") return `\\text{Riemann sum } n=${a[3]}`;
        if (r.fn === "vector") return `\\vec{v}=${a.length > 1 ? `\\overrightarrow{${a[0]}${a[1]}}` : a[0]}`;
        if (r.fn === "segment") return `\\overline{${a[0]}${a[1]}}`;
        if (r.fn === "fit") return `\\text{fit (${(r.args.find((x) => /^".*"$/.test(x)) ?? '"linear"').slice(1, -1)})}`;
        if (r.fn === "efield") return `\\vec E\\text{ field of } ${r.args.filter((x) => !/^"/.test(x)).length} \\text{ charges}`;
        if (r.fn === "bfield") return `\\vec B\\text{ field of } ${r.args.filter((x) => !/^"/.test(x)).length} \\text{ wires}`;
        if (r.fn === "qwell") return /oscillator/.test(r.args[0] ?? "") ? "\\text{harmonic oscillator}" : "\\text{infinite potential well}";
        if (r.fn === "revolve") return `\\text{solid of revolution of } ${a[0]} \\text{ on } [${a[1]}, ${a[2]}]`;
        if (r.fn === "sphere") return `\\text{sphere around } ${a[0]},\\ r = ${a[1]}`;
        if (r.fn === "ode") {
          const eq = r.args.filter((x) => /^".*"$/.test(x) && x !== '"phase"').map((x) => {
            const s = x.slice(1, -1), i = s.indexOf("=");
            const rhs = T(s.slice(i + 1).replace(/\b([A-Za-z])'/g, "PRIME$1")).replace(/\\mathrm\{PRIME(\w)\}|PRIME(\w)/g, (_, a1, a2) => `${a1 ?? a2}'`);
            return `${s.slice(0, i).trim()} = ${rhs}`;
          });
          return eq.join(",\\ ");
        }
        return `\\text{Polygon } ${a.join(",")}`;
      }
      case "tuple": return `\\left(${r.parts.map(T).join(",\\ ")}\\right)${restr}`;
      case "points": return r.items.map((t) => `(${t.map(T).join(",")})`).join(",\\ ");
      case "slopefield": return `y' = ${T(r.body)}`;
      case "define_fn": return `${r.name}(${r.params.join(",")}) = ${T(r.body)}${restr}`;
      case "define_point": return `${r.name} = \\left(${r.parts.map(T).join(",\\ ")}\\right)`;
      case "define_var": return `${T(r.name)} = ${T(r.body)}`;
      case "fn_x": return r.display ? `${r.display} = ${T(r.origBody)}${restr}` : `y = ${T(r.body)}${restr}`;
      case "fn_y": return `x = ${T(r.body)}${restr}`;
      case "polar": return `r = ${T(r.body)}${restr}`;
      case "relation": return `${T(r.lhs)} ${R[r.op]} ${T(r.rhs)}${restr}`;
      default: return `${T(r.body)}${restr}`;
    }
  }

  // ---------- axes ----------
  function niceStep(range, target) {
    const raw = range / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    const m = n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10;
    return { step: m * mag, minor: (m * mag) / (m === 2 ? 4 : 5) };
  }
  function piLabel(v) {
    const k = v / Math.PI;
    for (const d of [1, 2, 3, 4, 6]) {
      const n = Math.round(k * d);
      if (Math.abs(k * d - n) < 1e-6) {
        if (n === 0) return "0";
        const num = Math.abs(n) === 1 ? "π" : `${Math.abs(n)}π`;
        return `${n < 0 ? "−" : ""}${num}${d > 1 ? "/" + d : ""}`;
      }
    }
    return fmt(v, 3);
  }
  const tickLabel = (v, step) => {
    if (Math.abs(v) < step * 1e-6) return "0";
    const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const s = Math.abs(v) >= 1e6 || (Math.abs(v) < 1e-4) ? v.toExponential(1) : v.toFixed(Math.min(8, digits));
    return s.replace("-", "−");
  };

  // Keep 1:1 scaling when the graph asks for equal axes.
  function viewOf(it) {
    const v = { x_min: -10, x_max: 10, y_min: -7, y_max: 7, ...(it.view ?? {}) };
    if (!(v.x_max > v.x_min)) v.x_max = v.x_min + 1;
    if (!(v.y_max > v.y_min)) v.y_max = v.y_min + 1;
    if (it.equal_axes) {
      const yr = ((v.x_max - v.x_min) * it.height) / it.width;
      const cy = (v.y_min + v.y_max) / 2;
      v.y_min = cy - yr / 2;
      v.y_max = cy + yr / 2;
    }
    it.view = v;
    return v;
  }

  // ---------- rendering ----------
  function render(it, { text }) {
    if (it.dim === 3) return Graph3D.render(it, { text });
    const { x: X, y: Y, width: W, height: H } = it;
    const v = viewOf(it);
    const { rows, scope } = build(it);
    const sx = W / (v.x_max - v.x_min), sy = H / (v.y_max - v.y_min);
    const px = (a) => X + (a - v.x_min) * sx;
    const py = (b) => Y + (v.y_max - b) * sy;
    const fs = Math.max(10, Math.min(20, Math.min(W, H) / 30));
    const lw = Math.max(2, Math.min(4, Math.min(W, H) / 170));
    const g = el("g", { class: "graph" });
    const clipId = `gclip-${it.id}`;
    const cp = el("clipPath", { id: clipId });
    cp.appendChild(el("rect", { x: X, y: Y, width: W, height: H, rx: 6 }));
    g.appendChild(cp);
    g.appendChild(el("rect", { x: X, y: Y, width: W, height: H, rx: 6, fill: "#202329", stroke: "#3e434c", "stroke-width": 1.5 }));
    const inner = el("g", { "clip-path": `url(#${clipId})` });
    g.appendChild(inner);

    // grid
    const xt = it.x_pi ? { step: it.x_step ?? Math.PI / 2, minor: (it.x_step ?? Math.PI / 2) / 2 } : it.x_step ? { step: it.x_step, minor: it.x_step / 5 } : niceStep(v.x_max - v.x_min, W / 100);
    const yt = it.y_step ? { step: it.y_step, minor: it.y_step / 5 } : niceStep(v.y_max - v.y_min, H / 90);
    const lines = (step, from, to) => {
      const out = [];
      if ((to - from) / step > 400) return out;
      for (let k = Math.ceil(from / step); k * step <= to; k++) out.push(k * step);
      return out;
    };
    if (it.grid !== false) {
      const minor = el("g", { stroke: "#2b2f36", "stroke-width": 1 });
      const major = el("g", { stroke: "#3a3f48", "stroke-width": 1.2 });
      for (const a of lines(xt.minor, v.x_min, v.x_max)) minor.appendChild(el("line", { x1: px(a), y1: Y, x2: px(a), y2: Y + H }));
      for (const b of lines(yt.minor, v.y_min, v.y_max)) minor.appendChild(el("line", { x1: X, y1: py(b), x2: X + W, y2: py(b) }));
      for (const a of lines(xt.step, v.x_min, v.x_max)) major.appendChild(el("line", { x1: px(a), y1: Y, x2: px(a), y2: Y + H }));
      for (const b of lines(yt.step, v.y_min, v.y_max)) major.appendChild(el("line", { x1: X, y1: py(b), x2: X + W, y2: py(b) }));
      inner.appendChild(minor);
      inner.appendChild(major);
    }
    // axes
    const axisC = "#aab0b8";
    const ay = Math.min(Y + H - 1, Math.max(Y + 1, py(0)));
    const ax = Math.min(X + W - 1, Math.max(X + 1, px(0)));
    const axes = el("g", { stroke: axisC, "stroke-width": 1.8 });
    axes.appendChild(el("line", { x1: X, y1: ay, x2: X + W, y2: ay }));
    axes.appendChild(el("line", { x1: ax, y1: Y, x2: ax, y2: Y + H }));
    axes.appendChild(el("path", { d: `M${X + W - 10} ${ay - 5} L${X + W} ${ay} L${X + W - 10} ${ay + 5}`, fill: "none" }));
    axes.appendChild(el("path", { d: `M${ax - 5} ${Y + 10} L${ax} ${Y} L${ax + 5} ${Y + 10}`, fill: "none" }));
    if (it.axes !== false) inner.appendChild(axes);
    const labels = el("g", { fill: "#c3c8cf", "font-size": fs, "font-family": "Segoe UI, sans-serif", stroke: "#202329", "stroke-width": 3, "paint-order": "stroke" });
    const below = ay + fs + 4 < Y + H;
    for (const a of lines(xt.step, v.x_min, v.x_max)) {
      if (Math.abs(px(a) - ax) < 2 || px(a) > X + W - fs * 1.5) continue;
      const t = el("text", { x: px(a), y: below ? ay + fs + 3 : ay - 5, "text-anchor": "middle" });
      t.textContent = it.x_pi ? piLabel(a) : tickLabel(a, xt.step);
      labels.appendChild(t);
    }
    const left = ax - 6 > X + fs * 2;
    for (const b of lines(yt.step, v.y_min, v.y_max)) {
      if (Math.abs(py(b) - ay) < 2 || py(b) < Y + fs) continue;
      const t = el("text", { x: left ? ax - 6 : ax + 6, y: py(b) + fs * 0.35, "text-anchor": left ? "end" : "start" });
      t.textContent = tickLabel(b, yt.step);
      labels.appendChild(t);
    }
    if (Math.abs(ax - px(0)) < 1 && Math.abs(ay - py(0)) < 1) {
      const o = el("text", { x: ax - 5, y: ay + fs + 2, "text-anchor": "end" });
      o.textContent = "0";
      labels.appendChild(o);
    }
    const xl = el("text", { x: X + W - 6, y: ay - 8, "text-anchor": "end", "font-style": "italic" });
    xl.textContent = it.x_label ?? "x";
    const yl = el("text", { x: ax + 9, y: Y + fs + 4, "font-style": "italic" });
    yl.textContent = it.y_label ?? "y";
    labels.append(xl, yl);
    if (it.axes !== false) inner.appendChild(labels);

    // content
    const content = el("g", { class: "curves", fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" });
    inner.appendChild(content);
    const points = [];
    const results = [];
    const span = v.y_max - v.y_min, spanX = v.x_max - v.x_min;
    const ok = (r) => {
      if (!r.restrictC) return true;
      for (const c of r.restrictC) { try { if (!c.evaluate(scope)) return false; } catch { return false; } }
      return true;
    };
    const ev = (c) => { try { return toNum(c.evaluate(scope)); } catch { return NaN; } };
    const pathFrom = (pts, jumpLimit) => {
      let d = "", pen = false, prev = null;
      for (const p of pts) {
        const good = p && isNum(p[0]) && isNum(p[1]);
        if (!good) { pen = false; prev = null; continue; }
        const qx = Math.max(X - W, Math.min(X + 2 * W, p[0])), qy = Math.max(Y - H, Math.min(Y + 2 * H, p[1]));
        if (pen && prev && jumpLimit && Math.abs(qy - prev[1]) > jumpLimit) pen = false;
        d += `${pen ? "L" : "M"}${qx.toFixed(2)} ${qy.toFixed(2)} `;
        pen = true;
        prev = [qx, qy];
      }
      return d;
    };
    const colorOf = (r) => r.e.color ?? GRAPH_COLORS[r.i % GRAPH_COLORS.length];
    const N = Math.round(Math.max(400, Math.min(1400, W * 1.6)));

    // implicit-curve grid
    const gridValues = (c, nx, ny, r) => {
      const vals = new Float64Array((nx + 1) * (ny + 1));
      for (let j = 0; j <= ny; j++) {
        scope.y = v.y_max - (j / ny) * span;
        for (let i = 0; i <= nx; i++) {
          scope.x = v.x_min + (i / nx) * spanX;
          vals[j * (nx + 1) + i] = r && r.restrictC && !ok(r) ? NaN : ev(c);
        }
      }
      return vals;
    };
    const contour = (vals, nx, ny) => {
      let d = "";
      const cw = W / nx, ch = H / ny;
      const at = (i, j) => vals[j * (nx + 1) + i];
      const lerp = (a, b) => (Math.abs(a - b) < 1e-300 ? 0.5 : a / (a - b));
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), e = at(i, j + 1);
          if (![a, b, c, e].every(isNum)) continue;
          const pts = [];
          const x0 = X + i * cw, y0 = Y + j * ch;
          if ((a > 0) !== (b > 0)) pts.push([x0 + lerp(a, b) * cw, y0]);
          if ((b > 0) !== (c > 0)) pts.push([x0 + cw, y0 + lerp(b, c) * ch]);
          if ((e > 0) !== (c > 0)) pts.push([x0 + lerp(e, c) * cw, y0 + ch]);
          if ((a > 0) !== (e > 0)) pts.push([x0, y0 + lerp(a, e) * ch]);
          // skip asymptotes (huge values with a sign change)
          const big = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(e));
          if (big > 1e6) continue;
          for (let k = 0; k + 1 < pts.length; k += 2)
            d += `M${pts[k][0].toFixed(2)} ${pts[k][1].toFixed(2)}L${pts[k + 1][0].toFixed(2)} ${pts[k + 1][1].toFixed(2)}`;
        }
      return d;
    };

    for (const r of rows) {
      const res = { index: r.i, text: r.e.text, kind: r.kind };
      if (r.error) res.error = r.error;
      if (r.missing?.length) res.missing = r.missing;
      if (r.value !== undefined) res.value = r.value;
      if (r.valueText) res.value_text = r.valueText;
      results.push(res);
      if (r.error || r.e.hidden) continue;
      const col = colorOf(r);
      try {
        switch (r.kind) {
          case "fn_x":
          case "define_fn": {
            let fn;
            if (r.kind === "define_fn") {
              if (r.params.length !== 1) break; // f(x), v(t), … : the parameter runs along the horizontal axis
              const f = scope[r.name];
              fn = (a) => { try { return toNum(f(a)); } catch { return NaN; } };
            } else fn = (a) => ev(r.c);
            const pts = [];
            for (let k = 0; k <= N; k++) {
              const a = v.x_min + (spanX * k) / N;
              scope.x = a;
              const b = ok(r) ? fn(a) : NaN;
              pts.push(isNum(b) ? [px(a), py(b)] : null);
            }
            content.appendChild(el("path", { d: pathFrom(pts, H * 1.5), stroke: col, "stroke-width": lw }));
            break;
          }
          case "fn_y": {
            const pts = [];
            for (let k = 0; k <= N; k++) {
              const b = v.y_min + (span * k) / N;
              scope.y = b;
              const a = ok(r) ? ev(r.c) : NaN;
              pts.push(isNum(a) ? [px(a), py(b)] : null);
            }
            content.appendChild(el("path", { d: pathFrom(pts, W * 1.5), stroke: col, "stroke-width": lw }));
            break;
          }
          case "polar":
          case "parametric": {
            const [t0, t1] = r.range;
            const M = 1500, pts = [];
            for (let k = 0; k <= M; k++) {
              const t = t0 + ((t1 - t0) * k) / M;
              let a, b;
              if (r.kind === "polar") { scope.theta = t; const rr = ev(r.c); a = rr * Math.cos(t); b = rr * Math.sin(t); }
              else { scope.t = t; a = ev(r.cs[0]); b = ev(r.cs[1]); }
              scope.x = a; scope.y = b;
              pts.push(isNum(a) && isNum(b) && ok(r) ? [px(a), py(b)] : null);
            }
            content.appendChild(el("path", { d: pathFrom(pts, Math.max(W, H)), stroke: col, "stroke-width": lw }));
            break;
          }
          case "relation": {
            const nx = Math.round(Math.max(60, Math.min(220, W / 3.5))), ny = Math.max(20, Math.round((nx * H) / W));
            const vals = gridValues(r.c, nx, ny, r);
            if (r.op !== "=") {
              const cv = document.createElement("canvas");
              cv.width = nx + 1; cv.height = ny + 1;
              const ctx = cv.getContext("2d");
              const img = ctx.createImageData(nx + 1, ny + 1);
              const rgb = hexRgb(col);
              const inside = (f) => (r.op[0] === "<" ? f < 0 : f > 0) || (r.op.length === 2 && f === 0);
              for (let k = 0; k < vals.length; k++)
                if (isNum(vals[k]) && inside(vals[k])) { img.data.set([...rgb, 70], k * 4); }
              ctx.putImageData(img, 0, 0);
              const hw = W / nx / 2, hh = H / ny / 2;
              content.appendChild(el("image", { href: cv.toDataURL(), x: X - hw, y: Y - hh, width: W + 2 * hw, height: H + 2 * hh, preserveAspectRatio: "none" }));
            }
            content.appendChild(el("path", { d: contour(vals, nx, ny), stroke: col, "stroke-width": lw, "stroke-dasharray": r.op === "<" || r.op === ">" ? `${lw * 4} ${lw * 3}` : null }));
            break;
          }
          case "slopefield":
          case "vectorfield": {
            const nx = Math.max(8, Math.round(W / 45)), ny = Math.max(6, Math.round(H / 45));
            const cw = W / nx, ch = H / ny;
            const vecs = [];
            let maxMag = 0;
            for (let j = 0; j < ny; j++)
              for (let i = 0; i < nx; i++) {
                const cxp = X + (i + 0.5) * cw, cyp = Y + (j + 0.5) * ch;
                scope.x = v.x_min + (cxp - X) / sx;
                scope.y = v.y_max - (cyp - Y) / sy;
                let dx, dy;
                if (r.kind === "slopefield") { const m = ev(r.c); dx = sx; dy = -m * sy; }
                else { dx = ev(r.cs[0]) * sx; dy = -ev(r.cs[1]) * sy; }
                if (!isNum(dx) || !isNum(dy)) continue;
                const mag = Math.hypot(dx, dy);
                maxMag = Math.max(maxMag, mag);
                vecs.push([cxp, cyp, dx, dy, mag]);
              }
            let d = "", heads = "";
            const L = Math.min(cw, ch) * 0.8;
            for (const [cxp, cyp, dx, dy, mag] of vecs) {
              if (!mag) continue;
              const scale = r.kind === "slopefield" ? L / mag : (L * Math.sqrt(mag / (maxMag || 1))) / mag;
              const ux = dx * scale, uy = dy * scale;
              if (r.kind === "slopefield") d += `M${cxp - ux / 2} ${cyp - uy / 2}L${cxp + ux / 2} ${cyp + uy / 2}`;
              else {
                const ex = cxp + ux / 2, ey = cyp + uy / 2, l = Math.hypot(ux, uy), hl = Math.min(8, l * 0.4);
                const nxu = ux / l, nyu = uy / l;
                d += `M${cxp - ux / 2} ${cyp - uy / 2}L${ex} ${ey}`;
                heads += `M${ex - nxu * hl - nyu * hl * 0.5} ${ey - nyu * hl + nxu * hl * 0.5}L${ex} ${ey}L${ex - nxu * hl + nyu * hl * 0.5} ${ey - nyu * hl - nxu * hl * 0.5}`;
              }
            }
            content.appendChild(el("path", { d: d + heads, stroke: col, "stroke-width": Math.max(1.2, lw * 0.55), opacity: 0.85 }));
            break;
          }
          case "point":
          case "define_point":
          case "points": {
            const list = r.kind === "points" ? r.value : [r.value];
            list.forEach((p, k) => {
              if (!p.every(isNum)) return;
              const cx = px(p[0]), cy = py(p[1]);
              content.appendChild(el("circle", { cx, cy, r: lw * 2.6, fill: col, stroke: "#202329", "stroke-width": 1.5 }));
              const lab = el("text", { x: cx + lw * 3.5, y: cy - lw * 3, fill: col, "font-size": fs * 1.05, "font-family": "Segoe UI, sans-serif", stroke: "#202329", "stroke-width": 3, "paint-order": "stroke" });
              lab.textContent = r.e.label ?? (r.name ? `${r.name}(${fmt(p[0], 3)} | ${fmt(p[1], 3)})` : `(${fmt(p[0], 3)} | ${fmt(p[1], 3)})`);
              if (r.e.show_label !== false && !(r.kind === "points" && list.length > 3)) content.appendChild(lab); // data series: no labels
              points.push({ index: r.i, k, x: cx, y: cy, draggable: r.kind === "define_point" ? r.parts.every(isNumberLiteral) : r.kind === "point" ? r.draggable : r.items[k].every(isNumberLiteral) });
            });
            break;
          }
          case "special":
            drawSpecial(r, { content, px, py, v, lw, col, fs, points, X, Y, W, H });
            break;
        }
      } catch (err) {
        res.error = cleanErr(err);
      }
    }

    // legend
    if (it.legend === true || it.title) {
      let ly = Y + 8;
      const lx = X + 10;
      const maxW = Math.max(120, W * 0.55);
      if (it.title) {
        const t = text({ type: "text", text: it.title, x: lx, y: ly, size: fs * 1.25, color: "#f2f2f2", maxWidth: W - 20 });
        g.appendChild(t.node);
        ly += t.h + 2;
      }
      if (it.legend === true) {
        const shown = rows.filter((r) => !r.e.hidden && !["empty", "define_var"].includes(r.kind) && !r.error).slice(0, 10);
        for (const r of shown) {
          const tex = r.kind === "note" ? null : texOf(r.e.text);
          const extra = r.valueText && ["special"].includes(r.kind) ? `  ${r.valueText}` : "";
          const label = r.e.label ?? (tex ? `$${tex}$${extra}` : r.text ?? r.e.text);
          const t = text({ type: "text", text: label, x: lx, y: ly, size: fs * 0.95, color: r.kind === "note" ? "#c3c8cf" : colorOf(r), maxWidth: maxW });
          const bg = el("rect", { x: lx - 4, y: ly - 1, width: t.w + 8, height: t.h + 2, rx: 4, fill: "#202329", opacity: 0.82 });
          g.appendChild(bg);
          g.appendChild(t.node);
          ly += t.h + 2;
          if (ly > Y + H - 30) break;
        }
        const sliders = rows.filter((r) => r.kind === "define_var" && r.slider && !r.e.hidden && !r.error);
        if (sliders.length) {
          const s = sliders.map((r) => `$${texName(r.name)} = ${fmt(r.value, 3)}$`).join("   ");
          const t = text({ type: "text", text: s, x: lx, y: ly, size: fs * 0.95, color: "#c3c8cf", maxWidth: maxW });
          g.appendChild(el("rect", { x: lx - 4, y: ly - 1, width: t.w + 8, height: t.h + 2, rx: 4, fill: "#202329", opacity: 0.82 }));
          g.appendChild(t.node);
        }
      }
    }
    it.bbox = { x: X, y: Y, w: W, h: H };
    return { node: g, info: { points, results, view: v, px, py, sx, sy } };
  }

  function drawSpecial(r, { content, px, py, v, lw, col, fs, points }) {
    const spanX = v.x_max - v.x_min;
    const sx = px(1) - px(0), sy = py(0) - py(1);
    switch (r.fn) {
      case "tangent": {
        content.appendChild(el("path", { d: `M${px(v.x_min)} ${py(r.y0 + r.m * (v.x_min - r.x0))}L${px(v.x_max)} ${py(r.y0 + r.m * (v.x_max - r.x0))}`, stroke: col, "stroke-width": lw }));
        content.appendChild(el("circle", { cx: px(r.x0), cy: py(r.y0), r: lw * 2.4, fill: col }));
        break;
      }
      case "integral": {
        const M = 300, pts = [];
        const lo = Math.max(r.lo, v.x_min - spanX), hi = Math.min(r.hi, v.x_max + spanX);
        for (let k = 0; k <= M; k++) {
          const a = lo + ((hi - lo) * k) / M;
          const b = r.f(a);
          pts.push(`${px(a).toFixed(2)} ${py(isNum(b) ? b : 0).toFixed(2)}`);
        }
        const d = `M${px(lo)} ${py(0)}L${pts.join("L")}L${px(hi)} ${py(0)}Z`;
        content.appendChild(el("path", { d, fill: col, "fill-opacity": 0.3, stroke: col, "stroke-width": lw * 0.6 }));
        break;
      }
      case "riemann": {
        let d = "";
        for (const [a, h] of r.rects) {
          if (!isNum(h)) continue;
          const y0 = py(0), y1 = py(h);
          d += `M${px(a)} ${y0}L${px(a)} ${y1}L${px(a + r.w)} ${y1}L${px(a + r.w)} ${y0}Z`;
        }
        content.appendChild(el("path", { d, fill: col, "fill-opacity": 0.25, stroke: col, "stroke-width": lw * 0.6 }));
        break;
      }
      case "vector": {
        const [[a, b], [c, e]] = r.pts;
        const x1 = px(a), y1 = py(b), x2 = px(c), y2 = py(e);
        const l = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / l, uy = (y2 - y1) / l, hl = Math.min(l * 0.35, lw * 6);
        content.appendChild(el("path", { d: `M${x1} ${y1}L${x2 - ux * hl * 0.6} ${y2 - uy * hl * 0.6}`, stroke: col, "stroke-width": lw }));
        content.appendChild(el("path", { d: `M${x2} ${y2}L${x2 - ux * hl - uy * hl * 0.5} ${y2 - uy * hl + ux * hl * 0.5}L${x2 - ux * hl + uy * hl * 0.5} ${y2 - uy * hl - ux * hl * 0.5}Z`, fill: col, stroke: col, "stroke-width": 1 }));
        break;
      }
      case "fit": {
        const M = 400, pts = [];
        for (let k = 0; k <= M; k++) {
          const a = v.x_min + (spanX * k) / M, b = r.fitFn(a);
          pts.push(isNum(b) && Math.abs(b) < 1e9 ? `${px(a).toFixed(2)} ${py(b).toFixed(2)}` : null);
        }
        let d = "", pen = false;
        for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? "L" : "M") + p; pen = true; }
        content.appendChild(el("path", { d, stroke: col, "stroke-width": lw, "stroke-dasharray": `${lw * 4} ${lw * 2}` }));
        break;
      }
      case "efield":
      case "bfield": {
        const Q = r.charges, qmax = Math.max(...Q.map((q) => Math.abs(q[2]))) || 1;
        const spanY = v.y_max - v.y_min, rad = Math.max(spanX, spanY) * 0.015;
        const inView = (x, y) => x > v.x_min - spanX * 0.3 && x < v.x_max + spanX * 0.3 && y > v.y_min - spanY * 0.3 && y < v.y_max + spanY * 0.3;
        const lines = el("g", { stroke: col, "stroke-width": lw * 0.7, fill: "none" });
        const heads = el("g", { fill: col, stroke: "none" });
        const aw = lw * 2.6;
        if (r.fn === "efield") {
          const E = (x, y) => {
            let ex = 0, ey = 0;
            for (const [cx, cy, q] of Q) { const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy, d3 = d2 * Math.sqrt(d2) || 1e-12; ex += (q * dx) / d3; ey += (q * dy) / d3; }
            return [ex, ey];
          };
          const pos = Q.filter((q) => q[2] > 0), neg = Q.filter((q) => q[2] < 0);
          const sources = pos.length ? pos : neg, sgn = pos.length ? 1 : -1;
          const h = Math.max(spanX, spanY) / 500;
          for (const [cx, cy, q] of sources) {
            const n = Math.max(6, Math.round((14 * Math.abs(q)) / qmax));
            for (let k = 0; k < n; k++) {
              const ang = (2 * Math.PI * (k + 0.5)) / n;
              let x = cx + rad * Math.cos(ang), y = cy + rad * Math.sin(ang);
              const pts = [[x, y]];
              for (let st = 0; st < 3000; st++) {
                const [ex, ey] = E(x, y), m = Math.hypot(ex, ey);
                if (!m || !isNum(m)) break;
                x += (sgn * h * ex) / m; y += (sgn * h * ey) / m;
                pts.push([x, y]);
                if (!inView(x, y)) break;
                if (Q.some(([qx, qy, qq]) => qq * sgn < 0 && Math.hypot(x - qx, y - qy) < rad)) break;
              }
              if (pts.length < 3) continue;
              lines.appendChild(el("path", { d: "M" + pts.map((p) => `${px(p[0]).toFixed(1)} ${py(p[1]).toFixed(1)}`).join("L") }));
              // an arrow in the visible part, in the direction of the field
              const vis = pts.filter((p) => p[0] > v.x_min && p[0] < v.x_max && p[1] > v.y_min && p[1] < v.y_max);
              const mid = vis[Math.floor(vis.length * 0.45)];
              if (mid) {
                const [ex, ey] = E(mid[0], mid[1]), m = Math.hypot(ex * sx, ey * sy) || 1;
                heads.appendChild(el("path", { d: arrowHead(px(mid[0]), py(mid[1]), (ex * sx) / m, (-ey * sy) / m, aw) }));
              }
            }
          }
          if (r.equi) {
            const V = (x, y) => Q.reduce((s, [cx, cy, q]) => s + q / (Math.hypot(x - cx, y - cy) || 1e-9), 0);
            const v0 = qmax / (Math.max(spanX, spanY) * 0.12);
            const eq = el("g", { stroke: col, "stroke-width": lw * 0.6, "stroke-dasharray": `${lw * 2} ${lw * 2}`, opacity: 0.8 });
            let d = "";
            for (const lev of [-4, -2, -1, -0.5, 0.5, 1, 2, 4].map((k) => k * v0))
              for (const [p, q] of contourSegments(V, lev, v, 160, Math.round((160 * spanY) / spanX)))
                d += `M${px(p[0]).toFixed(1)} ${py(p[1]).toFixed(1)}L${px(q[0]).toFixed(1)} ${py(q[1]).toFixed(1)}`;
            eq.appendChild(el("path", { d }));
            content.appendChild(eq);
          }
        } else {
          // field lines of parallel wires are the level lines of Σ I·ln r; B = Σ I (−dy, dx) / r²
          const psi = (x, y) => Q.reduce((s, [cx, cy, I]) => s + I * Math.log(Math.hypot(x - cx, y - cy) || 1e-9), 0);
          const B = (x, y) => Q.reduce(([bx, by], [cx, cy, I]) => { const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy || 1e-12; return [bx - (I * dy) / d2, by + (I * dx) / d2]; }, [0, 0]);
          const samples = [];
          for (let i = 0; i < 400; i++) samples.push(psi(v.x_min + spanX * Math.random(), v.y_min + spanY * Math.random()));
          samples.sort((a, b) => a - b);
          const lo = samples[20], hi = samples[379];
          let d = "", count = 0;
          for (let k = 1; k <= 14; k++) {
            const segs = contourSegments(psi, lo + ((hi - lo) * k) / 15, v, 160, Math.round((160 * spanY) / spanX));
            for (const [p, q] of segs) d += `M${px(p[0]).toFixed(1)} ${py(p[1]).toFixed(1)}L${px(q[0]).toFixed(1)} ${py(q[1]).toFixed(1)}`;
            for (const s of [Math.floor(segs.length * 0.25), Math.floor(segs.length * 0.75)]) {
              if (!segs[s]) continue;
              const p = segs[s][0], [bx, by] = B(p[0], p[1]), m = Math.hypot(bx * sx, by * sy) || 1;
              heads.appendChild(el("path", { d: arrowHead(px(p[0]), py(p[1]), (bx * sx) / m, (-by * sy) / m, aw) }));
              count++;
            }
          }
          lines.appendChild(el("path", { d }));
        }
        content.appendChild(lines);
        content.appendChild(heads);
        for (const [cx, cy, q] of Q) {
          const rr = lw * 5, X0 = px(cx), Y0 = py(cy);
          const pos = q > 0;
          content.appendChild(el("circle", { cx: X0, cy: Y0, r: rr, fill: pos ? "#ef5b5b" : "#5aa9f5", stroke: "#202329", "stroke-width": 1.5 }));
          if (r.fn === "efield") content.appendChild(el("path", { d: `M${X0 - rr * 0.55} ${Y0}L${X0 + rr * 0.55} ${Y0}` + (pos ? `M${X0} ${Y0 - rr * 0.55}L${X0} ${Y0 + rr * 0.55}` : ""), stroke: "#fff", "stroke-width": lw * 0.8 }));
          else if (pos) content.appendChild(el("circle", { cx: X0, cy: Y0, r: rr * 0.25, fill: "#fff" }));
          else content.appendChild(el("path", { d: `M${X0 - rr * 0.5} ${Y0 - rr * 0.5}L${X0 + rr * 0.5} ${Y0 + rr * 0.5}M${X0 - rr * 0.5} ${Y0 + rr * 0.5}L${X0 + rr * 0.5} ${Y0 - rr * 0.5}`, stroke: "#fff", "stroke-width": lw * 0.8 }));
        }
        break;
      }
      case "qwell": {
        const w = r.well;
        const levels = [];
        const g = el("g", { fill: "none" });
        const wall = "#aab0b8";
        if (w.kind === "box") {
          const L = w.L, top = w.n * w.n * 1.15 + 1;
          g.appendChild(el("path", { d: `M${px(0)} ${py(top)}L${px(0)} ${py(0)}L${px(L)} ${py(0)}L${px(L)} ${py(top)}`, stroke: wall, "stroke-width": lw * 1.4 }));
          for (let n = 1; n <= w.n; n++) levels.push({ n, E: n * n, from: 0, to: L, psi: (x) => (x < 0 || x > L ? 0 : Math.sin((n * Math.PI * x) / L)) });
        } else {
          const M = 300, pts = [];
          for (let k = 0; k <= M; k++) { const a = v.x_min + (spanX * k) / M; pts.push(`${px(a).toFixed(1)} ${py((a * a) / 2).toFixed(1)}`); }
          g.appendChild(el("path", { d: "M" + pts.join("L"), stroke: wall, "stroke-width": lw * 1.2 }));
          for (let n = 0; n < w.n; n++) {
            const E = n + 0.5, xt = Math.sqrt(2 * E);
            let mx = 0;
            for (let k = 0; k <= 200; k++) { const x = -xt - 2 + ((2 * xt + 4) * k) / 200; mx = Math.max(mx, Math.abs(hermite(n, x) * Math.exp((-x * x) / 2))); }
            levels.push({ n, E, from: -xt, to: xt, psi: (x) => (hermite(n, x) * Math.exp((-x * x) / 2)) / mx });
          }
        }
        const amp = w.kind === "box" ? 1.1 : 0.4;
        levels.forEach(({ n, E, from, to, psi }, k) => {
          const c = GRAPH_COLORS[(k + 1) % GRAPH_COLORS.length];
          g.appendChild(el("path", { d: `M${px(from)} ${py(E)}L${px(to)} ${py(E)}`, stroke: c, "stroke-width": lw * 0.6, "stroke-dasharray": `${lw * 2} ${lw * 2}` }));
          const M = 300, pts = [];
          const a0 = w.kind === "box" ? 0 : v.x_min, a1 = w.kind === "box" ? w.L : v.x_max;
          for (let i = 0; i <= M; i++) {
            const x = a0 + ((a1 - a0) * i) / M, p = psi(x);
            pts.push(`${px(x).toFixed(1)} ${py(E + amp * (r.prob ? p * p : p)).toFixed(1)}`);
          }
          g.appendChild(el("path", { d: "M" + pts.join("L"), stroke: c, "stroke-width": lw }));
          const t = el("text", { x: px(to) + lw * 3, y: py(E) + fs * 0.35, fill: c, "font-size": fs * 0.9, "font-family": "Segoe UI, sans-serif" });
          t.textContent = `n = ${n}`;
          g.appendChild(t);
        });
        content.appendChild(g);
        break;
      }
      case "ode": {
        const pts = odePoints(r, v).map(([a, b]) => [px(a).toFixed(2), py(b).toFixed(2)]);
        if (pts.length > 1) content.appendChild(el("path", { d: "M" + pts.map((p) => p.join(" ")).join("L"), stroke: col, "stroke-width": lw, fill: "none" }));
        if (!r.ode.phase || r.ode.y0) {
          const s = r.ode.phase ? r.ode.y0 : [r.ode.t0, r.ode.y0[0]];
          content.appendChild(el("circle", { cx: px(s[0]), cy: py(s[1]), r: lw * 1.8, fill: col }));
        }
        break;
      }
      case "segment":
        content.appendChild(el("path", { d: `M${px(r.pts[0][0])} ${py(r.pts[0][1])}L${px(r.pts[1][0])} ${py(r.pts[1][1])}`, stroke: col, "stroke-width": lw }));
        break;
      case "polygon":
        content.appendChild(el("path", { d: r.pts.map((p, k) => `${k ? "L" : "M"}${px(p[0])} ${py(p[1])}`).join("") + "Z", fill: col, "fill-opacity": 0.2, stroke: col, "stroke-width": lw }));
        break;
    }
  }

  function hexRgb(c) {
    const m = /^#([0-9a-f]{6})$/i.exec(c);
    if (!m) return [90, 169, 245];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  // Results for Claude Code and the summary: errors, values, kinds.
  function analyze(it) {
    const { rows } = build(it);
    return rows.map((r) => {
      const o = { index: r.i, text: r.e.text, kind: r.kind };
      if (r.error) o.error = r.error;
      if (r.missing?.length) o.missing = r.missing;
      if (r.value !== undefined) o.value = r.value;
      if (r.valueText) o.value_text = r.valueText;
      if (r.e.hidden) o.hidden = true;
      return o;
    });
  }

  // Pick y-range (and keep x-range) so the visible curves fit.
  function fitView(it) {
    if (it.dim === 3) return Graph3D.fit(it);
    const v = viewOf(it);
    const { rows, scope } = build(it);
    const ys = [];
    const xs = [];
    const phaseXs = [], phaseYs = [], pointYs = [];
    for (const r of rows) {
      if (r.error || r.e.hidden) continue;
      if (r.kind === "fn_x" || (r.kind === "define_fn" && r.params.length === 1)) {
        for (let k = 0; k <= 200; k++) {
          const a = v.x_min + ((v.x_max - v.x_min) * k) / 200;
          scope.x = a;
          let b = NaN;
          try { b = toNum(r.kind === "fn_x" ? r.c.evaluate(scope) : scope[r.name](a)); } catch {}
          if (isNum(b)) ys.push(b);
        }
      }
      if (["point", "define_point"].includes(r.kind)) { xs.push(r.value[0]); pointYs.push(r.value[1]); }
      if (r.kind === "points") for (const p of r.value) { xs.push(p[0]); pointYs.push(p[1]); }
      if (r.kind === "special" && r.fn === "qwell") {
        const w = r.well;
        if (w.kind === "box") { phaseXs.push(-0.2 * w.L, 1.3 * w.L); phaseYs.push(0, w.n * w.n + 1.6); }
        else { const xt = Math.sqrt(2 * w.n) + 1.2; phaseXs.push(-xt, xt); phaseYs.push(0, w.n + 0.6); }
      }
      if (r.kind === "special" && (r.fn === "efield" || r.fn === "bfield")) for (const [cx, cy] of r.charges) { phaseXs.push(cx - 2.5, cx + 2.5); phaseYs.push(cy - 2.5, cy + 2.5); }
      if (r.kind === "special" && r.fn === "ode") {
        try {
          for (const [a, b] of odePoints(r, v)) { if (r.ode.phase) { phaseXs.push(a); phaseYs.push(b); } else ys.push(b); }
        } catch {}
      }
    }
    if (xs.length >= 3) {
      // a data series: the x range follows the data (with the origin)
      const lo = Math.min(...xs, 0), hi = Math.max(...xs, 0), pad = (hi - lo || 2) * 0.1;
      v.x_min = lo - pad; v.x_max = hi + pad;
    } else if (xs.length) {
      const lo = Math.min(...xs, v.x_min), hi = Math.max(...xs, v.x_max);
      v.x_min = lo; v.x_max = hi;
    }
    if (phaseXs.length) {
      // trajectories in a plane (phase space, systems): fit both axes to the curve
      const lo = Math.min(...phaseXs, ...xs, 0), hi = Math.max(...phaseXs, ...xs, 0), pad = (hi - lo || 2) * 0.1;
      v.x_min = lo - pad; v.x_max = hi + pad;
      const ylo = Math.min(...phaseYs, ...(ys.length ? [v.y_min] : []), 0), yhi = Math.max(...phaseYs, ...(ys.length ? [v.y_max] : []), 0), ypad = (yhi - ylo || 2) * 0.1;
      v.y_min = ylo - ypad; v.y_max = yhi + ypad;
    }
    if (ys.length) {
      ys.sort((a, b) => a - b);
      const lo = Math.min(ys[Math.floor(ys.length * 0.03)], 0), hi = Math.max(ys[Math.ceil(ys.length * 0.97) - 1], 0);
      const pad = (hi - lo || 2) * 0.12;
      v.y_min = lo - pad;
      v.y_max = hi + pad;
    }
    if (pointYs.length) {
      const lo = Math.min(...pointYs, v.y_min), hi = Math.max(...pointYs, v.y_max);
      if (!ys.length && !phaseYs.length) { const pad = (Math.max(...pointYs, 0) - Math.min(...pointYs, 0) || 2) * 0.12; v.y_min = Math.min(...pointYs, 0) - pad; v.y_max = Math.max(...pointYs, 0) + pad; }
      else { const pad = (hi - lo) * 0.06; if (Math.min(...pointYs) < v.y_min) v.y_min = lo - pad; if (Math.max(...pointYs) > v.y_max) v.y_max = hi + pad; }
    }
    it.view = v;
    if (it.equal_axes) it.equal_axes = false;
  }

  function nextFunctionName(it) {
    const used = new Set((it.exprs ?? []).map((e) => /^\s*([A-Za-z]\w*)\s*\(/.exec(e.text)?.[1]).filter(Boolean));
    return ["f", "g", "h", "p", "q", "u", "w"].find((n) => !used.has(n)) ?? "k";
  }

  // Rewrite a point row after the student dragged point k of it to (gx, gy).
  function movePointText(text, k, gx, gy, step) {
    const r = classify(text);
    const round = (v) => {
      const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
      return String(+(Math.round(v / step) * step).toFixed(d));
    };
    const pt = `(${round(gx)}, ${round(gy)})`;
    if (r.kind === "define_point") return `${r.name} = ${pt}`;
    if (r.kind === "tuple") return pt + (r.restrict ? ` {${r.restrict}}` : "");
    if (r.kind === "points") return r.items.map((t, i) => (i === k ? pt : `(${t.join(", ")})`)).join(", ");
    return text;
  }

  // Slider values of a graph, for diagrams linked to it.
  function variables(it) {
    if (!it) return {};
    const { rows } = build(it);
    const out = {};
    for (const r of rows) if (r.kind === "define_var" && r.ok && isNum(r.value)) out[r.name] = r.value;
    return out;
  }

  window.GraphEngine = {
    movePointText, render, analyze, fitView, texOf, classify, normalize, viewOf, nextFunctionName, GRAPH_COLORS, fmt, variables, texName,
    // for graph3d.js
    _: { build, setDim, isNum, toNum, fmt, simpson, GRAPH_COLORS, el, hermite, texName },
  };
})();
