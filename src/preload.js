const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("api", {
  saveBoard: (board) => ipcRenderer.send("board-save", board),
  capture: (rect, maxW) => ipcRenderer.invoke("capture", rect, maxW),

  currentBoard: () => ipcRenderer.invoke("board-current"),
  listBoards: () => ipcRenderer.invoke("boards-list"),
  openBoard: (id) => ipcRenderer.invoke("boards-open", id),
  newBoard: (name) => ipcRenderer.invoke("boards-new", name),
  renameBoard: (id, name) => ipcRenderer.invoke("boards-rename", id, name),
  deleteBoard: (id) => ipcRenderer.invoke("boards-delete", id),
  saveThumbnail: (id, b64) => ipcRenderer.invoke("board-thumbnail", id, b64),
  onBoardLoaded: (cb) => ipcRenderer.on("board-loaded", (_e, d) => cb(d)),

  interrupt: () => ipcRenderer.send("board-interrupt"),
  onBoardAction: (cb) => ipcRenderer.on("board-action", (_e, a) => cb(a)),
  actionResult: (id, result) => ipcRenderer.send("board-action-result", { id, result }),
});
