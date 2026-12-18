---
name: whiteboard
description: Answer on the Claude4Study whiteboard - fast recipes for explanations, formulas, derivations, graphs with sliders, tables, sketches and diagrams, in study mode and teach mode. Use whenever the user asks a question or wants something drawn, plotted, written or shown on the whiteboard/board/Tafel, or refers to what they wrote on it.
---

# Answering on the whiteboard, fast

The whiteboard tools come from the `whiteboard` MCP server (`mcp__whiteboard__*`). If they are not available, use `node tools/board.mjs` with the same tool names (see docs/claude-interface.md).

## The fastest path

1. **The board state** (`mode`, the user's view, a free spot, what is in view, new or selected) usually arrives with the user's message, added by the project's prompt hook ("Claude4Study whiteboard is open …"). Then don't call `board_state`. Call it only when that note is missing or you need `full: true`.
2. **One `board_md` call per answer** (compact markup, the fewest tokens; it lays out, places and animates everything and returns at once):
   ```
   # Free fall
   Newton with gravity only:
   $m\ddot{x} = -mg \Rightarrow \dot{x}(t) = v_0 - gt$
   ! $x(t) = x_0 + v_0 t - \tfrac12 g t^2$
   > air resistance neglected
   | $t$ in s | $x$ in m |
   | 0 | 10 |
   ---
   graph: x(t) = x_0 + v_0 t - g t^2/2; x_0 = 10; v_0 = 5; g = 9.81 | x 0..2.5 | xl t in s | yl x in m | panel
   ```
   `#`/`##` headings, plain lines (consecutive lines = one block), `$$…$$`, `!` result, `>` note, `[red]` colour prefix, `|` tables, `graph:` rows separated by `;` with options `x a..b`, `y a..b`, `xl`, `yl`, `title`, `w`, `h`, `eq`, `pi`, `nogrid`, `panel`; `---` starts a column to the right. Use `board_do` for anything else (arrows, shapes, paths, `graph_update`, `edit_item`); there, leave out `x`/`y` for automatic placement or use `below` / `right_of`.
3. **Check numbers** with `board_calc` (or the values that `graph` returns) before writing them. Never draw curves by hand: use `graph`.
4. **Read the results instead of looking.** A result with `latex_error` means the formula did not render: fix it with `edit_item`. `overlaps: [ids]` means the item covers others: `move_items` it (or them). Take a screenshot (`board_screenshot`) only when the user refers to their handwriting or a sketch's look matters. The image comes back directly.

**References inside one call:** give an action `"name": "eq"` and use `"@eq"` later wherever an id goes (`below`, `right_of`, `above`, `left_of`, `id`, `ids`); `"@prev"` is the item drawn just before.

**Answers are groups:** each call returns a `group` (e.g. `"g4"`). To redo an answer, `erase` with `groups: ["g4"]` and draw it again; to make room, `move_items` with `groups`. When the user says "undo that" / "nimm das zurück", call `undo_answer` (it also restores what that answer changed). The user's ↶C button (Alt+Z) does the same.

## Mode

- **teach** (the user is tutoring someone): draw exactly what was asked, nothing else. No explanatory text, no headings, no `point`. Reply in the chat with one short line at most. Animations are off automatically.
- **study** (the user is learning): explain. Show the steps on the board, `point` at key terms, and explain briefly in the chat. Use the level the user is working at (e.g. a master's course in physics).

Always answer in the user's language.

## Recipes

**A formula** (teach mode, or a quick answer):
```json
{"actions": [{"tool": "write", "input": {"text": "$$x_{1,2} = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$$", "size": 36}}], "fast": true}
```
Automatic placement puts it in the user's view, so no `show` is needed.

**A derivation step by step**: a heading at size 40, then one `write` per step. Each step lands below the previous one. Highlight the result in a colour, put a graph beside the widest line with `right_of`, and use `draw_shape` with `kind: "rect"` around the result if it matters:
```json
{"actions": [
  {"tool": "write", "input": {"text": "Free fall", "size": 40, "color": "yellow"}},
  {"tool": "write", "name": "eq", "input": {"text": "$m\\ddot{x} = -mg \\;\\Rightarrow\\; \\dot{x}(t) = v_0 - gt$"}},
  {"tool": "write", "input": {"text": "$x(t) = x_0 + v_0 t - \\tfrac{1}{2} g t^2$", "color": "green", "size": 32}},
  {"tool": "graph", "input": {"right_of": "@eq", "expressions": ["x(t) = x_0 + v_0 t - g t^2/2", "x_0 = 10", "v_0 = 5", "g = 9.81"], "x_min": 0, "x_max": 3, "x_label": "t in s", "y_label": "x in m"}}
]}
```

**A graph with a slider** (sliders make parameters tangible):
```json
{"tool": "graph", "input": {
  "expressions": ["f(x) = A sin(k x - w t)", "A = 1", "k = 1", "w = 1", "t = 0"],
  "x_min": -10, "x_max": 10, "y_min": -2.5, "y_max": 2.5, "x_label": "x in m", "y_label": "y in m"}}
```
Then `graph_update` with `animate: {"variable": "t", "from": 0, "to": 10, "duration_ms": 4000}` lets the wave run, and `open_panel: true` hands the sliders to the user.

**Physics plots**: set `x_label` / `y_label` with units, `x_min`/`x_max` to the physically meaningful range, and leave `y_min`/`y_max` out to fit them automatically. Use `equal_axes: true` for geometry (circles, vectors, fields), and `x_pi: true` for trigonometric functions.

**Calculus**: `["f(x) = x^3 - 3x", "f'(x)", "tangent(f, a)", "a = 1"]`, or `["f(x) = ...", "integral(f, 0, 2)", "riemann(f, 0, 2, n)", "n = 4"]`. The results contain the slope and the integral value.

**ODEs** (solved numerically, sliders work): `graph: ode("x'' = -w^2 x - 2 d x'", 1, 0); w = 3; d = 0.3 | x 0..10 | xl t in s` for x(t); add `"phase"` for the phase portrait; a system: `ode("x' = a x - b x y", "y' = b x y - c y", 2, 1, 30)`. Slope fields: `y' = x - y`; vector fields: `(-y, x)` with `eq`.

**Physics sketches**: use `diagram` instead of drawing arrows yourself. In markup: `diagram: incline | angle 30 | forces gravity normal components friction`, `diagram: pendulum | angle 25 | forces gravity tension components`, `diagram: spring | stretch 0.3`, `diagram: block | forces gravity normal friction applied`, `diagram: pulley | forces gravity tension acceleration`, `diagram: projectile | angle 50 | v0 12`, `diagram: circular`, `diagram: lens | f 3 | g 5 | G 1.5`, `diagram: circuit | elements battery:U_0 resistor:R_1 (resistor:R_2 lamp) switch | current I`. Change labels with `label.KEY $…$` (keys: docs/claude-interface.md). `projectile` and `lens` return computed values (range, image distance) to write next to them.

**A value table**: `table` with `rows: [["$x$", "$f(x)$"], ["0", "1"], ...]`. Compute the values with `board_calc` first.

**Other arrows and labels** (anything `diagram` doesn't cover): `draw_shape` with `kind: "arrow"`, absolute coordinates, and `label: "$\\vec F_G$"`. Get a free area from `board_state` (`free_spot_600x400`) and draw relative to it.

**Fixing something**: `edit_item` (new text, colour or size) instead of erase + rewrite. `move_items` to make room. A whole wrong answer: `undo_answer`, or `erase` with its `groups`.

## Layout and style

- Text size 28 by default, headings 40–44, key results 32. The board is dark: white is the default ink; use `yellow` for headings, `green` for results, `red`/`blue`/`orange` to tell things apart.
- Keep 30–60 units of space between items (`gap`). Put related content side by side (`right_of`) and sequences top to bottom.
- `fast: true` (on `board_do` or on a tool) skips the animation. Use it for corrections and in teach mode; keep the animation for explanations in study mode.
- LaTeX: KaTeX supports `aligned`, `cases`, `pmatrix`, `\vec`, `\hat`, `\dot`, `\partial`, `\nabla`, `\int`, `\oint`, `\sum`, `\langle \rangle`, `\mathrm{d}`, `\text{}`. In JSON, backslashes are doubled.
