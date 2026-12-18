const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  saveBoard: (id, board) => ipcRenderer.send("board-save", { id, board }),
  capture: (rect, maxW) => ipcRenderer.invoke("capture", rect, maxW),

  currentBoard: () => ipcRenderer.invoke("board-current"),
  listBoards: () => ipcRenderer.invoke("boards-list"),
  openBoard: (id) => ipcRenderer.invoke("boards-open", id),
  newBoard: (name) => ipcRenderer.invoke("boards-new", name),
  renameBoard: (id, name) => ipcRenderer.invoke("boards-rename", id, name),
  deleteBoard: (id) => ipcRenderer.invoke("boards-delete", id),
  saveThumbnail: (id, b64) => ipcRenderer.invoke("board-thumbnail", id, b64),
  onBoardLoaded: (cb) => ipcRenderer.on("board-loaded", (_e, d) => cb(d)),

  chatAsk: (text) => ipcRenderer.send("chat-ask", text),
  chatStop: () => ipcRenderer.send("chat-stop"),
  remoteToggle: () => ipcRenderer.send("remote-toggle"),
  onRemoteEvent: (cb) => ipcRenderer.on("remote-event", (_e, m) => cb(m)),
  chatLogin: () => ipcRenderer.send("chat-login"),
  onAuthEvent: (cb) => ipcRenderer.on("auth-event", (_e, m) => cb(m)),
  chatNew: () => ipcRenderer.send("chat-new"),
  chatFast: (f) => ipcRenderer.send("chat-fast", f),
  chatWarm: () => ipcRenderer.send("chat-warm"),
  onChatEvent: (cb) => ipcRenderer.on("chat-event", (_e, m) => cb(m)),

  interrupt: () => ipcRenderer.send("board-interrupt"),
  onBoardAction: (cb) => ipcRenderer.on("board-action", (_e, a) => cb(a)),
  actionResult: (id, result) => ipcRenderer.send("board-action-result", { id, result }),
});
