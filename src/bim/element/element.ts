/**
 * The element (plan.md §4.1, spec.md §1.1).
 *
 * **NEW in Build, and it is the core of the product.**
 *
 * ⚠ **An element is NOT geometry.** It *emits* Draft entities and solids, which
 * remain the only thing anything downstream ever sees (plan.md B2). That one sentence
 * is why the renderer, the spatial index, hit-testing, snapping, the 3D pane, the
 * plotter and the DXF writer all work unchanged — **none of them learns elements
 * exist** — and it is the entire reason forking Draft's engine is worth paying for.
 *
 * ⚠ **Never push semantics down into Draft.** A Draft line is a line. If a Draft
 * entity ever needs to know it belongs to a wall, the seam is in the wrong place.
 */

import { tPlural } from "../../i18n/t";
import type { Point } from "../../engine/viewport/camera";
import type { Category } from "./category";
import type { Parameters } from "./parameter";
import type { ElementId, GridId, LevelId, TypeId } from "./ids";
import type { AssemblyMembership } from "./assembly";

/**
 * What positions an element (spec.md §1.5, invariant 4).
 *
 * ⚠ **Everything is hosted — nothing floats.** There is deliberately no
 * `{ kind: "world" }` member: an element positioned against bare world coordinates is
 * exactly what invariant 4 forbids, and leaving the option out of the type is how that
 * survives a hurried afternoon.
 */
/**
 * An element's own geometry — its location line or boundary (spec.md §4.1, §6.1).
 *
 * `arc` is here because §4.1 says a wall's location line is "straight or arc", and
 * leaving it out would mean discovering at Phase 4 that the type cannot express a curved
 * wall. ⚠ **`solve.ts` refuses what it cannot yet emit rather than approximating it** —
 * a faceted arc that nobody asked for is exactly §0.2's "silently wrong".
 */
export type ElementCurve =
  | { readonly kind: "line"; readonly start: Point; readonly end: Point }
  | {
      readonly kind: "arc";
      readonly center: Point;
      readonly radius: number;
      readonly startAngle: number;
      readonly endAngle: number;
    }
  /** A closed boundary — a floor, a roof footprint, a ceiling (§6.1, §6.2, §6.3). */
  | { readonly kind: "boundary"; readonly points: readonly Point[] }
  /**
   * An OPEN run of points — §7.3's *"sketched path"*, added 2026-07-31 with railings.
   *
   * ⚠ **Distinct from `boundary`, and the difference is not cosmetic.** A `boundary` closes:
   * every consumer walks it with `(i + 1) % length` and gets an edge back from the last point
   * to the first. A railing along two sides of a terrace must NOT get that third edge, and
   * before this existed the only open shape was a two-point `line` — so a three-point path
   * collapsed to its first and last points and lost its corner, which is precisely the post
   * §7.3 asks for.
   *
   * ⚠ **Nothing else emits one yet, and that is safe by construction**: every other emitter
   * switches on `kind` and refuses what it cannot draw (see `EmitResult.refusal`), so a new
   * member is reported rather than approximated.
   */
  | { readonly kind: "polyline"; readonly points: readonly Point[] };

export type HostRef =
  /** On a level — a floor, a wall's base. */
  | { readonly kind: "level"; readonly id: LevelId }
  /** At or along a grid — a column at an intersection, a wall on a gridline. */
  | { readonly kind: "grid"; readonly id: GridId }
  /** In another element — a door in a wall, a railing on a stair. */
  | { readonly kind: "element"; readonly id: ElementId }
  /** On a reference plane (§2.3) — a sloped roof plane, a stair's run. */
  | { readonly kind: "referencePlane"; readonly id: string };

export interface Element {
  readonly id: ElementId;
  /** Denormalized from the type so a filter or a schedule never has to resolve first. */
  readonly category: Category;
  typeId: TypeId;
  /** What positions it (invariant 4). */
  host: HostRef;
  /**
   * The level this element belongs to.
   *
   * ⚠ **Distinct from `host`, and both are needed.** A door's host is the wall that
   * cuts it; its *level* is the storey it appears on, which is what a view filter and a
   * schedule group by. Collapsing them would mean a plan of Level 2 could not find the
   * doors on Level 2 without walking every wall.
   */
  level: LevelId;
  /**
   * Where it is — the location line, or the boundary sketch (spec.md §4.1, §6.1).
   *
   * ⚠ **Added 2026-07-29, and it refines `plan.md` §4.1's shape** — that diagram lists
   * `{ id, category, typeId, host, level, parameters }`, with no location. Building the
   * emitter forced the question, and a parameter cannot answer it: `ParameterValue` is
   * `number | string | boolean | null`, deliberately, because a parameter is what a
   * **schedule column** and a **tag** read (§14.2, §13.3) — and a pair of points is
   * neither. Encoding a wall's ends as `startX`/`startY`/`endX`/`endY` would put four
   * meaningless columns in every wall schedule.
   *
   * **This is the conventional BIM split, and it is the right one:** *Length* is a parameter, derived
   * from the location line; the location line is geometry the element owns. §3.3 backs
   * it — "push a wall's end" *edits the location line's endpoint*, which is a
   * first-class thing to edit rather than a number to type.
   *
   * ⚠ **Still not the emitted geometry.** This is the element's *input* — one curve a
   * person drew. What `solve.ts` emits from it is many entities, and those are
   * `generatedBy` this element (B2, B3). Confusing the two is how the element layer
   * would collapse into the entity layer.
   *
   * Absent for an element that is positioned entirely by its host — a door's position
   * along its wall is a parameter, because it genuinely is a number.
   */
  location?: ElementCurve;
  /** Instance-level values. Type-level values live on the type (§1.2). */
  parameters: Parameters;
  /**
   * Set when this element was released from an assembly or converted from a mass, and
   * only for provenance.
   *
   * ⚠ Provenance is NOT a host: a wall created from a mass face is *associated* to it
   * (B16) and that association lives in the dependency graph, not here. This field
   * exists so a properties palette can say where something came from.
   *
   * ⚠ **And it is NOT `massAssociation` either — the two are deliberately separate**,
   * see the note there.
   */
  readonly derivedFrom?: ElementId;
  /**
   * The live link to the mass face this element follows (spec.md §3.6, plan.md B16).
   *
   * Absent for everything not created from a mass face, and **cleared by detaching**
   * while `derivedFrom` stays — which is the whole reason these are two fields rather
   * than one. §3.6: detaching *"leaves an ordinary wall that no longer follows the
   * mass"*. Afterwards both facts are true and they are different facts:
   *
   * | | after conversion | after detaching |
   * |---|---|---|
   * | `derivedFrom` — where it CAME from, history, never cleared | the mass | the mass |
   * | `massAssociation` — what it FOLLOWS, live, breakable | the mass face | absent |
   *
   * Collapsing them would force a choice between a properties palette that forgets where
   * a wall came from, and a detach that does not actually detach.
   */
  massAssociation?: MassAssociation;
  /**
   * Which assembly placement this element is a part of (spec.md §1.7, plan.md B15).
   *
   * ⚠ **Absent for every ordinary element, and absent again after §1.7's `DETACH`** — which is
   * what *"releases its parts as ordinary elements, keeping their own types"* means. A released
   * wall is a wall; only the relationship goes.
   *
   * ⚠ **This is a THIRD link field beside `derivedFrom` and `massAssociation`, and the three
   * answer different questions.** `derivedFrom` is history and is never cleared;
   * `massAssociation` is a live link to a mass FACE; this is membership of a placement. Merging
   * any two would force a choice between forgetting where something came from and a detach that
   * does not detach — the same argument `element.ts` already makes for the first two.
   */
  assembly?: AssemblyMembership;
}

/**
 * What ties an element to the mass face it follows (spec.md §3.6).
 *
 * ⚠ **The association is the point, not the conversion.** §3.6: *"massing that gets
 * thrown away when real modelling starts is a sketch; massing the building follows is a
 * design method."* An unassociated one-time conversion would be the sketch.
 */
export interface MassAssociation {
  readonly massId: ElementId;
  /** Which face — an index into the mass footprint's edges, in the footprint's own order. */
  readonly faceIndex: number;
  /**
   * How many faces the mass had when this element was made.
   *
   * ⚠ **This is what makes "a change the element cannot follow" detectable rather than
   * silent.** A footprint whose points move keeps its face count, so face 2 is still the
   * face that was picked and the wall follows it. A footprint that gains or loses a point
   * renumbers every face after the change — so face 2 is now a *different* face, and
   * following it would move a wall to somewhere nobody chose.
   *
   * §3.6 is explicit that this is the alternative to avoid: *"silently producing something
   * arbitrary produces a building nobody authored."* Without this field the wrong-face case
   * is indistinguishable from the right one.
   */
  readonly faceCount: number;
}

/** Elements in a stable order. Deterministic — invariant 11. */
export function sortedElements(elements: readonly Element[]): Element[] {
  return [...elements].sort(
    (a, b) =>
      a.level.localeCompare(b.level) ||
      a.category.localeCompare(b.category) ||
      a.id.localeCompare(b.id),
  );
}

/** Everything hosted by `id`, directly. Deleting a host consults this (§5.4). */
export function hostedBy(elements: readonly Element[], id: ElementId): Element[] {
  return elements.filter((e) => e.host.kind === "element" && e.host.id === id);
}

/**
 * The message a host deletion owes the user (spec.md §5.4).
 *
 * ⚠ **This is an Event, not an issue** (§0.6, B17). It is shown at the moment and is
 * *not filed*, because nothing is left to fix — the model is correct and undo is the
 * remedy. Filing it would put a resolved thing in a register of unresolved ones.
 */
export function hostDeletionReport(hosted: readonly Element[]): string | null {
  if (!hosted.length) return null;
  const byCategory = new Map<string, number>();
  for (const e of hosted) byCategory.set(e.category, (byCategory.get(e.category) ?? 0) + 1);
  const parts = [...byCategory.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cat, n]) => tPlural("bim.plural.hostedCount", n, { category: cat }));
  return `Deleted with it: ${parts.join(", ")}. Undo restores both.`;
}
