import { describe, expect, it } from "vitest";
import { LOST_KEYS, lossKeyStatus } from "@amalgative/geometry-kernel";
import { STEP_LOSS } from "./importFormats";
import { CATALOG } from "../../i18n/catalog";
import { languageDef } from "../../i18n/locales";

/**
 * ⛔⛔ **EVERY LOSS KEY THE KERNEL CAN PUT IN `report.lost` HAS A DRAFT SENTENCE.**
 *
 * The kernel's pin move to `73ec76e` (2026-09-23) added `step.lost.looseGeometry`
 * — geometry the file carries outside every body, a wireframe or construction
 * curves, which the reader does not import. **Nothing in Draft enumerated the
 * kernel's loss keys**, so the addition arrived without a single test going red,
 * and on `nist-ftc-06-inch.stp` (its `GEOMETRIC_CURVE_SET` #95, 107 curves) the
 * drafter was told *"Draft cannot read nist-ftc-06-inch.stp:
 * step.lost.looseGeometry."* — `stepUnmapped`, at error severity, naming a raw
 * kernel identifier, about a file Draft HAD read and placed.
 *
 * ⚠ The kernel's hand-off notes to Draft named the failure (they are internal and
 * not in its public repository, 2026-10-18; the point is restated here so it does
 * not depend on them): *"additive"* means
 * nothing was removed, not that no consumer breaks. A consumer that SWITCHES on
 * the keys it knows survives an addition; one that must say something for every
 * key does not, and `stepLoss` is the second kind with a fallback in place of a
 * guard. This is the guard.
 *
 * ⚠⚠ **Both directions.** Draft once mapped `step.lost.unitNotApplied` after the
 * kernel had deleted it (see the note above `STEP_LOSS`), so a mapped key that
 * is no longer LIVE is a failure too — `lossKeyStatus` is the kernel's own
 * answer to that question.
 */
describe("⛔ the kernel's loss keys and Draft's sentences for them", () => {
  it.each([...LOST_KEYS])("⛔⛔ %s is mapped to a Draft sentence", (key) => {
    const mapped = STEP_LOSS[key];
    expect(mapped, `${key} is not in STEP_LOSS — a drafter would see stepUnmapped`).toBeDefined();
    expect(CATALOG[mapped], `${key} maps to ${mapped}, which the catalogue lacks`).toBeTruthy();
  });

  /**
   * ⚠ French is Draft's one real translation, so a sentence that reaches only
   * English leaves a French drafter with an English line in a French session.
   */
  it.each([...LOST_KEYS])("⚠ %s has a French sentence too", (key) => {
    const mapped = STEP_LOSS[key];
    expect(languageDef("fr-FR").overlay[mapped], `${mapped} has no French`).toBeTruthy();
  });

  it("⚠⚠ and nothing Draft maps has been retired or never existed", () => {
    for (const key of Object.keys(STEP_LOSS)) {
      expect(lossKeyStatus(key), `${key} is mapped but the kernel does not emit it`).toBe("live");
    }
  });

  /**
   * ⚠ A bare key, with no count: the kernel's `lost` list carries names only,
   * and `stepLoss` passes `{file}` and nothing else — so a `{count}` in this
   * sentence would render literally.
   */
  it("⚠ the loose-geometry sentence names no number the kernel does not supply", () => {
    const en = CATALOG["fileImport.lost.stepLooseGeometry"];
    expect(en).not.toMatch(/\{(?!file\})[^}]*\}/);
    expect(en).not.toMatch(/\d/);
  });
});
