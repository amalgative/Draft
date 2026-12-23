/**
 * Curtain walls (spec.md §8) — **Phase 4, and the last element in the phase's scope line.**
 *
 * > *"A curtain wall is a **wall whose type is a grid of panels** rather than a stack of layers."*
 *
 * ⚠⚠ **§8's SHARP CLAUSE is the one this file is built around:** *"editing one panel's grid does
 * not un-parameterize the whole wall. The rule still governs everything untouched, and the
 * overrides are listed and individually removable — otherwise the first manual adjustment
 * silently turns a parametric object into a static one."*
 *
 * So the grid is **never materialised and edited**. It is recomputed from the rule on every
 * regeneration and the drafter's changes are a **separate, enumerable list of overrides** applied
 * on top. The tempting shortcut — bake the rule into a list of positions the first time somebody
 * drags a mullion — is exactly what that clause forbids, and it is invisible until the day
 * somebody changes the spacing and nothing moves.
 *
 * ⚠ **The RULE is type-level; the OVERRIDES are instance-level.** §8 says *"editing one panel's
 * grid"* — one wall. A type-level override would move a mullion on every curtain wall of that
 * type, which is the opposite of what a drafter dragging one line means.
 *
 * ⚠ **§7.3's spacing rules are NOT reused, deliberately.** §7.3 names `equalAtMax` and
 * `fixedCentres`; §8 names *fixed distance, fixed number, or explicit lines*. `fixedDistance` and
 * §7.3's `fixedCentres` are the same arithmetic today — and sharing the code would couple two
 * spec sections that are free to diverge, so a change to a railing's set-out would silently
 * re-space every façade. The **discipline** is shared instead: exact multiples, never an
 * accumulated `+=`, because over forty lines the drift is visible in a setting-out dimension.
 */

import type { Element } from "./element";
import type { ElementModel } from "./model";
import type { ParameterValue } from "./parameter";

/** Along the wall's length. Vertical mullions stand on these. */
export const U = "u" as const;
/** Up the wall's height. Transoms run along these. */
export const V = "v" as const;

export type GridDirection = typeof U | typeof V;

/** §8's three spacing rules, and no others — the section names three. */
export const GRID_RULES = ["fixedDistance", "fixedNumber", "explicit"] as const;

export type GridRuleKind = (typeof GRID_RULES)[number];

export const GRID_RULE_LABELS: Readonly<Record<GridRuleKind, string>> = {
  fixedDistance: "Fixed distance",
  fixedNumber: "Fixed number",
  explicit: "Explicit lines",
};

export interface GridRule {
  readonly kind: GridRuleKind;
  /** For `fixedDistance`: the spacing. For `fixedNumber`: how many bays. Ignored for `explicit`. */
  readonly value: number;
  /** For `explicit`: positions along the span, from its start. */
  readonly lines?: readonly number[];
}

/**
 * One drafter's change to the grid the rule produced (§8).
 *
 * ⚠⚠ **Each carries its own id so it can be removed INDIVIDUALLY**, which is §8's requirement
 * word for word. A list that could only be cleared wholesale would make a drafter who wanted to
 * undo one nudge lose every other adjustment on the wall.
 *
 * ⚠ **`move` and `remove` name the line by the INDEX THE RULE PRODUCED**, not by a position. A
 * position would stop matching the moment the rule changed, and the override would then either
 * apply to the wrong line or silently vanish — which is the same failure as baking the grid.
 */
export type GridOverrideInput =
  | { readonly kind: "move"; readonly direction: GridDirection; readonly index: number; readonly at: number }
  | { readonly kind: "remove"; readonly direction: GridDirection; readonly index: number }
  | { readonly kind: "add"; readonly direction: GridDirection; readonly at: number };

/**
 * ⚠ **Spelled out rather than `GridOverride & { id }` or `Omit<GridOverride, "id">`.** `Omit`
 * over a discriminated union collapses it to the fields every member shares, which would let a
 * `remove` carry an `at` and a `move` carry neither — the type would stop being the guard it is
 * here for.
 */
export type GridOverride = GridOverrideInput & { readonly id: string };

/** Type-level: the grid rules, the mullion sections and the default panel. */
export const GRID_U_PARAMETER = "gridU";
export const GRID_V_PARAMETER = "gridV";
export const MULLION_U_PARAMETER = "mullionU";
export const MULLION_V_PARAMETER = "mullionV";
/** §8's *"corner mullion types where two curtain walls meet"*. */
export const MULLION_CORNER_PARAMETER = "mullionCorner";
export const PANEL_THICKNESS_PARAMETER = "panelThickness";
/** Instance-level: §8's individually removable overrides, and the per-cell panel swaps. */
export const GRID_OVERRIDES_PARAMETER = "gridOverrides";
export const PANEL_TYPES_PARAMETER = "panelTypes";
/** Instance-level: the wall's height, as §4.1's is. */
export const HEIGHT_PARAMETER = "height";

export const DEFAULT_GRID_U = 1500;
export const DEFAULT_GRID_V = 2;
export const DEFAULT_MULLION = 50;
export const DEFAULT_PANEL_THICKNESS = 30;

/**
 * ⚠ **1500 mm and two bays high are STARTING NUMBERS, not a standard** — the same standing as
 * §7.3's 900 mm rail. A 1500 module is common for commercial glazing and nothing here checks it
 * against anything.
 */

function numberOr(value: ParameterValue | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

export function readGridRule(value: unknown, fallback: GridRule): GridRule {
  if (typeof value !== "string") return fallback;
  try {
    const raw = JSON.parse(value) as Partial<GridRule>;
    if (!raw || !(GRID_RULES as readonly string[]).includes(raw.kind ?? "")) return fallback;
    return {
      kind: raw.kind as GridRuleKind,
      value: typeof raw.value === "number" && Number.isFinite(raw.value) ? raw.value : fallback.value,
      ...(Array.isArray(raw.lines) ? { lines: raw.lines.filter((n) => Number.isFinite(n)) } : {}),
    };
  } catch {
    // ⚠ A malformed rule falls back rather than throwing — `io/amdr.ts`'s per-row discipline:
    // one bad type must not stop a building opening.
    return fallback;
  }
}

export const writeGridRule = (rule: GridRule): string => JSON.stringify(rule);

export function readOverrides(value: ParameterValue | undefined): GridOverride[] {
  if (typeof value !== "string") return [];
  try {
    const raw = JSON.parse(value);
    return Array.isArray(raw) ? (raw.filter((o) => o && typeof o.id === "string") as GridOverride[]) : [];
  } catch {
    return [];
  }
}

export const writeOverrides = (list: readonly GridOverride[]): string => JSON.stringify(list);

/**
 * ⚠⚠ **Where the rule puts its lines, before any override.** Positions are measured from the
 * span's start and EXCLUDE both ends — the wall's own two edges are not grid lines, they are the
 * wall.
 *
 * ⚠ **Exact multiples, never an accumulated `+=`** — §7.3's discipline, and for its reason: over
 * forty lines the drift is visible in a setting-out dimension and the last bay disagrees with
 * the first.
 *
 * ⚠ **`fixedNumber` is a count of BAYS, not of lines**, so `n` bays give `n − 1` lines. Reading
 * it as a line count is off by one at every façade, and in the direction that leaves a sliver
 * against one jamb rather than a symmetrical grid.
 */
export function gridLines(span: number, rule: GridRule): number[] {
  if (!(span > 0)) return [];
  const out: number[] = [];
  switch (rule.kind) {
    case "fixedDistance": {
      if (!(rule.value > 0)) return [];
      for (let i = 1; i * rule.value < span - 1e-9; i++) out.push(i * rule.value);
      return out;
    }
    case "fixedNumber": {
      const bays = Math.max(1, Math.round(rule.value));
      for (let i = 1; i < bays; i++) out.push((span * i) / bays);
      return out;
    }
    case "explicit":
      // ⚠ Sorted and clamped to the span. An explicit line outside the wall is a line nobody can
      // see attached to a panel nobody can measure.
      return [...(rule.lines ?? [])]
        .filter((n) => Number.isFinite(n) && n > 1e-9 && n < span - 1e-9)
        .sort((a, b) => a - b);
  }
}

/**
 * §8's grid, with the drafter's overrides applied on top of the rule.
 *
 * ⚠⚠ **The rule is re-run every time and the overrides are applied to its OUTPUT** — which is
 * the whole of §8's sharp clause made mechanical. Change the type's spacing and every untouched
 * line moves; a moved line stays where it was put, because it is named by the index the rule
 * produced rather than by where it ended up.
 *
 * ⚠ **A `move` or `remove` naming an index the rule no longer produces is IGNORED, not an
 * error.** Somebody tightens the spacing from 1500 to 1200 and the wall gains lines; somebody
 * loosens it and it loses them. An override left pointing at a line that is gone is a stale
 * instruction, and refusing to draw the wall over one would make the type uneditable.
 */
export function resolvedGrid(
  span: number,
  rule: GridRule,
  overrides: readonly GridOverride[],
  direction: GridDirection,
): number[] {
  const base = gridLines(span, rule);
  const mine = overrides.filter((o) => o.direction === direction);
  const removed = new Set(mine.filter((o) => o.kind === "remove").map((o) => o.index));
  const moved = new Map(mine.filter((o) => o.kind === "move").map((o) => [o.index, o.at]));

  const out: number[] = [];
  base.forEach((at, index) => {
    if (removed.has(index)) return;
    out.push(moved.get(index) ?? at);
  });
  for (const o of mine) if (o.kind === "add") out.push(o.at);
  return out
    .filter((n) => Number.isFinite(n) && n > 1e-9 && n < span - 1e-9)
    .sort((a, b) => a - b);
}

/** One pane of glass: which cell it is, where it sits, and how big. */
export interface CurtainPanel {
  /** Column and row, from the wall's start and base. */
  readonly u: number;
  readonly v: number;
  /** Along the wall, and up it. */
  readonly from: { readonly along: number; readonly up: number };
  readonly to: { readonly along: number; readonly up: number };
  /** §8's *"panels are a type each and may be replaced individually"*. */
  readonly typeName: string;
  readonly area: number;
}

/** One mullion, with the length a takeoff reads. */
export interface CurtainMullion {
  readonly direction: GridDirection;
  /** Position along the wall (for `u`) or up it (for `v`). */
  readonly at: number;
  readonly length: number;
  readonly width: number;
}

export interface CurtainWallSolution {
  readonly length: number;
  readonly height: number;
  readonly uLines: number[];
  readonly vLines: number[];
  readonly panels: CurtainPanel[];
  readonly mullions: CurtainMullion[];
}

/** The type's grid, mullion sections and default panel. */
export function curtainType(model: ElementModel, element: Element) {
  const values = model.type(element.typeId)?.values;
  return {
    u: readGridRule(values?.[GRID_U_PARAMETER], { kind: "fixedDistance", value: DEFAULT_GRID_U }),
    v: readGridRule(values?.[GRID_V_PARAMETER], { kind: "fixedNumber", value: DEFAULT_GRID_V }),
    mullionU: numberOr(values?.[MULLION_U_PARAMETER], DEFAULT_MULLION),
    mullionV: numberOr(values?.[MULLION_V_PARAMETER], DEFAULT_MULLION),
    mullionCorner: numberOr(values?.[MULLION_CORNER_PARAMETER], DEFAULT_MULLION),
    panelThickness: numberOr(values?.[PANEL_THICKNESS_PARAMETER], DEFAULT_PANEL_THICKNESS),
  };
}

/** Which panel type sits in a cell — §8's individual replacement. */
export function panelTypeName(element: Element, u: number, v: number): string {
  const raw = element.parameters[PANEL_TYPES_PARAMETER];
  if (typeof raw !== "string") return "Glazed";
  try {
    const map = JSON.parse(raw) as Record<string, string>;
    return map[`${u},${v}`] ?? "Glazed";
  } catch {
    return "Glazed";
  }
}

export const CURTAIN_PANEL_KINDS = ["Glazed", "Spandrel", "Louver", "Solid", "Empty"] as const;
export type CurtainPanelKind = (typeof CURTAIN_PANEL_KINDS)[number];

/** Append a single individually-removable grid override to a curtain wall instance. */
export function addCurtainGridOverride(
  element: Element,
  id: string,
  input: GridOverrideInput,
): GridOverride[] {
  const list = readOverrides(element.parameters[GRID_OVERRIDES_PARAMETER]);
  const next: GridOverride[] = [...list, { ...input, id }];
  element.parameters = {
    ...element.parameters,
    [GRID_OVERRIDES_PARAMETER]: JSON.stringify(next),
  };
  return next;
}

/** Remove one grid override by id, leaving the parametric rule and all other overrides intact. */
export function removeCurtainGridOverride(element: Element, overrideId: string): GridOverride[] {
  const next = readOverrides(element.parameters[GRID_OVERRIDES_PARAMETER]).filter(
    (o) => o.id !== overrideId,
  );
  element.parameters = {
    ...element.parameters,
    [GRID_OVERRIDES_PARAMETER]: JSON.stringify(next),
  };
  return next;
}

/** Override a single curtain wall cell's panel kind (`Glazed` resets to default). */
export function setCurtainPanelType(
  element: Element,
  u: number,
  v: number,
  kind: CurtainPanelKind,
): Record<string, string> {
  let map: Record<string, string> = {};
  const raw = element.parameters[PANEL_TYPES_PARAMETER];
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") map = { ...parsed };
    } catch {
      map = {};
    }
  }
  const cellKey = `${u},${v}`;
  if (kind === "Glazed") delete map[cellKey];
  else map[cellKey] = kind;
  element.parameters = {
    ...element.parameters,
    [PANEL_TYPES_PARAMETER]: JSON.stringify(map),
  };
  return map;
}

/**
 * Solve a curtain wall (§8), or say why it cannot be solved.
 *
 * ⚠ **Panels and mullions are DERIVED sub-objects, not elements of their own**, and §1.1 is why:
 * its category set has `curtainWall` and no `panel` or `mullion`. §8's requirement that they
 * *"schedule and quantify individually"* is met by their being **enumerable with a type and a
 * quantity** — which is what §14 reads — rather than by their each being an `Element`. A 20 × 5
 * façade would otherwise put 220 elements in the model for one thing a drafter drew.
 */
export function solveCurtainWall(
  model: ElementModel,
  element: Element,
): { solution: CurtainWallSolution } | { refusal: string } {
  const loc = element.location;
  if (!loc || loc.kind !== "line") {
    return { refusal: `Curtain wall ${element.id} has no location line to build from.` };
  }
  const length = Math.hypot(loc.end.x - loc.start.x, loc.end.y - loc.start.y);
  if (!(length > 1e-6)) return { refusal: `Curtain wall ${element.id} has zero length.` };

  const height = numberOr(element.parameters[HEIGHT_PARAMETER], 3000);
  const type = curtainType(model, element);
  const overrides = readOverrides(element.parameters[GRID_OVERRIDES_PARAMETER]);

  const uLines = resolvedGrid(length, type.u, overrides, U);
  const vLines = resolvedGrid(height, type.v, overrides, V);

  // ⚠ The wall's own edges bound the outer panels but are NOT grid lines — a curtain wall's
  // jambs are the wall, and counting them as mullions double-counts every façade's metal.
  const uEdges = [0, ...uLines, length];
  const vEdges = [0, ...vLines, height];

  const panels: CurtainPanel[] = [];
  for (let i = 0; i + 1 < uEdges.length; i++) {
    for (let j = 0; j + 1 < vEdges.length; j++) {
      const w = uEdges[i + 1] - uEdges[i];
      const h = vEdges[j + 1] - vEdges[j];
      if (!(w > 1e-9) || !(h > 1e-9)) continue;
      panels.push({
        u: i,
        v: j,
        from: { along: uEdges[i], up: vEdges[j] },
        to: { along: uEdges[i + 1], up: vEdges[j + 1] },
        typeName: panelTypeName(element, i, j),
        area: w * h,
      });
    }
  }

  const mullions: CurtainMullion[] = [
    ...uLines.map((at) => ({ direction: U, at, length: height, width: type.mullionU })),
    ...vLines.map((at) => ({ direction: V, at, length, width: type.mullionV })),
  ];

  return { solution: { length, height, uLines, vLines, panels, mullions } };
}

export interface CurtainWallCellOverride {
  readonly kind: "door" | "window" | "empty";
  readonly element?: Element;
}

/**
 * Resolve per-cell door, window, or empty panel overrides on a curtain wall, combining
 * explicit `panelTypes` JSON overrides with hosted `door`/`window` elements.
 */
export function resolveCurtainWallOpenings(
  model: ElementModel,
  curtainWall: Element,
  solution: CurtainWallSolution,
): Map<string, CurtainWallCellOverride> {
  const out = new Map<string, CurtainWallCellOverride>();
  for (const panel of solution.panels) {
    const key = `${panel.u},${panel.v}`;
    const lower = panel.typeName.trim().toLowerCase();
    if (lower === "door") out.set(key, { kind: "door" });
    else if (lower === "window") out.set(key, { kind: "window" });
    else if (lower === "empty") out.set(key, { kind: "empty" });
  }

  for (const el of model.elements()) {
    if (el.host.kind !== "element" || el.host.id !== curtainWall.id) continue;
    if (el.category !== "door" && el.category !== "window") continue;
    if (solution.panels.length === 0) continue;

    const pu = el.parameters.panelU;
    const pv = el.parameters.panelV;
    let chosen: CurtainPanel | undefined;
    if (typeof pu === "number" && typeof pv === "number") {
      const ui = Math.round(pu);
      const vi = Math.round(pv);
      chosen = solution.panels.find((p) => p.u === ui && p.v === vi);
    }
    if (!chosen) {
      const dist =
        typeof el.parameters.distance === "number" && Number.isFinite(el.parameters.distance)
          ? el.parameters.distance
          : solution.length * 0.5;
      const sill =
        typeof el.parameters.sillHeight === "number" && Number.isFinite(el.parameters.sillHeight)
          ? el.parameters.sillHeight
          : el.category === "door"
            ? 0
            : 900;
      const targetUp = sill + 500;
      let bestDist = Infinity;
      for (const p of solution.panels) {
        const cu = (p.from.along + p.to.along) * 0.5;
        const cv = (p.from.up + p.to.up) * 0.5;
        const d = Math.hypot(cu - dist, cv - targetUp);
        if (d < bestDist) {
          bestDist = d;
          chosen = p;
        }
      }
    }
    if (chosen) {
      out.set(`${chosen.u},${chosen.v}`, {
        kind: el.category,
        element: el,
      });
    }
  }

  return out;
}

/**
 * §14's quantities, by panel type and by mullion direction (§8's *"schedule and quantify
 * individually"*).
 *
 * ⚠ **It states its basis**, which is §14.3's rule: panel area is the **clear opening between
 * mullion centre lines**, not the glass size — the two differ by the mullion width and a glazier
 * pricing off the wrong one is out by the perimeter of every pane.
 */
export function curtainQuantities(solution: CurtainWallSolution): {
  panelsByType: { type: string; count: number; area: number }[];
  mullionLength: { direction: GridDirection; length: number }[];
  basis: string;
} {
  const byType = new Map<string, { count: number; area: number }>();
  for (const p of solution.panels) {
    const row = byType.get(p.typeName) ?? { count: 0, area: 0 };
    row.count += 1;
    row.area += p.area;
    byType.set(p.typeName, row);
  }
  const byDirection = new Map<GridDirection, number>();
  for (const m of solution.mullions) {
    byDirection.set(m.direction, (byDirection.get(m.direction) ?? 0) + m.length);
  }
  return {
    panelsByType: [...byType.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([type, row]) => ({ type, ...row })),
    mullionLength: [...byDirection.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([direction, length]) => ({ direction, length })),
    basis:
      "Panel area is measured between mullion CENTER LINES, not glass size — " +
      "the two differ by the mullion width around every pane.",
  };
}
