import { describe, expect, it } from "vitest";
import { ANGLE_KEYWORDS, BASE_KEYWORDS, LENGTH_KEYWORDS } from "./unitsCommand";
import type { AngleType, BaseUnit, LengthType } from "../../engine/units/units";

/**
 * ⚠⚠ **EVERY UNIT FORMAT IS SELECTABLE — what survives after the tables were
 * keyed by the type, and what did not.**
 *
 * These tables were `Record<string, LengthType>` until 2026-09-07: the KEY side
 * untyped, so the compiler checked the half that cannot be wrong and a fifth
 * format shipped *listed, documented and unselectable*. They are now
 * `Record<LengthType, string>` and the lookup is derived by inverting them.
 *
 * ⚠ **The refactor changed which of these checks have teeth, and each was
 * re-proven rather than carried over** — *a refactor that quietly makes a test
 * vacuous is worse than one that deletes it.*
 *
 * ```
 * every format has a keyword     -> now ALSO a COMPILE ERROR (proven: removing
 *                                   one gives TS2741 "Property 'fractional' is
 *                                   missing"). Kept: it still catches the
 *                                   DUPLICATE case, which compiles cleanly.
 * every keyword names a real
 *   format                       -> DELETED. Structurally impossible now: the
 *                                   inverted map's values are keys of a typed
 *                                   record. It could only ever pass.
 * no two keywords collide        -> KEPT and MOVED to the source table. Over the
 *                                   INVERTED map it had become vacuous — a
 *                                   collision destroys an entry rather than
 *                                   duplicating one, so `Object.values` of the
 *                                   inversion is unique by construction.
 * ```
 */
const ALL_LENGTH = {
  scientific: true,
  decimal: true,
  architectural: true,
  engineering: true,
  fractional: true,
} satisfies Record<LengthType, true>;

const ALL_ANGLE = {
  degrees: true,
  dms: true,
  radians: true,
  grads: true,
  surveyor: true,
} satisfies Record<AngleType, true>;

const ALL_BASE = {
  unitless: true,
  inches: true,
  feet: true,
  millimeters: true,
  centimeters: true,
  meters: true,
} satisfies Record<BaseUnit, true>;

describe("⚠⚠ every unit format a drafter can be given, a drafter can TYPE", () => {
  const cases: [string, Record<string, true>, Record<string, string>][] = [
    ["length", ALL_LENGTH, LENGTH_KEYWORDS],
    ["angle", ALL_ANGLE, ANGLE_KEYWORDS],
    ["base unit", ALL_BASE, BASE_KEYWORDS],
  ];

  for (const [what, all, keywords] of cases) {
    /**
     * ⚠⚠ **Not redundant with the compile error, and the reason is measured.**
     * Giving two formats the SAME keyword compiles cleanly — the record is still
     * total — and the inversion then silently drops one of them. **That case
     * arrives here, as a format with nothing that selects it.**
     *
     * ⚠ The expected side is `satisfies Record<Type, true>`, so it fails to
     * COMPILE when a member is added rather than being a second hand-written
     * list to forget the same member in.
     */
    it(`every ${what} format is reachable through the inverted lookup`, () => {
      const selectable = new Set(Object.values(keywords));
      const unreachable = Object.keys(all).filter((k) => !selectable.has(k));
      expect(
        unreachable,
        `these ${what} formats exist, are listed, and nothing a drafter types reaches them`,
      ).toEqual([]);
    });

    /**
     * ⚠⚠ **THE CAUSE, where the check above sees only the symptom.**
     *
     * A collision shows up above as *some other* format being unreachable, which
     * sends the reader looking at the wrong entry. This names the two that
     * clash. **Asserted over the INVERTED map's size against the format count**,
     * because the source table is not exported and its own values are what
     * collide — a lookup smaller than the format list means two formats went in
     * and one came out.
     */
    it(`⚠ no two ${what} formats share one keyword`, () => {
      expect(
        Object.keys(keywords).length,
        "two formats were given the same keyword, and the lookup lost one",
      ).toBe(Object.keys(all).length);
    });
  }
});
