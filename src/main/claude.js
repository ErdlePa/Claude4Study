// Runs Claude Code inside the app: one long-lived `claude` CLI process in the
// project folder (stream-json in and out). It uses the user's own `claude login`
// (Pro/Max subscription), so no API key is needed. The project's .mcp.json,
// .claude/settings.json and prompt hook are picked up as usual, so the board tools
// and the board state work exactly like in a terminal session.
const { spawn, spawnSync } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const PROJECT_DIR = path.join(__dirname, "..", "..");

// The chat is not kept: Claude Code writes each session to
// <config>/projects/<project folder with every non-alphanumeric character as "-">/<id>.jsonl
// (+ a folder <id>/ for large tool results). The app deletes its own sessions when a new
// conversation starts and when it quits. Their ids are noted in a small file first, so
// what a crash leaves behind is removed at the next start. While the app runs the files
// stay, so a stopped answer or the fast switch can resume the conversation.
const SESSIONS_DIR = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects",
  path.resolve(PROJECT_DIR).replace(/[^a-zA-Z0-9]/g, "-"));
const isSessionId = (id) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id));
function eraseSession(id) {
  if (!isSessionId(id)) return;
  try { fs.rmSync(path.join(SESSIONS_DIR, `${id}.jsonl`), { force: true }); } catch {}
  try { fs.rmSync(path.join(SESSIONS_DIR, id), { recursive: true, force: true }); } catch {}
}

// The native installer puts claude(.exe) in ~/.local/bin, which is often not on PATH for GUI apps.
function claudeCommand() {
  const exe = path.join(os.homedir(), ".local", "bin", process.platform === "win32" ? "claude.exe" : "claude");
  return fs.existsSync(exe) ? { cmd: exe, shell: false } : { cmd: "claude", shell: process.platform === "win32" };
}

const needsLoginText = (t) => /not logged in|must be logged in|please run .*login|invalid api key|failed to authenticate/i.test(String(t || ""));

function startClaude({ send, sessionsFile }) {
  // ids of the app's sessions that still have to be deleted
  const readIds = () => { try { return JSON.parse(fs.readFileSync(sessionsFile, "utf8")).filter(isSessionId); } catch { return []; } };
  const writeIds = (ids) => { try { fs.writeFileSync(sessionsFile, JSON.stringify([...new Set(ids)])); } catch {} };
  const note = (id) => { if (sessionsFile && !readIds().includes(id)) writeIds([...readIds(), id]); };
  const forget = (ids) => {
    for (const id of ids) eraseSession(id);
    if (sessionsFile) writeIds(readIds().filter((x) => !ids.includes(x)));
  };
  // left over from a crash
  if (sessionsFile) forget(readIds());

  let proc = null;
  let buf = "";
  let busy = false;
  let sessionId = null;
  let streamed = false;
  let disposed = false, procFast = false;
  let err = ""; // the end of stderr, shown when the process dies during an answer
  let fast = false; // fast mode: faster model and less thinking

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
    err = "";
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
    mine.stderr.setEncoding("utf8");
    mine.stderr.on("data", (d) => { if (proc === mine) err = (err + d).slice(-2000); });
    mine.on("error", (e) => {
      if (proc !== mine) return;
      emit({ type: "error", text: e.code === "ENOENT" ? "`claude` was not found. Install Claude Code and run `claude login`." : String(e.message) });
      proc = null;
      if (busy) { busy = false; emit({ type: "done" }); }
    });
    mine.on("close", (code) => {
      if (proc !== mine) return;
      proc = null;
      if (busy) {
        busy = false;
        emit(needsLoginText(err) ? { type: "login", text: err.trim() } : { type: "error", text: err.trim() || `Claude exited (code ${code}).` });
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
    if (m.session_id && m.session_id !== sessionId) { sessionId = m.session_id; note(sessionId); }
    if (m.type === "stream_event") {
      const ev = m.event || {};
      if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") { streamed = true; emit({ type: "text", text: ev.delta.text }); }
      else if (ev.type === "content_block_start" && ev.content_block?.type === "tool_use") emit({ type: "tool", name: ev.content_block.name });
      else if (ev.type === "message_start") emit({ type: "turn" });
    } else if (m.type === "result") {
      busy = false;
      err = ""; // this answer is over: its warnings don't belong to the next one
      if (!streamed && !m.is_error && m.result) emit({ type: "text", text: m.result });
      streamed = false;
      if (m.is_error) emit(needsLoginText(m.result) ? { type: "login", text: m.result } : { type: "error", text: m.result || "Error" });
      emit({ type: "done" });
      if (procFast !== fast) api.stop(); // model switched during the answer
    }
  }

  const api = {
    ask(text) {
      if (!ensure()) return;
      busy = true;
      streamed = false; // a stopped answer may have left it set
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
      return p;
    },
    newSession() {
      const old = sessionId;
      sessionId = null;
      const p = this.stop();
      // delete the old conversation once its process is gone (it may still write)
      if (old) { if (p && p.exitCode === null) p.once("exit", () => forget([old])); else forget([old]); }
    },
    // Start the process before the first question, so CLI, MCP server and session are ready.
    warm() { ensure(); },
    setFast(f) {
      if (fast === !!f) return;
      fast = !!f;
      if (!busy) this.stop(); // restarts (prewarmed) with the new model
    },
    // On quit: end the process right away (synchronously), then delete the conversation.
    dispose() {
      disposed = true;
      clearTimeout(warmTimer);
      const p = proc;
      proc = null;
      if (p) {
        if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true });
        else p.kill("SIGKILL");
      }
      if (sessionsFile) forget(readIds());
      else if (sessionId) eraseSession(sessionId);
    },
  };
  return api;
}

module.exports = { startClaude, claudeCommand };
