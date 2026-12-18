# Architecture and development

Claude4Study is a small [Electron](https://www.electronjs.org) app without a build step: the main process is CommonJS Node code, and the window runs plain browser scripts. Its only runtime libraries are [KaTeX](https://katex.org) for LaTeX and [mathjs](https://mathjs.org) for evaluating expressions.

```
Claude Code ──▶ tools/mcp-server.mjs ─┐
            └─▶ tools/board.mjs ──────┴─HTTP 127.0.0.1──▶ src/main/control.js
                                                        │ IPC
                                                        ▼
                                   src/renderer (board, graphs, toolbar)
```

## Files

| File | Purpose |
|---|---|
| `src/main/main.js` | the window, saving, screenshots (`capturePage`), and the IPC between the control server and the window |
| `src/main/claude.js` | the embedded Claude Code: one long-lived `claude` CLI process (stream-json) behind the chat panel |
| `src/main/remote.js` | `claude remote-control` (📡 button): steer Claude from claude.ai/code or the mobile app |
| `src/main/auth.js` | `claude auth status` / `claude auth login` for the in-app sign-in |
| `src/renderer/chat.js` | the collapsible chat panel (bottom right) |
| `src/main/control.js` | the local control server: state, screenshots, actions, boards |
| `src/main/tools.js` | the drawing tools Claude can use: their input schemas and validation |
| `src/main/boards.js` | saved boards: one JSON file per board, previews, list, open, rename, delete |
| `src/preload.js` | the small API the window may use (`window.api`) |
| `src/renderer/index.html`, `styles.css` | the window: toolbar, board, board list |
| `src/renderer/board.js` | the infinite canvas: camera, items, rendering, the user's tools, selection, undo, the summary for Claude |
| `src/renderer/graph.js` | coordinate systems: parsing, evaluating and drawing rows (incl. the ODE solver) |
| `src/renderer/graph3d.js` | 3D coordinate systems (`dim: 3`): projection, surfaces, marching tetrahedra, curves |
| `src/renderer/diagrams.js` | diagrams: physics (inclined plane, pendulum, spring, circuit, lens, …), Feynman diagrams, triangle, number line, Venn diagram, molecule |
| `src/renderer/graph-ui.js` | the expression panel of a selected coordinate system |
| `src/renderer/richtext.js` | text with `$…$` / `$$…$$` to HTML with KaTeX |
| `src/renderer/app.js` | wires everything together and runs Claude's actions |
| `tools/client.mjs` | HTTP client for the control server, shared by the two below |
| `tools/mcp-server.mjs` | MCP server (stdio, JSON-RPC) exposing the board tools to Claude Code |
| `tools/prompt-hook.mjs` | Claude Code `UserPromptSubmit` hook: adds the brief board state to each message |
| `tools/board.mjs` | the command line |
| `.mcp.json`, `.claude/settings.json` | registers the MCP server for Claude Code, allows its tools and sets up the prompt hook |
| `.claude/skills/whiteboard/SKILL.md` | the skill with the fast workflow and recipes |
| `tools/calc.mjs` | the calculator behind `board.mjs calc` and the step checker behind `board_check` |

## How an action flows

1. Claude Code runs `node tools/board.mjs do actions.json`.
2. `board.mjs` reads the port and token from `control.json` and POSTs the actions to `/actions`.
3. `control.js` validates each action against its schema in `tools.js` and passes it to the window over IPC (`board-action`).
4. `app.js` runs it: it creates the item, adds it to the board (`board.addItem`, optionally animated), moves the camera, and sends the result back (`board-action-result`).
5. Every change makes the window send the whole board to the main process (`board-save`), which writes it to disk after 800 ms without further changes.

## Items

A board is `{cam, seq, items}`. Each item has an `id` (`u…` for the user's, `c…` for Claude's), `by` (`"user"` or `"claude"`), a `type`, and its own fields. Claude's items also carry `group` (`g…`): the answer (one call of the control interface) they belong to, so it can be erased, moved or undone as a whole. `seq` holds the counters for `u`, `c` and `g`. The renderer computes its `bbox` when drawing it.

| type | fields |
|---|---|
| `stroke` | `points`, `color`, `width`, `opacity` (pen and highlighter) |
| `text` | `text`, `x`, `y`, `size`, `color`, `maxWidth` |
| `table` | `text` (rows separated by newlines, cells by `\|`), `x`, `y`, `size`, `color`, `header` |
| `shape` | `kind`, `x1 y1 x2 y2`, `color`, `width`, `fill`, `dashed`, `label` |
| `path` | `points`, `color`, `width`, `closed`, `smooth` |
| `graph` | `x`, `y`, `width`, `height`, `view {x_min, x_max, y_min, y_max}`, `exprs [{text, color, hidden, label, slider}]`, settings |
| `pin` | `x`, `y`, `n`, `r`, `color` |
| `diagram` | `x`, `y`, `kind`, `scale`, `color`, `params` (the kind's parameters, numbers or expressions), `link` (id of a graph whose sliders drive it), `exprs` (its own slider rows, as in a graph, when not linked) |

Any item may also carry `step` and `pending` (drawn with `step: n`, hidden until revealed with the Weiter button, N or `reveal`; ◀ / Shift+N hides the last shown step again, 🎥 lets the camera follow each step, and ✓ Fertig (once all are shown) drops `step`, so the controls disappear). The student's strokes carry `tx` (the id of the stroke that holds the transcription of their cluster) and, on that stroke, `transcript` (what Claude read there, tool `handwriting`).
| `plot` | older function plots, kept so old boards still render |

## Data folder

Electron's app data folder plus `Claude4Study`: `%APPDATA%\Claude4Study` on Windows, `~/Library/Application Support/Claude4Study` on macOS, `~/.config/Claude4Study` on Linux.

- `boards/<id>.json`: `{id, name, created, updated, board}`
- `boards/<id>.png`: the preview shown in the board list
- `boards/meta.json`: `{current}`, the board that is open
- `shots/`: the last 30 screenshots taken for Claude
- `control.json`: port and token of the running app (removed when it quits)

## Developing

```bash
npm install
npm start
```

There is no build step and no hot reload: restart the app after changing a file. Errors and warnings from the window are printed in the terminal that runs `npm start`. Most changes can be checked by drawing through `tools/board.mjs` and looking at `node tools/board.mjs shot --ui`.

To add a drawing tool for Claude: add its schema to `TOOLS` in `src/main/tools.js` (the MCP server picks it up automatically), handle it in `runAction` in `src/renderer/app.js`, and document it in `docs/claude-interface.md` and, if useful, as a recipe in the whiteboard skill. To add a new kind of graph row: classify it in `classify()` in `src/renderer/graph.js`, compile it in `compileRow()`, and draw it in `render()`.
