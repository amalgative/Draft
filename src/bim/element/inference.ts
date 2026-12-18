/**
 * Inference (spec.md §3.2) — *"direct modeling's real contribution"*.
 *
 * **NEW in Build.** The cursor infers alignment to existing model geometry **and says what it
 * inferred**.
 *
 * ⚠ **The label is not decoration, it is the feature.** §3.2: *"an unlabelled snap is a guess
 * the user has to verify by measuring afterwards."* Every candidate below carries a sentence a
 * drafter can read at the cursor — "on wall face", "aligned to grid C" — and a candidate that
 * could not describe itself would not be worth offering.
 *
 * ⚠ **Inference is BEYOND object snap, not instead of it** (§3.2's first line), and the caller
 * enforces the precedence: an object snap is an exact hit on real geometry, while an inference
 * is an alignment the drafter may or may not have meant. **Snap wins.** Letting an inference
 * override a snapped endpoint would make precise picking unreliable, which is the one thing a
 * CAD tool cannot afford.
 *
 * ⚠ **It reads the MODEL, not the drawing.** "Aligned to grid C" needs to know that line is
 * grid C — a name Draft's entity layer does not have and must never have (B2). That is why
 * this lives in `element/` and takes an `ElementModel`.
 */

import { dist, type Point } from "../../engine/geometry/vec";
import type { ElementModel } from "./model";
import { readLayers, totalThickness, LAYERS_PARAMETER } from "./wallType";

/** What kind of alignment was inferred. Ordered by how strongly it should win. */
export type InferenceKind =
  /** The point lies on a wall's face line. */
  | "onFace"
  /** Level with a grid line, in x or in y. */
  | "grid"
  /** Along the continuation of a wall's location line, past its end. */
  | "extension"
  /** Level with an element's endpoint, in x or in y. */
  | "alignedToEnd"
  /** Square to a wall, from the point being measured from. */
  | "perpendicular"
  /** Parallel to a wall, from the point being measured from. */
  | "parallel";

export interface Inference {
  readonly kind: InferenceKind;
  /** The constrained point — what the command receives if this wins. */
  readonly point: Point;
  /** ⚠ Shown at the cursor. §3.2 requires it; a candidate without one is not offered. */
  readonly label: string;
  readonly labelKey?: string;
  /**
   * A line to draw so the alignment is visible, not merely asserted.
   *
   * Two points in world space. A drafter who is told "aligned to grid C" and cannot see *which*
   * line that is has been given a claim rather than a guide.
   */
  readonly guide: readonly [Point, Point] | null;
  /** What produced it, so a lock can be described and a test can name it. */
  readonly sourceId: string | null;
}

/**
 * Rank, most-wanted first. Ties are broken by how close the cursor already was.
 *
 * ⚠ **`onFace` outranks the alignments** because it is a statement about where the cursor
 * *is*, while the others are statements about what it *lines up with* — and a drafter tracing a
 * wall face means that face far more often than they mean a distant grid that happens to share
 * an ordinate.
 */
const RANK: Record<InferenceKind, number> = {
  onFace: 0,
  extension: 1,
  perpendicular: 2,
  parallel: 3,
  grid: 4,
  alignedToEnd: 5,
};

/** A wall's two face lines, in world space. */
function wallFaces(model: ElementModel, elementId: string): [Point, Point][] {
  const element = model.element(elementId);
  const loc = element?.location;
  if (!element || !loc || loc.kind !== "line") return [];
  const type = model.type(element.typeId);
  const { layers } = readLayers(type?.values[LAYERS_PARAMETER] ?? null);
  const thickness = layers.length
    ? totalThickness(layers)
    : typeof type?.values["thickness"] === "number"
      ? (type.values["thickness"] as number)
      : 200;
  const dx = loc.end.x - loc.start.x;
  const dy = loc.end.y - loc.start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return [];
  const nx = (-dy / len) * (thickness / 2);
  const ny = (dx / len) * (thickness / 2);
  return [
    [
      { x: loc.start.x + nx, y: loc.start.y + ny },
      { x: loc.end.x + nx, y: loc.end.y + ny },
    ],
    [
      { x: loc.start.x - nx, y: loc.start.y - ny },
      { x: loc.end.x - nx, y: loc.end.y - ny },
    ],
  ];
}

/** The nearest point on an infinite line through a and b. */
function projectOnLine(a: Point, b: Point, p: Point): { point: Point; t: number } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return null;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  return { point: { x: a.x + dx * t, y: a.y + dy * t }, t };
}

/**
 * Every inference within `tolerance` of `raw`, best first.
 *
 * `from` is the point being measured from — a rubber band's base — and is what makes
 * perpendicular and parallel meaningful. Without one, those two are simply not offered rather
 * than being guessed from the origin.
 */
export function inferAt(
  model: ElementModel,
  raw: Point,
  tolerance: number,
  from: Point | null = null,
): Inference[] {
  const found: { inf: Inference; distance: number }[] = [];
  const add = (inf: Inference) => found.push({ inf, distance: dist(raw, inf.point) });

  for (const grid of model.grids()) {
    // Level with a grid line, in whichever ordinate the line runs along.
    const vertical = Math.abs(grid.end.x - grid.start.x) < Math.abs(grid.end.y - grid.start.y);
    const ordinate = vertical ? grid.start.x : grid.start.y;
    const off = vertical ? Math.abs(raw.x - ordinate) : Math.abs(raw.y - ordinate);
    if (off <= tolerance) {
      add({
        kind: "grid",
        point: vertical ? { x: ordinate, y: raw.y } : { x: raw.x, y: ordinate },
        label: `aligned to grid ${grid.name}`,
        guide: vertical
          ? [{ x: ordinate, y: raw.y }, { x: ordinate, y: grid.start.y }]
          : [{ x: raw.x, y: ordinate }, { x: grid.start.x, y: ordinate }],
        sourceId: grid.id,
      });
    }
  }

  for (const element of model.elements()) {
    if (element.category !== "wall") continue;
    const loc = element.location;
    if (!loc || loc.kind !== "line") continue;

    // On a wall face.
    for (const [a, b] of wallFaces(model, element.id)) {
      const hit = projectOnLine(a, b, raw);
      if (!hit || hit.t < 0 || hit.t > 1) continue;
      if (dist(raw, hit.point) <= tolerance) {
        add({
          kind: "onFace",
          point: hit.point,
          label: "on wall face",
          labelKey: "bim.infer.onFace",
          guide: [a, b],
          sourceId: element.id,
        });
      }
    }

    // The continuation of the location line, past either end.
    const ext = projectOnLine(loc.start, loc.end, raw);
    if (ext && (ext.t < 0 || ext.t > 1) && dist(raw, ext.point) <= tolerance) {
      add({
        kind: "extension",
        point: ext.point,
        label: "extension of wall",
        labelKey: "bim.infer.extension",
        guide: [ext.t > 1 ? loc.end : loc.start, ext.point],
        sourceId: element.id,
      });
    }

    // Level with an end, in x or y — the alignment that makes walls line up across a plan.
    for (const at of ["start", "end"] as const) {
      const end = loc[at];
      if (Math.abs(raw.x - end.x) <= tolerance) {
        add({
          kind: "alignedToEnd",
          point: { x: end.x, y: raw.y },
          label: "aligned to wall end",
          labelKey: "bim.infer.alignedToEnd",
          guide: [end, { x: end.x, y: raw.y }],
          sourceId: element.id,
        });
      }
      if (Math.abs(raw.y - end.y) <= tolerance) {
        add({
          kind: "alignedToEnd",
          point: { x: raw.x, y: end.y },
          label: "aligned to wall end",
          labelKey: "bim.infer.alignedToEnd",
          guide: [end, { x: raw.x, y: end.y }],
          sourceId: element.id,
        });
      }
    }

    // Square and parallel to a wall, measured from the rubber band's base.
    if (from) {
      const dx = loc.end.x - loc.start.x;
      const dy = loc.end.y - loc.start.y;
      const len = Math.hypot(dx, dy);
      if (len > 0) {
        const ux = dx / len;
        const uy = dy / len;
        for (const [kind, vx, vy, label] of [
          ["parallel", ux, uy, `parallel to wall`],
          ["perpendicular", -uy, ux, `perpendicular to wall`],
        ] as const) {
          const along = (raw.x - from.x) * vx + (raw.y - from.y) * vy;
          const point = { x: from.x + vx * along, y: from.y + vy * along };
          if (dist(raw, point) <= tolerance && Math.abs(along) > tolerance) {
            add({ kind, point, label, guide: [from, point], sourceId: element.id });
          }
        }
      }
    }
  }

  found.sort(
    (a, b) => RANK[a.inf.kind] - RANK[b.inf.kind] || a.distance - b.distance,
  );
  // ⚠ De-duplicated by KIND AND LABEL, not by point: three walls ending on the same ordinate
  // produce three identical "aligned to wall end" offers, and a Tab-cycle through three
  // indistinguishable candidates is worse than one.
  const seen = new Set<string>();
  const out: Inference[] = [];
  for (const { inf } of found) {
    const key = `${inf.kind}|${inf.label}|${Math.round(inf.point.x)}|${Math.round(inf.point.y)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(inf);
  }
  return out;
}

/**
 * Hold the locked inference's LINE while the cursor moves along it (§3.2).
 *
 * *"An inference can be locked by holding a modifier, so an alignment survives the cursor
 * moving away from what produced it."* — so a lock is not "freeze the point", it is "keep the
 * constraint and let the cursor slide". Freezing the point would make the lock useless for its
 * main purpose, which is to travel a known alignment to a distance you choose.
 */
export function applyLock(locked: Inference, raw: Point): Point {
  if (!locked.guide) return locked.point;
  const [a, b] = locked.guide;
  const hit = projectOnLine(a, b, raw);
  return hit ? hit.point : locked.point;
}
