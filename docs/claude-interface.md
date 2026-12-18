# The control interface: MCP tools and `tools/board.mjs`

Claude Code (or any script on the same computer) controls the running app through a small HTTP server. There are two clients:

- **The MCP server** [`tools/mcp-server.mjs`](../tools/mcp-server.mjs), registered for this project in [`.mcp.json`](../.mcp.json). It gives Claude Code the board as native tools (`mcp__whiteboard__…`): every drawing tool below, plus `board_md` (a whole answer in compact markup, see below), `board_do` (several actions in one call), `board_state` (brief by default, `full: true` for everything), `board_screenshot` (returns the image itself), `board_calc` and `boards` (`action`: list, open, new, rename, delete). Every drawing tool also accepts `fast: true`. This is the fastest way: no shell, no temporary files, no escaping.
- **The command line** `tools/board.mjs`, for scripts and as a fallback.
- **A prompt hook** [`tools/prompt-hook.mjs`](../tools/prompt-hook.mjs), set up in [`.claude/settings.json`](../.claude/settings.json) (`UserPromptSubmit`). It adds the brief board state (mode, view, free spot, items in view) to each of your messages, so Claude can draw right away without calling `board_state` first. It prints nothing when the app is not running. The app's own chat panel skips the hook (`CLAUDE4STUDY_CHAT`) and attaches the state itself, as `<board-state>`, without an extra process and only with the first question or after the user changed the board, switched the mode or opened another board.

The HTTP server The server listens on `127.0.0.1` only, refuses requests from web pages (any request with an `Origin` header), and requires a random token that changes on every start. The app writes the port and token to `control.json` in its data folder. `tools/board.mjs` reads that file and wraps everything in commands.

## Commands

```bash
node tools/board.mjs state                # mode, open board, view, all items (ids, bounding boxes), free space
node tools/board.mjs state --brief        # only the view, a free spot and the items in view, new or selected
node tools/board.mjs mode                 # "study" or "teach"
node tools/board.mjs shot                 # screenshot of the user's view → prints a PNG path
node tools/board.mjs shot X Y W H         # move the view to that world region first
node tools/board.mjs shot --ui            # the whole window, with toolbar and panels
node tools/board.mjs do actions.json      # run a list of actions in order
node tools/board.mjs do --fast FILE       # the same without drawing animations
node tools/board.mjs do -                 # read the actions from stdin
node tools/board.mjs md FILE|-            # draw an answer written in compact markup (see below)
node tools/board.mjs calc "EXPR; EXPR"    # calculator (see below)
node tools/board.mjs boards               # list saved boards, newest first
node tools/board.mjs open NAME|ID         # open a board (part of the name is enough)
node tools/board.mjs new [NAME]           # start a new board
node tools/board.mjs rename NAME|ID NEW   # rename a board
node tools/board.mjs delete ID            # move a board to the Recycle Bin (exact id)
```

Everything prints JSON. Screenshots are saved in `<data folder>/shots/`; only the last 30 are kept.

## Compact markup (`board_md`)

The fastest way to write an answer: one line per item, converted into actions by [`tools/md.mjs`](../tools/md.mjs), stacked top to bottom, in columns.

| Line | Becomes |
|---|---|
| `# Heading` / `## Subheading` | text, size 40 yellow / 32 orange |
| plain text with `$inline$` LaTeX | text, size 28; consecutive lines form one block |
| `$$ … $$` (may span lines) | display formula, size 32 |
| `! result` | green, size 32 |
| `> note` | small grey note |
| `[red] …` | that line in another colour |
| `\| a \| b \|` lines | a table (a `\|---\|` line is skipped) |
| `graph: y = x^2; a = 1 \| x 0..3 \| y -1..9 \| xl t in s \| yl x in m \| eq \| pi \| panel \| title T \| w 500 \| h 350` | a coordinate system; rows separated by `;` ([graphs.md](graphs.md)); `panel` opens the sliders |
| `graph: z = x^2 - y^2 \| 3d \| z -5..5 \| zl h \| az 40 \| el 25` | a 3D coordinate system |
| `diagram: incline \| angle 30 \| forces gravity normal friction \| label.gravity $m\vec g$` | a physics diagram (see below); `diagram: KIND {json}` also works |
| `diagram: circuit \| elements battery:U_0 resistor:R_1 (resistor:R_2 lamp) switch \| current I` | a circuit; `type:label`, `( … )` = parallel branches |
| `---` | start a new column to the right of the previous one |

The first item reserves free space for the whole (estimated) answer, and a final `show` with `if_needed` moves the view only if the answer doesn't fit. The MCP tool returns a short result: the group, each item's `id` and `bbox`, and only problems (`latex_error`, `overlaps`, graph row errors and computed values).

## Physics diagrams (`diagram`)

Ready-made, correctly drawn sketches with LaTeX labels ([`src/renderer/diagrams.js`](../src/renderer/diagrams.js)). Each label can be replaced through `labels: {key: "$…$"}`.

| Kind | Parameters (defaults) | Label keys |
|---|---|---|
| `incline` | `angle` (30), `forces` ⊂ gravity, normal, components, friction, applied (gravity, normal, components) | gravity, normal, parallel, perpendicular, friction, applied, angle, angle2, mass |
| `block` | `forces`: presets gravity, normal, friction, applied, tension, or `{dir: up\|down\|left\|right\|degrees, length, label, color, from: "center"}`; `ground` (true) | mass, and the preset names |
| `pendulum` | `angle` (30), `forces` ⊂ gravity, tension, components; `swing` (true) | gravity, tension, restoring, radial, angle, length, mass |
| `spring` | `orientation` horizontal\|vertical, `stretch` (0.3, negative = compressed), `forces` ⊂ spring, gravity; `coils` | k, mass, rest, x, spring, gravity |
| `pulley` | `forces` ⊂ gravity, tension, acceleration; `h1`, `h2` | m1, m2, g1, g2, tension, a |
| `projectile` | `angle` (45), `v0` (10), `g` (9.81), `components`, `apex_velocity` → returns range, max height, flight time | v0, v0x, v0y, angle, h, range, v_apex |
| `circular` | `angle` (40), `forces` ⊂ velocity, centripetal; `omega` | r, v, F, omega |
| `circuit` | `elements`: a loop, the first on the left side; types battery, source, ac, resistor, capacitor, inductor, lamp, switch (`closed`), ammeter, voltmeter, diode, wire; each may have `label` and `voltage`; `{parallel: [...]}` for branches; `current` | (per element) |
| `lens` | `f` (3, negative = diverging), `g` (5), `G` (1.5) → returns image distance b, height B, magnification | G, B, g, b, F, F' |
| `minkowski` | `beta` (0.5), `range` (4), `events` [{x, ct, label, color}], `hyperbolas` (true) → returns γ and each event's x′, ct′ | x, ct, x', ct', light, beta |

### Diagrams driven by sliders

Give a diagram its own `sliders` and write its numeric parameters as expressions in them. The sliders appear as a bar below the sketch: ▶ plays a slider, a click on the number lets you type a value (also `pi/4`). No coordinate system is needed:

```
diagram: pendulum | angle phi0*cos(sqrt(g/l)*t)*180/pi | length l | sliders phi0 = 0.4 [0..1]; l = 1; g = 9.81; t = 0 [0..10]
```

Each slider is `name = value`, optionally `[min..max]` or `[min..max..step]`; in the `diagram` tool `sliders` is a list of these strings (or `{name, value, min, max, step}`), and `edit_item` with `sliders` replaces them.

To show the formula's graph as well, give the diagram `link` (the id of a coordinate system) and write its numeric parameters as expressions in that system's slider variables. Moving, playing or animating a slider redraws the diagram, and `{{expr}}` in a label shows a live value:

```
diagram: pendulum | angle phi0*cos(sqrt(g/l)*t)*180/pi | amplitude phi0*180/pi | length l | link | label.angle $\varphi = {{phi0*cos(sqrt(g/l)*t)*180/pi}}°$
graph: f(t) = phi0 cos(sqrt(g/l) t); P = (t, f(t)); phi0 = 0.4; l = 1; g = 9.81; t = 0 | x 0..6 | xl t in s | panel
```

In markup a bare `link` connects to the nearest `graph:` of the same answer. Angles are in degrees (multiply radians by `180/pi`). Useful parameters: pendulum `angle`, `amplitude`, `length` (200 px per unit, `px_per_unit`); projectile `t` (ball and velocity at that time) with `px_per_unit` for a fixed scale; spring `stretch`; circular `angle`; incline `angle`; lens `f`, `g`, `G`; minkowski `beta`. A parameter that cannot be computed is drawn with its default and reported as `warning`.

Diagrams can be moved, resized (handle or `edit_item` with `scale`) and changed (`edit_item` with `params`).

## Animations don't block

Drawing animations and camera moves run in a queue in the app. A call returns as soon as its items are placed (about 0.1 s), while the student watches them being written one after another. `look` and screenshots wait until the queue is done. Esc skips the rest.

## Coordinates

The board is an infinite plane in world units. x grows to the right and y grows **downward**. At 100 % zoom, one world unit is one screen pixel. `state` reports the user's current view as `[x, y, width, height]`, the bounding box of all content, and suggested free space (`right_of_everything`, `below_everything`). Every drawing action returns the new item's `id` and `bbox`, so the next item can be placed without overlaps. You can also place items relative to others (see Placement).

## Actions

`do` takes a JSON array:

```json
[
  { "tool": "write", "input": { "text": "Derivative", "x": 0, "y": 0, "size": 44, "color": "yellow" } },
  { "tool": "write", "input": { "text": "$$f'(x_0) = \\lim_{h \\to 0} \\frac{f(x_0+h)-f(x_0)}{h}$$", "below": "c1" } },
  { "tool": "graph", "input": { "right_of": "c2", "expressions": ["f(x) = x^2", "tangent(f, 1)"], "x_min": -1, "x_max": 3 } },
  { "tool": "show", "input": { "ids": ["c1", "c2", "c3"] } }
]
```

The actions run in order and the results come back in the same order. An action with invalid input returns an `error` and the rest still run. Esc in the app interrupts the rest.

### Names and references

Ids are only known after drawing, so inside one batch an action can get a `name`, and later actions use `"@name"` wherever an item id goes (`below`, `right_of`, `above`, `left_of`, `id`, `ids`). `"@prev"` is the item drawn by the action before. The example above, without guessing ids:

```json
[
  { "tool": "write", "name": "title", "input": { "text": "Derivative", "size": 44, "color": "yellow" } },
  { "tool": "write", "name": "def", "input": { "text": "$$f'(x_0) = \\lim_{h \\to 0} \\frac{f(x_0+h)-f(x_0)}{h}$$", "below": "@title" } },
  { "tool": "graph", "input": { "right_of": "@def", "expressions": ["f(x) = x^2", "tangent(f, 1)"] } },
  { "tool": "show", "input": { "ids": ["@title", "@prev"] } }
]
```

Names last for one batch only. An unknown name returns an `error` for that action.

### Self-check

Results of `write`, `table`, `draw_shape` (its label) and `edit_item` contain `latex_error` when a formula does not render (KaTeX's message, or an unmatched `$`). Results of `write`, `table`, `graph` and `edit_item` contain `overlaps` (ids) when the item covers other items; your own arrows and paths don't count, since they point at things. Fix either with `edit_item` or `move_items` without taking a screenshot.

### Answers as groups

Every `/actions` call (one `board_do`, or one single tool call over MCP) is one **group**, returned as `group` (`"g4"`). Items drawn in it carry `group` in `state`. `erase` and `move_items` accept `groups: ["g4"]` to take or move a whole answer, and `undo_answer` takes back the last answer: it removes what that answer drew and restores what it changed or erased. The user has the same as the ↶C button in the toolbar (Alt+Z); Ctrl+Z brings the answer back.

Colours: `white`, `yellow`, `orange`, `red`, `pink`, `purple`, `blue`, `cyan`, `green`, `gray`, or a hex code.

| Tool | Input | Result |
|---|---|---|
| `write` | `text` (`$…$` and `$$…$$` LaTeX, `\n` line breaks), position, `size` (default 28), `color`, `max_width` (default 900) | `id`, `bbox` (+ `latex_error`, `overlaps`) |
| `table` | `rows` (array of arrays of cells; `$math$` allowed), position, `size` (24), `color`, `header` (first row bold, default true) | `id`, `bbox` |
| `draw_shape` | `kind` (`line`, `arrow`, `double_arrow`, `rect`, `ellipse`), `x1 y1 x2 y2`, `color`, `stroke_width`, `fill`, `dashed`, `label`, `label_size` | `id`, `bbox` |
| `diagram` | `kind` (`incline`, `block`, `pendulum`, `spring`, `pulley`, `projectile`, `circular`, `circuit`, `lens`), position, `scale`, `color`, `labels` (override any label), and the kind's parameters (see below) | `id`, `bbox`, computed `values` (projectile, lens) |
| `draw_path` | `points` `[[x, y], …]`, `color`, `stroke_width`, `closed`, `smooth` | `id`, `bbox` |
| `graph` | `expressions` (rows, see [graphs.md](graphs.md)), position, `width` (640), `height` (440), the settings from graphs.md | `id`, `bbox`, and for each row its `kind`, `value` and `error` |
| `graph_update` | `id`, `add`, `set` (`[{index, text, color, hidden, label, slider}]`), `remove` (indexes), view and settings fields, `fit`, `open_panel`, `animate` (`{variable, from, to, duration_ms}`) | as for `graph` |
| `edit_item` | `id`, any of `text`, `rows`, `color`, `size`, `max_width`, `x`, `y`, `width`, `height` | `id`, `bbox` |
| `show` | `ids`, or a region `x y width height`, `padding`, `if_needed` (only move if not all in view, never zoom in) | |
| `point` | `x y` (a glowing dot) or a region `x y width height` (circled) | |
| `look` | region `x y width height`: moves the view there and returns a screenshot | `screenshot` path |
| `erase` | `ids` and/or `groups` | erased ids |
| `move_items` | `ids` and/or `groups`, `dx`, `dy` | moved ids |
| `undo_answer` | (nothing) | the group that was undone |

Position means `x` and `y` (the top-left corner), **nothing** (the item is placed automatically in free space in the user's view, below the item drawn last, or else the first free spot scanning the view), or a **placement**: `below`, `right_of`, `above` or `left_of` an item id (or a list of ids: their combined box, e.g. a whole column), with an optional `gap` (default 40). For `below` and `right_of`, an explicit `x` or `y` overrides the alignment. With automatic placement, `reserve: {w, h}` makes the free spot big enough for more items to follow (`board_md` uses it).

The schemas with every field are in [`src/main/tools.js`](../src/main/tools.js).

## Calculator

`calc` evaluates [mathjs](https://mathjs.org) statements, separated by `;` or new lines, in a shared scope:

```bash
node tools/board.mjs calc "f(x) = x^2 exp(-x); integral(f, 0, 3); extrema(f, -1, 5)"
```

Besides everything in mathjs (`derivative`, `simplify`, `rationalize`, `lusolve`, `inv`, `det`, `eigs`, unit conversion with `to`, complex numbers, physical constants such as `speedOfLight` and `planckConstant`), it adds the following. Here `f` is a string in x (`'x^2'`) or a function defined earlier:

| Function | Result |
|---|---|
| `integral(f, a, b)` | numerical integral (adaptive Simpson) |
| `roots(f, a, b)` | all zeros in [a, b], including double roots |
| `extrema(f, a, b)` | local minima and maxima |
| `deriv(f, x0, n)` | numerical first or second derivative |
| `limit(f, x0)` | limits from the left and from the right |
| `taylor('expr', x0, n)` | Taylor polynomial of degree n |

## HTTP API

If you'd rather not use `board.mjs`: every request needs the header `x-board-token: <token>`.

| Method and path | Body | Answer |
|---|---|---|
| `GET /state` (`?brief=1`) | | `{mode, whiteboard, board}` |
| `GET /mode` | | `{mode}` |
| `POST /screenshot` | `{}`, `{ui: true}` or `{x, y, width, height}` | `{screenshot}` (file path) |
| `POST /actions` | `{actions: [{tool, input, name}], fast}` | `{group, results}` |
| `GET /boards` | | `{boards}` |
| `POST /boards/open` | `{board: name or id}` | `{opened}` |
| `POST /boards/new` | `{name}` | `{opened}` |
| `POST /boards/rename` | `{board, name}` | `{renamed}` |
| `POST /boards/delete` | `{board: id}` | `{recycled}` |
