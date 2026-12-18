# Coordinate systems: expression syntax

A coordinate system on the board holds a list of rows, one expression per row, much like Desmos. You type them in the panel that opens when you select the coordinate system; Claude sends them with the `graph` and `graph_update` tools. Expressions are evaluated with [mathjs](https://mathjs.org/docs/expressions/syntax.html).

## Basics

| Row | Meaning |
|---|---|
| `y = x^2 - 2` | graph of a function of x |
| `x^2 - 2` | the same; a bare expression in x is plotted |
| `x = y^2` | a function of y (sideways) |
| `f(x) = sin(a x)` | a named function; plotted, and usable in other rows (`f(2)`, `tangent(f, 1)`) |
| `v(t) = v_0 - g t`, `x(t) = …` | a function of another variable; plotted with that variable on the horizontal axis (physics style) |
| `g(x, k) = x^k` | a function with several parameters (not plotted, but usable in other rows) |
| `a = 1` | a variable. A plain number turns into a **slider** with min/max/step and ▶ to play it |
| `b = 2a + 1` | a variable computed from others |
| `2pi`, `f(3)` | a constant expression; its value is shown in the panel |
| `"Some text"` | a note |

- Implicit multiplication works: `2x`, `a x`, `3(x + 1)`. Unknown multi-letter words made of known single letters are split, e.g. `ax` → `a·x`.
- Constants: `pi` (or `π`), `e`. Functions: `sin cos tan asin acos atan sinh cosh tanh sqrt abs exp log ln floor ceil round sign min max`, and everything else that mathjs offers.
- `log` is base 10 and `ln` is the natural logarithm, as in Desmos. `lg` is also base 10.
- You can type `π θ √ ² ³ ≤ ≥ · ×`; they are converted.
- Rows can refer to each other in any order. A row that uses an undefined letter shows an error with a button to add a slider for it.

## Points and geometry

| Row | Meaning |
|---|---|
| `(1, 2)` | a point (draggable when its coordinates are plain numbers) |
| `P = (1, 2)` | a named point; usable as `P` in other rows |
| `(1, 2), (3, 4), (5, 1)` | several points |
| `segment(P, Q)` | a line segment; shows its length |
| `vector((2, 1))`, `vector(P, Q)` | an arrow from the origin, or from P to Q; shows its components and length |
| `polygon((0,0), (4,0), (2,3))` | a filled polygon; shows its area |

## Equations and inequalities

| Row | Meaning |
|---|---|
| `x^2 + y^2 = 9` | implicit curve (any equation in x and y) |
| `xy = 1` | implicit curve (`xy` means x·y) |
| `y < 2x + 1` | shaded region with a dashed border |
| `x^2 + y^2 <= 4` | shaded region with a solid border |

## Curves

| Row | Meaning |
|---|---|
| `(cos(t), sin(t))` | parametric curve, t from 0 to 2π |
| `(t, t^2) {-2 <= t <= 2}` | parametric curve with its own t range |
| `r = 1 + cos(θ)` | polar curve, θ from 0 to 2π (`theta` also works) |
| `r = θ {0 <= θ <= 6pi}` | polar curve with its own θ range |

## Calculus

| Row | Meaning |
|---|---|
| `f'(x)`, `f''(x)` | first and second derivative of a named function (symbolic where possible) |
| `tangent(f, 1)` | tangent line at x = 1; shows the slope and the equation of the line |
| `tangent(x^3, 1)` | the same, with an expression instead of a name |
| `integral(f, 0, 2)` | shades the area between the curve and the x-axis and shows the integral |
| `riemann(f, 0, 2, 6)` | 6 Riemann rectangles (`"mid"` by default) and their sum |
| `riemann(f, 0, 2, 6, "left")` | left or `"right"` sums |

## Differential equations

Solved numerically (Runge–Kutta 4) and drawn through the start values; parameters can be sliders.

| Row | Meaning |
|---|---|
| `ode("x'' = -w^2 x - 2 d x'", 1, 0)` | second order: x(t) with x(0) = 1, x'(0) = 0, over the visible t range (forwards and backwards) |
| `ode("y' = x - y", 2, 1)` | first order through y(1) = 2 (unknown `y` runs over x, any other name over t) |
| `ode("x'' = -sin(x)", 2, 0, "phase")` | phase portrait: x' against x, t from 0 to 20 (a further number sets the end time) |
| `ode("x' = a x - b x y", "y' = b x y - c y", 2, 1, 30)` | a system of two first-order equations: the trajectory (x(t), y(t)) for t from 0 to 30 |

The right-hand side may use the unknown, its first derivative (`x'`), the independent variable (`t` or `x`) and any defined variables. Phase portraits and systems fit both axes to the curve.

## Fields

| Row | Meaning |
|---|---|
| `y' = x - y` (or `dy/dx = x - y`) | slope field of a first-order ODE |
| `(-y, x)` | vector field; arrow length grows with the magnitude |

## Restrictions

Append conditions in braces to limit where a row is drawn:

```
y = x^2 {0 <= x <= 2}
y = sin(x) {x > 0, y > 0}
```

For parametric and polar curves, a condition of the form `a <= t <= b` (or `θ`) sets the parameter range.

## Settings of a coordinate system

In the ⚙ section of the panel, or as fields of the `graph` / `graph_update` tools:

| Setting | Meaning |
|---|---|
| `x_min`, `x_max`, `y_min`, `y_max` | visible range |
| `equal_axes` | 1:1 scale, so circles look round (default for coordinate systems you draw) |
| `x_label`, `y_label` | axis names, e.g. `t in s`, `v in m/s` |
| `x_pi` | label the x axis in multiples of π |
| `x_step`, `y_step` | fixed tick spacing |
| `title` | a heading inside the coordinate system (`$math$` allowed) |
| `legend` | show the rows inside the coordinate system (default on for Claude's, off for yours) |
| `grid` | show the grid |

Each row can also have a `color`, be `hidden`, carry a `label` (shown in the legend and next to points) and a `slider` range `{min, max, step}`.
