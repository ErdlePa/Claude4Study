// Electron main process: the window, saving several named whiteboards,
// screenshots, and the local control interface that Claude Code uses to draw.
const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("path");
const fs = require("fs");

// Data lives in %APPDATA%\Claude4Study (boards, screenshots, control.json).
// Boards from the old "study-whiteboard" folder are copied over once.
{
  const appData = app.getPath("appData");
  const dir = path.join(appData, "Claude4Study"), old = path.join(appData, "study-whiteboard", "boards");
  if (!fs.existsSync(path.join(dir, "boards")) && fs.existsSync(old)) fs.cpSync(old, path.join(dir, "boards"), { recursive: true });
  app.setPath("userData", dir);
}
const { startControlServer } = require("./control");
const { BoardStore } = require("./boards");
const { startClaude } = require("./claude");
const { startRemote } = require("./remote");
const auth = require("./auth");

let win = null;
let store = null;
let stopControl = null;
let claude = null;
let remote = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    backgroundColor: "#1d1f23",
    title: "Claude4Study",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false, // keep drawing while the window is behind other windows
    },
  });
  win.loadFile(path.join(__dirname, "..", "renderer", "index.html"));
  // Surface errors from the window in the terminal.
  win.webContents.on("console-message", (e) => {
    if (e.level === "error" || e.level === "warning") console.error(`[window ${e.level}] ${e.message} (${e.sourceId}:${e.lineNumber})`);
  });
}

// ---------- saving ----------
let saveTimer = null;
let pending = null; // { id, board }
let quitting = false; // then saves are written at once
function flushSave() {
  clearTimeout(saveTimer);
  if (!pending) return;
  const { id, board } = pending;
  pending = null;
  try {
    store.save(id, board);
  } catch (e) {
    console.error("save:", e);
  }
}
// The renderer names the board it saves: a save that was on its way while another board
// was opened must not land in the new one.
ipcMain.on("board-save", (_e, { id, board }) => {
  if (pending && pending.id !== id) flushSave();
  pending = { id, board };
  clearTimeout(saveTimer);
  if (quitting) flushSave();
  else saveTimer = setTimeout(flushSave, 800);
});

// ---------- boards ----------
const boards = {
  list: (o) => store.list(o),
  current: () => store.load(store.currentId),
  currentMeta: () => store.info(store.currentId),
  find: (key) => store.find(key),
  load: (id) => store.load(id),
  open(id) {
    flushSave();
    const data = store.load(id);
    store.setCurrent(id);
    win?.webContents.send("board-loaded", data);
    return data.meta;
  },
  create(name) {
    flushSave();
    const { id } = store.create(name);
    return boards.open(id);
  },
  rename(id, name) {
    store.rename(id, name);
    return store.load(id).meta;
  },
  async remove(id) {
    if (id === store.currentId) {
      flushSave();
      const other = store.list().find((b) => b.id !== id);
      if (other) boards.open(other.id);
      else boards.create();
    }
    await store.remove(id);
  },
};
ipcMain.handle("board-current", () => boards.current());
ipcMain.handle("boards-list", () => boards.list());
ipcMain.handle("boards-open", (_e, id) => boards.open(id));
ipcMain.handle("boards-new", (_e, name) => boards.create(name));
ipcMain.handle("boards-rename", (_e, id, name) => boards.rename(id, name));
ipcMain.handle("boards-delete", (_e, id) => boards.remove(id));
ipcMain.handle("board-thumbnail", (_e, id, b64) => store.saveThumbnail(id, b64));

// Capture a region of the window (CSS px) as a PNG, downscaled to <= maxW wide.
async function capture(rect, maxW = 1400) {
  const r = {
    x: Math.max(0, Math.round(rect.x)),
    y: Math.max(0, Math.round(rect.y)),
    width: Math.max(1, Math.round(rect.width)),
    height: Math.max(1, Math.round(rect.height)),
  };
  let img = await win.webContents.capturePage(r);
  const size = img.getSize();
  if (size.width > maxW) img = img.resize({ width: maxW, quality: "good" });
  return img.toPNG().toString("base64");
}
ipcMain.handle("capture", (_e, rect, maxW) => capture(rect, maxW));

// The renderer executes Claude's board actions and answers with results.
const actionWaiters = new Map();
let actionSeq = 0;
function runAction(action) {
  const id = ++actionSeq;
  return new Promise((resolve) => {
    actionWaiters.set(id, resolve);
    win.webContents.send("board-action", { id, action });
  });
}
ipcMain.on("board-action-result", (_e, { id, result }) => {
  const r = actionWaiters.get(id);
  if (r) {
    actionWaiters.delete(id);
    r(result);
  }
});
// Esc in the app: drop whatever Claude Code still has queued.
ipcMain.on("board-interrupt", () => {
  for (const r of actionWaiters.values()) r({ interrupted: true });
  actionWaiters.clear();
});

// Chat with the embedded Claude Code (see claude.js).
ipcMain.on("chat-ask", (_e, text) => claude?.ask(String(text)));
ipcMain.on("chat-stop", () => claude?.stop());
ipcMain.on("remote-toggle", () => remote?.toggle());
ipcMain.on("chat-login", async () => {
  const send = (m) => win?.webContents.send("auth-event", m);
  send({ state: "start" });
  const ok = await auth.login((t) => t && send({ state: "output", text: t }));
  send({ state: ok ? "done" : "failed" });
});
ipcMain.on("chat-new", () => claude?.newSession());
ipcMain.on("chat-fast", (_e, f) => claude?.setFast(!!f));
ipcMain.on("chat-warm", () => claude?.warm());

app.whenReady().then(() => {
  remote = startRemote({ send: (m) => win?.webContents.send("remote-event", m) });
  claude = startClaude({ send: (m) => win?.webContents.send("chat-event", m), sessionsFile: path.join(app.getPath("userData"), "chat-sessions.json") });
  store = new BoardStore(path.join(app.getPath("userData"), "boards"), { trash: (f) => shell.trashItem(f) });
  createWindow();
  // Sign-in is offered when the chat or Remote Control report a login error (auth.status is not
  // reliable here: the app can inherit a login that `claude auth status` does not see).
    stopControl = startControlServer({
    userDataDir: app.getPath("userData"),
    getWin: () => win,
    runAction,
    boards,
  });
});

app.on("before-quit", () => {
  quitting = true;
  stopControl?.();
  claude?.dispose();
  remote?.dispose();
  flushSave();
});
app.on("window-all-closed", () => app.quit());
