import { tPlural } from "../../i18n/t";
import type { Point } from "../geometry/vec";
import type { Loop } from "../hatch/clip";
import { DEFAULT_APPEARANCE, type SolidEntity } from "./entity";
import { profileBase } from "./profile";
import { toLocal, toWorld, type RegionSource } from "./solid";
import { DETACHED_PROFILE } from "../geometry/transform";

/**
 * §16.11's BOUNDED AREA — a solid made from the region a click falls inside,
 * rather than from an object.
 *
 * **The gap that most limited PRESSPULL**, and the reason is a fact about
 * drawings rather than about the command: a plan drawn as overlapping walls has
 * rooms, and not one of them is a closed outline any command can be handed. The
 * search that finds one is §7.6's, already built for HATCH, and §16.11's note
 * said so — "what remains is wiring".
 *
 * Its own module rather than a branch inside PRESSPULL, for the reason
 * `profile.ts` states about itself: two callers must give the same answer and
 * must not be able to disagree. The COMMAND builds the solid, and the
 * ASSOCIATIVITY PASS re-derives it; if those ever diverged, a region would be
 * massed one shape at creation and another at every regenerate.
 */

/**
 * Close a loop for storage.
 *
 * §7.6's arrangement returns faces WITHOUT a repeated closing point — the
 * closing edge is implied, and leaving it in makes one edge of every face
 * degenerate. Every solid cache in §16.9 wants the opposite convention, because
 * the sweep walks `i, i+1` pairs and a loop that merely returns near its start
 * leaves a hairline slit down the side of the body. The two conventions are each
 * right where they are; this is the one line between them.
 */
export function closeLoop(loop: readonly Point[]): Point[] {
  const out = loop.map((p) => ({ x: p.x, y: p.y }));
  const first = out[0];
  const last = out[out.length - 1];
  if (!first || (first.x === last.x && first.y === last.y)) return out;
  out.push({ ...first });
  return out;
}

/**
 * Where a region extrusion's stored click is in the world now.
 *
 * The inverse of what `regionSolid` stores, and the pass that re-runs the search
 * has to ask it every time: `at` moves when the solid does.
 */
export function regionPick(at: Point, rotation: number, region: RegionSource): Point {
  return toWorld(at, rotation, [region.pick])[0];
}

/**
 * The solid a bounded region makes.
 *
 * It is an EXTRUSION and not a fifth kind of body, which is §16.11's "a
 * composition of the operations above" holding for this half too: pressing it
 * again moves the same `height` parameter, its plan outline is the same cached
 * loop, and every transform, boolean and visual style already knows what it is.
 * What differs is only where the loop comes back from.
 *
 * **Appearance comes from the ACTIVE layer**, where an ordinary extrusion
 * inherits its profile's. There is nothing to inherit from: the boundary is
 * several objects that may sit on several layers, and picking one of them would
 * be arbitrary in a way a drafter could not predict.
 *
 * **No ELEVATION is set here**, and that is deliberate rather than an omission.
 * §16.8's current elevation is stamped by `ctx.commit`, on the one path every
 * new entity takes — and setting it here as well would be a second reading of
 * the same rule, which a mutation pass showed is not even an equivalent one:
 * the session measures `constructionElevation`, so a UCS whose origin has been
 * lifted off its own plane contributes, and a plain `currentElevation` here
 * would quietly disagree with every other draw command. An ordinary EXTRUDE
 * does carry an elevation explicitly, because it inherits its PROFILE's rather
 * than taking the current one.
 */
export function regionSolid(
  id: string,
  loop: readonly Point[],
  height: number,
  layerId: string,
  pick: Point,
  sourceIds: readonly string[],
): SolidEntity {
  const closed = closeLoop(loop);
  const at = profileBase(closed);
  return {
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    at,
    rotation: 0,
    primitive: {
      kind: "extrusion",
      // Detached in the literal sense the constant means — there is no one
      // object to point at, and `region` below is what stands in its place.
      // Nothing ever READS this field on a region extrusion: both the
      // dependency edge and the regenerate take the region branch ahead of it.
      // It is the named constant rather than any other dangling string because
      // a copy normalises it to this anyway, and one value for "no source" is
      // what stops a later reader inventing a second meaning for a second one.
      profileId: DETACHED_PROFILE,
      loop: toLocal(at, 0, closed),
      height,
      region: {
        pick: toLocal(at, 0, [pick])[0],
        sourceIds: [...sourceIds],
      },
    },
  };
}

/**
 * How a region's ISLANDS are reported, since an extrusion cannot express one.
 *
 * §16.11 already settled what happens — "a profile with a HOLE is not
 * expressible. One loop makes one solid, so a courtyard plan extrudes as if it
 * were solid" — so the only open question was whether to say so. Saying so:
 * a column standing in the middle of a room is exactly the case, and a drafter
 * who is not told has massed straight through it.
 */
export function islandNote(islands: readonly Loop[]): string | null {
  if (!islands.length) return null;
  const n = islands.length;
  return (
    // ⚠ ONE key per plural form, whole sentences. The old text pluralised the
    // noun AND the verb by hand and then said "Press the island separately"
    // after counting several — singular advice under a plural count.
    tPlural("region.note.islands", n)
  );
}
