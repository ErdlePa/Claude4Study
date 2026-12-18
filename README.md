# Claude4Study

**An infinite whiteboard that [Claude Code](https://claude.com/claude-code) draws on.** Ask Claude a question in the app's own chat panel or in Claude Code, in any language, and it answers on the board the way a tutor would at a blackboard: it writes formulas with LaTeX, puts Desmos-like graphs and tables on the board, points at things and moves your view to what it is explaining. You write and draw on the same board, and Claude can see your handwriting.

Use it to **study** (Claude explains) or to **teach** (you tutor someone, and Claude quietly puts the equations, graphs and tools you ask for on the board).

- 📈 **Desmos-like coordinate systems:** functions, sliders, points, implicit equations, inequalities, parametric and polar curves, derivatives, tangents, integrals, Riemann sums, vectors, polygons, slope fields and vector fields. You and Claude can both edit them.
- 🔧 **Physics diagrams in one step:** inclined plane with force components, free-body diagrams, pendulum, spring, Atwood machine, projectile motion, circular motion, circuits (series and parallel) and thin lenses with computed image and principal rays.
- 🧊 **3D coordinate systems:** surfaces, planes and lines (analytic geometry), points and vectors, spheres and solids of revolution with their volumes; drag to rotate.
- 📊 **Measured data:** data series with regression (linear, proportional, polynomial, exponential, power, logarithmic) and R².
- 🧲 **Fields and modern physics:** electric field lines and equipotentials, magnetic fields of wires, potential well and harmonic oscillator, Minkowski diagrams.
- ⚛️ **Feynman diagrams and more sketches:** Feynman diagrams (ready-made processes such as e⁺e⁻ → μ⁺μ⁻, Compton scattering, β decay, Higgs production, or your own vertices and lines), triangles from any three values (heights, in- and circumcircle), number lines with intervals, Venn diagrams shaded by a set expression, and structural formulas of molecules.
- ➡️ **Arrows and marks from the answer itself:** Claude connects lines of a derivation with arrows ("−3"), frames results, ticks or crosses out steps, and can reveal a solution step by step (Next button or N).
- 📝 **Your handwriting, checked:** Claude reads your handwriting from a small picture of just the ink, remembers what it read, and checks your calculation line by line to find the first wrong step.
- 🎚️ **Diagrams with sliders:** link a pendulum, throw, spring or lens to a formula; moving its sliders (time, length, angle, …) moves the sketch.
- 〰️ **Differential equations:** `ode("x'' = -w^2 x - 2 d x'", 1, 0)` plots the solution, phase portraits and two-equation systems, with sliders for the parameters.
- ✏️ **Whiteboard tools:** pen, highlighter, eraser, text with live LaTeX preview, shapes and arrows, tables, numbered pins, and select/move/resize.
- 🧮 **Accurate numbers:** Claude checks results with a built-in calculator (derivatives, integrals, roots, extrema, limits, Taylor series, units, physical constants, matrices) before it writes them down.
- 🗂️ **Several boards:** every board saves automatically, and you can reopen old ones from a list with previews. Claude can copy an answer from another board, redraw an answer in place, and tidy up overlapping answers.
- 💬 **Built-in chat:** a small chat panel (bottom right, `/` or Ctrl+K) runs Claude Code inside the app with your own `claude login`, so you don't need a second window. ⚡ switches to a faster mode, and each chat answer links to the drawings it made.
- 📡 **Remote Control:** start sessions from claude.ai/code or the Claude mobile app; they run in this folder on your PC and draw on the open board.
- 🔒 **No API key:** everything goes through your Claude subscription via Claude Code. The board itself makes no network calls; Claude Code drives it through a local interface on `127.0.0.1` that is protected by a token.

## How it works

```
 You ── chat panel in the app ───────────┐
 You ── Claude Code (CLI, desktop, IDE) ─┼──▶ Claude Code session in this folder
 You ── claude.ai/code or phone (📡) ────┘              │ whiteboard MCP tools
                                                        ▼
                          Claude4Study app (Electron) ◀── pen, mouse ── You
```

The app is the board plus a small chat panel. The panel starts a normal `claude` CLI process in this folder (stream-json, your own `claude login`, no API key), so it behaves exactly like a terminal session, and you can still chat from a terminal or the Claude desktop app instead. It works with your existing Claude subscription and in whatever language you write. Every Claude Code session in this folder picks up:

- the **whiteboard MCP server** ([.mcp.json](.mcp.json), [tools/mcp-server.mjs](tools/mcp-server.mjs)), which gives Claude the board tools (`board_do`, `graph`, `write`, `board_screenshot`, …) directly
- **compact answers** (`board_md`, [tools/md.mjs](tools/md.mjs)): Claude writes a whole answer as a few lines of markdown-like text (headings, formulas, results, tables, graphs, columns), which the board lays out and animates while Claude carries on
- the **whiteboard skill** ([.claude/skills/whiteboard](.claude/skills/whiteboard/SKILL.md)), with a fast workflow and recipes for formulas, derivations, graphs with sliders and diagrams
- [CLAUDE.md](CLAUDE.md), the project instructions, and [.claude/settings.json](.claude/settings.json), which allows the board tools so Claude doesn't ask before every drawing, and adds a short board state to each of your messages (a prompt hook, [tools/prompt-hook.mjs](tools/prompt-hook.mjs)), so Claude can start drawing at once

## Requirements

- [Node.js](https://nodejs.org) 20 or newer
- [Claude Code](https://claude.com/claude-code), signed in with `claude login`. The in-app chat and Remote Control need the `claude` CLI on your `PATH`; otherwise you can use the Claude desktop app (Code tab) or an IDE extension
- Windows, macOS or Linux

## Getting started

```bash
git clone https://github.com/ErdlePa/Claude4Study.git
cd Claude4Study
npm install
npm start
```

The whiteboard window opens. Open the chat panel at the bottom right (or press `/`) and ask something. You can also open **Claude Code in the same folder** (`claude` in a terminal, or pick the folder in the Claude desktop app) and ask there. For example:

> Explain what a derivative is, on the whiteboard.
>
> Plot sin(a·x) with a slider for a and show where the maxima are.
>
> Look at what I wrote and check my calculation.
>
> Open the board about Fourier series from yesterday.

The app must be running while Claude draws. If the chat panel says you are not signed in, click **Sign in with claude.ai**. The first time, Claude Code asks you to approve the project's `whiteboard` MCP server; after that, the board tools run without prompts. If the tools don't show up, run `/mcp` in Claude Code, or restart the session in this folder.

## Using the board

| Action | How |
|---|---|
| Pen / highlighter / eraser | `P` / `H` / `E`. The eraser wipes ink while dragging and deletes a whole object only when you click on it |
| Text | `T`. Supports `$x^2$` and `$$…$$` LaTeX with a live preview. Ctrl+Enter finishes |
| Select | `V` (⬚): click, or drag a frame around items. Drag to move, use the corner handle to resize, `Del` to delete, double-click text or a table to edit it |
| Shapes | `L` (↗): line, arrow, double arrow, rectangle, ellipse. Shift snaps angles and squares |
| Coordinate system | `G` (📈): drag a rectangle or click. An expression panel opens (see below) |
| Table | `B` (▦): one row per line, cells separated by `\|`, first row is the header, `$math$` allowed |
| Pins | `Q` (📍): numbered markers, so you can say "look at pin 2" |
| Move / zoom | Right-drag, middle-drag or Space+drag to pan. Mouse wheel or pinch to zoom. The board has no edges |
| Show everything | `F` |
| Undo | Ctrl+Z |
| Take back Claude's last answer | ↶C or Alt+Z (Ctrl+Z brings it back) |
| Boards | 📂 or Ctrl+O, or click the board name at the bottom left: open, rename or delete boards (deleted boards go to the Recycle Bin). 🗋 starts a new board |
| Stop Claude | Esc stops whatever Claude is still drawing; ■ in the chat stops the answer |
| Chat | `/` or Ctrl+K opens the chat panel, Esc goes back to the board. Enter sends, Shift+Enter adds a line, ↑/↓ recall earlier questions |
| Step-by-step answers | Next ▶ or `N` shows the next step, ◀ or Shift+N goes back, 🎥 lets the camera follow |
| Study / Teach | The switch in the toolbar (see below) |

### Coordinate systems

Select a coordinate system to open its panel. Type one expression per row, for example:

| Row | Result |
|---|---|
| `y = x^2 - 2`, `f(x) = sin(a x)` | function graphs |
| `a = 1` | a slider with ▶ to play it |
| `P = (1, 2)`, `(1, 2), (3, 4)` | points you can drag |
| `x^2 + y^2 = 9`, `y < 2x + 1` | implicit curves, shaded inequalities |
| `(cos(t), sin(t))`, `r = 1 + cos(θ)` | parametric and polar curves |
| `f'(x)`, `tangent(f, 1)` | derivative, tangent line with its slope |
| `integral(f, 0, 2)`, `riemann(f, 0, 2, 6)` | shaded area with its value, Riemann sums |
| `vector((2, 1))`, `segment(P, Q)`, `polygon(A, B, C)` | geometry with lengths and areas |
| `y' = x - y`, `(-y, x)` | slope field (ODE), vector field |
| `y = x^2 {0 <= x <= 2}` | restrictions |

＋ inserts templates, ⚙ sets the axis ranges, axis names, 1:1 scaling and ticks in steps of π, and ⤢ fits the view to the curves. Inside a selected system, the wheel zooms and dragging pans. Click a row's colour dot to hide the row, or right-click it to change the colour. The full syntax is in [docs/graphs.md](docs/graphs.md).

### Chat panel

| Button | What it does |
|---|---|
| ⚡ | Fast mode: a faster model with less thinking. Off = thorough |
| 📡 | Remote Control: start or stop `claude remote-control`, so sessions from claude.ai/code or the Claude mobile app run on this PC and draw on the board |
| 🗋 | New conversation |
| ■ | Stop the current answer |

Questions you send while Claude is still answering wait in a queue. Click a chat answer to jump to what it drew.

### Study mode and teach mode

- **Study:** Claude explains. It writes the steps on the board, points at the key terms and explains in the chat.
- **Teach:** you are tutoring someone and do the explaining yourself. Claude only puts on the board what you ask for ("the quadratic formula", "a graph of v(t) for free fall with a slider for g"), quickly and without comments. A thin orange frame around the board shows that teach mode is on.

## Documentation

- [docs/graphs.md](docs/graphs.md): the full expression syntax of coordinate systems
- [docs/claude-interface.md](docs/claude-interface.md): the MCP tools, the `tools/board.mjs` command line and every drawing tool, for Claude Code or your own scripts
- [docs/architecture.md](docs/architecture.md): how the app is built, where data is stored, and how to develop it
- [CLAUDE.md](CLAUDE.md): the instructions Claude Code follows in this folder

## Data

Boards save automatically to the app's data folder: `%APPDATA%\Claude4Study` on Windows, `~/Library/Application Support/Claude4Study` on macOS, `~/.config/Claude4Study` on Linux. Each board is one `.json` file plus a `.png` preview in `boards/`.

## License

[MIT](LICENSE)
