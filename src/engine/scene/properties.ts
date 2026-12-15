import { ellipseOf, type ArrayEntity, type EllipseEntity, type Entity, type SolidEntity } from "./entity";
import { withOverride, type DimOverrides, type DimStyle } from "./dimStyle";
import type { DimensionEntity } from "./entity";
import {
  angleAtParam,
  ellipseFromAxes,
  ellipseTilt,
  majorRadius,
  minorRadius,
  paramFromAngle,
} from "../geometry/ellipse";
import type { SolidPrimitive } from "./solid";
import { formatScale, parseScale } from "./layout";
import type { ArrayParams } from "./arrayEntity";
import { REMEASURE } from "./tableEntity";
import { STANDARD_PATTERNS, patternByName } from "../hatch/pattern";
import { hatchLoops } from "./hatch";
import type { StringKey } from "../../i18n/catalog";
import { t } from "../../i18n/t";
import { isParametricDefinition, type BlockDefinition, type ParamValue } from "./block";
import { effectiveParams, exposedParameters, formulaOf, isDerived, paramLabel, rangeProblem } from "./component";
import { formulaText } from "./componentFormula";
import {
  DEFAULT_UNITS,
  formatAngle,
  formatLength,
  hasFootInchForm,
  hasMetricUnit,
  metricUnitShown,
  metricUnitStored,
  METRIC_UNITS,
  parseAngle,
  type BaseUnit,
  type MetricUnit,
  parseLength,
  type LengthType,
  type UnitSettings,
} from "../units/units";

/**
 * Which numbers of an entity the Properties palette may edit (spec.md §14 gap 8).
 *
 * Separate from the panel because it is the part with ANSWERS: what a radius
 * means, what changing it should leave alone, and which edits are refused. A
 * React component is a bad place to keep decisions that can be checked without
 * one — the same reasoning that keeps `profile.ts` out of the EXTRUDE command.
 *
 * **Every setter returns a whole entity or null.** Null means the value is not
 * expressible — a negative radius, a length of zero — and the palette then puts
 * the box back to what it was rather than committing something the drawing
 * cannot hold. Refusing is the palette's version of §16.10's "a degenerate solid
 * is not a solid".
 */
/**
 * ⚠⚠ **`label` IS IDENTITY. `labelKey` IS DISPLAY. THE TWO MUST NOT MERGE.**
 *
 * It was ruled on 2026-08-22 that the typed keyword stays CANONICAL ENGLISH: a
 * French drafter reads *Angle de départ* and types `Startangle`, exactly as
 * command names and prompt keywords already work. Macros keep working and
 * nothing typed changes when the language does.
 *
 * So `label` is load-bearing in three places that are not display at all, and
 * every one of them must go on reading `label`:
 *
 * | reader | why it is identity |
 * |---|---|
 * | `propertiesCommand`'s `keywordFor` | `label.replace(/[^A-Za-z]/g, "")` IS what the drafter types |
 * | `propertiesCommand`'s `ctx.modify(…, "Change …")` | an undo label, written into the version log and across the collaboration seam — canonical by the ruling of 2026-08-21 |
 * | `fieldNamed(e, label, kind)` | a programmatic lookup, called with a literal |
 *
 * `labelKey` is what a drafter READS, and only that. `propertiesKeyword.test.ts`
 * holds the line from both sides — it drives the command in French and watches
 * the keyword and the undo label stay English.
 *
 * ⚠ **Required, not optional.** A field added without a key would render
 * English in every language and nothing would say so; making the compiler
 * demand one is stronger than any ratchet, because a ratchet only guards the
 * rows somebody remembered to list.
 */
export interface NumberField {
  kind: "number";
  label: string;
  labelKey: StringKey;
  get: (e: Entity) => number;
  /** The edited entity, or null when the value is not expressible. */
  set: (e: Entity, v: number) => Entity | null;
}

/**
 * One entry in a named set — what the entity stores, and the drafter's word for it.
 *
 * ⚠⚠ **THE OPTION LABEL IS TYPED TOO, and it is a second identity surface in
 * this file.** `propertiesCommand`'s choice prompt passes
 * `field.options.map((o) => o.label)` as its `keywords`, validates against
 * `o.label.toLowerCase()`, and opens on the current option as its `<default>` —
 * and §8.1 says a default must be RETYPEABLE VERBATIM. A French default nobody
 * can retype is the same defect as a translated command name.
 *
 * So the split runs the same way as the field's: `label` stays canonical and is
 * what the command offers and accepts; `labelKey` is resolved by the PANEL's
 * dropdown, which is picked rather than typed.
 *
 * ⚠ **`labelKey` is OPTIONAL here and required on the field, because some option
 * lists are DRAWING DATA rather than authored text** — the hatch pattern names
 * from `STANDARD_PATTERNS`, and the drawing's own text style names. Those have
 * no key and must never get one; `propertiesKeys.test.ts` pins exactly which
 * lists those are, so "no key" stays a decision rather than an omission.
 */
export interface ChoiceOption {
  readonly value: string;
  readonly label: string;
  readonly labelKey?: StringKey;
}

/**
 * A property whose values are a NAMED SET rather than a range.
 *
 * A hatch's pattern and its island mode are the first two: both are stored as
 * one of a handful of strings, both are creation-only without this, and neither
 * is a number however it is squinted at. `value` is what the entity stores and
 * `label` is what a drafter reads — the two differ wherever the stored form is
 * a lowercase key (§7.6's `islandMode` is `"normal"`, and the drafter's word for
 * it is `Normal`).
 */
export interface ChoiceField {
  kind: "choice";
  label: string;
  labelKey: StringKey;
  options: readonly ChoiceOption[];
  get: (e: Entity) => string;
  set: (e: Entity, v: string) => Entity | null;
}

/**
 * A property that is ON or OFF.
 *
 * §8.2's background mask is the first, and it is the reason this whole union
 * exists: that note recorded "no Properties row, because `Field` is numeric
 * only" as a deliberate gap two commits ago, and a gap recorded honestly is
 * still a gap.
 */
export interface ToggleField {
  kind: "toggle";
  label: string;
  labelKey: StringKey;
  get: (e: Entity) => boolean;
  set: (e: Entity, v: boolean) => Entity | null;
}

/**
 * One editable row.
 *
 * ⚠ **`kind` is what makes the panel exhaustive.** The alternative — a single
 * shape with optional `options`, and the panel guessing from whether they are
 * present — puts the decision in a React component, which is exactly what the
 * note above says this module exists to avoid. A `switch` over `kind` also
 * means a fourth control type cannot be added without TypeScript demanding the
 * panel render it, the same guarantee the entity union already gives bounds and
 * hit-testing.
 */
/**
 * A property whose value is FREE TEXT — a string the drawing stores verbatim.
 *
 * §8.7's dimension prefix and suffix are the first, and §8.3's two colours and
 * its lineweight follow: all five are `string` or `string | null` or
 * `number | null`, and none of them is a number, a named set or a flag however
 * it is squinted at. That limit was recorded as a bounded gap when §8.3's entity
 * overrides landed with a command and no palette rows.
 *
 * ⚠ **The PARSING belongs to `set`, not to the panel.** A colour row accepts
 * `#rrggbb` or `ByLayer` and a lineweight row a number or `ByLayer`; the panel
 * renders one text box either way and the field decides what the string MEANS,
 * refusing with null exactly as a number row refuses a negative radius. Putting
 * that in the component would be the decision leaving this module, which is what
 * the note at the top of the file says it exists to prevent.
 *
 * `placeholder` is what an EMPTY value means, shown in the box when the string is
 * empty — "none" for an absent prefix reads as a value, where a blank box reads
 * as a row that failed to load.
 */
export interface TextField {
  kind: "text";
  label: string;
  labelKey: StringKey;
  placeholder?: string;
  /**
   * ⚠ **Only where the placeholder is PROSE.** `"ByLayer"` and `"Drawing"` are
   * the words a drafter TYPES into these boxes — `set` reads them back, case
   * insensitively — so they are typed vocabulary and stay canonical, exactly as
   * the option labels do. `"none"` on an affix row is prose and nothing accepts
   * it, so it is the one that gets a key.
   */
  placeholderKey?: StringKey;
  get: (e: Entity) => string;
  set: (e: Entity, v: string) => Entity | null;
}

/**
 * A property that is SHOWN and cannot be typed into.
 *
 * ⚠⚠ **The first row in this file that is not editable, and it exists because
 * `propertiesOf` returning nothing for a spline left the value of reading a 3DM
 * file exactly INVISIBLE.** A drafter could not tell the curve Draft imported with
 * its degree, control net, knots and weights intact from a fit-point spline
 * somebody sketched. Degree and control count are not geometry — they are
 * IDENTITY — so the panel's standing decision that "a row of numbers is the
 * wrong shape" for a curve's geometry is scoped by this rather than overturned.
 *
 * ⚠ **Read-only is the whole point, not a limitation.** Typing a new degree into
 * a box is `ChangeDegree`, and typing a control count is `InsertKnot` or
 * `RebuildCurve` — kernel operations nobody has asked for and nobody has built.
 * **An editable field would be a promise.**
 */
export interface ReadingField {
  kind: "reading";
  label: string;
  labelKey: StringKey;
  /** What to show. Already resolved — a reading has no stored form to convert. */
  get: (e: Entity) => string;
}

export type Field = NumberField | ChoiceField | ToggleField | TextField | ReadingField;

/**
 * A field a drafter can CHANGE — every kind but a reading.
 *
 * ⚠ Derived by `Exclude` rather than listed, so a sixth editable kind is
 * editable here without anybody remembering, and a second read-only kind would
 * have to be excluded deliberately.
 */
export type EditableField = Exclude<Field, ReadingField>;

const positive = (v: number) => Number.isFinite(v) && v > 1e-9;

/** A named-set row, from the stored value to the drafter's word for it. */
const choice = (
  label: string,
  labelKey: StringKey,
  options: readonly ChoiceOption[],
  get: (e: Entity) => string,
  set: (e: Entity, v: string) => Entity,
): ChoiceField => ({
  kind: "choice",
  label,
  labelKey,
  options,
  get,
  // A value outside the set is refused rather than stored: the list is the
  // whole of what the property may be, and the panel's box reverts.
  set: (e, v) => (options.some((o) => o.value === v) ? set(e, v) : null),
});

/**
 * An on/off row, stored SPARSELY — absent means off.
 *
 * The rule §8.2's `background`, §16.1's `elevation` and §16.11's `normal` all
 * follow: a drawing that has switched a flag on and off again reads identically
 * to one that never switched it. Writing `false` would be file bloat and a
 * silent drift from what the type says.
 */
const sparseToggle = (label: string, labelKey: StringKey, key: string): ToggleField => ({
  kind: "toggle",
  label,
  labelKey,
  get: (e) => (e as unknown as Record<string, unknown>)[key] === true,
  set: (e, v) =>
    (v
      ? { ...e, [key]: true }
      : { ...(e as object), [key]: undefined }) as unknown as Entity,
});

/**
 * Rewrite an ellipse's two radii, keeping its rotation.
 *
 * Through `ellipseFromAxes` so the SORTING happens here too: a minor radius
 * typed larger than the major swaps which axis is which, and the shape a
 * drafter sees is the one they described. Storing it unsorted would leave a
 * ratio above 1, which every consumer reads as its reciprocal.
 */
function setRadii(e: EllipseEntity, major: number, minor: number): Entity | null {
  if (!positive(major) || !positive(minor)) return null;
  const tilt = ellipseTilt(ellipseOf(e));
  const next = ellipseFromAxes(
    e.center,
    { x: e.center.x + major * Math.cos(tilt), y: e.center.y + major * Math.sin(tilt) },
    minor,
  );
  return next ? { ...e, major: next.major, ratio: next.ratio } : null;
}

/**
 * Tag a bare numeric row.
 *
 * ⚠ **The wrapper is not decoration.** `Field` is a union now, and a bare object
 * literal in a `Field[]` gets no contextual type — every `(x, v)` below would
 * silently become `any`, which is how a palette setter that returned the wrong
 * entity type would compile. A non-union parameter restores the inference the
 * numeric-only interface used to give for free.
 */
const num = (f: {
  label: string;
  labelKey: StringKey;
  get: (e: Entity) => number;
  set: (e: Entity, v: number) => Entity | null;
}): NumberField => ({ kind: "number", ...f });

/** A read-only row. ⚠ `get` returns the STRING: a reading has nothing to parse back. */
const reading = (
  label: string,
  labelKey: StringKey,
  get: (e: Entity) => string,
): ReadingField => ({ kind: "reading", label, labelKey, get });

/** A field on a point coordinate — always expressible, so it never refuses. */
const coord = (
  label: string,
  labelKey: StringKey,
  get: (e: Entity) => number,
  set: (e: Entity, v: number) => Entity,
): NumberField => ({
  kind: "number",
  label,
  labelKey,
  get,
  set: (e, v) => (Number.isFinite(v) ? set(e, v) : null),
});

/**
 * Look one row up by label, narrowed to the kind the caller expects.
 *
 * `editableFields` returns a union, so every caller that knows which property it
 * wants would otherwise cast — and a cast is exactly the check this union was
 * widened to get. THROWING rather than returning undefined is deliberate: asking
 * for a property an entity does not have is a programming error at every call
 * site there is, and a silent `undefined` would surface as a blank row.
 */
export function fieldNamed<K extends Field["kind"]>(
  e: Entity,
  label: string,
  kind: K,
): Extract<Field, { kind: K }> {
  const found = editableFields(e).find((f) => f.label === label);
  if (!found) throw new Error(`A ${e.type} has no editable property "${label}".`);
  if (found.kind !== kind) {
    throw new Error(`"${label}" on a ${e.type} is a ${found.kind}, not a ${kind}.`);
  }
  return found as Extract<Field, { kind: K }>;
}

function readSerializedNurbsMeta(raw: unknown): {
  degreeU: number;
  degreeV: number;
  nu: number;
  nv: number;
  corners: readonly { x: number; y: number; z: number }[];
} | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as {
    degreeU?: unknown;
    degreeV?: unknown;
    controls?: unknown;
  };
  if (
    typeof r.degreeU !== "number" ||
    typeof r.degreeV !== "number" ||
    !Array.isArray(r.controls) ||
    r.controls.length === 0
  ) {
    return null;
  }
  const firstRow = r.controls[0];
  if (!Array.isArray(firstRow) || firstRow.length === 0) return null;
  const nu = r.controls.length;
  const nv = firstRow.length;
  const lastRow = r.controls[nu - 1] as unknown[];
  const rawCorners = [firstRow[0], firstRow[nv - 1], lastRow[0], lastRow[nv - 1]];
  const corners: { x: number; y: number; z: number }[] = [];
  for (const c of rawCorners) {
    if (!c || typeof c !== "object") return null;
    const p = c as { x?: unknown; y?: unknown; z?: unknown };
    if (typeof p.x !== "number" || typeof p.y !== "number" || typeof p.z !== "number") return null;
    corners.push({ x: p.x, y: p.y, z: p.z });
  }
  return { degreeU: r.degreeU, degreeV: r.degreeV, nu, nv, corners };
}

function distToRing3D(
  pt: { readonly x: number; readonly y: number; readonly z: number },
  ring: readonly { readonly x: number; readonly y: number; readonly z: number }[],
): number {
  if (ring.length === 0) return Infinity;
  if (ring.length === 1) {
    const q = ring[0]!;
    return Math.hypot(pt.x - q.x, pt.y - q.y, pt.z - q.z);
  }
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const vz = b.z - a.z;
    const len2 = vx * vx + vy * vy + vz * vz;
    const tSeg =
      len2 <= 1e-24
        ? 0
        : Math.max(0, Math.min(1, ((pt.x - a.x) * vx + (pt.y - a.y) * vy + (pt.z - a.z) * vz) / len2));
    const d = Math.hypot(pt.x - (a.x + tSeg * vx), pt.y - (a.y + tSeg * vy), pt.z - (a.z + tSeg * vz));
    if (d < best) best = d;
  }
  return best;
}

function isSerializedSurfaceFaceTrimmed(
  rings: readonly (readonly { readonly x: number; readonly y: number; readonly z: number }[])[],
  corners: readonly { readonly x: number; readonly y: number; readonly z: number }[],
): boolean {
  if (rings.length > 1) return true;
  if (rings.length === 0 || corners.length === 0) return false;
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity,
    maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (const c of corners) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.z < minZ) minZ = c.z;
    if (c.x > maxX) maxX = c.x;
    if (c.y > maxY) maxY = c.y;
    if (c.z > maxZ) maxZ = c.z;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
  const tol = Math.max(diag * 0.02, 1e-2);
  const outer = rings[0]!;
  return corners.some((c) => distToRing3D(c, outer) > tol);
}

/**
 * §16.1's PLANE, made visible — the elevation an entity sits at along its own
 * normal.
 *
 * ⚠⚠ **Added 2026-09-01 because Dynamic UCS made this easy to create and it was
 * invisible everywhere.** Before §16.3's hover, geometry left the world plane
 * only if a drafter deliberately set a tilted UCS. Now hovering a solid's face
 * during any point prompt does it, and that is ON by default — so a circle can
 * land on a wall and, until this row existed, **nothing in the application would
 * say so or let them put it back.** `solid` had carried an Elevation row since
 * 4.0; every other planar type carried the same sparse field and showed nothing.
 *
 * **Appended once here rather than added to twenty cases**, which is also why
 * `LIST` gets it for free: `describeEntity` reads this same table.
 *
 * ⚠ **The NORMAL is deliberately NOT a row.** It is a unit direction, and this
 * file already refuses that shape for `xline`'s `dir`: *"a palette row of two
 * components a drafter has to keep normalised by hand is not an editable
 * field"*. Three components would be worse. `LIST` reports the plane in words
 * instead, and `UCS Object` is how a drafter adopts it.
 */
function planeFields(e: Entity): Field[] {
  // `solid` states its own, above — two rows for one field is how they come to
  // disagree about what zero means.
  if (e.type === "solid") return [];
  // ⚠ Only when the entity is actually OFF its plane. A row on every entity of
  // every 2D drawing — which is every drawing today — is noise in the palette
  // and in LIST, and it would change the deliberate "offers no rows" position
  // several types take. Absent means zero, and zero needs no saying.
  if ((e.elevation ?? 0) === 0) return [];
  return [
    num({
      label: "Elevation",
      labelKey: "prop.elevation",
      get: (x) => x.elevation ?? 0,
      // Sparse: zero is ABSENT, so an entity put back on its plane compares
      // equal to one that was never lifted (§16.1).
      set: (x, v) => ({ ...x, elevation: v === 0 ? undefined : v }),
    }),
  ];
}

function typeFields(e: Entity): Field[] {
  switch (e.type) {
    case "point":
      // Position and nothing else, which is the whole entity (§5.7). The symbol
      // is `PDMODE`/`PDSIZE` — drawing-wide, so it belongs to a settings command
      // and not to a row here that would imply it were per-point.
      return [
        coord("X", "prop.x", (x) => (x as typeof e).at.x, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, x: v } })),
        coord("Y", "prop.y", (x) => (x as typeof e).at.y, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, y: v } })),
      ];
    case "xline":
      // The through point and the ANGLE. The stored direction is a unit vector
      // (§5.9), and a palette row of two components a drafter has to keep
      // normalised by hand is not an editable field — an angle is the thing
      // they mean, and it is set through the same conversion the command uses.
      return [
        coord("Through X", "prop.throughX", (x) => (x as typeof e).at.x, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, x: v } })),
        coord("Through Y", "prop.throughY", (x) => (x as typeof e).at.y, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, y: v } })),
        coord(
          "Angle",
          "prop.angle",
          (x) => (Math.atan2((x as typeof e).dir.y, (x as typeof e).dir.x) * 180) / Math.PI,
          (x, v) => ({
            ...(x as typeof e),
            dir: { x: Math.cos((v * Math.PI) / 180), y: Math.sin((v * Math.PI) / 180) },
          }),
        ),
      ];
    case "line":
      return [
        coord("Start X", "prop.startX", (x) => (x as typeof e).a.x, (x, v) => ({ ...(x as typeof e), a: { ...(x as typeof e).a, x: v } })),
        coord("Start Y", "prop.startY", (x) => (x as typeof e).a.y, (x, v) => ({ ...(x as typeof e), a: { ...(x as typeof e).a, y: v } })),
        coord("End X", "prop.endX", (x) => (x as typeof e).b.x, (x, v) => ({ ...(x as typeof e), b: { ...(x as typeof e).b, x: v } })),
        coord("End Y", "prop.endY", (x) => (x as typeof e).b.y, (x, v) => ({ ...(x as typeof e), b: { ...(x as typeof e).b, y: v } })),
      ];

    case "circle":
      return [
        coord("Center X", "prop.centerX", (x) => (x as typeof e).center.x, (x, v) => ({ ...(x as typeof e), center: { ...(x as typeof e).center, x: v } })),
        coord("Center Y", "prop.centerY", (x) => (x as typeof e).center.y, (x, v) => ({ ...(x as typeof e), center: { ...(x as typeof e).center, y: v } })),
        num({
          label: "Radius",
          labelKey: "prop.radius",
          get: (x) => (x as typeof e).radius,
          // A circle of no radius would draw nothing and pick as nothing. §5.7's
          // POINT is the entity for marking a position, and it is a different
          // thing — it has a symbol and a Node snap, which a zero circle has not.
          set: (x, v) => (positive(v) ? { ...(x as typeof e), radius: v } : null),
        }),
      ];

    case "arc":
      return [
        coord("Center X", "prop.centerX", (x) => (x as typeof e).center.x, (x, v) => ({ ...(x as typeof e), center: { ...(x as typeof e).center, x: v } })),
        coord("Center Y", "prop.centerY", (x) => (x as typeof e).center.y, (x, v) => ({ ...(x as typeof e), center: { ...(x as typeof e).center, y: v } })),
        num({
          label: "Radius",
          labelKey: "prop.radius",
          get: (x) => (x as typeof e).radius,
          set: (x, v) => (positive(v) ? { ...(x as typeof e), radius: v } : null),
        }),
        num({
          label: "Start angle",
          labelKey: "prop.startAngle",
          get: (x) => deg((x as typeof e).startAngle),
          set: (x, v) => ({ ...(x as typeof e), startAngle: rad(v) }),
        }),
        num({
          label: "End angle",
          labelKey: "prop.endAngle",
          // No degenerate case to guard. `arcSweep` reads coincident angles as a
          // FULL circle rather than a zero sweep — "an arc with no extent is not
          // a thing any command should produce" — so an end angle equal to the
          // start is a legitimate value meaning all the way round, and a guard
          // here would be a branch no input can reach.
          get: (x) => deg((x as typeof e).endAngle),
          set: (x, v) => ({ ...(x as typeof e), endAngle: rad(v) }),
        }),
      ];

    case "ellipse":
      return [
        coord("Center X", "prop.centerX", (x) => (x as typeof e).center.x, (x, v) => ({ ...(x as typeof e), center: { ...(x as typeof e).center, x: v } })),
        coord("Center Y", "prop.centerY", (x) => (x as typeof e).center.y, (x, v) => ({ ...(x as typeof e), center: { ...(x as typeof e).center, y: v } })),
        num({
          // Shown as two RADII and a rotation rather than as the stored major
          // axis vector and ratio. A drafter measures an ellipse by its two
          // half-widths; "the y component of the major axis" is not a number
          // anyone has in mind. Both go through `ellipseFromAxes`, so typing a
          // minor radius larger than the major SWAPS the axes rather than
          // storing a ratio above 1 — §5.6's sorting rule, applied to an edit
          // instead of to a pick.
          label: "Major radius",
          labelKey: "prop.majorRadius",
          get: (x) => majorRadius(ellipseOf(x as typeof e)),
          set: (x, v) => setRadii(x as typeof e, v, minorRadius(ellipseOf(x as typeof e))),
        }),
        num({
          label: "Minor radius",
          labelKey: "prop.minorRadius",
          get: (x) => minorRadius(ellipseOf(x as typeof e)),
          set: (x, v) => setRadii(x as typeof e, majorRadius(ellipseOf(x as typeof e)), v),
        }),
        num({
          label: "Rotation",
          labelKey: "prop.rotation",
          get: (x) => deg(ellipseTilt(ellipseOf(x as typeof e))),
          set: (x, v) => {
            const el = ellipseOf(x as typeof e);
            const r = majorRadius(el);
            return { ...(x as typeof e), major: { x: r * Math.cos(rad(v)), y: r * Math.sin(rad(v)) } };
          },
        }),
        // ANGLES, not the stored parameters — §5.6 prompts for angles and the
        // two differ everywhere but the axes, so showing a parameter under the
        // label "Start angle" would be a number that does not match a protractor.
        // Offered only on an ARC: a closed ellipse has no ends, and a pair of
        // boxes that turned one into an arc the moment either was touched would
        // be a trap.
        ...(e.startParam === undefined || e.endParam === undefined
          ? []
          : [
              num({
                                label: "Start angle",
                                labelKey: "prop.startAngle",
                get: (x: Entity) => deg(angleAtParam(ellipseOf(x as typeof e), (x as typeof e).startParam ?? 0)),
                set: (x: Entity, v: number) => ({
                  ...(x as typeof e),
                  startParam: paramFromAngle(ellipseOf(x as typeof e), rad(v)),
                }),
              }),
              num({
                                label: "End angle",
                                labelKey: "prop.endAngle",
                get: (x: Entity) => deg(angleAtParam(ellipseOf(x as typeof e), (x as typeof e).endParam ?? 0)),
                set: (x: Entity, v: number) => ({
                  ...(x as typeof e),
                  endParam: paramFromAngle(ellipseOf(x as typeof e), rad(v)),
                }),
              }),
            ]),
      ];

    case "spline":
      // ⚠ IDENTITY rows, read-only. See `ReadingField` — the decision below that
      // a spline offers no editable geometry stands; this is what it does not
      // cover. An imported curve and a sketched one look identical without it.
      if (e.nurbs) {
        const n = e.nurbs;
        return [
          reading("Definition", "properties.spline.definition", () =>
            n.weights
              ? t("properties.spline.controlsWeighted")
              : t("properties.spline.controls"),
          ),
          reading("Degree", "properties.spline.degree", () => String(n.degree)),
          reading("Control points", "properties.spline.controlCount", () =>
            String(n.controls.length),
          ),
        ];
      }
      return [
        reading("Definition", "properties.spline.definition", () =>
          t("properties.spline.fitPoints"),
        ),
      ];
      // Deliberately NONE, for the reason a POLYLINE offers none: its geometry
      // is a list of points, and a row of numbers is the wrong shape for it.
      // Those points are all grips, which is the right surface for moving them,
      // and SPLINEDIT is the right one for adding and removing.
      //
      // ⚠ "The FIT points are all grips" is what this said, and it is wrong for
      // an imported curve: when `nurbs` is set the grips are the CONTROL points
      // — `gripEdit.ts` has always offered one per control — and the fit points
      // are the courtesy copy nothing reads.
      //
      // ⚠⚠ **What this decision does NOT cover is IDENTITY.** Degree, control
      // count and rational-or-not are not geometry, and nothing anywhere shows
      // them — so a drafter cannot tell the curve Draft imported EXACTLY from a
      // fit-point spline somebody sketched. That is the one absent thing the
      // NURBS audit found, and it is with the PM rather than settled here.
      return [];

    case "text":
      return [
        coord("X", "prop.x", (x) => (x as typeof e).at.x, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, x: v } })),
        coord("Y", "prop.y", (x) => (x as typeof e).at.y, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, y: v } })),
        num({
          label: "Height",
          labelKey: "prop.height",
          get: (x) => (x as typeof e).height,
          set: (x, v) => (positive(v) ? { ...(x as typeof e), height: v } : null),
        }),
        num({
          label: "Rotation",
          labelKey: "prop.rotation",
          get: (x) => deg((x as typeof e).rotation),
          set: (x, v) => ({ ...(x as typeof e), rotation: rad(v) }),
        }),
        // §8.2's background mask. Its own note recorded "no Properties row,
        // because `Field` is numeric only" as a deliberate gap two commits ago —
        // this is that gap closed, and it is why the union exists.
        sparseToggle("Background mask", "prop.backgroundMask", "background"),
        // §7.4's ATTRIBUTE MODES, and ONLY on a text that is a placeholder: on an
        // ordinary label they would be two rows that mean nothing, and a drafter
        // who set one would have set a field no consumer ever asks about.
        //
        // ⚠ This is also the only way to CHANGE a mode. ATTDEF authors them and
        // nothing else did, so a drafter who wanted a tag to become Constant had
        // to erase the placeholder and author it again — losing its placement,
        // its style and its default. Two rows here is the whole fix, because a
        // placeholder is a text and the Properties palette already edits texts.
        ...(e.tag
          ? [
              choice(
                "Attribute mode",
                "prop.attributeMode",
                [
                  { value: "", label: "Ask once", labelKey: "prop.opt.askOnce" },
                  { value: "constant", label: "Constant", labelKey: "prop.opt.constant" },
                  { value: "verify", label: "Verify", labelKey: "prop.opt.verify" },
                  { value: "preset", label: "Preset", labelKey: "prop.opt.preset" },
                ],
                (x) => (x as typeof e).attMode ?? "",
                // Sparse, and the empty option is the ABSENT field rather than a
                // fourth stored value — "asked once" is what an attribute does,
                // so a placeholder returned to it carries no field about modes.
                (x, v) => ({
                  ...(x as typeof e),
                  attMode: (v || undefined) as typeof e.attMode,
                }),
              ),
              sparseToggle("Attribute invisible", "prop.attributeInvisible", "attInvisible"),
            ]
          : []),
      ];

    case "surface": {
      // ⚠⚠ PLACEMENT ONLY + READ-ONLY IDENTITY/TOPOLOGY. A surface has no
      // volume or area, so nothing here may offer either — see `refusesVolume`.
      // Faces are not editable fields here; read-only readings expose face count
      // and NURBS identity without offering a geometry rewrite box.
      const baseFields: Field[] = [
        coord("X", "prop.x", (x) => (x as typeof e).at.x, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, x: v } })),
        coord("Y", "prop.y", (x) => (x as typeof e).at.y, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, y: v } })),
        reading("Faces", "properties.surface.faces", (x) => String((x as typeof e).faces.length)),
      ];
      const firstFace = e.faces[0];
      const nurbs = readSerializedNurbsMeta(firstFace?.surface);
      if (firstFace && nurbs) {
        baseFields.push(
          reading("Degree (U, V)", "properties.surface.degree", () => `${nurbs.degreeU}, ${nurbs.degreeV}`),
          reading("Control grid", "properties.surface.controlGrid", () => `${nurbs.nu} × ${nurbs.nv}`),
          reading("Trimmed", "properties.surface.trimmed", () =>
            isSerializedSurfaceFaceTrimmed(firstFace.rings, nurbs.corners)
              ? t("properties.surface.trimmedYes")
              : t("properties.surface.trimmedNo"),
          ),
        );
      }
      return baseFields;
    }
    case "solid":
      return [
        coord("X", "prop.x", (x) => (x as typeof e).at.x, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, x: v } })),
        coord("Y", "prop.y", (x) => (x as typeof e).at.y, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, y: v } })),
        num({
          label: "Elevation",
          labelKey: "prop.elevation",
          get: (x) => (x as typeof e).elevation ?? 0,
          // Sparse on the entity: zero is ABSENT, so a solid put back on the
          // ground compares equal to one that was never lifted (§16.1).
          set: (x, v) => ({ ...(x as typeof e), elevation: v === 0 ? undefined : v }),
        }),
        ...primitiveFields(e.primitive),
      ];

    case "array":
      return [
        coord("X", "prop.x", (x) => (x as typeof e).at.x, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, x: v } })),
        coord("Y", "prop.y", (x) => (x as typeof e).at.y, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, y: v } })),
        ...arrayFields(e.params),
      ];

    // §8.12's table. The rows are the TABLE's own properties — where it sits,
    // which way it faces, and which of its rows are a title and a header.
    //
    // ⚠ **The column widths and row heights get no rows, and that is a decision
    // rather than an omission.** They are a LIST whose length is the column
    // count, and this union has no list row; more to the point, `TABLEDIT Fit`
    // and the column-width GRIP are both better ways to say what a drafter means
    // by "this column is too narrow" than typing a number into the fourth of
    // seven boxes.
    //
    // ⚠ **And the per-CELL overrides get none either**, which §8.12 has been
    // corrected about: this palette addresses an ENTITY, and a cell is not one.
    // `TABLEDIT Cell` is where a cell's appearance is reported, and it is the
    // surface that carries §8.12's requirement to say whether a value came from
    // the cell or from its tier.
    case "table":
      return [
        coord("X", "prop.x", (x) => (x as typeof e).at.x, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, x: v } })),
        coord("Y", "prop.y", (x) => (x as typeof e).at.y, (x, v) => ({ ...(x as typeof e), at: { ...(x as typeof e).at, y: v } })),
        num({
          label: "Rotation",
          labelKey: "prop.rotation",
          get: (x) => deg((x as typeof e).rotation),
          set: (x, v) => ({ ...(x as typeof e), rotation: rad(v) }),
        }),
        // NOT `sparseToggle`: these two are required booleans, and writing
        // `undefined` for "off" — which is what sparse storage means — would put
        // a table in the drawing that its own type says cannot exist. Sparseness
        // is for fields whose absence is the default, and a table always answers
        // both of these questions.
        {
          kind: "toggle",
          label: "Title row",
          labelKey: "prop.titleRow",
          get: (x) => (x as typeof e).hasTitle,
          // A tier switched on or off changes a row's text height: an EDIT.
          set: (x, v) => ({ ...(x as typeof e), hasTitle: v, ...REMEASURE }),
        },
        {
          kind: "toggle",
          label: "Header row",
          labelKey: "prop.headerRow",
          get: (x) => (x as typeof e).hasHeader,
          set: (x, v) => ({ ...(x as typeof e), hasHeader: v, ...REMEASURE }),
        },
      ];

    // A hatch's GEOMETRY still belongs to its boundary and gets no rows here.
    // Its PATTERN parameters are a different question, and the answer is the one
    // `primitiveFields` gives for a solid: they are stored on the entity, they
    // are numbers, and changing one regenerates what is drawn without touching
    // what encloses it. §7.6 requires them to be editable, and the note saying
    // they would be "until the Properties palette exists" was describing a
    // blocker that had already cleared.
    //
    // ⚠ Only for a hatch that draws LINES. Scale, angle and origin all position
    // a pattern's line families against the world, and a SOLID fill has no
    // families — three rows that changed nothing on screen would read as broken.
    case "hatch":
      /**
       * §7.6a's MASK gets ONE row and none of the five below.
       *
       * ⚠⚠ **Found by driving, not by a test.** `LIST` reported a mask as
       * *"Pattern ANSI31, Islands normal, Pattern scale 1…"* — every one of
       * those meaningless, and the first actively FALSE: a masking hatch never
       * draws a pattern whatever `patternName` says. The app was stating
       * something untrue about the drawing.
       *
       * ⚠ This is the argument the solid-fill guard below already makes, taken
       * one step further: rows that change nothing on screen read as broken. A
       * mask has no pattern, no scale, no angle, no origin AND no islands.
       *
       * ⚠ It gets the mask row rather than no rows at all, for the reason the
       * comment below gives about solid fills — an entity a drafter can select
       * and see nothing for is one they can reach and cannot leave.
       */
      if (e.mask) {
        return [
          {
            kind: "toggle",
            label: "Mask",
            labelKey: "prop.mask",
            get: (x) => (x as typeof e).mask === true,
            /**
             * ⚠ Through `hatchLoops` on the way IN, so a hatch turned into a
             * mask loses its islands exactly as one created by MASK does — the
             * §7.6a rule has one implementation and this is a third caller of
             * it, not a third copy.
             *
             * ⚠ Turning it back off does NOT restore them. For a pick-point
             * hatch the next associativity pass finds them again; for one built
             * from a selection they are gone, and re-running HATCH is the way
             * back. Said here because a toggle that is not symmetric is the
             * kind of thing a drafter discovers at the worst moment.
             */
            set: (x, v) =>
              (v
                ? { ...(x as typeof e), mask: true, loops: [...hatchLoops((x as typeof e).loops, true)] }
                : { ...(x as typeof e), mask: undefined }) as unknown as Entity,
          },
        ];
      }
      return [
        // The PATTERN and the ISLAND MODE are offered whatever the pattern is:
        // they are the two rows a SOLID fill still has, and the pattern row is
        // the one that turns a solid fill back into a hatched one. Putting them
        // behind the same guard as the three below would make a solid fill an
        // entity a drafter could reach and could not leave.
        choice(
          "Pattern",
          "prop.patternName",
          STANDARD_PATTERNS.map((p) => ({ value: p.name, label: p.name })),
          (x) => (x as typeof e).patternName,
          (x, v) => ({ ...(x as typeof e), patternName: v }),
        ),
        choice(
          "Islands",
          "prop.islands",
          [
            { value: "normal", label: "Normal", labelKey: "prop.opt.normal" },
            { value: "outer", label: "Outer", labelKey: "prop.opt.outer" },
            { value: "ignore", label: "Ignore", labelKey: "prop.opt.ignore" },
          ],
          (x) => (x as typeof e).islandMode,
          (x, v) => ({ ...(x as typeof e), islandMode: v as typeof e.islandMode }),
        ),
        ...(patternByName(e.patternName)?.lines.length
        ? [
            num({
              label: "Pattern scale",
              labelKey: "prop.patternScale",
              get: (x) => (x as typeof e).patternScale,
              set: (x, v) => (positive(v) ? { ...(x as typeof e), patternScale: v } : null),
            }),
            num({
              // In DEGREES, as every other angle row is — `xline`'s Angle set
              // the convention, and a palette that showed one angle in radians
              // and another in degrees would be its own defect.
              label: "Pattern angle",
              labelKey: "prop.patternAngle",
              get: (x) => ((x as typeof e).patternAngle * 180) / Math.PI,
              set: (x, v) =>
                Number.isFinite(v)
                  ? { ...(x as typeof e), patternAngle: (v * Math.PI) / 180 }
                  : null,
            }),
            coord(
              "Origin X",
              "prop.originX",
              (x) => (x as typeof e).patternOrigin.x,
              (x, v) => ({
                ...(x as typeof e),
                patternOrigin: { ...(x as typeof e).patternOrigin, x: v },
              }),
            ),
            coord(
              "Origin Y",
              "prop.originY",
              (x) => (x as typeof e).patternOrigin.y,
              (x, v) => ({
                ...(x as typeof e),
                patternOrigin: { ...(x as typeof e).patternOrigin, y: v },
              }),
            ),
          ]
        : []),
      ];

    // A dimension's GEOMETRY is its measured points and stays out — a row that
    // moved a measurement would make the number lie about the drawing. But
    // §8.2's mask is not geometry, and its sentence has two halves: "MText and
    // DIMENSION TEXT may draw a solid fill behind themselves". The half that is
    // offerable is offered.
    case "dimension":
      return [sparseToggle("Background mask", "prop.backgroundMask", "background")];

    /**
     * §9's VIEWPORT — its scale, its lock, on/off, and where its frame sits
     * (decided 2026-10-06: the panel and Properties should agree).
     *
     * ⚠⚠ **It said "deliberately none" until the Sheet panel**, on the grounds
     * that a viewport is a frame rather than geometry. What a frame HAS is a
     * scale, a lock and an on/off, and each is one row of the shape this table
     * offers — the Sheet panel lists the same four, so a viewport with rows in
     * one place and none in the other would be two answers about one object.
     *
     * ⚠ **The scale is TEXT, parsed by `parseScale`** — the same parser VPSCALE
     * validates with, so `1:50`, `1/4"=1'-0"` and `0.02` mean here what they
     * mean at the prompt, and a scale the parser refuses puts the box back.
     *
     * ⚠ **A CLIPPED window's frame is the bounding box of its loop**
     * (`reshaped`), so the loop goes wherever the frame goes: a new centre
     * MOVES it and a new width or height STRETCHES it about the centre. A box
     * that moved and left its shape behind would draw the model through a hole
     * that is no longer where the frame says.
     */
    case "viewport": {
      const size = (label: string, labelKey: StringKey, key: "width" | "height"): NumberField =>
        num({
          label,
          labelKey,
          get: (x) => (x as typeof e)[key],
          set: (x, v) => {
            if (!positive(v)) return null;
            const was = x as typeof e;
            const k = v / was[key];
            const axis = key === "width" ? "x" : "y";
            return {
              ...was,
              [key]: v,
              ...(was.boundary
                ? {
                    boundary: was.boundary.map((p) => ({
                      ...p,
                      [axis]: was.center[axis] + (p[axis] - was.center[axis]) * k,
                    })),
                  }
                : {}),
            };
          },
        });
      /** Move the frame — and a clipping loop with it, so the two stay one shape. */
      const moved = (x: Entity, dx: number, dy: number): Entity => {
        const v = x as typeof e;
        return {
          ...v,
          center: { x: v.center.x + dx, y: v.center.y + dy },
          ...(v.boundary ? { boundary: v.boundary.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}),
        };
      };
      return [
        {
          kind: "text",
          label: "Scale",
          labelKey: "prop.scale",
          get: (x) => formatScale((x as typeof e).scale),
          set: (x, raw) => {
            const scale = parseScale(raw);
            return scale === null ? null : { ...(x as typeof e), scale };
          },
        },
        {
          kind: "toggle",
          label: "Locked",
          labelKey: "prop.viewportLocked",
          get: (x) => (x as typeof e).locked,
          set: (x, locked) => ({ ...(x as typeof e), locked }),
        },
        {
          kind: "toggle",
          label: "On",
          labelKey: "prop.viewportOn",
          get: (x) => (x as typeof e).on,
          set: (x, on) => ({ ...(x as typeof e), on }),
        },
        coord("Center X", "prop.centerX", (x) => (x as typeof e).center.x, (x, v) =>
          moved(x, v - (x as typeof e).center.x, 0),
        ),
        coord("Center Y", "prop.centerY", (x) => (x as typeof e).center.y, (x, v) =>
          moved(x, 0, v - (x as typeof e).center.y),
        ),
        size("Width", "prop.width", "width"),
        size("Height", "prop.height", "height"),
      ];
    }

    // Deliberately none. A polyline's geometry is a vertex LIST and a block
    // reference's belongs to its definition. Each wants an editor of its own
    // shape rather than a row of numbers, and offering the wrong one is worse
    // than offering none.
    case "polyline":
    case "blockref":
    // ⚠ §5.14's region offers no editable field, which is the same answer a
    // polyline gets and for a stronger reason: its boundary is the RESULT of the
    // booleans that made it, so there is no number a drafter could type that the
    // region would still be explained by. Its loop and vertex counts are
    // READINGS rather than fields, and this function is for fields.
    case "region":
      return [];

    case "image":
      // ⚠ No type-specific fields yet: brightness, contrast and fade each want a
      // labelled slider and a catalogue string, and inventing three labels here
      // would put untranslated English on a panel. The common fields — layer,
      // colour, lineweight — come from the shared set as they do for every type.
      return [];

    case "underlay":
      // ⚠ §7.5b's FADE, and it is the FIRST editable field on a reference-like
      // entity — every other one here (a block reference, a viewport) offers
      // none, because what they draw belongs to something else. A fade is
      // different in kind: it is not a property of the referenced document but
      // of how much of this drawing's attention it takes, which is why "adjust
      // the underlay" is a sensible thing for a drafter to want and "adjust the
      // block" is not.
      return [
        num({
          label: "Fade",
          labelKey: "properties.underlay.fade",
          get: (x) => (x.type === "underlay" ? x.fade : 0),
          // ⚠ CLAMPED rather than refused, unlike most `set`s here. A fade is a
          // proportion with no meaningful value outside 0..1 — 1.4 is not
          // unexpressible, it is 1 — and refusing a typed 1.4 would leave a
          // drafter guessing at a range nothing states. Fully transparent is
          // allowed: it is how an underlay is hidden without detaching it,
          // which is the reversible version of the same intent.
          set: (x, v) =>
            x.type === "underlay"
              ? { ...x, fade: Math.min(1, Math.max(0, v)) }
              : null,
        }),
      ];
  }
}

/**
 * A solid's own PARAMETERS (spec.md §16.9, §16.10).
 *
 * "A solid is a primitive kind with parameters, and its mesh is derived from
 * that" — so these are the solid, and editing one here regenerates it through
 * exactly the path a command would. §16.9 asks for grips on them; the grip
 * framework's vocabulary is positions rather than parameters, and a palette row
 * is the surface that does not need a new one.
 *
 * **An OPERATION solid offers only what is genuinely a parameter.** An
 * extrusion's height and taper are; its cached profile loop is a DERIVED value
 * that source edit owns, and a box for it here would let a drafter desynchronise
 * a solid from the outline it is made of. A revolution, a loft and a boolean have
 * no free numbers at all — everything about them comes from their inputs.
 */
/** A path's last segment — a drafter knows the file, not where it was. */
function baseName(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] || path;
}

function primitiveFields(p: SolidPrimitive): Field[] {
  const on = (
    label: string,
    labelKey: StringKey,
    key: string,
    guard: (v: number) => boolean = positive,
  ): NumberField => ({
    kind: "number",
    label,
    labelKey,
    get: (x) => (((x as SolidEntity).primitive as unknown as Record<string, number>)[key]),
    set: (x, v) =>
      guard(v)
        ? {
            ...(x as SolidEntity),
            primitive: { ...(x as SolidEntity).primitive, [key]: v } as SolidPrimitive,
          }
        : null,
  });
  // A height may be NEGATIVE — §16.10 extrudes downward that way — so it is
  // guarded against zero rather than against a sign.
  const nonZero = (v: number) => Number.isFinite(v) && Math.abs(v) > 1e-9;
  // A top radius of zero is an APEX, which is the whole point of a cone.
  const nonNegative = (v: number) => Number.isFinite(v) && v >= 0;

  switch (p.kind) {
    case "box":
    case "wedge":
      return [on("Length", "prop.length", "length"), on("Width", "prop.width", "width"), on("Height", "prop.height", "height", nonZero)];
    case "cylinder":
      return [on("Radius", "prop.radius", "radius"), on("Height", "prop.height", "height", nonZero)];
    case "cone":
      return [
        on("Base radius", "prop.baseRadius", "radius"),
        on("Top radius", "prop.topRadius", "topRadius", nonNegative),
        on("Height", "prop.height", "height", nonZero),
      ];
    case "pyramid":
      return [
        // Fewer than three sides is not a polygon, and a fractional count is not
        // a shape at all.
        on("Sides", "prop.sides", "sides", (v) => Number.isInteger(v) && v >= 3),
        on("Base radius", "prop.baseRadius", "radius"),
        on("Top radius", "prop.topRadius", "topRadius", nonNegative),
        on("Height", "prop.height", "height", nonZero),
      ];
    case "sphere":
      return [on("Radius", "prop.radius", "radius")];
    case "torus":
      return [on("Radius", "prop.radius", "radius"), on("Tube radius", "prop.tubeRadius", "tubeRadius")];
    case "extrusion":
      return [
        on("Height", "prop.height", "height", nonZero),
        num({
          label: "Taper",
          labelKey: "prop.taper",
          get: (x) => deg(((x as SolidEntity).primitive as { taper?: number }).taper ?? 0),
          set: (x, v) => {
            // 90 degrees closes the section instantly and past it a shrink
            // becomes a flare (§16.11). Sparse: no taper stores nothing.
            if (!Number.isFinite(v) || Math.abs(v) >= 90) return null;
            const taper = rad(v);
            return {
              ...(x as SolidEntity),
              primitive: {
                ...(x as SolidEntity).primitive,
                taper: taper === 0 ? undefined : taper,
              } as SolidPrimitive,
            };
          },
        }),
      ];
    case "sweep":
      return [
        num({
          label: "Scale",
          labelKey: "prop.scale",
          get: (x) => ((x as SolidEntity).primitive as { scale?: number }).scale ?? 1,
          set: (x, v) =>
            positive(v)
              ? {
                  ...(x as SolidEntity),
                  primitive: {
                    ...(x as SolidEntity).primitive,
                    scale: v === 1 ? undefined : v,
                  } as SolidPrimitive,
                }
              : null,
        }),
        num({
          label: "Twist",
          labelKey: "prop.twist",
          get: (x) => deg(((x as SolidEntity).primitive as { twist?: number }).twist ?? 0),
          set: (x, v) =>
            Number.isFinite(v)
              ? {
                  ...(x as SolidEntity),
                  primitive: {
                    ...(x as SolidEntity).primitive,
                    twist: v === 0 ? undefined : rad(v),
                  } as SolidPrimitive,
                }
              : null,
        }),
      ];
    // Nothing free to edit: a revolution is its section and axis, a loft its
    // stack of sections, a boolean its operands. All of them are reached through
    // SOURCE, which is where changing them belongs.
    case "revolution":
    case "loft":
      return [];

    /**
     * ⚠⚠ **IDENTITY rows, on `spline`'s model, and NOT part of the fall-through
     * above.** A revolution and a loft have nothing to edit because they are
     * reached through SOURCE; an import has nothing to edit because it is a
     * mesh, and there is no source in this drawing to reach. Same empty list of
     * EDITABLE fields, different reason, so a reader who changes one is not
     * silently changing the other.
     *
     * ⚠ Without these an imported body is indistinguishable in the interface
     * from one somebody modelled — which is the same gap `splineIdentity`
     * closed for an imported NURBS curve, and the same argument: the whole
     * value of reading a file exactly is a thing the person we did it for can
     * see.
     */
    case "imported": {
      const rows: Field[] = [
        reading("Source file", "properties.imported.file", () => baseName(p.file)),
      ];
      // ⚠ OMITTED when the file does not name the body, rather than rendered as
      // "unnamed". A row that says "unnamed" changes nothing on screen and reads
      // as broken; an absent row says the file does not name its bodies. And it
      // self-corrects — the day a file DOES name one, the row appears. Every
      // reference-kernel and NIST fixture in this repository leaves it empty.
      if (p.name) rows.push(reading("Body", "properties.imported.body", () => p.name));
      // ⚠⚠ A READING of a fact about the file, not a toggle. A drafter cannot
      // make an open shell closed, and §16.9's distinction is that an open shell
      // HAS NO VOLUME rather than being a worse solid — so asking one for a
      // volume gets a meaningless answer rather than a bad one.
      rows.push(
        reading("Body type", "properties.imported.shell", () =>
          p.closed ? t("properties.imported.closedSolid") : t("properties.imported.openShell"),
        ),
      );
      return rows;
    }

    case "boolean":
      return [];

    case "fillet":
      /**
       * ⚠⚠ **Empty for a DIFFERENT reason than `boolean`'s, and the difference
       * matters.** A boolean genuinely has no parameters — it is a mesh. A
       * fillet has two, and `radius` is exactly what a drafter would want to
       * change here.
       *
       * It is not offered because every field in this panel writes straight to
       * the primitive, and writing `radius` alone would leave the CACHED MESH
       * describing the old one — a body whose stated radius and visible rounds
       * disagree, with nothing to reconcile them. A number that lies is worse
       * than a number that is absent.
       *
       * Editing it needs a regeneration path from the source, which is the same
       * path a finer tolerance would need. Until that exists, re-running FILLET
       * on the source is how the radius changes.
       */
      return [];

    case "chamfer":
      // ⚠ `fillet`'s reason exactly: two distances a drafter would want to edit,
      // and writing either alone would leave the cached mesh describing the old
      // bevel. Chamfering the source again is how they change.
      return [];
  }
}

/** An ARRAY's parameters (spec.md §6.10) — the same set ARRAYEDIT offers. */
function arrayFields(params: ArrayParams): Field[] {
  const set = (patch: (p: ArrayParams, v: number) => ArrayParams | null) => (x: Entity, v: number) => {
    const next = patch((x as ArrayEntity).params, v);
    return next ? ({ ...(x as ArrayEntity), params: next } as Entity) : null;
  };
  const whole = (v: number) => Number.isInteger(v) && v >= 1;

  switch (params.kind) {
    case "rectangular":
      return [
        num({ label: "Columns", labelKey: "prop.columns", get: (x) => (x as ArrayEntity).params.kind === "rectangular" ? ((x as ArrayEntity).params as typeof params).columns : 0, set: set((p, v) => (p.kind === "rectangular" && whole(v) ? { ...p, columns: v } : null)) }),
        num({ label: "Rows", labelKey: "prop.rows", get: (x) => ((x as ArrayEntity).params as typeof params).rows, set: set((p, v) => (p.kind === "rectangular" && whole(v) ? { ...p, rows: v } : null)) }),
        num({ label: "Column spacing", labelKey: "prop.columnSpacing", get: (x) => ((x as ArrayEntity).params as typeof params).columnSpacing, set: set((p, v) => (p.kind === "rectangular" && Number.isFinite(v) ? { ...p, columnSpacing: v } : null)) }),
        num({ label: "Row spacing", labelKey: "prop.rowSpacing", get: (x) => ((x as ArrayEntity).params as typeof params).rowSpacing, set: set((p, v) => (p.kind === "rectangular" && Number.isFinite(v) ? { ...p, rowSpacing: v } : null)) }),
        num({ label: "Grid angle", labelKey: "prop.gridAngle", get: (x) => deg(((x as ArrayEntity).params as typeof params).angle), set: set((p, v) => (p.kind === "rectangular" && Number.isFinite(v) ? { ...p, angle: rad(v) } : null)) }),
      ];
    case "polar":
      return [
        num({ label: "Items", labelKey: "prop.items", get: (x) => ((x as ArrayEntity).params as typeof params).count, set: set((p, v) => (p.kind === "polar" && whole(v) ? { ...p, count: v } : null)) }),
        num({ label: "Fill angle", labelKey: "prop.fillAngle", get: (x) => deg(((x as ArrayEntity).params as typeof params).fill), set: set((p, v) => (p.kind === "polar" && Number.isFinite(v) ? { ...p, fill: rad(v) } : null)) }),
      ];
    case "path":
      return [
        num({
          label: params.rule.kind === "divide" ? "Items" : "Spacing",
          labelKey: params.rule.kind === "divide" ? "prop.items" : "prop.spacing",
          get: (x) => {
            const r = ((x as ArrayEntity).params as typeof params).rule;
            return r.kind === "divide" ? r.count : r.spacing;
          },
          set: set((p, v) => {
            if (p.kind !== "path") return null;
            if (p.rule.kind === "divide") {
              return whole(v) ? { ...p, rule: { kind: "divide", count: v } } : null;
            }
            return positive(v) ? { ...p, rule: { kind: "measure", spacing: v } } : null;
          }),
        }),
      ];
  }
}

const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

/** One exposed component parameter as a palette row, with the name it is shown under. */
export interface ComponentParamRow {
  /**
   * ⚠⚠ **What the drafter READS, and it is DRAWING DATA, not a catalogue
   * string** — the author's own name for the parameter, or the label
   * `paramLabel` derives. It is the case `ChoiceOption.labelKey` is optional
   * for: a hatch pattern name has no key and must never get one, and neither
   * does "Door width". `field.labelKey` is the generic word the row stands
   * for; this is the row's actual name.
   */
  readonly name: string;
  readonly field: NumberField | ToggleField | TextField | ReadingField;
  /**
   * Why the row will not take what was TYPED — out of the parameter's range,
   * or not whole for an `integer` — in the words INSERT's prompt refuses with
   * (`rangeProblem`), or null when that is not the reason.
   *
   * ⚠⚠ **The row REFUSES such a value, and this is what it says.** It used to
   * clamp: 5000 typed into a 600–1200 Width became 1200 with nothing said,
   * while INSERT refused the same value aloud (0.6.4 drive test, D4). A box
   * can be typed into again, so it is refused like a prompt; only a grip,
   * which cannot be re-asked, stops at the limit (`conformNumber`).
   *
   * ⚠ Null for text that is not a value at all — that is not a range problem,
   * and the box goes back as every row's does.
   */
  readonly refusal?: (typed: string) => string | null;
}

/**
 * A COMPONENT reference's exposed parameters (§17.6), as palette rows — the
 * panel `.amsys` §3.3 asks for, one instance at a time.
 *
 * ⚠⚠ **Not in `typeFields`, and that is the one structural difference from
 * `arrayFields`.** An array's parameters are on the entity; a component's are
 * DECLARED by its definition, which lives in the drawing's block table, and
 * `typeFields` is given the entity alone. So the panel asks for these with the
 * definition in hand — `DimOverrides`' shape, for its reason.
 *
 * **Every row edits THIS INSTANCE**, through its sparse overrides: a value equal
 * to what the instance would have without one — its configuration over the
 * declared default — REMOVES the override rather than freezing it, so a
 * definition that later moves a default still reaches it. `COMPEDIT` and the
 * grips keep the same sparseness.
 *
 * ⚠ **A number outside the range is CLAMPED, not refused.** The palette has no
 * line to say "must be at most 40" on, and a box that silently snapped back to
 * the old value would leave the drafter guessing at a range nothing on the row
 * states — the Fade row's reasoning above. Landing on 40 says it.
 *
 * ⚠ `label` is the parameter's ID: identity, like every other row's, so a React
 * key survives a rename and a language switch alike.
 */
export function componentParamFields(
  def: BlockDefinition,
  /**
   * The drawing's units, for a `length` or `angle` parameter's row — which is
   * a TEXT box, shown in the drawing's own format and read back by the
   * command line's parsers (`3'6"`, `45d30'`). A number box would show `42`
   * in a feet-and-inches drawing and refuse `3'6"`, which is the one thing a
   * length row exists to take.
   */
  units: UnitSettings = DEFAULT_UNITS,
): ComponentParamRow[] {
  if (!isParametricDefinition(def)) return [];
  const write = (e: Entity, id: string, v: ParamValue): Entity | null => {
    if (e.type !== "blockref") return null;
    const params: Record<string, ParamValue> = { ...(e.params ?? {}) };
    if (effectiveParams(def, { state: e.state })[id] === v) delete params[id];
    else params[id] = v;
    const out: Entity = { ...e, cachedBounds: undefined };
    if (Object.keys(params).length) out.params = params;
    else delete out.params;
    return out;
  };
  const read = (e: Entity, id: string): ParamValue | undefined =>
    e.type === "blockref" ? effectiveParams(def, e)[id] : undefined;

  return exposedParameters(def).map((p): ComponentParamRow => {
    const name = paramLabel(p);
    /**
     * ⚠⚠ **A DERIVED parameter is a READING, not a box** — `.amsys` §3.2:
     * *"Shown, exported, not typeable. Attempting to type over it names the
     * formula that owns the field."* A box that put the value back on Enter
     * would be the silent refusal; this row cannot be typed into, and says
     * what sets it.
     */
    if (isDerived(def, p.id)) {
      const shown = (v: ParamValue | undefined): string => {
        if (typeof v !== "number") return String(v ?? "");
        if (p.kind === "length") return formatLength(v, units);
        if (p.kind === "angle") return formatAngle(rad(v), units);
        return String(v);
      };
      const formula = formulaText(def, formulaOf(def, p.id)!);
      return {
        name,
        field: {
          kind: "reading",
          label: p.id,
          labelKey: "prop.componentParameter",
          get: (e) => t("prop.componentFormula", { value: shown(read(e, p.id)), formula }),
        },
      };
    }
    if (p.kind === "yes/no") {
      return {
        name,
        field: {
          kind: "toggle",
          label: p.id,
          labelKey: "prop.componentParameter",
          get: (e) => read(e, p.id) === true,
          set: (e, v) => write(e, p.id, v),
        },
      };
    }
    if (p.kind === "text") {
      return {
        name,
        field: {
          kind: "text",
          label: p.id,
          labelKey: "prop.componentParameter",
          get: (e) => String(read(e, p.id) ?? ""),
          set: (e, v) => write(e, p.id, v),
        },
      };
    }
    const current = (e: Entity) => Number(read(e, p.id) ?? p.default);
    const isLength = p.kind === "length";
    const isAngle = p.kind === "angle";
    // ⚠ The limits in a refusal read the way the row is TYPED — `2'-0"` in a
    // feet-and-inches drawing, not the `24` it was never shown.
    const toText = (v: number): string =>
      isLength ? formatLength(v, units) : isAngle ? formatAngle(rad(v), units) : String(v);
    /**
     * ⚠⚠ REFUSED rather than conformed — see `ComponentParamRow.refusal`. The
     * same `rangeProblem` INSERT's prompt validates with, so the palette and
     * the prompt cannot disagree about a value or word it differently.
     */
    const problem = (v: number): string | null => rangeProblem(p, v, toText);
    if (isLength || isAngle) {
      // ⚠ An angle parameter holds DEGREES and `parseAngle` answers radians.
      const fromText = (s: string): number | null => {
        let v: number | null;
        if (isLength) v = parseLength(s);
        else {
          const r = parseAngle(s);
          v = r === null ? null : deg(r);
        }
        return v !== null && Number.isFinite(v) ? v : null;
      };
      return {
        name,
        field: {
          kind: "text",
          label: p.id,
          labelKey: "prop.componentParameter",
          get: (e) => toText(current(e)),
          // ⚠ Unreadable text is REFUSED (null puts the box back), and so is a
          // readable value the parameter does not take — the number row's
          // contract, in the kind's words.
          set: (e, s) => {
            const v = fromText(s);
            return v !== null && !problem(v) ? write(e, p.id, v) : null;
          },
        },
        refusal: (typed) => {
          const v = fromText(typed);
          return v === null ? null : problem(v);
        },
      };
    }
    const fromNumber = (s: string): number | null => {
      const v = Number(s.trim());
      return s.trim() !== "" && Number.isFinite(v) ? v : null;
    };
    return {
      name,
      field: num({
        label: p.id,
        labelKey: "prop.componentParameter",
        get: current,
        set: (e, v) => (Number.isFinite(v) && !problem(v) ? write(e, p.id, v) : null),
      }),
      refusal: (typed) => {
        const v = fromNumber(typed);
        return v === null ? null : problem(v);
      },
    };
  });
}

/**
 * §8.3's ENTITY OVERRIDES, as palette rows.
 *
 * ⚠ **`DIMOVERRIDE` shipped as a command with no palette rows**, and that was
 * recorded as a bounded gap rather than an oversight: `Field` was number, choice
 * and toggle, and four of §8.3's properties are strings. `TextField` is that gap
 * closed, and these are the rows it was added for — a mechanism with no route
 * into it is the thing this project keeps finding, so the kind and its first
 * consumer land together.
 *
 * **A row READS the resolved value** — the style, with any override already on
 * this dimension — because that is what the dimension draws with today. A row
 * showing the raw style's value would advertise a number the drafter can see is
 * not on screen, which is `propertiesCommand.ts`'s `<ByLayer>` defect again.
 *
 * **A row WRITES through `withOverride`**, so setting a property to the value the
 * style already says REMOVES the override instead of freezing the field. That is
 * the same helper `DIMOVERRIDE` uses, and it is why it lives in `dimStyle.ts`:
 * two copies would let the palette leave a frozen field the command removes.
 */
/**
 * Every row a drafter can edit for this entity: what its TYPE offers, plus
 * §16.1's plane when it has left the world one.
 *
 * ⚠ Declared AFTER both, deliberately. An earlier arrangement put this first and
 * relied on function-declaration hoisting; under Vite's transform `typeFields`
 * read as `undefined` from one import order and the spread failed with *"its
 * return value is not iterable"* — while the very same call through
 * `describeEntity` worked. Order-independent is cheaper than diagnosing that
 * twice.
 */
/**
 * The rows a drafter can CHANGE.
 *
 * ⚠⚠ **Readings are filtered out here rather than skipped by each caller.** The
 * PROPERTIES command builds a keyword per field and then calls `field.set`; a
 * read-only row has no `set`, so offering one would put a keyword on the command
 * line that leads to a prompt with nothing to do. **The name of this function is
 * the contract, and it was true before `ReadingField` existed — this keeps it
 * true rather than making every caller remember.**
 */
export function editableFields(e: Entity): EditableField[] {
  // ⚠ The predicate NARROWS, so `propertiesCommand`'s `field.set` chain still
  // typechecks by elimination. A plain `.filter` would have left every caller
  // holding a `Field` that might have no `set`, and the compiler would have
  // pointed at them rather than at this line.
  return [...typeFields(e), ...planeFields(e)].filter(
    (f): f is EditableField => f.kind !== "reading",
  );
}

/** Every row the PANEL shows — readings included. */
export function displayFields(e: Entity): Field[] {
  return [...typeFields(e), ...planeFields(e)];
}

/** fix/105's metric units as a drafter READS them — the New Drawing dialog's own words. */
const METRIC_UNIT_LABEL: Record<MetricUnit, StringKey> = {
  millimeters: "units.base.millimeters",
  centimeters: "units.base.centimeters",
  meters: "units.base.meters",
};

export function dimOverrideFields(
  style: DimStyle,
  textStyles: readonly { id: string; name: string }[],
  /**
   * The drawing's length format, for fix/098's feet-and-inches row — offered
   * only where the drawing HAS feet (`hasFootInchForm`). Absent: not offered.
   */
  units?: { readonly lengthType: LengthType; readonly baseUnit?: BaseUnit },
): Field[] {
  const dim = (e: Entity) => e as DimensionEntity;
  /** The value in force: this dimension's override, or the style's own. */
  const live = <K extends keyof DimOverrides>(e: Entity, k: K): DimStyle[K] =>
    (dim(e).overrides?.[k] ?? style[k]) as DimStyle[K];
  const put = <K extends keyof DimOverrides>(e: Entity, k: K, v: DimOverrides[K]): Entity => {
    const overrides = withOverride(dim(e).overrides, k, v, style[k]);
    const next = { ...dim(e) };
    if (overrides) next.overrides = overrides;
    else delete next.overrides;
    return next;
  };

  const numberRow = (
    label: string,
    labelKey: StringKey,
    k: keyof DimOverrides,
    ok: (v: number) => boolean = (v) => v >= 0,
  ): NumberField => ({
    kind: "number",
    label,
    labelKey,
    get: (e) => live(e, k) as number,
    set: (e, v) => (Number.isFinite(v) && ok(v) ? put(e, k, v as never) : null),
  });

  /**
   * A colour or a lineweight: `null` is ByLayer, and the WORD is how a drafter
   * types it. Empty is read as ByLayer too, so clearing the box is not a refusal.
   */
  const byLayerRow = (
    label: string,
    labelKey: StringKey,
    k: keyof DimOverrides,
    numeric: boolean,
  ): TextField => ({
    kind: "text",
    label,
    labelKey,
    placeholder: "ByLayer",
    get: (e) => {
      const v = live(e, k) as string | number | null;
      return v === null ? "" : String(v);
    },
    set: (e, raw) => {
      const v = raw.trim();
      if (v === "" || v.toLowerCase() === "bylayer") return put(e, k, null as never);
      if (numeric) return Number(v) >= 0 ? put(e, k, Number(v) as never) : null;
      if (!/^#?[0-9a-f]{6}$/i.test(v)) return null;
      return put(e, k, (v.startsWith("#") ? v : `#${v}`) as never);
    },
  });

  const affixRow = (label: string, labelKey: StringKey, k: "prefix" | "suffix"): TextField => ({
    kind: "text",
    label,
    labelKey,
    // ⚠ An empty affix is the ORDINARY value, so the box is legitimately blank
    // and the placeholder says what blank MEANS rather than looking unloaded.
    placeholder: "none",
    placeholderKey: "prop.placeholder.none",
    get: (e) => live(e, k) as string,
    set: (e, v) => put(e, k, v as never),
  });

  const pickRow = (
    label: string,
    labelKey: StringKey,
    k: keyof DimOverrides,
    options: readonly ChoiceOption[],
  ): ChoiceField => ({
    kind: "choice",
    label,
    labelKey,
    options,
    get: (e) => String(live(e, k)),
    set: (e, v) => (options.some((o) => o.value === v) ? put(e, k, v as never) : null),
  });

  return [
    numberRow("Extend beyond", "prop.extendBeyond", "extensionOvershoot"),
    numberRow("Origin offset", "prop.originOffset", "extensionOffset"),
    byLayerRow("Line color", "prop.lineColor", "lineColor", false),
    byLayerRow("Line weight", "prop.lineWeight", "lineweight", true),
    pickRow("Arrowhead", "prop.arrowhead", "arrow", [
      { value: "closed-filled", label: "Closed", labelKey: "prop.opt.closed" },
      { value: "open", label: "Open", labelKey: "prop.opt.open" },
      { value: "tick", label: "Tick", labelKey: "prop.opt.tick" },
      { value: "dot", label: "Dot", labelKey: "prop.opt.dot" },
      { value: "none", label: "None", labelKey: "prop.opt.none" },
    ]),
    numberRow("Arrow size", "prop.arrowSize", "arrowSize"),
    numberRow("Center mark", "prop.centerMark", "centerMarkSize"),
    // The list is the DRAWING's, so a style added since this panel opened is
    // offered — and a name that is not in it is refused, as every choice is.
    pickRow(
      "Text style",
      "prop.textStyle",
      "textStyleId",
      textStyles.map((s) => ({ value: s.id, label: s.name })),
    ),
    numberRow("Text height", "prop.textHeight", "textHeight", (v) => v > 0),
    byLayerRow("Text color", "prop.textColor", "textColor", false),
    pickRow("Text placement", "prop.textPlacement", "textPlacement", [
      { value: "above", label: "Above", labelKey: "prop.opt.above" },
      { value: "centered", label: "Centered", labelKey: "prop.opt.centered" },
    ]),
    pickRow("Text justify", "prop.textJustify", "textHorizontal", [
      { value: "centered", label: "Centered", labelKey: "prop.opt.centered" },
      { value: "at-first", label: "First", labelKey: "prop.opt.first" },
      { value: "at-second", label: "Second", labelKey: "prop.opt.second" },
    ]),
    numberRow("Text gap", "prop.textGap", "textGap"),
    pickRow("Fit", "prop.fit", "fit", [
      { value: "text-outside", label: "Text", labelKey: "prop.opt.text" },
      { value: "arrows-outside", label: "Arrows", labelKey: "prop.opt.arrows" },
      { value: "both-outside", label: "Both", labelKey: "prop.opt.both" },
    ]),
    {
      kind: "text",
      label: "Decimal places",
      labelKey: "prop.decimalPlaces",
      // ⚠ `null` is NOT zero — §8.3's field says so. Null means "follow the
      // drawing's units", and the two must stay tellable apart: blank is null.
      placeholder: "Drawing",
      get: (e) => {
        const v = live(e, "decimalPlaces") as number | null;
        return v === null ? "" : String(v);
      },
      set: (e, raw) => {
        const v = raw.trim();
        if (v === "" || v.toLowerCase() === "drawing") return put(e, "decimalPlaces", null);
        return Number.isInteger(Number(v)) && Number(v) >= 0
          ? put(e, "decimalPlaces", Number(v))
          : null;
      },
    } satisfies TextField,
    // ⚠ fix/098: in a feet-and-inches drawing, `5'-6 1/2"` or `66 1/2"`.
    ...(units && hasFootInchForm(units)
      ? [
          pickRow("Lengths in", "prop.footInchForm", "footInchForm", [
            { value: "feet-and-inches", label: "Feet and inches", labelKey: "prop.opt.feetAndInches" },
            { value: "inches", label: "Inches only", labelKey: "prop.opt.inchesOnly" },
          ]),
          // ⚠ fix/105: `0'-6"` or `6"`. A TOGGLE — the owner's standing rule.
          {
            kind: "toggle",
            label: "Zero feet",
            labelKey: "prop.zeroFeet",
            get: (e) => live(e, "showZeroFeet") !== false,
            set: (e, v) => put(e, "showZeroFeet", v),
          } satisfies ToggleField,
        ]
      : []),
    // ⚠ fix/105: in a metric drawing, mm, cm or m. ⚠ Read with `in`, not `??`:
    // an override of `null` (the drawing's own) must win over a style's unit.
    ...(units && units.baseUnit && hasMetricUnit({ lengthType: units.lengthType, baseUnit: units.baseUnit })
      ? [
          ((u: { lengthType: LengthType; baseUnit: BaseUnit }): ChoiceField => ({
            kind: "choice",
            label: "Lengths in",
            labelKey: "prop.metricUnit",
            options: METRIC_UNITS.map((m) => ({ value: m, label: m, labelKey: METRIC_UNIT_LABEL[m] })),
            get: (e) => {
              const o = dim(e).overrides;
              return metricUnitShown(u, o && "metricUnit" in o ? o.metricUnit : style.metricUnit);
            },
            set: (e, v) =>
              (METRIC_UNITS as readonly string[]).includes(v)
                ? put(e, "metricUnit", metricUnitStored(u, v as MetricUnit))
                : null,
          }))({ lengthType: units.lengthType, baseUnit: units.baseUnit }),
        ]
      : []),
    affixRow("Prefix", "prop.prefix", "prefix"),
    affixRow("Suffix", "prop.suffix", "suffix"),
    numberRow("Baseline spacing", "prop.baselineSpacing", "baselineSpacing", (v) => v > 0),
    numberRow("Leader landing", "prop.leaderLanding", "leaderLanding", (v) => v > 0),
  ];
}
