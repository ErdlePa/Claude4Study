// A compact way to write a whole answer: a few lines of markdown-like text become
// board actions (write, table, graph), laid out top to bottom, in columns.
// Needs far fewer tokens than JSON actions, so answers come faster.
//
//   # Heading                      big, yellow
//   ## Subheading                  medium, orange
//   plain lines                    text (consecutive lines form one block); $inline$ LaTeX
//   $$ ... $$                      display formula (may span lines)
//   ! result                       highlighted result (green, larger)
//   > note                         small grey note
//   [red] ...                      colour for that block (before any of the above)
//   | a | b |                      table (consecutive lines; a |---| line is skipped)
//   graph: y = x^2; a = 1 | x 0..3 | y -1..9 | xl t in s | yl x in m | eq | pi | panel | title T | w 500 | h 350 | nogrid | noaxes
//   diagram: incline | angle 30 | forces gravity normal friction | label.gravity $m\vec g$ | scale 0.8
//   diagram: circuit | elements battery:U_0 resistor:R_1 (resistor:R_2 lamp) switch | current I
//   diagram: lens | f 3 | g 5 | G 1.5        (or diagram: KIND {json parameters})
//   diagram: pendulum | angle phi0*cos(sqrt(g/l)*t)*180/pi | length l | sliders phi0 = 0.4 [0..1]; l = 1; g = 9.81; t = 0 [0..10]
//                                  sliders: the diagram's own slider bar (▶ plays), no graph needed
//   diagram: pendulum | angle phi0*cos(sqrt(g/l)*t)*180/pi | length l | link
//                                  link: driven by the sliders of the nearest graph in the answer
//   graph: z = x^2 - y^2 | 3d | z -5..5 | az 40 | el 25        3D coordinate system
//   ---                            start a new column to the right
//   ... {#name}                    a name for the block on that line (any line type), for @ lines
//   @-> a b label                  arrow from block a to block b (or item ids like c12, u3, g4), label at its middle
//   @~> a b label                  the same, curved;  @<-> double arrow;  @-- plain line
//   @box a | @circle a | @underline a | @strike a | @check a | @cross a   (optional label after the target)
//   ...                            (alone on a line) the rest appears step by step: Next button / N key
import { evaluate } from "mathjs";

const STYLE = {
  h1: { size: 40, color: "yellow", gap: 44 },
  h2: { size: 32, color: "orange", gap: 36 },
  text: { size: 28, gap: 22 },
  math: { size: 32, gap: 26 },
  result: { size: 32, color: "green", gap: 28 },
  note: { size: 22, color: "gray", gap: 18 },
  table: { size: 24, gap: 36 },
  graph: { gap: 40 },
  diagram: { gap: 40 },
};

const num = (s) => {
  const v = evaluate(s.trim().replace(/π/g, "pi"));
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`Not a number: ${s}`);
  return +v.toPrecision(12);
};

function graphInput(spec) {
  const [rows, ...opts] = spec.split("|");
  const input = { expressions: rows.split(";").map((r) => r.trim()).filter(Boolean) };
  let panel = false;
  for (const o of opts.map((s) => s.trim()).filter(Boolean)) {
    const [k, ...rest] = o.split(/\s+/);
    const v = rest.join(" ");
    const range = () => v.split("..").map(num);
    if (k === "x") [input.x_min, input.x_max] = range();
    else if (k === "y") [input.y_min, input.y_max] = range();
    else if (k === "z") [input.z_min, input.z_max] = range();
    else if (k === "3d") input.dim = 3;
    else if (k === "zl") input.z_label = v;
    else if (k === "az") input.azimuth = num(v);
    else if (k === "el") input.elevation = num(v);
    else if (k === "xl") input.x_label = v;
    else if (k === "yl") input.y_label = v;
    else if (k === "title") input.title = v;
    else if (k === "w") input.width = num(v);
    else if (k === "h") input.height = num(v);
    else if (k === "eq") input.equal_axes = true;
    else if (k === "pi") input.x_pi = true;
    else if (k === "nogrid") input.grid = false;
    else if (k === "noaxes") input.axes = false;
    else if (k === "panel") panel = true;
    else if (k === "below") input.sliders_below = true;
    else throw new Error(`Unknown graph option "${k}" (x, y, z, xl, yl, zl, 3d, az, el, title, w, h, eq, pi, nogrid, noaxes, panel, below)`);
  }
  return { input, panel };
}

// Circuit elements in short form: "battery:U_0 resistor:R_1 (resistor:R_2 lamp) switch"
function elementsOf(spec) {
  const tex = (l) => (l.includes("$") ? l : `$${l}$`);
  const one = (tok) => {
    const [type, label] = tok.split(":");
    return label ? { type, label: tex(label) } : { type };
  };
  const out = [];
  const re = /\(([^)]*)\)|(\S+)/g;
  let m;
  while ((m = re.exec(spec))) out.push(m[1] !== undefined ? { parallel: m[1].trim().split(/\s+/).map(one) } : one(m[2]));
  return out;
}

function diagramInput(spec) {
  const t = spec.trim();
  const kind = /^\w+/.exec(t)?.[0];
  if (!kind) throw new Error("give a kind, e.g. diagram: incline | angle 30");
  const rest = t.slice(kind.length).trim();
  const input = { kind };
  if (rest.startsWith("{")) return Object.assign(input, JSON.parse(rest));
  for (const o of rest.split("|").map((x) => x.trim()).filter(Boolean)) {
    const [k, ...vs] = o.split(/\s+/);
    const v = vs.join(" ");
    if (k.startsWith("label.")) (input.labels ??= {})[k.slice(6)] = v;
    else if (k === "forces" || k === "show" || k === "sets") input[k] = vs.flatMap((x) => x.split(",")).filter(Boolean);
    else if (k === "elements") input.elements = elementsOf(v);
    else if (k === "sliders") input.sliders = v.split(";").map((x) => x.trim()).filter(Boolean);
    else if (/^[[{]/.test(v)) input[k] = JSON.parse(v);
    else if (v === "true" || v === "false" || v === "") input[k] = v !== "false";
    else if (/^[-+]?[\d.]+(e-?\d+)?$/.test(v)) input[k] = Number(v);
    else input[k] = v;
  }
  return input;
}

const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

// Rough size of a block in world units, to reserve room for the whole answer.
function estimate(b, input) {
  if (b.kind === "graph") return { w: input.width ?? 640, h: input.height ?? 440 };
  if (b.kind === "diagram") {
    const bar = !input.link && Array.isArray(input.sliders) ? 16 + 20 * input.sliders.length : 0; // its slider bar
    return { w: 520 * (input.scale ?? 1), h: 380 * (input.scale ?? 1) + bar };
  }
  const size = input.size ?? 28;
  if (b.kind === "table") {
    const cols = Math.max(...b.rows.map((r) => r.length));
    const longest = Math.max(...b.rows.flat().map((c) => c.replace(/\\[a-zA-Z]+|[{}$^_]/g, "").length));
    return { w: cols * (longest * size * 0.6 + 40), h: b.rows.length * size * 2.2 };
  }
  const lines = b.text.split("\n");
  const longest = Math.max(...lines.map((l) => l.replace(/\\[a-zA-Z]+|[{}$^_]/g, "").length));
  const tall = /\\frac|\\int|\\sum|\$\$/.test(b.text) ? 2.2 : 1.5;
  return { w: Math.min(900, longest * size * 0.55), h: lines.length * size * tall };
}

const MARKS = { "->": "arrow", "~>": "arrow", "<->": "double_arrow", "--": "line", box: "box", circle: "circle", underline: "underline", strike: "strike", check: "check", cross: "cross" };

// Returns { actions, warnings }. opts.replace = "g4": draw the answer in place of answer g4
// (which is erased); opts.append = "g4": continue below answer g4.
export function mdToActions(md, opts = {}) {
  const warningsEarly = [];
  const lines = md.replace(/\r/g, "").split("\n");
  // "{#name}" at the end of a line names the block it belongs to
  const tags = lines.map((l, i) => {
    const m = /\s*\{#([\w-]+)\}\s*$/.exec(l);
    if (m) lines[i] = l.slice(0, m.index);
    return m?.[1];
  });
  const blocks = []; // { kind, text|rows|graph, color, column, step, tag }
  const marks = []; // { kind, from, to, label, color, step, bend }
  let column = 0, step = 0;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const i0 = i, before = blocks.length;
    if (!line.trim()) continue;
    if (/^\s*-{3,}\s*$/.test(line)) { column++; continue; }
    if (/^\s*(\.{3}|…)\s*$/.test(line)) { step++; continue; }
    let color;
    const c = /^\s*\[([#\w]+)\]\s*/.exec(line);
    if (c) { color = c[1]; line = line.slice(c[0].length); }
    const t = line.trim();
    const m = /^@(->|~>|<->|--|box|circle|underline|strike|check|cross)\s+(\S+)(.*)$/.exec(t);
    if (m) {
      const kind = MARKS[m[1]];
      const two = ["arrow", "double_arrow", "line"].includes(kind);
      let rest = m[3].trim(), to;
      if (two) { [to, ...rest] = rest.split(/\s+/); rest = rest.join(" "); }
      if (two && !to) warningsEarly.push(`${t}: an arrow needs two targets`);
      else marks.push({ kind, from: m[2], to, label: rest || undefined, color, step, bend: m[1] === "~>" ? 0.3 : undefined });
      continue;
    }
    const push = (b) => blocks.push({ ...b, color: color ?? b.color, column, step });
    if (t.startsWith("## ")) push({ kind: "h2", text: t.slice(3) });
    else if (t.startsWith("# ")) push({ kind: "h1", text: t.slice(2) });
    else if (t.startsWith("! ")) push({ kind: "result", text: t.slice(2) });
    else if (t.startsWith("> ")) push({ kind: "note", text: t.slice(2) });
    else if (/^graph\s*:/i.test(t)) push({ kind: "graph", spec: t.replace(/^graph\s*:/i, "") });
    else if (/^diagram\s*:/i.test(t)) push({ kind: "diagram", spec: t.replace(/^diagram\s*:/i, "") });
    else if (t.startsWith("$$") && (t.indexOf("$$", 2) < 0 || t.endsWith("$$"))) {
      // display formula, possibly over several lines (a line like "$$a$$ text" is plain text)
      let tex = t;
      while (tex.indexOf("$$", 2) < 0 && i + 1 < lines.length) tex += "\n" + lines[++i].trim();
      push({ kind: "math", text: tex.replace(/\n/g, " ") });
    } else if (t.startsWith("|")) {
      const rows = [cells(t)];
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
        const r = lines[++i].trim();
        if (!/^\|[\s:|-]+\|?$/.test(r)) rows.push(cells(r));
      }
      push({ kind: "table", rows });
    } else {
      // plain text: join with the following plain lines
      let text = t;
      while (i + 1 < lines.length && lines[i + 1].trim() && !tags[i] && !/^\s*(#|!|>|@|\||\$\$|-{3,}|\.{3}\s*$|…\s*$|\[[#\w]+\]|graph\s*:|diagram\s*:)/i.test(lines[i + 1])) text += "\n" + lines[++i].trim();
      push({ kind: "text", text });
    }
    if (blocks.length > before) blocks.at(-1).tag = tags.slice(i0, i + 1).find(Boolean);
  }

  const actions = [];
  const warnings = [...warningsEarly];
  const tagged = {}; // {#tag} -> action name
  const columns = []; // names per column
  const sizes = []; // estimated size per column
  let prev = null;
  blocks.forEach((b, n) => {
    const name = `md${n}`;
    const style = STYLE[b.kind];
    const input = {};
    let tool = "write";
    if (b.kind === "graph") {
      tool = "graph";
      try {
        const g = graphInput(b.spec);
        Object.assign(input, g.input);
        if (g.panel) b.panel = true;
      } catch (e) {
        warnings.push(`graph: ${e.message}`);
        return;
      }
    } else if (b.kind === "diagram") {
      tool = "diagram";
      try {
        Object.assign(input, diagramInput(b.spec));
      } catch (e) {
        warnings.push(`diagram: ${e.message}`);
        return;
      }
    } else if (b.kind === "table") {
      tool = "table";
      input.rows = b.rows;
      input.size = style.size;
    } else {
      input.text = b.text;
      input.size = style.size;
    }
    if (b.color ?? style.color) input.color = b.color ?? style.color;
    if (b.step) input.step = b.step;
    if (b.tag) tagged[b.tag] = name;
    // Layout: below the previous item of the same column; a new column goes to the
    // right of the whole previous column, level with its top.
    const col = (columns[b.column] ??= []);
    if (col.length) Object.assign(input, { below: `@${col.at(-1)}`, gap: style.gap });
    else if (prev !== null) {
      const left = columns.slice(0, b.column).reverse().find((c) => c?.length);
      if (left) Object.assign(input, { right_of: left.map((x) => `@${x}`), gap: 60 });
    }
    col.push(name);
    prev = name;
    const e = estimate(b, input);
    (sizes[b.column] ??= { w: 0, h: 0 });
    sizes[b.column].w = Math.max(sizes[b.column].w, e.w);
    sizes[b.column].h += e.h + (style.gap ?? 40);
    actions.push({ tool, name, input });
    if (b.panel) actions.push({ tool: "graph_update", input: { id: `@${name}`, open_panel: true } });
  });
  // Diagrams with "link": connect them to the nearest graph of the answer. The
  // expressions are set together with the link (after both exist), so the first
  // drawing doesn't complain about unknown variables.
  const graphs = actions.filter((a) => a.tool === "graph").map((a) => a.name);
  for (const a of actions.filter((x) => x.tool === "diagram" && x.input.link === true)) {
    delete a.input.link;
    const i = actions.indexOf(a);
    const target = actions.slice(i + 1).find((x) => x.tool === "graph")?.name ?? graphs.filter((n) => actions.findIndex((x) => x.name === n) < i).at(-1);
    if (!target) { warnings.push("diagram: link needs a graph: line in the same answer"); continue; }
    const params = {};
    // only parameters that are expressions move; colours, options and placement stay
    const KEEP = ["kind", "orientation", "current", "color", "path_color", "object_color", "image_color", "ray_color", "below", "right_of", "above", "left_of"];
    for (const [k, val] of Object.entries(a.input)) if (typeof val === "string" && !KEEP.includes(k)) { params[k] = val; delete a.input[k]; }
    actions.push({ tool: "edit_item", input: { id: `@${a.name}`, link: `@${target}`, params } });
  }
  // Arrows and marks, once everything they point at exists.
  const ref = (x) => (x in tagged ? `@${tagged[x]}` : /^md\d+$/.test(x) ? `@${x}` : x.replace(/^@/, ""));
  for (const mk of marks) {
    const input = { kind: mk.kind, from: ref(mk.from) };
    if (mk.to) input.to = ref(mk.to);
    if (mk.label) input.label = mk.label;
    if (mk.color) input.color = mk.color;
    if (mk.bend) input.bend = mk.bend;
    if (mk.step) input.step = mk.step;
    actions.push({ tool: "annotate", input });
  }
  // The first item looks for free space big enough for the whole answer,
  // or takes the place of an earlier answer, or goes below one.
  const filled = sizes.filter(Boolean);
  const first = actions.find((a) => a.name);
  if (first && opts.replace) {
    first.input.at_group = opts.replace;
    actions.unshift({ tool: "erase", input: { groups: [opts.replace] } });
  } else if (first && opts.append) {
    Object.assign(first.input, { below: opts.append, gap: 50 });
  } else if (actions.length > 1 && filled.length) {
    actions[0].input.reserve = { w: Math.round(filled.reduce((s, c) => s + c.w, 0) + 60 * (filled.length - 1)), h: Math.round(Math.max(...filled.map((c) => c.h))) };
  }
  // Finally make sure the whole answer is in view (only moves if it isn't).
  if (actions.length > 1) actions.push({ tool: "show", input: { ids: columns.flat().map((x) => `@${x}`), if_needed: true } });
  return { actions, warnings };
}
