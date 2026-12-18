/**
 * §14.4 / §18.3's quantity link — **the AUTHORED half. Phase 5, slice 3.**
 *
 * > §18.3: *"A quantity becomes a schedule row… the link is live and non-destructive."*
 *
 * ⚠ **Here in `element/` rather than in `io/`, because a link is MODEL STATE**, and `plan.md` §5's
 * dependency rule runs one way: `element` never depends on `io`. The document that crosses the
 * boundary lives in `io/quantityLink.ts` and imports this; the reverse would put the model behind
 * a file format.
 *
 * ⚠⚠ **A link stores WHICH ELEMENTS and WHAT TO MEASURE. It never stores the NUMBER.** That is
 * §14.1's rule about a schedule and B7's about a view, arriving in the one place where a stale
 * copy would reach somebody's price: the value is re-measured from the model every time the link
 * is read. A stored quantity is a second copy of the model that goes quiet when they disagree —
 * and §18.3's whole promise is that they never quietly do.
 */

import { AREA_BASES, type AreaBasis } from "./quantity";

/**
 * What a link measures — §18.3's *"volume, area, length, count"* and no others.
 *
 * ⚠ **`count` carries no basis and the other three all do.** §14.3 names three bases for a
 * *measured* quantity; counting elements is not measured and has nothing to state. `linkRefusal`
 * keeps that from being papered over with a default in either direction.
 */
export const LINK_MEASURES = ["volume", "area", "length", "count"] as const;
export type LinkMeasure = (typeof LINK_MEASURES)[number];

/** The unit each measure reports in. ⚠ Metres — the model is in mm and nobody prices a mm³. */
export const MEASURE_UNITS: Readonly<Record<LinkMeasure, string>> = {
  volume: "m³",
  area: "m²",
  length: "m",
  count: "",
};

/**
 * A link, as Build stores it (§18.3).
 *
 * ⚠ **`elementIds` is the identity a Manage row stands on** — §16.2's reason for retargeting that
 * section from Draft to Build is exactly this: *"a volume from Draft is a number with no identity
 * to reconcile against next week."* The identity is what makes the link re-measurable.
 */
export interface QuantityLink {
  readonly id: string;
  /** What a Manage row shows before anybody opens Build. */
  name: string;
  elementIds: string[];
  measure: LinkMeasure;
  /** §14.3's basis. Absent for `count`, required for the rest. */
  basis?: AreaBasis;
}

/**
 * §14.3's rule as a refusal: **a measured quantity without its basis is refused.**
 *
 * ⚠ **Separate from the zod schema on purpose.** A schema can say the field exists; it cannot
 * naturally say *"required, but only for three of the four values"* without a `.refine()` that
 * buries the clause inside a shape check. §14.3 is a sentence about pricing, and it reads better
 * as one.
 */
export function linkRefusal(link: QuantityLink): string | null {
  if (!link.name.trim()) {
    return "A quantity link needs a name — it is what a Manage row shows.";
  }
  if (!link.elementIds.length) {
    return `"${link.name}" stands for no elements — a quantity link is a link to something.`;
  }
  if (link.measure === "count") {
    return link.basis
      ? "A count has no basis: the three bases are ways of MEASURING, and counting is not one."
      : null;
  }
  return link.basis
    ? null
    : `A ${link.measure} must say which basis it is measured on — ${AREA_BASES.join(", ")} ` +
        ". A takeoff that does not say which one it is is not usable for pricing.";
}
