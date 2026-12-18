#!/usr/bin/env node
// MCP server (stdio) that exposes the Claude4Study whiteboard to Claude Code as tools:
// every drawing tool from src/main/tools.js, plus board_do (several actions in one call),
// board_state, board_screenshot (returns the image), board_calc and boards.
// Registered for this project in .mcp.json. Speaks JSON-RPC 2.0, one message per line.
import fs from "fs";
import { createRequire } from "module";
import { call } from "./client.mjs";
import { calc } from "./calc.mjs";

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
              "Tools for the Claude4Study whiteboard (the app must be running: npm start). Check board_state (mode: study/teach) first, " +
              "use board_do for a whole answer, and graph for every plot. Items without x/y are placed in free space automatically.",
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
