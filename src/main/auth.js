// Sign-in for the embedded Claude Code: checks `claude auth status` and runs
// `claude auth login` (opens the browser) when the user is not signed in with a claude.ai account.
const { spawn, execFile } = require("child_process");
const { claudeCommand } = require("./claude");

function status() {
  const { cmd, shell } = claudeCommand();
  return new Promise((resolve) => {
    execFile(cmd, ["auth", "status"], { shell, windowsHide: true, timeout: 15000 }, (err, out) => {
      try { resolve(JSON.parse(out).loggedIn === true); } catch { resolve(!err); }
    });
  });
}

let loginProc = null;
// Resolves true when the login finished successfully.
function login(onOutput) {
  if (loginProc) return Promise.resolve(false);
  const { cmd, shell } = claudeCommand();
  return new Promise((resolve) => {
    const p = (loginProc = spawn(cmd, ["auth", "login", "--claudeai"], { shell, windowsHide: true }));
    const feed = (d) => onOutput?.(String(d).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trim());
    p.stdout.on("data", feed);
    p.stderr.on("data", feed);
    p.on("error", () => { loginProc = null; resolve(false); });
    p.on("close", async (code) => { loginProc = null; resolve(code === 0 && (await status())); });
  });
}

module.exports = { status, login };
