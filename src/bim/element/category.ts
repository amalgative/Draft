/**
 * Categories (spec.md §1.1).
 *
 * **NEW in Build.** A category is *what kind of thing* an element is — the coarsest
 * semantic fact in the model, and the one every other subsystem reads.
 *
 * ⚠ **The set is FIXED and users do not add to it.** That looks restrictive and is
 * the opposite: category drives schedules, view filters, join rules and interop, so
 * a user-invented category would be invisible to all four. What users extend instead
 * is **types** (§1.2) and **custom parameters** (§1.3), both of which every one of
 * those four already understands.
 *
 * ⚠ **"Fixed" means fixed against USERS, not against the spec.** `roofTrim` was added on
 * 2026-07-31 because §6.2 named fascias, soffits and gutters and §1.1 had nowhere to put them
 * — a **decision the user took**, recorded in `spec.md` §1.1. The bar it had to clear is the
 * one this comment sets: a thing schedules, filters, hosts and exports differently from
 * everything already here. Reaching for a new category to avoid writing a type is the move
 * this note exists to refuse.
 *
 * ⚠ **Nothing anywhere infers a category from a shape** (invariant 2). A box is not
 * a column because it is tall and thin. If the model does not say, the model does not
 * know — and this file is the only place that says.
 */

/**
 * Every category, in spec.md §1.1's order.
 *
 * `mass` is here and is the one whose geometry is **authored** rather than derived
 * (plan.md B16, spec.md §3.6). It is not an oversight and it is not an exception to
 * §0.2 — see B16 before changing anything about it.
 */
export const CATEGORIES = [
  "wall",
  "floor",
  "roof",
  "ceiling",
  "column",
  "beam",
  "brace",
  "foundation",
  "door",
  "window",
  "opening",
  "stair",
  "ramp",
  "railing",
  "curtainWall",
  "room",
  /**
   * §6.2's fascias, soffits, gutters and barge boards — **added 2026-07-31, on the user's
   * call, and it is a §1.1 SPEC CHANGE rather than an implementation detail.**
   *
   * ⚠ **§6.2 named these and §1.1 had nowhere to put them.** The alternative was
   * `genericModel`, which is exactly what §1.1's own warning describes: a schedule could not
   * tell a fascia from any other generic model, so a fascia schedule — a real drawing-set item
   * — and a takeoff by material both become impossible.
   *
   * ⚠ **ONE category, not three.** Which trim it is (fascia / soffit / gutter) is a **type**,
   * the way *"1200×2100 flush door"* is a type of `door` — because §1.2's type mechanism is
   * what §1.1 says users should extend, and three categories would invite a fourth the first
   * time somebody wanted a barge board.
   */
  "roofTrim",
  "genericModel",
  "mass",
] as const;

export type Category = (typeof CATEGORIES)[number];

const CATEGORY_SET: ReadonlySet<string> = new Set<string>(CATEGORIES);

export function isCategory(value: string): value is Category {
  return CATEGORY_SET.has(value);
}

/** Display names. Kept beside the set so a new category cannot ship unlabelled. */
export const CATEGORY_LABELS: Record<Category, string> = {
  wall: "Wall",
  floor: "Floor",
  roof: "Roof",
  ceiling: "Ceiling",
  column: "Column",
  beam: "Beam",
  brace: "Brace",
  foundation: "Foundation",
  door: "Door",
  window: "Window",
  opening: "Opening",
  stair: "Stair",
  ramp: "Ramp",
  railing: "Railing",
  curtainWall: "Curtain wall",
  room: "Room",
  roofTrim: "Roof trim",
  genericModel: "Generic model",
  mass: "Mass",
};

/**
 * Categories that must be hosted BY ANOTHER ELEMENT rather than by a datum
 * (spec.md §1.5, §5.1).
 *
 * A door has no meaning without the wall it cuts; a wall on a level is complete. So
 * this is not "may be hosted" — every element is hosted (invariant 4) — it is
 * "whose host must be an element".
 */
export const ELEMENT_HOSTED: ReadonlySet<Category> = new Set<Category>([
  "door",
  "window",
  "opening",
  // §6.2: fascias, soffits and gutters are *"hosted on roof edges and follow them"* — a fascia
  // with no roof is not a shorter fascia, it is nothing at all.
  "roofTrim",
]);

/**
 * ⚠ **`railing` was in the set above until 2026-07-31 and had to come out**, which is worth the
 * note because it looks like a relaxation and is a correction.
 *
 * §7.3 hosts a railing on *"a stair, a ramp, a floor edge **or a sketched path**"*. The first
 * three are elements; the fourth is not. A railing round a terrace, drawn as a path on a level,
 * is a perfectly ordinary thing and this set made it unaddable — `refuseHost` turned it away for
 * hosting on a level, which is what invariant 4 asks of it.
 *
 * ⚠ **Nothing floats, and nothing here says otherwise.** Invariant 4's requirement is a datum
 * **or** another element; this set is the narrower claim *"an element, specifically"*, and a
 * railing does not meet it. The three that do all share a property a railing lacks: a door with
 * no wall, an opening with no host and a fascia with no roof are not shorter versions of
 * themselves, they are nothing at all.
 */


/**
 * Categories whose geometry is AUTHORED rather than derived from parameters
 * (plan.md B16).
 *
 * ⚠ **`mass` is the only member, and that is the line B16 draws.** A second entry
 * here is a decision about the product, not a convenience — read B16 first. Every
 * other element's shape is a consequence of its parameters, which is what makes
 * §0.2's promise ("every direct gesture is a parameter edit") true.
 */
export const AUTHORED_GEOMETRY: ReadonlySet<Category> = new Set<Category>(["mass"]);

/**
 * Whether a category takes part in schedules and quantity takeoff (spec.md §14).
 *
 * ⚠ **A mass schedules only as gross volume and area and never as a building
 * element** (§3.6) — it is excluded here so that "count the doors" cannot ever
 * return a mass, and so a takeoff cannot price a shape that nobody has decided is
 * anything yet.
 */
export function schedulesAsBuildingElement(category: Category): boolean {
  return category !== "mass";
}
