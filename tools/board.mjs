#!/usr/bin/env node
// Drive the running Claude4Study whiteboard from the command line (see docs/claude-interface.md).
//
//   node tools/board.mjs state                 board summary (items, view, free space) and mode as JSON
//   node tools/board.mjs state --brief         only the view, a free spot and the items in view / new / selected
//   node tools/board.mjs mode                  "study" or "teach" (the switch in the app's toolbar)
//   node tools/board.mjs shot                  screenshot of the current view -> prints PNG path
//   node tools/board.mjs shot X Y W H          move the view to that world region, then screenshot
//   node tools/board.mjs shot --ui             the whole window as the student sees it (toolbar, panels)
//   node tools/board.mjs do actions.json       run a JSON array of {tool, input} actions in order
//   node tools/board.mjs do -                  same, reading the JSON from stdin
//   node tools/board.mjs do --fast FILE        no drawing animations (instant)
//   node tools/board.mjs md FILE|-             draw a whole answer written in compact markup (see tools/md.mjs)
//   node tools/board.mjs md --replace g4 FILE  redraw answer g4 in its place (--append g4: continue below it)
//   node tools/board.mjs calc "EXPR; EXPR"     compute with mathjs (derivative, simplify, units, integral, roots, ...)
//   node tools/board.mjs check "L1; L2; L3"    check a calculation line by line (first wrong line)
//   node tools/board.mjs boards                list the saved whiteboards (newest first)
//   node tools/board.mjs open NAME|ID          open a whiteboard (part of the name is enough)
//   node tools/board.mjs new [NAME]            start a new whiteboard
//   node tools/board.mjs rename NAME|ID NEW    rename a whiteboard
//   node tools/board.mjs delete ID             move a whiteboard to the Recycle Bin (give the exact id)
//
// Tools: write, draw_shape, draw_path, graph, graph_update, table, edit_item, show, point, look, erase, move_items,
// diagram, annotate, handwriting, tidy, reveal, copy_items, undo_answer
// (inputs: see src/main/tools.js).
import fs from "fs";
import { call as rawCall } from "./client.mjs";

async function call(method, route, body) {
  try {
    return await rawCall(method, route, body);
  } catch (e) {
    console.error(e.message);
    process.exit(e.code === "not-running" ? 2 : 1);
  }
}

const [cmd, ...args] = process.argv.slice(2);
let out;
if (cmd === "state") {
  out = await call("GET", args.includes("--brief") ? "/state?brief=1" : "/state");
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
} else if (cmd === "md") {
  const fast = args.includes("--fast");
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const replace = opt("--replace"), append = opt("--append");
  const file = args.filter((a) => a !== "--fast")[0];
  const { mdToActions } = await import("./md.mjs");
  const { actions, warnings } = mdToActions(file === "-" || !file ? fs.readFileSync(0, "utf8") : fs.readFileSync(file, "utf8"), { replace, append });
  out = await call("POST", "/actions", { actions, fast });
  if (warnings.length) out.warnings = warnings;
} else if (cmd === "calc") {
  const { calc } = await import("./calc.mjs");
  console.log(calc(args.join(" ")));
  process.exit(0);
} else if (cmd === "check") {
  const { checkSteps } = await import("./calc.mjs");
  console.log(JSON.stringify(checkSteps(args.join(" ")), null, 1));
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
  console.log(fs.readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 25).join("\n"));
  process.exit(cmd ? 1 : 0);
}
console.log(JSON.stringify(out, null, 1));
