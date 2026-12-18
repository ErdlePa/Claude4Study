// The whiteboard tools Claude can use (write, draw, graph, table, show, point, look, ...):
// their input schemas, and a check of incoming inputs before they are drawn.
// Used by the local control interface (control.js) that Claude Code talks to.
const COLOR_DESC =
  'Ink colour: one of "white", "yellow", "orange", "red", "pink", "purple", "blue", "cyan", "green", "gray", or a hex code like "#ffcc00". Default "white" (the board is dark).';

const num = { type: "number" };
const region = {
  x: { type: "number", description: "Left edge (world units)" },
  y: { type: "number", description: "Top edge (world units, y grows downward)" },
  width: { type: "number" },
  height: { type: "number" },
};

// Position of a new item: x/y, relative to an existing item, or (with neither)
// automatically in free space in the user's view, next to what you drew last.
const anchor = (d) => ({ anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }], description: `${d}. Several ids: their combined box.` });
const placement = {
  below: anchor("Id of an item: put this one below it (left edges aligned unless x is given)"),
  right_of: anchor("Id of an item: put this one to its right (top edges aligned unless y is given)"),
  above: anchor("Id of an item: put this one above it"),
  left_of: anchor("Id of an item: put this one to its left"),
  gap: { type: "number", description: "Distance to that item in world units. Default 40." },
  at_group: { type: "string", description: "Group id (e.g. \"g4\") of an answer: put this item at that answer's top-left corner, also if it was just erased (to redraw an answer in place)" },
  step: { type: "number", description: "Reveal step (1, 2, …): the item stays hidden until the user clicks Weiter (or presses N), step by step" },
};
const PLACED = ["below", "right_of", "above", "left_of", "at_group"];

const EXPR_HELP =
  "Desmos-like rows: 'y = x^2', 'f(x) = sin(a x)', 'a = 1' (number = slider), 'P = (1, 2)', '(1, 2), (3, 4)', 'x = y^2', " +
  "'x^2 + y^2 = 9', 'y < 2x + 1' (shaded), '(cos(t), sin(t))' (t from 0 to 2π, or '{0 <= t <= 4}'), 'r = 1 + cos(θ)', " +
  "\"f'(x)\", \"y' = x - y\" (slope field), '(-y, x)' (vector field), 'tangent(f, 1)', 'integral(f, 0, 2)', " +
  "'riemann(f, 0, 2, 6, \"left\"|\"right\"|\"mid\")', 'vector((2, 1))', 'vector(P, Q)', 'segment(P, Q)', 'polygon(A, B, C)', " +
  "'y = x^2 {0 <= x <= 2}' (restriction), '\"note\"', 'ode(\"x'' = -w^2 x\", 1, 0)' (ODE solution; \"phase\"; systems), " +
  "data '(0, 1.1), (1, 2.9), (2, 5.2)' + 'fit(\"linear\"|\"proportional\"|\"quadratic\"|\"cubic\"|\"exp\"|\"power\"|\"log\")' (regression with R²), " +
  "'efield((-2, 0, 1), (2, 0, -1), \"equipotential\")' (charges x, y, q), 'bfield((-2, 0, 1), (2, 0, -1))' (wires x, y, I), " +
  "'qwell(\"box\", L, n, \"prob\")', 'qwell(\"oscillator\", n)'. log = log10, ln = natural log, e and pi known. Implicit products like '2x', 'a x' work.";
const exprItem = {
  description: `A row as a string, or {text, color, hidden, label, slider: {min, max, step}, show_label}. ${EXPR_HELP}`,
};

const TOOLS = [
  {
    name: "write",
    description:
      "Write text on the board at a world position (top-left corner). Supports inline math with $...$ and display math with $$...$$ (KaTeX LaTeX), and line breaks with \\n. It appears as if handwritten. Returns its id and its rendered bounding box, which you should use to place the next thing without overlapping.",
    input_schema: {
      type: "object",
      properties: {
        text: { type: "string" },
        x: { type: "number", description: "Left edge. Omit x and y (and the placement fields) to place it automatically in free space in the user's view" },
        y: { type: "number", description: "Top edge" },
        size: { type: "number", description: "Font size in world units. Default 28; headings ~44; small notes ~20." },
        color: { type: "string", description: COLOR_DESC },
        max_width: { type: "number", description: "Wrap width in world units. Default 900." },
        ...placement,
      },
      required: ["text"],
      position: true,
    },
  },
  {
    name: "draw_shape",
    description: "Draw a line, arrow, double arrow, rectangle or ellipse defined by two corner/end points.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["line", "arrow", "double_arrow", "rect", "ellipse"] },
        x1: num,
        y1: num,
        x2: num,
        y2: num,
        color: { type: "string", description: COLOR_DESC },
        stroke_width: { type: "number", description: "Default 3" },
        fill: { type: "string", description: "Optional fill colour (drawn semi-transparent)" },
        dashed: { type: "boolean" },
        label: { type: "string", description: "Text at the end point (lines/arrows) or in the middle (rect/ellipse), may contain $math$. Good for force arrows (\"$\\vec F_G$\"), vectors, boxes in diagrams." },
        label_size: { type: "number", description: "Default 26" },
      },
      required: ["kind", "x1", "y1", "x2", "y2"],
    },
  },
  {
    name: "draw_path",
    description:
      "Draw a freehand polyline through points, e.g. a sketch, a curve, a brace or a hand-drawn diagram. Smoothed by default.",
    input_schema: {
      type: "object",
      properties: {
        points: { type: "array", items: { type: "array", items: num }, description: "[[x,y], ...] in world units" },
        color: { type: "string", description: COLOR_DESC },
        stroke_width: { type: "number" },
        closed: { type: "boolean" },
        smooth: { type: "boolean", description: "Default true" },
      },
      required: ["points"],
    },
  },
  {
    name: "graph",
    description:
      "Place an interactive Desmos-like coordinate system (the student can then zoom, pan, drag points and edit the rows in its panel). " +
      "Use it for every function plot, geometry figure, ODE slope field, vector field, integral or tangent illustration. " +
      "Returns its id, bounding box and, per row, kind / value / error, so check the values instead of computing them yourself.",
    input_schema: {
      type: "object",
      properties: {
        expressions: { type: "array", items: exprItem, description: EXPR_HELP },
        dim: { type: "number", description: "3 for a 3D coordinate system (rows: z = f(x,y), implicit surfaces like x^2+y^2+z^2=9 or planes 2x+y-z=3, curves/lines (1+t, 2t, 3), parametric surfaces (u, v, 2-u-v), points P = (1,2,3), vector, segment, polygon, revolve(f, a, b), sphere(M, r)). The user rotates it by dragging." },
        z_min: num, z_max: num, z_label: { type: "string" },
        azimuth: { type: "number", description: "3D: horizontal viewing angle in degrees (default 30)" },
        elevation: { type: "number", description: "3D: viewing height in degrees (default 22)" },
        x: { type: "number", description: "Left edge. Omit x and y (and the placement fields) to place it automatically in free space in the user's view" },
        y: { type: "number", description: "Top edge" },
        width: { type: "number", description: "Default 640" },
        height: { type: "number", description: "Default 440" },
        x_min: { type: "number", description: "Default -10" },
        x_max: { type: "number", description: "Default 10" },
        y_min: { type: "number", description: "Optional: fitted to the curves if y_min/y_max are omitted (unless equal_axes)" },
        y_max: num,
        equal_axes: { type: "boolean", description: "1:1 scale (circles look round). Default false." },
        x_label: { type: "string", description: "Axis name, e.g. \"t in s\". Default x" },
        y_label: { type: "string", description: "Default y" },
        x_pi: { type: "boolean", description: "Label the x axis in multiples of π (trigonometry)" },
        x_step: { type: "number", description: "Optional fixed tick spacing" },
        y_step: num,
        title: { type: "string", description: "Optional heading inside the graph, may contain $math$" },
        legend: { type: "boolean", description: "Show the formulas as a legend inside the graph. Default false (the formulas are in the panel); only turn it on when the student should see them in the graph, with at most ~5 rows" },
        sliders_below: { type: "boolean", description: "Show the sliders as a bar below the graph, usable without opening the panel. Use it for graphs the student should play with" },
        grid: { type: "boolean", description: "Default true" },
        axes: { type: "boolean", description: "false hides the axes, their names and tick labels (pure sketch; with grid: false nothing but the curves; 3D: the box stays unless box: false). Default true" },
        ...placement,
      },
      required: ["expressions"],
      position: true,
    },
  },
  {
    name: "graph_update",
    description:
      "Change a coordinate system: set/add/remove rows, change the view or labels, or animate a slider (e.g. let h go to 0 to show a secant turning into a tangent). Returns the rows' kinds, values and errors.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        add: { type: "array", items: exprItem, description: "Rows to append" },
        set: { type: "array", items: { type: "object" }, description: "[{index, text?, color?, hidden?, label?, slider?}] change rows by index (0-based)" },
        remove: { type: "array", items: num, description: "Row indexes to delete" },
        x_min: num, x_max: num, y_min: num, y_max: num, z_min: num, z_max: num,
        azimuth: num, elevation: num, z_label: { type: "string" },
        fit: { type: "boolean", description: "Fit the y range to the curves (3D: the z range)" },
        equal_axes: { type: "boolean" },
        x_label: { type: "string" }, y_label: { type: "string" }, title: { type: "string" },
        x_pi: { type: "boolean" }, legend: { type: "boolean" }, sliders_below: { type: "boolean" }, grid: { type: "boolean" }, axes: { type: "boolean" },
        open_panel: { type: "boolean", description: "Open the expression panel of this graph for the student (it no longer opens by itself; for sliders prefer sliders_below)" },
        animate: {
          type: "object",
          description: "{variable, from, to, duration_ms (default 3000)}: move a slider smoothly; the variable row is created if missing. variable \"azimuth\" turns a 3D plot (to defaults to a full turn)",
        },
      },
      required: ["id"],
    },
  },
  {
    name: "table",
    description: "Put a table on the board (value tables, units, comparisons). Cells may contain $math$. The first row is the header.",
    input_schema: {
      type: "object",
      properties: {
        rows: { type: "array", items: { type: "array" }, description: "[[\"$x$\", \"$f(x)$\"], [\"0\", \"1\"], ...]" },
        x: { type: "number", description: "Left edge. Omit x and y (and the placement fields) to place it automatically in free space in the user's view" },
        y: { type: "number", description: "Top edge" },
        size: { type: "number", description: "Font size, default 24" },
        color: { type: "string", description: COLOR_DESC },
        header: { type: "boolean", description: "Style the first row as header. Default true" },
        ...placement,
      },
      required: ["rows"],
      position: true,
    },
  },
  {
    name: "edit_item",
    description: "Change an existing text, table, graph or pin in place: fix its text, colour or size, or move it to x/y, or resize a graph (width/height). Faster than erase + write.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        text: { type: "string" },
        rows: { type: "array", items: { type: "array" }, description: "New table rows" },
        color: { type: "string", description: COLOR_DESC },
        size: num,
        max_width: num,
        x: num,
        y: num,
        width: num,
        height: num,
        scale: { type: "number", description: "New size of a diagram (1 = normal)" },
        params: { type: "object", description: "Diagram: parameters to change (angle, forces, labels, elements, f, g, …)" },
        link: { type: "string", description: "Diagram: id of a coordinate system whose sliders drive it (\"\" to unlink)" },
        sliders: { description: "Diagram: replace its own sliders (same format as in diagram; [] removes them)" },
      },
      required: ["id"],
    },
  },
  {
    name: "show",
    description:
      "Move the student's view (camera) smoothly to a region of the board, so they see what you are explaining. Give a region, or ids to frame those items. Use this whenever you start talking about a different part of the board, including the student's own writing.",
    input_schema: {
      type: "object",
      properties: {
        ...region,
        ids: { type: "array", items: { type: "string" } },
        padding: { type: "number", description: "Extra margin in world units. Default 80." },
        if_needed: { type: "boolean", description: "Only move the view if the items are not all in view yet, and never zoom in" },
      },
    },
  },
  {
    name: "point",
    description:
      "Point at something with a glowing laser pointer: a spot (x, y), or a region (add width/height) which gets circled for a few seconds. Use it while saying \"this term here\". Nothing permanent is drawn.",
    input_schema: {
      type: "object",
      properties: { x: num, y: num, width: num, height: num },
      required: ["x", "y"],
    },
  },
  {
    name: "look",
    description:
      "Look at a region of the board: the camera moves there and you get a screenshot of it. Use it to read the student's handwriting or check your own layout before talking about it.",
    input_schema: { type: "object", properties: { ...region }, required: ["x", "y", "width", "height"] },
  },
  {
    name: "erase",
    description: "Remove items from the board by id (yours or the student's), or whole answers by group id (every board_do call is one group, e.g. \"g4\").",
    input_schema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" } },
        groups: { type: "array", items: { type: "string" }, description: "Group ids: remove every item of these answers" },
      },
    },
  },
  {
    name: "diagram",
    description:
      "Draw a ready-made physics sketch, correct and labelled, in one call. Kinds and their parameters:\n" +
      "- incline: angle (deg, 30), forces ⊂ [gravity, normal, components, friction, applied] (default gravity, normal, components)\n" +
      "- block (free-body diagram): forces: list of presets [gravity, normal, friction, applied, tension] or {dir: up|down|left|right|angle in deg (0 = right, 90 = up), length (1), label, color, from: \"center\"}; ground (true)\n" +
      "- pendulum: angle (deg, 30), forces ⊂ [gravity, tension, components], swing (true)\n" +
      "- spring: orientation horizontal|vertical, stretch (relative displacement, 0.3; negative = compressed), forces ⊂ [spring, gravity], coils\n" +
      "- pulley (Atwood machine): forces ⊂ [gravity, tension, acceleration], h1, h2 (rope lengths)\n" +
      "- projectile: angle (45), v0 (10), g (9.81), components (true), apex_velocity (true); returns range, max height, flight time\n" +
      "- circular: angle of the body (40), forces ⊂ [velocity, centripetal], omega (true)\n" +
      "- circuit: elements: a loop, the first one on the left side; each a type (battery, source, ac, resistor, capacitor, inductor, lamp, switch, ammeter, voltmeter, diode, wire) " +
      "or {type, label, voltage, closed}, or {parallel: [elements]}; current (label of a current arrow)\n" +
      "- lens (thin lens): f (focal length, negative = diverging), g (object distance), G (object height); draws the three principal rays and the computed image; returns b, B, magnification\n" +
      "- minkowski: beta (v/c, 0.5), range (4), events [{x, ct, label}], hyperbolas (true); returns gamma and each event's x', ct'\n" +
      "- triangle: any three of a, b, c (sides), alpha, beta, gamma (deg) that fix it (SSS, SAS, ASA, SSA); show ⊂ [heights, medians, bisectors, incircle, circumcircle, angles, sides, area]; returns all sides, angles, area\n" +
      "- numberline: from (-5), to (5), tick (1), points [{x, label, open}], intervals [{from, to, open_left, open_right, label}] (from/to may be \"-inf\"/\"inf\")\n" +
      "- venn: sets ([\"A\", \"B\"] or three), shade: set expression or list, e.g. \"A ∩ B'\", \"(A ∪ B) \\\\ C\" (∩ &, ∪ |, \\\\ -, ' complement), universe (label, \"U\")\n" +
      "- molecule: preset (water, ammonia, methane, co2, o2, n2, hcl, ethanol, ethene, ethyne, benzene, acetic_acid) or atoms [{el, x, y, charge, lone (pairs)}] (y up, bond length ≈ 1) and bonds [[i, j, order]]; hydrogens: false hides H\n" +
      "- feynman: preset (ee_mumu, bhabha_t, compton, moller, pair_annihilation, beta_decay, muon_decay, qq_gluon, gg_higgs, higgs_gamma) or vertices {name: [x, y]} (y up, unit ≈ 80 px) and lines [{from, to, type: fermion|antifermion|photon|gluon|boson (W/Z)|scalar|ghost|plain, label, bend}]; time (true): time arrow; vertex dots at internal vertices\n" +
      "SLIDERS: give sliders (the diagram's own slider bar with ▶, no coordinate system needed: [\"phi0 = 0.4 [0..1]\", \"t = 0 [0..10]\"]) or link (id of a coordinate system) and write numeric parameters as expressions in those variables, e.g. pendulum angle \"phi0*cos(sqrt(g/l)*t)*180/pi\" (degrees), length \"l\" (pendulum, 200 px per unit; px_per_unit), " +
      "projectile t (ball at time t) and px_per_unit (fixed scale), spring stretch \"A*cos(w*t)\", minkowski beta \"v\"; labels may contain {{expr}} for live values. Moving or animating a slider redraws the diagram.\n" +
      "labels: {key: \"$LaTeX$\"} overrides any default label (keys: gravity, normal, friction, applied, tension, parallel, perpendicular, angle, mass, length, k, x, m1, m2, v0, range, h, r, v, F, omega, G, B, g, b, F', …). " +
      "Units on the board are pixels; scale resizes (1 = normal, ~400–600 px wide).",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["incline", "block", "pendulum", "spring", "pulley", "projectile", "circular", "circuit", "lens", "minkowski", "triangle", "numberline", "venn", "molecule", "feynman"] },
        sliders: { description: "A list (or one string separated by ;) of the diagram's own sliders, shown as a bar below it with ▶ (no coordinate system needed): \"name = value\" or \"name = value [min..max]\" or \"name = value [min..max..step]\", or {name, value, min, max, step}. Use these when only the sketch should move" },
        link: { type: "string", description: "Id of a coordinate system whose sliders drive the parameters (when the formula's graph is wanted too)" },
        x: { type: "number", description: "Left edge. Omit x and y (and the placement fields) for automatic placement" },
        y: { type: "number", description: "Top edge" },
        ...placement,
        scale: { type: "number", description: "Size factor, default 1" },
        color: { type: "string", description: COLOR_DESC },
        angle: { description: "Degrees: a number, or with link an expression in the slider variables" },
        length: {}, beta: {}, t: {}, amplitude: {}, px_per_unit: num, range: num, events: { type: "array", items: {} }, hyperbolas: { type: "boolean" },
        forces: { type: "array", items: {}, description: "Which forces/vectors to draw (see the kind)" },
        labels: { type: "object", description: "Override labels, e.g. {\"gravity\": \"$m\\vec g$\"}" },
        elements: { type: "array", items: {}, description: "circuit: the elements of the loop" },
        current: { type: "string" },
        orientation: { type: "string", enum: ["horizontal", "vertical"] },
        stretch: {}, v0: {}, g: {}, f: {}, G: {}, h1: num, h2: num, coils: num,
        components: { type: "boolean" }, ground: { type: "boolean" }, swing: { type: "boolean" }, omega: { type: "boolean" }, distances: { type: "boolean" },
        a: {}, b: {}, c: {}, alpha: {}, gamma: {}, show: { type: "array", items: {} },
        from: {}, to: {}, tick: {}, points: { type: "array", items: {} }, intervals: { type: "array", items: {} },
        sets: { type: "array", items: {} }, shade: {}, universe: { type: "string" },
        preset: { type: "string" }, atoms: { type: "array", items: {} }, bonds: { type: "array", items: {} }, hydrogens: { type: "boolean" },
        vertices: { type: "object" }, lines: { type: "array", items: {} }, time: { type: "boolean" },
      },
      required: ["kind"],
      position: true,
    },
  },
  {
    name: "annotate",
    description:
      "Connect or mark existing items without coordinates: an arrow from one item to another (from the edge of one box to the edge of the other), " +
      "or a box, circle, underline or strike-through around/under one item. Use it for \"substitute this here\", highlighting a result, marking the student's mistake.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["arrow", "double_arrow", "line", "box", "circle", "underline", "strike", "check", "cross"] },
        from: { type: "string", description: "Item id (or group id) the arrow starts at; for marks: the item to mark" },
        to: { type: "string", description: "Item id the arrow points to (arrow, double_arrow, line)" },
        label: { type: "string", description: "Text by the arrow's middle or next to the mark, may contain $LaTeX$" },
        color: { type: "string", description: COLOR_DESC },
        bend: { type: "number", description: "Arrows: curve sideways by this fraction of the length (e.g. 0.3, negative = other side)" },
        dashed: { type: "boolean" },
        step: placement.step,
      },
      required: ["kind", "from"],
    },
  },
  {
    name: "handwriting",
    description:
      "Read the student's handwriting cheaply: without text, returns ONE compact picture of just the ink clusters (no board, no toolbar; numbered), " +
      "much smaller than a screenshot. Then store what you read with text (and the cluster's ids): board_state then shows the transcription " +
      "with that handwriting every time, so it never needs reading again (until the student changes it).",
    input_schema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" }, description: "Stroke ids of the clusters to read (as in board_state); default: new and unread ones in view" },
        all: { type: "boolean", description: "Read every handwriting cluster in view, also those already transcribed" },
        text: { type: "string", description: "Store this transcription (LaTeX allowed) for the strokes in ids" },
      },
    },
  },
  {
    name: "tidy",
    description:
      "Tidy the board: push your answers (groups) apart so nothing overlaps (the student's items stay where they are), " +
      "or arrange the given groups in one column or row.",
    input_schema: {
      type: "object",
      properties: {
        groups: { type: "array", items: { type: "string" }, description: "Group ids to tidy; default all your answers" },
        layout: { type: "string", enum: ["separate", "column", "row"], description: "separate (default): only remove overlaps; column/row: line the groups up, starting where the first one is" },
        gap: { type: "number", description: "Space between answers, default 60" },
      },
    },
  },
  {
    name: "reveal",
    description: "Reveal hidden steps (items drawn with step): the next one (like the user's Weiter button), back (hide the last shown step again), all, reset (hide them again from step 1), or done (once all are shown: end the step mode, the controls disappear).",
    input_schema: { type: "object", properties: { which: { type: "string", enum: ["next", "back", "all", "reset", "done"] } } },
  },
  {
    name: "copy_items",
    description:
      "Copy items or whole answers (groups), from this board or another saved board, to a new place: reuse a derivation, diagram or graph instead of drawing it again. " +
      "Placement like other items (default: free space in view).",
    input_schema: {
      type: "object",
      properties: {
        from_board: { type: "string", description: "Id or name of another saved board; omit for this board" },
        groups: { type: "array", items: { type: "string" } },
        ids: { type: "array", items: { type: "string" } },
        x: num, y: num,
        ...placement,
      },
      position: true,
    },
  },
  {
    name: "undo_answer",
    description:
      "Take back your last answer (the last call that changed the board), like the user's ↶C button (Alt+Z): removes what it drew and restores what it changed or erased. The user can redo it with Ctrl+Z.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "move_items",
    description: "Move items (by id) or whole answers (by group id) by an offset, e.g. to make room.",
    input_schema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" } },
        groups: { type: "array", items: { type: "string" }, description: "Group ids: move every item of these answers" },
        dx: num, dy: num,
      },
      required: ["dx", "dy"],
    },
  },
];

const TOOL_BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));

// Minimal schema check: required fields and basic types, so a malformed request
// gets a clear error instead of drawing garbage.
function validate(name, input) {
  const tool = TOOL_BY_NAME[name];
  if (!tool) return `Unknown tool ${name}`;
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Input must be an object";
  const { properties, required = [] } = tool.input_schema;
  for (const key of required) if (!(key in input)) return `Missing required field "${key}"`;
  for (const [key, val] of Object.entries(input)) {
    const spec = properties[key];
    if (!spec) continue;
    const bad =
      (spec.type === "number" && (typeof val !== "number" || !Number.isFinite(val))) ||
      (spec.type === "string" && typeof val !== "string") ||
      (spec.type === "boolean" && typeof val !== "boolean") ||
      (spec.type === "array" && !Array.isArray(val));
    if (bad) return `Field "${key}" has the wrong type`;
    if (spec.enum && !spec.enum.includes(val)) return `Field "${key}" must be one of: ${spec.enum.join(", ")}`;
  }
  if (tool.input_schema.position && ("x" in input) !== ("y" in input) && !PLACED.some((k) => k in input))
    return "Give both x and y, a placement (below / right_of / above / left_of an item id), or neither for automatic placement";
  if (name === "draw_path" && !input.points.every((p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite)))
    return 'Field "points" must be [[x,y], ...] numbers';
  if ((name === "erase" || name === "move_items" || name === "copy_items") && !input.ids?.length && !input.groups?.length)
    return "Give ids or groups";
  if (["arrow", "double_arrow", "line"].includes(input.kind) && name === "annotate" && !input.to) return 'Arrows need "to"';
  if (name === "show" && !input.ids && !["x", "y", "width", "height"].every((k) => k in input))
    return "Give either ids or x, y, width and height";
  return null;
}

module.exports = { TOOLS, validate };
