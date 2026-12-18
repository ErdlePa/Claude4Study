// Remote Control: `claude remote-control` in the project folder lets the user start and steer
// Claude Code sessions from claude.ai/code or the Claude mobile app while this PC runs the board.
// Those sessions start in this folder, so they use the same .mcp.json (whiteboard tools),
// settings and prompt hook, and draw on the board that is open in the app.
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const PROJECT_DIR = path.join(__dirname, "..", "..");
const strip = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

function startRemote({ send }) {
  let proc = null;
  const emit = (state, text) => send({ state, text });

  function start() {
    if (proc) return;
    const exe = path.join(os.homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
    const have = fs.existsSync(exe);
    proc = spawn(have ? exe : "claude", ["remote-control", "--name", "Claude4Study"], {
      cwd: PROJECT_DIR, shell: !have && process.platform === "win32", windowsHide: true,
    });
    const mine = proc;
    emit("starting", "Remote Control startet …");
    let last = "";
    const onData = (d) => {
      const lines = strip(String(d)).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return;
      last = lines.slice(-4).join("\n");
      const url = last.match(/https:\/\/\S+/);
      emit("on", url ? url[0] : last);
    };
    mine.stdout.on("data", onData);
    mine.stderr.on("data", onData);
    mine.on("error", (e) => { if (proc === mine) proc = null; emit("off", e.code === "ENOENT" ? "`claude` nicht gefunden." : String(e.message)); });
    mine.on("close", (code) => { if (proc === mine) { proc = null; emit("off", code ? `Remote Control beendet (Code ${code}).\n${last}` : ""); } });
  }
  function stop() {
    if (!proc) return;
    const p = proc;
    proc = null;
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true });
    else p.kill("SIGINT");
    emit("off", "");
  }
  return { start, stop, toggle: () => (proc ? stop() : start()), dispose: stop };
}

module.exports = { startRemote };
