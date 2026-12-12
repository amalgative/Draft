import { componentContents, effectiveParams, exposedParameters, isDerived, type RefParams } from "./component";
import type { BlockDefinition, ParamValue } from "./block";
import type { Entity } from "./entity";
import { gripPoints } from "./entity";
import type { Point } from "../geometry/vec";

/**
 * §17.6's components meeting §6.10's PARAMETER GRIPS — what a drafter calls a
 * DYNAMIC BLOCK: drag an arrow, a number changes, the geometry regenerates.
 *
 * ⚠⚠ **The hard part is that a graph does not say what a parameter MEANS.**
 * `n1.value` might be a radius, a count, an angle or a colour, and §6.10's array
 * grips only work because an array's parameters are named `columnSpacing` and
 * `rowCount` — the module knows what each one does to the geometry. A component's
 * do not. Other CAD programs answer this by making the block AUTHOR place a parameter and
 * attach an action to it, at a chosen point and in a chosen direction.
 *
 * ⚠⚠ **This derives it instead, by MEASURING THE RESPONSE.** Evaluate the
 * component at the parameter's value and again one step up; whichever point of
 * the geometry moved furthest is what that number visibly controls, so the handle
 * goes there and its direction is the direction that point travelled. Dragging
 * projects onto that direction and divides by how far the point moved per unit.
 *
 * What that buys over authoring: **nothing to author.** A graph promoted with
 * `NODEPROMOTE` has working handles immediately, and a parameter added to the
 * graph later grows one without anybody remembering to.
 *
 * ⚠ **The response is measured, not assumed linear** — but the DRAG treats it as
 * linear, which is exactly as true as it is for a radius or a spacing and
 * approximate for anything else. That is what a drag is; `COMPEDIT` types the
 * exact number, and §6.10 makes the same division between a grip and `ARRAYEDIT`.
 *
 * ⚠⚠ **A parameter with no visible response gets NO HANDLE**, and that is
 * structural rather than a shortcut — the same shape as §6.10's refusal to give
 * a PATH array a spacing grip. If moving the number does not move the geometry,
 * there is nowhere honest to put a handle and nothing for a drag to mean.
 */

/** One parameter's handle: where it sits, and what a drag along it means. */
export interface ComponentGrip {
  /** The declared parameter key, `nodeId.paramName`. */
  readonly key: string;
  /** Where the diamond goes, in the reference's own (definition) coordinates. */
  readonly at: Point;
  /** Unit direction the geometry travels as the number rises. */
  readonly dir: Point;
  /** How far that point moves per unit of the parameter. Always > 0. */
  readonly perUnit: number;
  /** The value in force for this instance. */
  readonly value: number;
}

/** ⚠ One shape, imported — see the note in `componentRecords.ts`. */
type Ref = RefParams;

/**
 * The step used to measure a response.
 *
 * ⚠ **ONE, not an epsilon**, and the reason is `series`: a count is floored, so
 * a derivative taken with 1e-6 measures a parameter that cannot move and reports
 * that the geometry does not depend on it. One is the natural quantum for a
 * count and is still exactly linear for a radius or a length, which are the
 * parameters this is otherwise measuring.
 */
const STEP = 1;

/** Below this a point has not moved, so the parameter is not visibly doing anything. */
const MOVED = 1e-6;

/** The average of a set of points — which way the geometry sits, in one point. */
function centroid(ps: readonly Point[]): Point {
  let x = 0;
  let y = 0;
  for (const p of ps) {
    x += p.x;
    y += p.y;
  }
  return { x: x / ps.length, y: y / ps.length };
}

/** How far a set of points reaches along `dir`, and which point does it. */
function reach(ps: readonly Point[], dir: Point): { far: number; at: Point } {
  let far = -Infinity;
  let at = ps[0];
  for (const p of ps) {
    const d = p.x * dir.x + p.y * dir.y;
    if (d > far) {
      far = d;
      at = p;
    }
  }
  return { far, at };
}

/** Every point of a set of entities that a grip could sit on. */
function samplePoints(entities: readonly Entity[]): Point[] {
  const out: Point[] = [];
  for (const e of entities) out.push(...gripPoints(e));
  return out;
}

/**
 * How the geometry answers a change in one parameter.
 *
 * ⚠ Compared point-for-point BY INDEX, which requires the two evaluations to
 * produce the same shapes in the same order. They do, because `componentContents`
 * runs the same graph with one number changed and the evaluator walks nodes in
 * topological order.
 *
 * ⚠ A parameter that changes HOW MANY entities there are makes the two lists
 * different lengths; only the common prefix is comparable, and the branch below
 * answers that case by a different measure entirely. See it for why.
 */
function respond(
  def: BlockDefinition,
  ref: Ref,
  key: string,
  value: number,
  step: number,
): { at: Point; dir: Point; perUnit: number } | null {
  const base = effectiveParams(def, ref);
  const before = samplePoints(componentContents(def, { params: { ...base, [key]: value } }));
  const after = samplePoints(componentContents(def, { params: { ...base, [key]: value + step } }));
  const n = Math.min(before.length, after.length);

  let bestAt: Point | null = null;
  let bestDir: Point = { x: 0, y: 0 };
  let bestMoved = MOVED;
  for (let i = 0; i < n; i++) {
    const dx = after[i].x - before[i].x;
    const dy = after[i].y - before[i].y;
    const moved = Math.hypot(dx, dy);
    if (moved <= bestMoved) continue;
    bestMoved = moved;
    bestAt = before[i];
    bestDir = { x: dx / moved, y: dy / moved };
  }

  /**
   * ⚠⚠ **A parameter that only ADDS geometry — a COUNT — moves no existing
   * point**, so the measurement above reports zero for the one handle §6.10's
   * arrays most want. It is answered by the EXTENT instead: which way the
   * drawing grew, how far it grew per unit, and the point of the existing
   * geometry that sits furthest that way.
   *
   * The handle is therefore on the leading edge and pulling it outward adds
   * items, which is what the gesture means everywhere else in this application.
   * ⚠ It also satisfies §6.10's rule that grabbing a handle moves nothing: the
   * point is one the geometry already has, and its own extent is the zero.
   */
  if (!bestAt && after.length > before.length && before.length > 0) {
    const from = centroid(before);
    const to = centroid(after);
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const spread = Math.hypot(dx, dy);
    if (spread > MOVED) {
      const dir = { x: dx / spread, y: dy / spread };
      const reachBefore = reach(before, dir);
      const reachAfter = reach(after, dir);
      const grew = reachAfter.far - reachBefore.far;
      if (grew > MOVED) return { at: reachBefore.at, dir, perUnit: grew / step };
    }
  }
  if (!bestAt) return null;
  return { at: bestAt, dir: bestDir, perUnit: bestMoved / step };
}

/**
 * The parameter handles for one component reference, in DECLARED order.
 *
 * ⚠ Only NUMERIC parameters. A boolean or a string has no direction to drag in
 * and no distance to mean; `COMPEDIT` is where those are answered, and a handle
 * that opened a prompt would be a button pretending to be a grip.
 */
export function componentGrips(
  def: BlockDefinition | undefined,
  ref: Ref,
): readonly ComponentGrip[] {
  if (!def?.graph || !def.params) return [];
  const values = effectiveParams(def, ref);
  const out: ComponentGrip[] = [];
  /**
   * ⚠⚠ **Only EXPOSED parameters get a handle.** A hidden one is the author
   * saying "this is wiring, not a thing to turn", and a diamond on it would
   * hand a drafter the very number `INSERT`, `COMPEDIT` and the palette take
   * care not to show — by the one gesture that does not name what it changes.
   */
  const shown = new Set(exposedParameters(def).map((p) => p.id));
  for (const key of Object.keys(def.params)) {
    if (!shown.has(key)) continue;
    /**
     * ⚠⚠ **Nor a DERIVED one** — its formula sets it (`.amsys` §3.2, "not
     * typeable"), and a drag is typing by hand. Measuring it would find no
     * response anyway, since `effectiveParams` recomputes it over whatever the
     * probe sets; skipping it says so rather than relying on that. Its INPUTS
     * keep their handles, and dragging one moves what the formula drives.
     */
    if (isDerived(def, key)) continue;
    const value = values[key];
    if (typeof value !== "number") continue;
    /**
     * ⚠⚠ **ONE probe, and there was a second, larger one until a mutant showed
     * it could never fire.** The argument for it was that a parameter quantised
     * more coarsely than 1 would read as inert — but nothing here is: a `count`
     * is floored, so a step of 1 always crosses a quantum, and every other
     * numeric parameter is continuous, so a step of 1 always moves something.
     * The case a bigger step was imagined for is a parameter whose geometry does
     * not exist yet at its current value, and then there is no geometry to hang
     * a handle on either. Removing it was the honest reading of the mutant.
     */
    const r = respond(def, ref, key, value, STEP);
    if (!r) continue;
    out.push({ key, at: r.at, dir: r.dir, perUnit: r.perUnit, value });
  }
  return out;
}

/**
 * What dropping a handle at `to` means for its parameter.
 *
 * ⚠ **PROJECTED onto the handle's own direction**, which is §6.10's rule and its
 * reason unchanged: sideways wander in the gesture must not change the number
 * the drafter is naming.
 */
export function gripValue(grip: ComponentGrip, to: Point): ParamValue {
  const along = (to.x - grip.at.x) * grip.dir.x + (to.y - grip.at.y) * grip.dir.y;
  return grip.value + along / grip.perUnit;
}
