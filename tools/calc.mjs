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
