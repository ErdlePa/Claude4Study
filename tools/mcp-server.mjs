#!/usr/bin/env node
// MCP server (stdio) that exposes the Claude4Study whiteboard to Claude Code as tools:
// every drawing tool from src/main/tools.js, plus board_do (several actions in one call),
// board_state, board_screenshot (returns the image), board_calc and boards.
// Registered for this project in .mcp.json. Speaks JSON-RPC 2.0, one message per line.
import fs from "fs";
import { createRequire } from "module";
import { call } from "./client.mjs";
import { calc, checkSteps } from "./calc.mjs";
import { mdToActions } from "./md.mjs";

const require = createRequire(import.meta.url);
const { TOOLS } = require("../src/main/tools.js");

const fastProp = { fast: { type: "boolean", description: "Skip the drawing animation (instant)" } };
const clean = (schema) => {
  const { position, ...rest } = schema;
  return { ...rest, properties: { ...rest.properties, ...fastProp } };
};

const BOARD_TOOLS = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  inputSchema: clean(t.input_schema),
}));

const EXTRA_TOOLS = [
  {
    name: "board_md",
    description:
      "FASTEST way to answer: write a whole answer as a few lines of compact markup; it is laid out top to bottom in the user's view. " +
      "Lines: '# Heading' (yellow), '## Sub' (orange), plain text with $inline$ LaTeX (consecutive lines = one block), '$$ display $$', " +
      "'! result' (green, larger), '> note' (small grey), '[red] ...' (colour for that line), '| a | b |' table rows, " +
      "'graph: y = x^2; a = 1 | x 0..3 | y -1..9 | xl t in s | yl x in m | eq | pi | panel | title T | w 500 | h 350 | nogrid | noaxes' (noaxes: no axes, a pure sketch) " +
      "(rows separated by ';', graph syntax as in the graph tool, incl. ode(\"x'' = …\", x0, v0); panel opens the sliders for the user), " +
      "'graph: z = x^2 - y^2 | 3d | z -5..5' (3D), " +
      "'diagram: incline | angle 30 | forces gravity normal friction | label.gravity $m\\vec g$' (physics sketches, see the diagram tool; " +
      "'| sliders phi0 = 0.4 [0..1]; l = 1; g = 9.81; t = 0 [0..10]' gives the diagram its own slider bar (▶ plays) without a coordinate system, " +
      "'| link' instead drives it by the sliders of the answer's graph; circuits: " +
      "'diagram: circuit | elements battery:U_0 resistor:R_1 (resistor:R_2 lamp) switch | current I'; also triangle, numberline, venn, molecule, feynman), '---' starts a new column to the right. " +
      "Name a block with '{#name}' at the end of its line; then arrows and marks in the same answer: '@-> a b label' (arrow a→b, label at the middle; " +
      "lines right above each other get an arc on the right), '@~> a b' (curved), '@<-> a b', '@-- a b', '@box a label', '@circle a', '@underline a', '@strike a', " +
      "'@check a', '@cross a' (targets: names, or ids on the board like c12, u3, g4). A line '...' makes the rest appear step by step (the user clicks Next / presses N). " +
      "replace: \"g4\" redraws answer g4 in its place (old one erased); append: \"g4\" continues below answer g4. " +
      "Returns the group, each item's id and bbox, and problems (latex_error, overlaps, graph row errors).",
    inputSchema: {
      type: "object",
      properties: {
        md: { type: "string", description: "The whole answer in the markup above (this field is named md)" },
        replace: { type: "string", description: "Group id of an earlier answer to replace in place" },
        append: { type: "string", description: "Group id of an earlier answer to continue below" },
        ...fastProp,
      },
      required: ["md"],
    },
  },
  {
    name: "board_do",
    description:
      "Run several whiteboard actions in order in one call (fastest for a whole answer): " +
      "[{tool, input, name?}, ...] with the same tools and inputs as the individual whiteboard tools. " +
      "Give an action a name and use \"@name\" (or \"@prev\" for the item drawn just before) in later actions wherever an id goes: " +
      "below/right_of/above/left_of, id, ids. The call is one group (returned as group, e.g. \"g4\"): erase or move_items with groups: [\"g4\"] " +
      "takes the whole answer. Each drawn item is checked: latex_error (formula did not render) and overlaps (ids it covers) appear in its result.",
    inputSchema: {
      type: "object",
      properties: {
        actions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tool: { type: "string" },
              input: { type: "object" },
              name: { type: "string", description: "Name for the item this action draws, used as \"@name\" by later actions" },
            },
            required: ["tool", "input"],
          },
        },
        ...fastProp,
      },
      required: ["actions"],
    },
  },
  {
    name: "board_state",
    description:
      "The whiteboard's state: mode (study/teach), open board, the user's view, a free spot, and the items in view, new or selected " +
      "(ids, bounding boxes, texts, graph rows). Set full: true for every item on the board.",
    inputSchema: { type: "object", properties: { full: { type: "boolean" } } },
  },
  {
    name: "board_screenshot",
    description:
      "See the board: a screenshot of the user's current view (their handwriting included). Give a region (world units) to move the view there first, " +
      "or ui: true for the whole window with toolbar and open panels.",
    inputSchema: {
      type: "object",
      properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" }, ui: { type: "boolean" } },
    },
  },
  {
    name: "board_calc",
    description:
      "Calculator (mathjs) to check numbers before writing them. Statements separated by ';' share variables. Besides mathjs " +
      "(derivative, simplify, units with 'to', constants like speedOfLight, matrices, complex numbers): integral(f, a, b), roots(f, a, b), " +
      "extrema(f, a, b), deriv(f, x0, n), limit(f, x0), taylor('expr', x0, n), where f is 'expr in x' or a function defined before.",
    inputSchema: { type: "object", properties: { expressions: { type: "string" } }, required: ["expressions"] },
  },
  {
    name: "board_check",
    description:
      "Check a calculation line by line (e.g. the student's, after reading it): expressions must keep their value, equations their solutions " +
      "(tested numerically, also with several variables). Returns first_error (line number or null) and per line ok / wrong (with a counterexample) / unsure / note. " +
      "Lines like '| -3' are notes; plain math or simple LaTeX (\\frac, \\cdot, ², √) is fine.",
    inputSchema: {
      type: "object",
      properties: { steps: { type: "array", items: { type: "string" }, description: "The lines in order, e.g. [\"2x + 3 = 7\", \"2x = 4\", \"x = 2\"]" } },
      required: ["steps"],
    },
  },
  {
    name: "boards",
    description:
      "Manage saved whiteboards: list them, open one (by id or part of its name), start a new one, rename one, " +
      "or delete one (moves it to the Recycle Bin; exact id; only when the user asks).",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "open", "new", "rename", "delete"] },
        board: { type: "string", description: "Id or name (open, rename, delete)" },
        name: { type: "string", description: "Name (new, rename)" },
      },
      required: ["action"],
    },
  },
];

const ALL_TOOLS = [...EXTRA_TOOLS, ...BOARD_TOOLS];
const BOARD_NAMES = new Set(BOARD_TOOLS.map((t) => t.name));

// Turn results into MCP content: compact JSON text, plus the image of any screenshot.
function content(result) {
  const images = [];
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      if (typeof v.screenshot === "string" && fs.existsSync(v.screenshot)) images.push(v.screenshot);
      Object.values(v).forEach(walk);
    }
  };
  walk(result);
  return [
    { type: "text", text: typeof result === "string" ? result : JSON.stringify(result) },
    ...images.map((f) => ({ type: "image", mimeType: "image/png", data: fs.readFileSync(f).toString("base64") })),
  ];
}

async function runTool(name, args = {}) {
  if (BOARD_NAMES.has(name)) {
    const { fast, ...input } = args;
    const { group, results } = await call("POST", "/actions", { actions: [{ tool: name, input }], fast: !!fast });
    return { ...results[0], group };
  }
  switch (name) {
    case "board_md": {
      // The markup goes in "md"; take a near-miss name too instead of silently drawing nothing.
      const md = [args.md, args.markdown, args.text, args.content].find((v) => typeof v === "string" && v.trim());
      if (!md) return { error: `board_md: nothing to draw: give the answer's markup in "md" (got ${Object.keys(args).join(", ") || "no fields"})` };
      const { actions, warnings } = mdToActions(md, { replace: args.replace, append: args.append });
      if (!actions.length) return { error: "board_md: the markup produced nothing to draw" };
      const out = await call("POST", "/actions", { actions, fast: !!args.fast });
      // Short answer: what was drawn, and anything that needs fixing.
      const seen = new Set();
      const items = [];
      for (const { tool, name, ...r } of out.results) {
        if (r.error) { items.push({ tool, error: r.error }); continue; }
        if (!r.id || seen.has(r.id)) continue; // show, open_panel: nothing new to report
        seen.add(r.id);
        delete r.view;
        if (r.expressions) {
          const notable = r.expressions.filter((e) => e.error || (e.value !== undefined && e.kind !== "define_var"));
          delete r.expressions;
          if (notable.length) r.rows = notable.map((e) => `${e.text}${e.error ? ` ⚠ ${e.error}` : ` = ${e.value}`}`);
        }
        items.push(r);
      }
      return { group: out.group, items, ...(warnings.length ? { warnings } : {}) };
    }
    case "board_do":
      return call("POST", "/actions", { actions: args.actions ?? [], fast: !!args.fast });
    case "board_state":
      return call("GET", args.full ? "/state" : "/state?brief=1");
    case "board_screenshot": {
      const region = ["x", "y", "width", "height"].every((k) => Number.isFinite(args[k]));
      return call("POST", "/screenshot", region ? { x: args.x, y: args.y, width: args.width, height: args.height } : { ui: !!args.ui });
    }
    case "board_calc":
      return calc(args.expressions ?? "");
    case "board_check":
      return checkSteps(args.steps ?? []);
    case "boards": {
      const a = args.action;
      if (a === "list") return call("GET", "/boards");
      if (a === "new") return call("POST", "/boards/new", { name: args.name });
      if (a === "open") return call("POST", "/boards/open", { board: args.board });
      if (a === "rename") return call("POST", "/boards/rename", { board: args.board, name: args.name });
      if (a === "delete") return call("POST", "/boards/delete", { board: args.board });
      throw new Error(`Unknown action ${a}`);
    }
  }
  throw new Error(`Unknown tool ${name}`);
}

// ---------- JSON-RPC over stdio ----------
const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

async function handle(msg) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications (initialized, cancelled, ...)
  try {
    switch (method) {
      case "initialize":
        return send({
          id,
          result: {
            protocolVersion: params?.protocolVersion ?? "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "claude4study-whiteboard", version: "1.0.0" },
            instructions:
              "Tools for the Claude4Study whiteboard (the app must be running: npm start). Answer fast: the board state (mode study/teach) " +
              "usually comes with the user's message; otherwise board_state. Write a whole answer with one board_md call (compact markup); " +
              "arrows and marks between blocks go in the same board_md ('@-> a b'); board_md replace/append redraws or continues an answer; " +
              "handwriting reads the student's ink cheaply (store what you read); board_check checks a calculation; tidy removes overlaps. " +
              "Use board_do or the single tools only for sketches and changes. Use graph rows for every plot. Results report latex_error and overlaps.",
          },
        });
      case "ping":
        return send({ id, result: {} });
      case "tools/list":
        return send({ id, result: { tools: ALL_TOOLS } });
      case "tools/call": {
        try {
          const result = await runTool(params.name, params.arguments);
          const isError = !!(result && typeof result === "object" && !Array.isArray(result) && result.error && Object.keys(result).length <= 2);
          return send({ id, result: { content: content(result), isError } });
        } catch (e) {
          return send({ id, result: { content: [{ type: "text", text: e.message }], isError: true } });
        }
      }
      default:
        return send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (e) {
    send({ id, error: { code: -32603, message: String(e?.message ?? e) } });
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let i;
  while ((i = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, i).trim();
    buffer = buffer.slice(i + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      send({ id: null, error: { code: -32700, message: "Parse error" } });
      continue;
    }
    handle(msg);
  }
});
process.stdin.on("end", () => process.exit(0));
