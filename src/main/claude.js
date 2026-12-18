// Runs Claude Code inside the app: one long-lived `claude` CLI process in the
// project folder (stream-json in and out). It uses the user's own `claude login`
// (Pro/Max subscription), so no API key is needed. The project's .mcp.json,
// .claude/settings.json and prompt hook are picked up as usual, so the board tools
// and the board state work exactly like in a terminal session.
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const PROJECT_DIR = path.join(__dirname, "..", "..");

// The native installer puts claude(.exe) in ~/.local/bin, which is often not on PATH for GUI apps.
function claudeCommand() {
  const exe = path.join(os.homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return fs.existsSync(exe) ? { cmd: exe, shell: false } : { cmd: "claude", shell: process.platform === "win32" };
}

const needsLoginText = (t) => /not logged in|must be logged in|please run .*login|invalid api key|failed to authenticate/i.test(String(t || ""));

function startClaude({ send }) {
  let proc = null;
  let buf = "";
  let busy = false;
  let sessionId = null;
  let streamed = false;
  let disposed = false, procFast = false;
  let fast = false; // "schnell": faster model and less thinking

  const emit = (msg) => send(msg);

  function ensure() {
    if (proc) return true;
    const args = [
      "-p",
      "--input-format", "stream-json",
      "--output-format", "stream-json",
      "--include-partial-messages",
      "--verbose",
    ];
    procFast = fast;
    if (fast) args.push("--model", "sonnet", "--effort", "low");
    if (sessionId) args.push("--resume", sessionId);
    try {
      const { cmd, shell } = claudeCommand();
      proc = spawn(cmd, args, { cwd: PROJECT_DIR, shell, windowsHide: true, env: { ...process.env, CLAUDE4STUDY_CHAT: "1" } });
    } catch (e) {
      emit({ type: "error", text: String(e.message || e) });
      proc = null;
      return false;
    }
    const mine = proc;
    mine.stdin.on("error", () => {});
    mine.stdout.setEncoding("utf8");
    mine.stdout.on("data", (chunk) => {
      if (proc !== mine) return;
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) handle(line);
      }
    });
    let err = "";
    mine.stderr.setEncoding("utf8");
    mine.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    mine.on("error", (e) => {
      if (proc !== mine) return;
      emit({ type: "error", text: e.code === "ENOENT" ? "`claude` wurde nicht gefunden. Claude Code installieren und `claude login` ausführen." : String(e.message) });
      proc = null;
      if (busy) { busy = false; emit({ type: "done" }); }
    });
    mine.on("close", (code) => {
      if (proc !== mine) return;
      proc = null;
      if (busy) {
        busy = false;
        emit(needsLoginText(err) ? { type: "login", text: err.trim() } : { type: "error", text: err.trim() || `Claude wurde beendet (Code ${code}).` });
        emit({ type: "done" });
      }
    });
    return true;
  }

  let warmTimer = 0;
  function warmSoon() { clearTimeout(warmTimer); warmTimer = setTimeout(() => { if (!proc && !disposed) ensure(); }, 300); }

  function handle(line) {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.session_id) sessionId = m.session_id;
    if (m.type === "stream_event") {
      const ev = m.event || {};
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") { streamed = true; emit({ type: "text", text: ev.delta.text }); }
      else if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use") emit({ type: "tool", name: ev.content_block.name });
      else if (ev.type === "message_start") emit({ type: "turn" });
    } else if (m.type === "result") {
      busy = false;
      if (!streamed && !m.is_error && m.result) emit({ type: "text", text: m.result });
      streamed = false;
      if (m.is_error) emit(needsLoginText(m.result) ? { type: "login", text: m.result } : { type: "error", text: m.result || "Fehler" });
      emit({ type: "done" });
      if (procFast !== fast) api.stop(); // model switched during the answer
    }
  }

  const api = {
    ask(text) {
      if (!ensure()) return;
      busy = true;
      proc.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content: text } }) + "\n");
    },
    // Stop the current answer; the next question starts a fresh process that resumes the session.
    stop() {
      if (!proc) return;
      const p = proc;
      proc = null;
      buf = "";
      if (process.platform === "win32") spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true });
      else p.kill("SIGINT");
      if (busy) {
        busy = false;
        emit({ type: "done" });
      }
      warmSoon();
    },
    newSession() {
      this.stop();
      sessionId = null;
    },
    // Start the process before the first question, so CLI, MCP server and session are ready.
    warm() { ensure(); },
    setFast(f) {
      if (fast === !!f) return;
      fast = !!f;
      if (!busy) this.stop(); // restarts (prewarmed) with the new model
    },
    dispose() {
      disposed = true;
      clearTimeout(warmTimer);
      this.stop();
    },
  };
  return api;
}

module.exports = { startClaude, claudeCommand };
