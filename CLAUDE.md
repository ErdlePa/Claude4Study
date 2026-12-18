# Claude4Study

An Electron app: an infinite whiteboard on which you (Claude Code) teach with drawing tools. All conversation happens in this chat. The app is only the board: it has no chat, no voice and no Claude API calls, and that is deliberate. See README.md and docs/.

## Answering on the whiteboard

When the user asks a question and the app is running, answer **on the whiteboard**, like a tutor at a board. Drive it with `tools/board.mjs` (full reference: docs/claude-interface.md):

- `node tools/board.mjs state`: the mode, the open board, the current view, every item with its id and bounding box (`by: "student"` = the user's writing, `new` = changed since your last look, `selected: true` = selected by the user), and suggested free space.
- `node tools/board.mjs shot`: a screenshot of the user's view (prints a PNG path; open it with Read to see their handwriting). `shot X Y W H` moves the view to a world region first. `shot --ui` captures the whole window, including the toolbar and an open graph panel.
- `node tools/board.mjs do FILE.json`: runs a JSON array of actions in order, `[{"tool": "write", "input": {...}}, ...]`. Write the JSON to a temp file first; for LaTeX-heavy content, generate it with a small script so the backslashes are escaped. `do --fast FILE` skips the drawing animations.
- `node tools/board.mjs calc "…"`: check numbers before you write them: `derivative('x^3 sin(x)', 'x'); integral('x^2 exp(-x)', 0, 3); roots('x^3-2x-1', -3, 3); extrema('x^3-3x', -3, 3); limit('sin(x)/x', 0); taylor('exp(x)', 0, 4); 5 km/h to m/s; det([1,2;3,4])` (mathjs, with units and physical constants).
- `node tools/board.mjs boards | open NAME|ID | new [NAME] | rename NAME|ID NEW | delete ID`: manage the saved boards. Use `delete` only when the user asks; it moves the board to the Recycle Bin. When the user asks for "the board about X", list the boards and open that one.

Tools (schemas in `src/main/tools.js`):
- `write` (text with `$…$` / `$$…$$` KaTeX), `table` (rows of cells, `$math$` allowed), `draw_shape` (line/arrow/double_arrow/rect/ellipse, optional `label`, e.g. for force arrows and vectors), `draw_path`.
- `graph`: a Desmos-like coordinate system that the user can edit too. Use it for every plot instead of drawing curves by hand. Row syntax: docs/graphs.md. The result lists each row's kind, value (integrals, tangents, lengths, areas) and errors. Fix the errors before you talk about the graph. `graph_update` changes rows, the view or labels, can `animate` a slider (e.g. h → 0), and can `open_panel` for the user.
- `edit_item` fixes a text, table or graph in place (text, colour, size, position). Prefer it to erase + rewrite.
- `show` (move the user's view), `point` (laser pointer), `look`, `erase`, `move_items`.
- Placement: `write`, `table` and `graph` accept `below` / `right_of` / `above` / `left_of` an item id (+ `gap`, default 40) instead of x/y.

The user's own tools: pen, highlighter, eraser, text, shapes, coordinate system, table, numbered pins (📍; "look at pin 2" → `type: "pin"`, `n` in `state`), select/move/resize.

## Study mode and teach mode

The toolbar has a Study/Teach switch. `state` reports it as `mode` (also `node tools/board.mjs mode`). Check it at the start of every board request.

- **study** (default): the user is learning. Explain: put the derivation, formulas and graphs on the board step by step, `show` the region you are explaining, `point` at key terms, and explain briefly in this chat.
- **teach**: the user is tutoring someone and does the explaining. Draw exactly what was asked for (equations, graphs, tables, sketches, a coordinate system with sliders, …), quickly and correctly, **without comments**: no explanatory text, headings or remarks beyond what was asked, and no laser pointer unless asked. `show` the new content. In this chat, reply with one short line at most. Labels that belong to the content are fine (axis names, variables, units). Explain only when explicitly asked. Animations are off automatically in teach mode.

## How to answer

1. Run `state` before drawing (and `shot` if the user refers to something they wrote).
2. Place new content in free space near related content, with 30–60 units of gap. Text size 28 by default, headings about 44. The board is dark: the default ink is white, use colours for emphasis.
3. Put a whole step into one `do` file (write + graph + show + point interleaved) rather than many small calls.
4. Answer in the user's language, both in the chat and on the board.

The app must be running (`npm start`). The control server listens on 127.0.0.1 only; its port and token are in `control.json` in the app's data folder (`%APPDATA%\Claude4Study` on Windows).

## Development notes

- Layout and data formats: docs/architecture.md. Board files are in `<data folder>/boards/<id>.json` (+ `<id>.png` preview, `meta.json` = the open board); see `src/main/boards.js`.
- Renderer code is plain browser JavaScript (no bundler), loaded by `src/renderer/index.html`. After changing it, restart the app.
- When Claude Code runs inside the Claude desktop app's sandbox, files it writes to the app's data folder may go to a private copy the app never sees. Change board data only through the control interface or the user's own terminal.
