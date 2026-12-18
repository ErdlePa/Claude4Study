#!/usr/bin/env node
// Drive the running Claude4Study whiteboard from the command line (see docs/claude-interface.md).
//
//   node tools/board.mjs state                 board summary (items, view, free space) and mode as JSON
//   node tools/board.mjs mode                  "study" or "teach" (the switch in the app's toolbar)
//   node tools/board.mjs shot                  screenshot of the current view -> prints PNG path
//   node tools/board.mjs shot X Y W H          move the view to that world region, then screenshot
//   node tools/board.mjs shot --ui             the whole window as the student sees it (toolbar, panels)
//   node tools/board.mjs do actions.json       run a JSON array of {tool, input} actions in order
//   node tools/board.mjs do -                  same, reading the JSON from stdin
//   node tools/board.mjs do --fast FILE        no drawing animations (instant)
//   node tools/board.mjs calc "EXPR; EXPR"     compute with mathjs (derivative, simplify, units, integral, roots, ...)
//   node tools/board.mjs boards                list the saved whiteboards (newest first)
//   node tools/board.mjs open NAME|ID          open a whiteboard (part of the name is enough)
//   node tools/board.mjs new [NAME]            start a new whiteboard
//   node tools/board.mjs rename NAME|ID NEW    rename a whiteboard
//   node tools/board.mjs delete ID             move a whiteboard to the Recycle Bin (give the exact id)
//
// Tools: write, draw_shape, draw_path, graph, graph_update, table, edit_item, show, point, look, erase, move_items
// (inputs: see src/main/tools.js).
import fs from "fs";
import path from "path";
import os from "os";

// The same folder Electron uses for app.getPath("appData").
const appData =
  process.platform === "win32" ? process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming")
  : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Application Support")
  : process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config");
const controlFile = path.join(appData, "Claude4Study", "control.json");

function control() {
  if (!fs.existsSync(controlFile)) {
    console.error("The app is not running (start it with: npm start).");
    process.exit(2);
  }
  return JSON.parse(fs.readFileSync(controlFile, "utf8"));
}

async function call(method, route, body) {
  const { port, token } = control();
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method,
      headers: { "x-board-token": token, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    console.error("Could not reach the app. Is it running? (npm start)");
    process.exit(2);
  }
  const data = await res.json();
  if (!res.ok) {
    console.error(`Error ${res.status}: ${data.error}`);
    process.exit(1);
  }
  return data;
}

const [cmd, ...args] = process.argv.slice(2);
let out;
if (cmd === "state") {
  out = await call("GET", "/state");
} else if (cmd === "mode") {
  out = await call("GET", "/mode");
} else if (cmd === "shot") {
  const ui = args.includes("--ui");
  const nums = args.filter((a) => a !== "--ui");
  const [x, y, width, height] = nums.map(Number);
  out = await call("POST", "/screenshot", nums.length === 4 ? { x, y, width, height } : { ui });
} else if (cmd === "do") {
  const fast = args.includes("--fast");
  const file = args.filter((a) => a !== "--fast")[0];
  const src = file === "-" || !file ? fs.readFileSync(0, "utf8") : fs.readFileSync(file, "utf8");
  const parsed = JSON.parse(src);
  out = await call("POST", "/actions", { actions: Array.isArray(parsed) ? parsed : parsed.actions, fast });
} else if (cmd === "calc") {
  const { calc } = await import("./calc.mjs");
  console.log(calc(args.join(" ")));
  process.exit(0);
} else if (cmd === "boards") {
  out = await call("GET", "/boards");
} else if (cmd === "open") {
  out = await call("POST", "/boards/open", { board: args.join(" ") });
} else if (cmd === "new") {
  out = await call("POST", "/boards/new", { name: args.join(" ") || undefined });
} else if (cmd === "delete") {
  out = await call("POST", "/boards/delete", { board: args[0] });
} else if (cmd === "rename") {
  out = await call("POST", "/boards/rename", { board: args[0], name: args.slice(1).join(" ") });
} else {
  console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 21).join("\n"));
  process.exit(cmd ? 1 : 0);
}
console.log(JSON.stringify(out, null, 1));
