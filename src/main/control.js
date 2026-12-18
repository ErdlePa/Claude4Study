// Local control interface so Claude Code (or a script) on this computer can
// read the board, take screenshots, draw on it (tools in tools.js) and open,
// create or rename whiteboards. Listens on 127.0.0.1 only and requires a random token that is
// stored in control.json in the app data folder (%APPDATA%\Claude4Study on Windows).
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { validate } = require("./tools");

const DEFAULT_PORT = 47815;

// Inside one batch of actions, an action can be given a "name" and later ones can
// use "@name" (or "@prev" for the previous item) wherever an item id goes.
const REF_KEYS = ["below", "right_of", "above", "left_of", "id", "ids", "link", "from", "to"];
function resolveRefs(input, names, prev) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const one = (v) => {
    if (typeof v !== "string" || !v.startsWith("@")) return v;
    const key = v.slice(1);
    if (key === "prev" || key === "last") {
      if (!prev) throw new Error(`${v}: no item was drawn before this action`);
      return prev;
    }
    if (!(key in names)) throw new Error(`Unknown reference ${v}: give an earlier action "name": "${key}"`);
    return names[key];
  };
  const out = { ...input };
  for (const k of REF_KEYS) {
    if (Array.isArray(out[k])) out[k] = out[k].map(one);
    else if (k in out) out[k] = one(out[k]);
  }
  return out;
}

function startControlServer({ userDataDir, getWin, runAction, boards }) {
  const token = crypto.randomBytes(24).toString("hex");
  const shotDir = path.join(userDataDir, "shots");
  const controlFile = path.join(userDataDir, "control.json");

  const saveImage = (b64, name) => {
    fs.mkdirSync(shotDir, { recursive: true });
    const file = path.join(shotDir, `${name}-${Date.now()}.png`);
    fs.writeFileSync(file, Buffer.from(b64, "base64"));
    // keep the folder small
    const files = fs.readdirSync(shotDir).sort();
    for (const f of files.slice(0, Math.max(0, files.length - 30))) fs.rmSync(path.join(shotDir, f), { force: true });
    return file;
  };

  // Replace inline screenshots with a file path the caller can open.
  const publish = (result, name) => {
    if (result?.image) {
      const { image, ...rest } = result;
      return { ...rest, screenshot: saveImage(image, name) };
    }
    return result;
  };

  async function handle(req, body) {
    const url = new URL(req.url, "http://localhost");
    const win = getWin();
    if (!win) throw Object.assign(new Error("window not ready"), { status: 503 });

    if (req.method === "GET" && url.pathname === "/state") {
      const brief = !!url.searchParams.get("brief");
      const { mode, board } = JSON.parse(await win.webContents.executeJavaScript(`JSON.stringify({ mode: window.__mode, board: window.__board.summarize({ brief: ${brief} }) })`));
      return { mode, whiteboard: boards.currentMeta(), board };
    }
    if (req.method === "GET" && url.pathname === "/mode") {
      return { mode: await win.webContents.executeJavaScript("window.__mode") };
    }
    // Whiteboards: list, open (by id or name), create, rename.
    if (req.method === "GET" && url.pathname === "/boards") {
      const cur = boards.currentMeta().id;
      return { boards: boards.list({ thumbs: false }).map(({ thumb, ...b }) => ({ ...b, current: b.id === cur || undefined, updated: new Date(b.updated).toISOString() })) };
    }
    if (req.method === "POST" && ["/boards/open", "/boards/new", "/boards/rename", "/boards/delete"].includes(url.pathname)) {
      await runAction({ tool: "thumbnail", input: {} });
      if (url.pathname === "/boards/new") return { opened: boards.create(body?.name) };
      const b = boards.find(body?.board ?? "");
      if (!b) throw Object.assign(new Error(`No whiteboard matches "${body?.board}"`), { status: 404 });
      if (url.pathname === "/boards/rename") return { renamed: boards.rename(b.id, body?.name) };
      if (url.pathname === "/boards/delete") {
        if (b.id !== body?.board) throw Object.assign(new Error("delete needs the exact id (see boards)"), { status: 400 });
        await boards.remove(b.id);
        return { recycled: { id: b.id, name: b.name } };
      }
      return { opened: boards.open(b.id) };
    }
    // Bring the board to the front (without taking keyboard focus) so the
    // student sees what is being drawn, and screenshots aren't blank.
    const reveal = async () => {
      if (win.isMinimized()) {
        win.restore();
        await new Promise((r) => setTimeout(r, 400));
      }
      win.moveTop();
    };
    if (req.method === "POST" && url.pathname === "/screenshot") {
      // With a region the student's view moves there (like the look tool);
      // without one, the current view is captured as is.
      await reveal();
      const r = body && ["x", "y", "width", "height"].every((k) => typeof body[k] === "number");
      const result = await runAction(r ? { tool: "look", input: body } : { tool: "snapshot", input: { ui: !!body?.ui } });
      return publish(result, "board");
    }
    if (req.method === "POST" && url.pathname === "/actions") {
      const actions = Array.isArray(body?.actions) ? body.actions : [];
      await reveal();
      // One call = one answer = one group, so it can be erased, moved or undone as a whole.
      const { group } = await runAction({ tool: "begin_group", input: {} });
      const names = {};
      let prev = null;
      const results = [];
      for (const a of actions) {
        const { name: inName, ...rest } = a.input ?? {};
        const name = a.name ?? inName;
        const head = { tool: a.tool, ...(name ? { name } : {}) };
        let input;
        try {
          input = resolveRefs(a.input && typeof a.input === "object" ? rest : a.input, names, prev);
        } catch (e) {
          results.push({ ...head, error: e.message });
          continue;
        }
        const err = validate(a.tool, input);
        if (err) {
          results.push({ ...head, error: err });
          continue;
        }
        // Copies from another saved board: hand the window that board's items.
        if (a.tool === "copy_items" && input.from_board) {
          const src = boards.find(input.from_board);
          if (!src) {
            results.push({ ...head, error: `No whiteboard matches "${input.from_board}"` });
            continue;
          }
          if (src.id !== boards.currentMeta().id) input = { ...input, from_items: boards.load(src.id).board?.items ?? [] };
        }
        const res = await runAction({ tool: a.tool, input, fast: !!(body.fast || a.fast) });
        if (res?.id) {
          prev = res.id;
          if (name) names[name] = res.id;
        }
        results.push({ ...head, ...publish(res, a.tool) });
        if (res?.interrupted) break;
      }
      return { group, results };
    }
    throw Object.assign(new Error("not found"), { status: 404 });
  }

  const server = http.createServer((req, res) => {
    const send = (status, obj) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(obj));
    };
    // Only local tools, never web pages: refuse browser requests and wrong tokens.
    if (req.headers.origin || req.headers["x-board-token"] !== token) return send(403, { error: "forbidden" });
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 5_000_000) req.destroy();
    });
    req.on("end", async () => {
      try {
        const body = data ? JSON.parse(data) : null;
        send(200, await handle(req, body));
      } catch (e) {
        send(e.status ?? 500, { error: String(e?.message ?? e) });
      }
    });
  });

  const listen = (port) =>
    server.listen(port, "127.0.0.1", () => {
      const actual = server.address().port;
      fs.writeFileSync(controlFile, JSON.stringify({ port: actual, token, pid: process.pid }));
    });
  server.on("error", (e) => {
    if (e.code === "EADDRINUSE") listen(0);
    else console.error("control server:", e);
  });
  listen(DEFAULT_PORT);

  return () => {
    server.close();
    try {
      const saved = JSON.parse(fs.readFileSync(controlFile, "utf8"));
      if (saved.token === token) fs.rmSync(controlFile, { force: true });
    } catch {}
  };
}

module.exports = { startControlServer };
