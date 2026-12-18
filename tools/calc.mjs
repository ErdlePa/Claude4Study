// A calculator for checking numbers before they go on the board (mathjs).
//
//   node tools/board.mjs calc "derivative('x^3 * sin(x)', 'x')"
//   node tools/board.mjs calc "f(x) = x^2 * exp(-x); integral(f, 0, 3); roots('x^3 - 2x - 1', -3, 3)"
//   node tools/board.mjs calc "5 km/h to m/s; speedOfLight * 2 s to km; det([1,2;3,4])"
//
// Statements are separated by ";" or newlines and share variables.
// Extra functions (f = a string in x like 'x^2', or a function defined before):
//   integral(f, a, b)     numerical integral (adaptive Simpson)
//   roots(f, a, b)        all zeros of f in [a, b]
//   extrema(f, a, b)      local minima and maxima in [a, b]
//   deriv(f, x0, n=1)     numerical n-th derivative at x0
//   limit(f, x0)          numerical limit from the left and the right
//   taylor('expr', x0, n) Taylor polynomial (symbolic, via derivative)
// Plus everything in mathjs: derivative, simplify, rationalize, lusolve, inv, det, eigs, unit conversion
// ("to"), complex numbers, physical constants (speedOfLight, gravitationConstant, planckConstant, ...).
import { create, all } from "mathjs";

const math = create(all, {});

function asFn(f) {
  if (typeof f === "function") return (x) => Number(f(x));
  const code = math.compile(String(f));
  return (x) => Number(code.evaluate({ x }));
}
function simpson(f, a, b, eps = 1e-10, depth = 40) {
  const s = (a, b, fa, fm, fb) => ((b - a) / 6) * (fa + 4 * fm + fb);
  const rec = (a, b, fa, fm, fb, whole, eps, depth) => {
    const m = (a + b) / 2, lm = (a + m) / 2, rm = (m + b) / 2;
    const flm = f(lm), frm = f(rm);
    const left = s(a, m, fa, flm, fm), right = s(m, b, fm, frm, fb);
    if (depth <= 0 || Math.abs(left + right - whole) <= 15 * eps) return left + right + (left + right - whole) / 15;
    return rec(a, m, fa, flm, fm, left, eps / 2, depth - 1) + rec(m, b, fm, frm, fb, right, eps / 2, depth - 1);
  };
  const fa = f(a), fb = f(b), fm = f((a + b) / 2);
  return rec(a, b, fa, fm, fb, s(a, b, fa, fm, fb), eps, depth);
}
function bisect(f, a, b) {
  let fa = f(a);
  for (let i = 0; i < 200; i++) {
    const m = (a + b) / 2, fm = f(m);
    if (fm === 0) return m;
    if ((fa < 0) === (fm < 0)) { a = m; fa = fm; } else b = m;
  }
  return (a + b) / 2;
}
const clean = (v) => +v.toPrecision(10);

math.import({
  integral(f, a, b) {
    const g = asFn(f);
    // split at many points so oscillating functions are handled
    const n = 64, h = (b - a) / n;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += simpson(g, a + i * h, a + (i + 1) * h, 1e-12);
    return clean(sum);
  },
  roots(f, a, b) {
    const g = asFn(f), n = 4000, out = [];
    let x0 = a, y0 = g(a);
    for (let i = 1; i <= n; i++) {
      const x1 = a + ((b - a) * i) / n, y1 = g(x1);
      if (y0 === 0) out.push(x0);
      else if (Number.isFinite(y0) && Number.isFinite(y1) && (y0 < 0) !== (y1 < 0) && Math.abs(y0 - y1) < 1e3) out.push(bisect(g, x0, x1));
      x0 = x1; y0 = y1;
    }
    // touching zeros (double roots): local minima of |f| close to 0
    for (let i = 1; i < n; i++) {
      const xm = a + ((b - a) * i) / n, h = (b - a) / n;
      const [l, m, r] = [g(xm - h), g(xm), g(xm + h)].map(Math.abs);
      if (m < l && m < r && m < 1e-6 && !out.some((z) => Math.abs(z - xm) < 2 * h)) {
        const d = (x) => (g(x + 1e-7) - g(x - 1e-7)) / 2e-7;
        out.push((d(xm - h) < 0) !== (d(xm + h) < 0) ? bisect(d, xm - h, xm + h) : xm);
      }
    }
    return out.sort((p, q) => p - q).map(clean);
  },
  extrema(f, a, b) {
    const g = asFn(f), n = 4000, h = (b - a) / n, out = [];
    const d = (x) => (g(x + 1e-6) - g(x - 1e-6)) / 2e-6;
    for (let i = 0; i < n; i++) {
      const x0 = a + i * h, x1 = x0 + h, d0 = d(x0), d1 = d(x1);
      if (Number.isFinite(d0) && Number.isFinite(d1) && (d0 < 0) !== (d1 < 0)) {
        const x = bisect(d, x0, x1);
        out.push({ x: clean(x), y: clean(g(x)), type: d0 > 0 ? "max" : "min" });
      }
    }
    return out;
  },
  deriv(f, x0, n = 1) {
    const g = asFn(f), h = 1e-3 * Math.max(1, Math.abs(x0));
    if (n === 1) return clean((g(x0 - 2 * h) - 8 * g(x0 - h) + 8 * g(x0 + h) - g(x0 + 2 * h)) / (12 * h));
    if (n === 2) return clean((-g(x0 - 2 * h) + 16 * g(x0 - h) - 30 * g(x0) + 16 * g(x0 + h) - g(x0 + 2 * h)) / (12 * h * h));
    throw new Error("deriv: n = 1 or 2 (use derivative() for symbolic)");
  },
  limit(f, x0) {
    const g = asFn(f);
    const side = (s) => {
      let last = NaN;
      for (let k = 3; k <= 9; k++) { const v = g(x0 + s * Math.pow(10, -k)); if (Number.isFinite(v)) last = v; }
      return clean(last);
    };
    return { left: side(-1), right: side(1) };
  },
  taylor(expr, x0, n) {
    let node = math.parse(String(expr));
    const terms = [];
    let fact = 1;
    for (let k = 0; k <= n; k++) {
      if (k > 0) { node = math.derivative(node, "x"); fact *= k; }
      const c = node.evaluate({ x: x0 }) / fact;
      if (Math.abs(c) > 1e-12) terms.push(`${clean(c)} * (x - ${x0})^${k}`);
    }
    return math.simplify(terms.join(" + ") || "0").toString();
  },
}, { override: true });

export function calc(src) {
  const scope = new Map();
  const out = [];
  const parts = [];
  let depth = 0, cur = "";
  for (const c of src) {
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if ((c === ";" || c === "\n") && depth === 0) { parts.push(cur); cur = ""; } else cur += c;
  }
  parts.push(cur);
  for (const stmt of parts.map((s) => s.trim()).filter(Boolean)) {
    try {
      const r = math.evaluate(stmt, scope);
      if (typeof r === "function") out.push(`${stmt}   (defined)`);
      else out.push(`${stmt}  =  ${math.format(r, { precision: 12 })}`);
    } catch (e) {
      out.push(`${stmt}  →  Error: ${e.message}`);
    }
  }
  return out.join("\n");
}

// ---------------- checking a calculation step by step ----------------
// checkSteps(["2x + 3 = 7", "2x = 4", "x = 3"]) -> which step is the first wrong one.
// Expressions (no "=") must keep their value; equations must keep their solutions
// (tested numerically: the solutions of one line must solve the other, for random
// values of the other variables). Lines that are only a note like "| -3" are skipped.
const KNOWN = new Set(["e", "pi", "i", "E", "PI", "Infinity", "NaN", "true", "false"]);
function normalize(s) {
  return String(s)
    .replace(/^\s*(⇒|⇔|=>|<=>|->|→|⟹|⟺)\s*/, "")
    .replace(/\\cdot|·|⋅|×/g, "*").replace(/÷|:/g, "/").replace(/−/g, "-")
    .replace(/²/g, "^2").replace(/³/g, "^3").replace(/√\s*\(/g, "sqrt(").replace(/√(\w+)/g, "sqrt($1)")
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)").replace(/\\sqrt\{([^{}]*)\}/g, "sqrt($1)")
    .replace(/\\left|\\right|\$/g, "").replace(/[{}]/g, (c) => (c === "{" ? "(" : ")"))
    .replace(/,(?=\d)/g, ".")
    // "2ab" means 2·a·b: split unknown names of several letters (not functions, constants or Greek letters)
    .replace(/(?<![a-zA-Z_])[a-zA-Z]{2,}(?![a-zA-Z_\d]|\s*\()/g, (w) => (KNOWN.has(w) || GREEK.has(w) || w in math ? w : w.split("").join(" ")))
    .trim();
}
const GREEK = new Set(["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega"]);
function parseLine(s) {
  const t = normalize(s);
  if (!t || /^\|/.test(t)) return { skip: true };
  if (/<|>|≤|≥|≠/.test(t)) return { error: "inequalities are not checked" };
  const parts = t.split("=");
  if (parts.length > 2) return { error: "more than one =" };
  const nodes = parts.map((p) => math.parse(p));
  const vars = new Set();
  for (const n of nodes) n.traverse((x, path, parent) => {
    if (x.isSymbolNode && !(parent?.isFunctionNode && path === "fn") && !KNOWN.has(x.name) && !(x.name in math)) vars.add(x.name);
  });
  const codes = nodes.map((n) => n.compile());
  return { eq: parts.length === 2, codes, vars, text: s };
}
const val = (code, scope) => { try { const v = code.evaluate(scope); return typeof v === "number" ? v : typeof v?.re === "number" && Math.abs(v.im) < 1e-12 ? v.re : NaN; } catch { return NaN; } };
function rootsOf(fn, a = -60, b = 60, n = 3000) {
  const out = [];
  let x0 = a, f0 = fn(a);
  const h = (b - a) / n;
  for (let k = 1; k <= n; k++) {
    const x1 = a + k * h, f1 = fn(x1);
    if (Number.isFinite(f0) && Number.isFinite(f1)) {
      if (f0 === 0) out.push(x0);
      else if (f0 * f1 < 0) {
        let lo = x0, hi = x1, flo = f0;
        for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2, fm = fn(m); if (!Number.isFinite(fm)) break; if (flo * fm <= 0) hi = m; else { lo = m; flo = fm; } }
        const r = (lo + hi) / 2;
        if (Math.abs(fn(r)) < 1e-6 * (1 + Math.abs(fn(x0)) + Math.abs(fn(x1)))) out.push(r); // not a pole
      }
    }
    x0 = x1; f0 = f1;
  }
  // touching zeros like (x-1)^2 = 0: refine small local minima of |f|
  for (let k = 1; k < n; k++) {
    const xs = [a + (k - 1) * h, a + k * h, a + (k + 1) * h].map((x) => Math.abs(fn(x)));
    if (xs[1] < xs[0] && xs[1] < xs[2] && xs[1] < 1e-3) {
      let lo = a + (k - 1) * h, hi = a + (k + 1) * h;
      for (let i = 0; i < 100; i++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; if (Math.abs(fn(m1)) < Math.abs(fn(m2))) hi = m2; else lo = m1; }
      const r = (lo + hi) / 2;
      if (Math.abs(fn(r)) < 1e-9 && !out.some((o) => Math.abs(o - r) < 1e-6)) out.push(r);
    }
  }
  return out;
}
// Does every solution of line A (in variable v, for random other values) solve line B?
function solutionsCarry(A, B, v, others, scope0) {
  const fA = (x) => { const s = { ...scope0, [v]: x }; return val(A.codes[0], s) - val(A.codes[1], s); };
  const roots = rootsOf(fA);
  let tested = 0;
  for (const r of roots) {
    const s = { ...scope0, [v]: r };
    const l = val(B.codes[0], s), rr = val(B.codes[1], s);
    if (!Number.isFinite(l) || !Number.isFinite(rr)) continue; // outside B's domain
    tested++;
    if (Math.abs(l - rr) > 1e-6 * (1 + Math.abs(l) + Math.abs(rr))) return { ok: false, at: { [v]: +r.toPrecision(8), ...Object.fromEntries(others.map((o) => [o, +scope0[o].toPrecision(4)])) } };
  }
  return { ok: true, tested, roots: roots.length };
}
function compare(A, B) {
  const vars = [...new Set([...A.vars, ...B.vars])];
  const rand = () => (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 2.7);
  if (!A.eq && !B.eq) {
    for (let k = 0; k < 8; k++) {
      const s = Object.fromEntries(vars.map((x) => [x, rand()]));
      const a = val(A.codes[0], s), b = val(B.codes[0], s);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      if (Math.abs(a - b) > 1e-8 * (1 + Math.abs(a) + Math.abs(b))) return { verdict: "wrong", detail: `different value, e.g. at ${JSON.stringify(Object.fromEntries(vars.map((x) => [x, +s[x].toPrecision(4)])))}: ${+a.toPrecision(6)} vs ${+b.toPrecision(6)}` };
    }
    return { verdict: "ok" };
  }
  if (A.eq !== B.eq) return { verdict: "unsure", detail: "one line is an equation, the other an expression" };
  if (!vars.length) {
    const ok = (L) => Math.abs(val(L.codes[0], {}) - val(L.codes[1], {})) < 1e-9 * (1 + Math.abs(val(L.codes[0], {})));
    return ok(A) === ok(B) ? { verdict: "ok" } : { verdict: "wrong", detail: "one is true, the other false" };
  }
  // the variable solved for: the one alone on a side of the later line, else x, else the first
  const lone = [B, A].map((L) => L.codes.map((c, i) => /^\s*[a-zA-Z_]\w*\s*$/.test(L.text.split("=")[i] ?? "") ? normalize(L.text.split("=")[i]).trim() : null).find((x) => x && vars.includes(x))).find(Boolean);
  const v = lone ?? (vars.includes("x") ? "x" : vars[0]);
  const others = vars.filter((x) => x !== v);
  let tested = 0;
  for (let k = 0; k < (others.length ? 5 : 1); k++) {
    const s = Object.fromEntries(others.map((x) => [x, rand()]));
    const ab = solutionsCarry(A, B, v, others, s);
    if (!ab.ok) return { verdict: "wrong", detail: `a solution of the line before is no solution of this one: ${JSON.stringify(ab.at)}` };
    const ba = solutionsCarry(B, A, v, others, s);
    if (!ba.ok) return { verdict: "wrong", detail: `this line has a solution the line before doesn't have: ${JSON.stringify(ba.at)}` };
    tested += ab.tested + ba.tested;
    if (!ab.roots && ba.roots === 0) continue;
  }
  return tested ? { verdict: "ok" } : { verdict: "unsure", detail: `no real solutions in ${v} ∈ [-60, 60] to compare` };
}
export function checkSteps(steps) {
  const lines = (Array.isArray(steps) ? steps : String(steps).split(/\n|;/)).map((s) => String(s)).filter((s) => s.trim());
  const out = [];
  let prev = null, firstError = null;
  lines.forEach((text, i) => {
    let L;
    try { L = parseLine(text); } catch (e) { L = { error: `cannot read: ${e.message}` }; }
    if (L.skip) { out.push({ line: i + 1, text, verdict: "note" }); return; }
    if (L.error) { out.push({ line: i + 1, text, verdict: "unsure", detail: L.error }); return; }
    if (!prev) { out.push({ line: i + 1, text, verdict: "start" }); prev = L; return; }
    const r = compare(prev, L);
    out.push({ line: i + 1, text, ...r });
    if (r.verdict === "wrong" && firstError === null) firstError = i + 1;
    prev = L;
  });
  return { first_error: firstError, steps: out };
}
