/**
 * §10's BEAMS — **Phase 6, slice 2.**
 *
 * > §10: *"Beams — drawn between **columns, grids or points**, with a section type, a level and an
 * > offset. Beam systems fill a bay from a spacing rule."*
 *
 * ⚠⚠ **A beam END is a REFERENCE, not a coordinate**, and that is the same clause §10 applies to
 * columns one bullet earlier. A beam between two columns **follows them** — and because a column
 * follows its grid intersection, moving grid B moves the columns on it *and* the beams between
 * them. That chain is what a structural model is for; a beam storing two points would draw
 * correctly on the day it was placed and be wrong after the first grid move, silently.
 *
 * ⚠ **Three end kinds, because §10 names three** — a column, a grid intersection, a point. A
 * point end is a real requirement (a trimmer beam lands mid-span, on nothing) and it is the one
 * kind that cannot follow anything; that is a property of what was asked for, not a shortcut.
 *
 * ⚠⚠ **The OFFSET places the TOP of the beam, and §10 does not say which face.** *Top of steel*
 * is the number a structural drawing carries, and a beam at offset 0 then hangs directly beneath
 * the level it supports — which is what a beam under a slab actually does. Decided here and
 * recorded rather than left to be inferred from the arithmetic. ⚠ A structural engineer reading a
 * different convention out of a model is the expensive kind of ambiguity, so it is also in the
 * `BEAM` command's echo.
 *
 * ⚠ **Beam SYSTEMS are not built** — §10's second sentence, *"beam systems fill a bay from a
 * spacing rule"*. Recorded in `ROADMAP.md`. ⚠ When they are, note that §8's curtain walls
 * *deliberately did not reuse* §7.3's railing spacing rules even though the arithmetic matched;
 * whether a beam system is a third copy or the moment to share one is a decision, not a detail.
 */

import type { ElementModel } from "./model";
import type { Element } from "./element";
import type { Point } from "../../engine/geometry/vec";
import { columnAt, gridIntersection } from "./column";

/** §10's *"between columns, grids or points"*. */
export type BeamEnd =
  | { readonly kind: "column"; readonly columnId: string }
  | { readonly kind: "grids"; readonly gridA: string; readonly gridB: string }
  | { readonly kind: "point"; readonly at: Point };

export const END_A_PARAMETER = "endA";
export const END_B_PARAMETER = "endB";
/** §10's *"a level and an offset"*. Positive is up. See the header on which face it places. */
export const OFFSET_PARAMETER = "offset";

export const SECTION_WIDTH_PARAMETER = "sectionWidth";
export const SECTION_DEPTH_PARAMETER = "sectionDepth";
export const MATERIAL_PARAMETER = "material";

/**
 * A starting section, in millimetres — a 203×133 UB is a small universal beam.
 *
 * ⚠ **A STARTING NUMBER, not a structural claim**, exactly as §10's column section is: nothing
 * here checks a section against a span or a load, and §10's analytical model is `[OPEN]`.
 */
export const DEFAULT_SECTION = { width: 133, depth: 203 } as const;

export interface BeamSection {
  readonly width: number;
  readonly depth: number;
}

export function beamSection(model: ElementModel, element: Element): BeamSection {
  const values = model.type(element.typeId)?.values ?? {};
  const num = (key: string, fallback: number): number => {
    const v = values[key] ?? element.parameters[key];
    return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
  };
  return {
    width: num(SECTION_WIDTH_PARAMETER, DEFAULT_SECTION.width),
    depth: num(SECTION_DEPTH_PARAMETER, DEFAULT_SECTION.depth),
  };
}

/** Read an end back off the element. ⚠ Stored as JSON, because it is a small union. */
export function readEnd(element: Element, key: string): BeamEnd | null {
  const raw = element.parameters[key];
  if (typeof raw !== "string" || !raw) return null;
  try {
    const parsed = JSON.parse(raw) as BeamEnd;
    if (parsed?.kind === "column" && typeof parsed.columnId === "string") return parsed;
    if (parsed?.kind === "grids" && typeof parsed.gridA === "string" && typeof parsed.gridB === "string") {
      return parsed;
    }
    if (parsed?.kind === "point" && typeof parsed.at?.x === "number" && typeof parsed.at?.y === "number") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export const writeEnd = (end: BeamEnd): string => JSON.stringify(end);

/**
 * Where one end of a beam is, or why it is nowhere.
 *
 * ⚠ **A column end resolves through `columnAt`, so it inherits the column's own refusals** — a
 * column whose grids stopped crossing takes the beams on it down with the same sentence, rather
 * than the beam inventing a second explanation for one fact.
 */
export function endAt(
  model: ElementModel,
  end: BeamEnd,
  which: string,
): { at: Point } | { refusal: string } {
  if (end.kind === "point") return { at: end.at };

  if (end.kind === "column") {
    const column = model.element(end.columnId);
    if (!column || column.category !== "column") {
      return {
        refusal: `The beam's ${which} end sits on a column that is no longer there.`,
      };
    }
    const at = columnAt(model, column);
    return "refusal" in at ? { refusal: `The beam's ${which} end: ${at.refusal}` } : at;
  }

  const a = model.grid(end.gridA);
  const b = model.grid(end.gridB);
  if (!a || !b) {
    return {
      refusal: `The beam's ${which} end names a grid that is no longer there.`,
    };
  }
  const at = gridIntersection(a, b);
  return at
    ? { at }
    : {
        refusal:
          `The beam's ${which} end is at grids ${a.name}/${b.name}, which do not cross at a ` +
          `usable angle.`,
      };
}

/** Both ends, or the first reason there are not two. */
export function beamRun(
  model: ElementModel,
  element: Element,
): { a: Point; b: Point; length: number } | { refusal: string } {
  const endA = readEnd(element, END_A_PARAMETER);
  const endB = readEnd(element, END_B_PARAMETER);
  if (!endA || !endB) {
    return { refusal: `Beam ${element.id} has no two ends to run between.` };
  }
  const a = endAt(model, endA, "first");
  if ("refusal" in a) return a;
  const b = endAt(model, endB, "second");
  if ("refusal" in b) return b;

  const length = Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y);
  if (!(length > 1e-9)) {
    // ⚠ Two ends resolving to ONE point is the case a grid move creates — two columns pushed onto
    // each other. A zero-length beam is not a short beam.
    return {
      refusal:
        `Beam ${element.id} has both ends in the same place — a beam of zero ` +
        `length is not a shorter beam.`,
    };
  }
  return { a: a.at, b: b.at, length };
}

/**
 * The elevation of the beam's SOFFIT — its underside.
 *
 * ⚠ The offset places the **top** (see the header), so the box, which is built upward from its
 * base, starts a section depth below it.
 */
export function beamSoffit(model: ElementModel, element: Element): number {
  const base = model.level(element.level)?.elevation ?? 0;
  const raw = element.parameters[OFFSET_PARAMETER];
  const offset = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
  return base + offset - beamSection(model, element).depth;
}
