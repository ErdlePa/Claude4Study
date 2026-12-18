// Remote Control: `claude remote-control` in the project folder lets the user start and steer
// Claude Code sessions from claude.ai/code or the Claude mobile app while this PC runs the board.
// Those sessions start in this folder, so they use the same .mcp.json (whiteboard tools),
// settings and prompt hook, and draw on the board that is open in the app.
const { spawn } = require("child_process");
const path = require("path");
const { claudeCommand } = require("./claude");

const PROJECT_DIR = path.join(__dirname, "..", "..");
const strip = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "");

function startRemote({ send }) {
  let proc = null;
  const emit = (state, text) => send({ state, text });

  function start() {
    if (proc) return;
    const { cmd, shell } = claudeCommand();
    proc = spawn(cmd, ["remote-control", "--name", "Claude4Study"], { cwd: PROJECT_DIR, shell, windowsHide: true });
    const mine = proc;
    mine.stdin.on("error", () => {});
    emit("starting", "Remote Control startet …");
    let last = "", confirmed = false;
    const onData = (d) => {
      const lines = strip(String(d)).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return;
      last = lines.slice(-4).join("\n");
      const url = last.match(/https:\/\/\S+/);
      if (/must be logged in|not logged in|auth login/i.test(last)) { stop(); emit("login", last); return; }
      if (/\(y\/n\)/i.test(last)) { try { mine.stdin.write("y\n"); } catch {} }
      if (!confirmed && /\(y\/n\)|Remote Control (is )?(active|enabled|connected)|keeps running on this machine/i.test(last)) {
        confirmed = true;
        emit("on", "✅ Remote Control ist aktiv. Öffne den Code-Tab in der Claude-App oder claude.ai/code und wähle diesen PC.");
      }
    };
    mine.stdout.on("data", onData);
    mine.stderr.on("data", onData);
    mine.on("error", (e) => { if (proc === mine) proc = null; emit("off", e.code === "ENOENT" ? "`claude` nicht gefunden." : String(e.message)); });
    mine.on("close", (code) => { if (proc === mine) { proc = null; if (!/must be logged in|not logged in|auth login/i.test(last)) emit("off", code ? `Remote Control beendet (Code ${code}).\n${last}` : ""); } });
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
