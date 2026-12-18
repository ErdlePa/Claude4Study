// Talks to the running Claude4Study app over its local control interface.
// Used by board.mjs (command line) and mcp-server.mjs (MCP server).
import fs from "fs";
import path from "path";
import os from "os";

// The same folder Electron uses for app.getPath("appData").
const appData =
  process.platform === "win32" ? process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming")
  : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Application Support")
  : process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config");
export const controlFile = path.join(appData, "Claude4Study", "control.json");

export class AppError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code; // "not-running" | "http"
  }
}

export async function call(method, route, body) {
  if (!fs.existsSync(controlFile)) throw new AppError("The Claude4Study app is not running (start it with: npm start).", "not-running");
  const { port, token } = JSON.parse(fs.readFileSync(controlFile, "utf8"));
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method,
      headers: { "x-board-token": token, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AppError("Could not reach the Claude4Study app. Is it running? (npm start)", "not-running");
  }
  const data = await res.json();
  if (!res.ok) throw new AppError(`Error ${res.status}: ${data.error}`, "http");
  return data;
}
