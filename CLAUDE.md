# Claude4Study

An Electron app: an infinite whiteboard on which you (Claude Code) answer and teach with drawing tools. All conversation happens in this chat. The app is the board plus a small chat panel (bottom right). The panel talks to a `claude` CLI process that the app starts itself (`src/main/claude.js`, stream-json, the user's own `claude login`, no API key, no Claude API calls). That process is a normal Claude Code session in this folder, so it uses the same `.mcp.json`, settings and prompt hook as a terminal session. Chatting in a terminal still works the same. The 📡 button in the chat panel starts `claude remote-control` (`src/main/remote.js`): sessions started from claude.ai/code or the Claude mobile app then run in this folder on the user's PC and draw on the open board the same way. See README.md and docs/.

## Answering on the whiteboard

When the user asks something while the app is running (`npm start`), answer **on the whiteboard**, like a tutor at a board, and keep the chat reply short.

**Be fast; the user is waiting at the board.** The board state comes with the messages (prompt hook; in the app's own chat only when the user changed the board, the mode or the board since the last message, otherwise the last state still holds), so draw at once:
1. One **`board_md`** call with the whole answer in compact markup (`# heading`, text with `$LaTeX$`, `$$…$$`, `! result`, `| table |`, `graph: rows | x 0..3 | xl t in s`, `diagram: incline | angle 30`, `---` for a new column; `{#a}` names a line, `@-> a b label` / `@box a` / `@cross a` draw arrows and marks, a line `...` makes the rest appear step by step). It is laid out, placed in free space and animated by itself, and returns at once. `replace: "g4"` redraws an earlier answer in place, `append: "g4"` continues below it.
2. Only for what markup can't do (sketches, changing a graph or an item) use `board_do` / the single tools.
3. Don't call `board_state` or take a screenshot unless something is unclear; results report `latex_error` and `overlaps`.
4. Then one or two sentences in the chat, or none in teach mode.

The **whiteboard skill** (`.claude/skills/whiteboard/SKILL.md`) has recipes for sketches, physics diagrams and graphs; routine answers don't need it.

- Tools: the `whiteboard` MCP server (`.mcp.json`) provides `board_md` (a whole answer in compact markup), `board_state`, `board_do` (several actions in one call), `board_screenshot`, `board_calc`, `board_check` (finds the first wrong line of a calculation), `boards`, and the drawing tools `write`, `table`, `graph`, `graph_update`, `diagram`, `annotate`, `draw_shape`, `draw_path`, `edit_item`, `show`, `point`, `look`, `erase`, `move_items`, `tidy`, `reveal`, `copy_items`, `handwriting`, `undo_answer`.
- The student's handwriting: the board state marks unread clusters `unread: true`. Read them with `handwriting` (a small picture of only the ink, much cheaper than a screenshot) and store what you read with `handwriting {ids, text}`; afterwards the board state carries it as `text`. Fallback without MCP: `node tools/board.mjs` (docs/claude-interface.md).
- Items without `x`/`y` are placed automatically in free space in the user's view, below what you drew last. Inside one `board_do`, name an action (`"name": "eq"`) and refer to it later as `"@eq"`.
- A prompt hook (in the app's chat: the app, as `<board-state>`, only after changes by the user) adds the brief board state to user messages; use it instead of calling `board_state`. Results report `latex_error` and `overlaps`: fix those instead of taking a screenshot.
- Each call is one group (`group`); "undo that" → `undo_answer`, or `erase` / `move_items` with `groups`.
- Use `graph` for every plot (syntax: docs/graphs.md): ODEs `ode("x'' = …", x0, v0)`, measured data with `fit("linear")`, `efield`/`bfield` field lines, `qwell` potential wells, and **3D** (`dim: 3` / `| 3d`: surfaces, planes, lines, points, vectors, `revolve`, `sphere`). Use `diagram` for physics sketches (inclined plane, free-body diagram, pendulum, spring, pulley, projectile, circular motion, circuit, lens, minkowski), Feynman diagrams (`feynman`, presets or vertices + lines), and for `triangle`, `numberline`, `venn` and `molecule`; with `link` to a graph its parameters follow the graph's sliders. Check numbers with `board_calc` before writing them.
- The toolbar has a **Study/Teach switch** (`mode` in `board_state`). Check it first. **study**: explain. **teach**: the user is tutoring someone; draw exactly what was asked, without comments, and reply with one short line at most.
- Answer in the user's language.
- The user's own tools: pen, highlighter, eraser, text, shapes, coordinate systems, tables, numbered pins ("look at pin 2" → `type: "pin"`, `n`), select. Items they selected show `selected: true`.

## Development notes

- Layout, data formats and how to add tools: docs/architecture.md. Renderer code is plain browser JavaScript (no bundler); restart the app after changes.
- The tool schemas live in `src/main/tools.js` and serve the control server, the CLI and the MCP server alike.
- Boards are stored as `<app data>/Claude4Study/boards/<id>.json` (+ `.png` preview, `meta.json` = the open board).
- When Claude Code runs inside the Claude desktop app's sandbox, files it writes to the app data folder may go to a private copy the app never sees. Change board data only through the tools or the user's own terminal.
