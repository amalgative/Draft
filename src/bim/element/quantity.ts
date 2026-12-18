/**
 * Quantities (spec.md §14.3) — **Phase 5, slice 1.**
 *
 * > *"Material takeoff by layer: a wall type's blockwork core and its plaster finishes are
 * > **separate quantities from one element**, which is exactly why layer function (§4.2) is
 * > modelled rather than drawn."*
 *
 * ⚠⚠ **§14.3's SHARP CLAUSE, and the one thing this module exists to make impossible to get
 * wrong:** *"Quantities state their basis. A wall's area is its centre-line area, its
 * finish-face area, or its net area after openings — three different numbers, and a takeoff that
 * does not say which one it is is not usable for pricing."*
 *
 * So **every quantity here carries its basis as a value**, not as documentation. A caller cannot
 * obtain a number without also obtaining the sentence that says what it measures — which is the
 * only shape that survives being copied into a spreadsheet.
 *
 * ⚠ **This is the third place in the codebase to state a basis** — §8's curtain wall quantities
 * and §9.1's room area were the first two, and all three exist because a number whose definition
 * is in a comment is a number somebody will price the wrong way.
 */

import type { Element } from "./element";
import type { ElementModel } from "./model";
import { LAYERS_PARAMETER, resolvedStack } from "./wallType";
import { openingsIn } from "./opening";
import { wallHeight } from "./solve";

/**
 * §14.3's three area bases, named exactly as the clause names them.
 *
 * ⚠ **A closed set, and a takeoff names one.** There is deliberately no "default" — the whole
 * point of the clause is that three different numbers exist and picking silently is the failure.
 */
export const AREA_BASES = ["centreLine", "finishFace", "netOfOpenings"] as const;

export type AreaBasis = (typeof AREA_BASES)[number];

export const AREA_BASIS_TEXT: Readonly<Record<AreaBasis, string>> = {
  centreLine: "measured on the wall's CENTER LINE, gross — no deduction for openings",
  // ⚠⚠ **It says what it does NOT yet account for, and that is the point of a basis.** A
  // finish-face run differs from a centre-line one only AT A JOIN, where the outer face runs past
  // the corner — and the join solver's footprint is not read here yet. For an unjoined wall the
  // two are identical and this number is exact; in a corner it is short by the wall's own
  // thickness. Saying so is what §14.3 asks for; quietly returning the centre-line number under a
  // finish-face label is precisely the takeoff it calls unusable.
  finishFace:
    "measured on the FINISH FACE, gross — no deduction for openings. ⚠ NOT yet adjusted for the " +
    "extra run at a join, so it is exact only for an unjoined wall",
  netOfOpenings: "measured on the wall's CENTER LINE, NET of openings",
};

/** One line of a takeoff. ⚠ `basis` travels with the number, always. */
export interface Quantity {
  readonly elementId: string;
  readonly category: string;
  /** The layer's material, or the element's type name where it has no layers. */
  readonly material: string;
  /** §4.2's function — what §14.3 means by separating a core from its finishes. */
  readonly function: string | null;
  readonly length: number;
  readonly area: number;
  readonly volume: number;
  readonly basis: AreaBasis;
  /** The sentence a spreadsheet has to carry. */
  readonly basisText: string;
}

/**
 * §14.3's takeoff for one wall, **one line per LAYER**.
 *
 * ⚠⚠ **Per layer, not per wall, and that is the clause's own reason for existing**: a blockwork
 * core and its plaster finishes are different materials at different rates, and a single "wall
 * volume" cannot be priced. It is also why §4.2 models layer *function* rather than drawing it.
 *
 * ⚠ **`netOfOpenings` deducts each opening's OWN size — head minus sill, not the wall's full
 * height.** Treating every opening as full-height takes a 1200 window out as 2400, which is the
 * kind of error that makes a takeoff read low and a wall order read high.
 *
 * ⚠ **Every layer deducts the same opening in full, and that is right rather than a shortcut**:
 * a door removes the whole build-up, so the brick, the block and the plaster each lose that area.
 * Sharing the deduction between them by thickness would leave two thirds of a doorway priced.
 */
export function wallQuantities(
  model: ElementModel,
  element: Element,
  basis: AreaBasis,
): Quantity[] {
  const loc = element.location;
  if (!loc || loc.kind !== "line") return [];
  const length = Math.hypot(loc.end.x - loc.start.x, loc.end.y - loc.start.y);
  if (!(length > 1e-9)) return [];

  const type = model.type(element.typeId);
  const { layers } = resolvedStack(type?.values[LAYERS_PARAMETER] ?? null, type?.values["thickness"] ?? null);
  if (!layers.length) return [];
  const height = wallHeight(model, element);

  // §5.1's openings — computed once, because every layer deducts the same hole.
  let openArea = 0;
  if (basis === "netOfOpenings") {
    for (const o of openingsIn(model, element)) {
      // ⚠ Head MINUS sill, not the wall's height — a window deducts its own opening, and
      // treating every opening as full-height would take a 1200 window out as 2400.
      const w = Math.max(0, o.to - o.from);
      const h = Math.max(0, o.head - o.sill);
      openArea += w * h;
    }
  }

  const out: Quantity[] = [];
  for (const layer of layers) {
    // ⚠ **Every layer takes the wall's own run, and that is exact for a STRAIGHT wall only.**
    // A layer sits at its own offset from the centre line, so on a CURVED wall the outer leaf
    // genuinely runs further than the inner one — and `location.kind === "line"` is the only
    // case that reaches here, because an arc wall does not draw yet. **The day it does, this is
    // the line that needs the radius**, and until then pretending the offset mattered would be a
    // calculation dressed up as one.
    const gross = length * height;
    const area = basis === "netOfOpenings" ? Math.max(0, gross - openArea) : gross;

    out.push({
      elementId: element.id,
      category: element.category,
      material: layer.material,
      function: layer.function,
      length,
      area,
      // ⚠ **Volume is THIS layer's area × THIS layer's thickness**, so it is net exactly when
      // the area is. A volume and an area from one takeoff line that disagreed about whether a
      // door exists is the inconsistency §14.3's clause is about.
      volume: area * layer.thickness,
      basis,
      basisText: AREA_BASIS_TEXT[basis],
    });
  }
  return out;
}

/**
 * §14.3 across the model, for one category.
 *
 * ⚠ **Grouped by MATERIAL and FUNCTION**, which is the pair §14.3 separates: *"a wall type's
 * blockwork core and its plaster finishes are separate quantities from one element."* Grouping
 * by material alone would merge a plaster skim used as a finish with the same plaster used as a
 * substrate, and they are priced differently.
 */
export function takeoff(
  model: ElementModel,
  category: string,
  basis: AreaBasis,
): {
  lines: { material: string; function: string | null; count: number; length: number; area: number; volume: number }[];
  basis: AreaBasis;
  basisText: string;
} {
  const by = new Map<string, { material: string; function: string | null; count: number; length: number; area: number; volume: number }>();
  for (const element of model.elementsOfCategory(category as never)) {
    for (const q of wallQuantities(model, element, basis)) {
      const key = `${q.material}\0${q.function ?? ""}`;
      const row = by.get(key) ?? { material: q.material, function: q.function, count: 0, length: 0, area: 0, volume: 0 };
      row.count += 1;
      row.length += q.length;
      row.area += q.area;
      row.volume += q.volume;
      by.set(key, row);
    }
  }
  return {
    lines: [...by.values()].sort(
      (a, b) => a.material.localeCompare(b.material) || String(a.function).localeCompare(String(b.function)),
    ),
    basis,
    basisText: AREA_BASIS_TEXT[basis],
  };
}
