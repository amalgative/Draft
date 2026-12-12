import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return { ...actual, readTextFile: vi.fn(async (p: string) => readFileSync(p, "utf8")) };
});

vi.mock("../../io/stepImport", async () => {
  const actual = await vi.importActual<typeof import("../../io/stepImport")>("../../io/stepImport");
  // ⚠ Delegates to the real reader unless a test overrides it. Two of the four
  // outcomes below have no fixture in this repository — see the note on them.
  return { ...actual, readStepBodies: vi.fn(actual.readStepBodies) };
});

import { useSettingsStore } from "../../state/settingsStore";
import { importFormatFor } from "./importFormats";
import { readStepBodies } from "../../io/stepImport";
import { loadKernel } from "../../engine/scene/boolean";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import type { CommandDef } from "../types";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";

/**
 * ⚠⚠ **WHAT DRAFT SAYS WHEN IT WITHHOLDS A BODY — and it said something false.**
 *
 * Measured on `nist-ftc-11-mm.stp`, which meshes **4 of its 6 faces** and has
 * its body withheld under the all-or-nothing rule. The whole of what a drafter
 * saw was:
 *
 * > *"nist-ftc-11-mm.stp was read, but none of its 2 surfaces could be built.
 * > Draft cannot yet read solids from this file."*
 *
 * ⚠ **Two independent falsehoods in one sentence.** Four were built, not none.
 * And the file has six faces, not two — `facesRefused` was being rendered into
 * a slot the sentence calls a total.
 *
 * ⚠⚠ **`step.lost.incompleteBodyWithheld` was in `report.lost` on that very
 * file, carrying exactly the right words, and never reached the screen.** An
 * early `return` under the headline skipped the loss loop entirely. The
 * catalogue's own note beside those keys warns against this in these words:
 * *"withholding the mesh while lying about the count would be the same failure
 * one level down."*
 *
 * ⚠ **No catalogue string was changed to fix it.** The English was right in
 * every case; only which sentence was chosen, and what number it carried.
 */

const FIX = "fixtures/step";
type Said = { text: string; severity?: string };

async function importing(
  file: string,
  drawingUnit?: "inches" | "millimeters",
): Promise<{ said: Said[]; placed: number }> {
  if (drawingUnit)
    useSettingsStore.setState((st) => ({ units: { ...st.units, baseUnit: drawingUnit } }));
  const said: Said[] = [];
  const drawing = new Drawing("d", "D");
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `s${++n}`,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  await importFormatFor("step")!.importFrom(ctx, `${FIX}/${file}`);
  return { said, placed: [...drawing.all()].length };
}

/**
 * ⚠⚠ Everything EXCEPT the units receipt, which is said on every successful
 * read and is not an outcome.
 *
 * ⚠ The tests below assert exact counts on purpose — *"nothing else was said"*
 * is half of what they check — so the receipt is filtered rather than the
 * counts loosened. **Loosening them would stop them catching a second message
 * arriving by accident**, which is what they are for.
 */
const outcomes = (said: Said[]) => said.filter((x) => !x.text.includes("drawn in"));

/** Everything the drafter was told, as one string — so a MISSING line fails. */
const all = (said: Said[]) => said.map((s) => s.text).join(" | ");

describe("⚠⚠ THE RECEIPT — what the file was drawn in, and what it became", () => {
  /**
   * ⚠⚠ **Always, and `info` rather than `error`.** Those look like they conflict
   * with the rule `mtextWrapped` was narrowed for — *a warning firing on
   * everything is one a drafter learns to skip* — and they are answered on
   * different axes. **A fact stated every time is not a warning worn out, it is
   * a receipt.**
   *
   * ⚠ `DEFAULT_UNITS.baseUnit` is inches and most STEP files are millimetres,
   * so the conversion is the ORDINARY path and the sentence describes real work.
   */
  it("⚠⚠ a millimetre file in an inch drawing says BOTH units", async () => {
    const { said } = await importing("box-refkernel.step", "inches");
    const line = said.find((x) => x.text.includes("drawn in"));
    expect(line, `no receipt in: ${all(said)}`).toBeDefined();
    /**
     * ⚠⚠ **EXACT, and in lower case.** This compared `toLowerCase()` and so could
     * not see that the units came out capitalised — *"drawn in Millimeters …
     * converted it to Inches"* — the dropdown form `baseUnitName()` in running
     * text, while the 3DM receipt beside it said *"millimeters"*. Two importers,
     * one sentence, two spellings (the 0.6.4 drive test).
     */
    expect(line!.text).toBe("This file was drawn in millimeters. Draft has converted it to inches.");
  });

  it("⚠ and in French the units are lower case too — they are words in a sentence", async () => {
    setLanguageSource(() => "fr-FR");
    try {
      const { said } = await importing("box-refkernel.step", "inches");
      expect(said.map((s) => s.text)).toContain(
        "Ce fichier a été dessiné en millimètres. Draft l'a converti en pouces.",
      );
    } finally {
      resetLanguageSource();
    }
  });

  it("⛔⛔ and it fires when the units MATCH, which is the whole ruling", async () => {
    /**
     * ⚠⚠ **A conditional sentence makes its own absence meaningful** — and its
     * absence would be the case where nothing seemed to happen, which is
     * exactly when a drafter needs to know a conversion ran. **This is the test
     * that stops somebody "optimising" the message away.**
     */
    const { said } = await importing("box-refkernel.step", "millimeters");
    /**
     * ⚠⚠ **Matched on the NAMED sentence, not on "drawn in".** Both messages
     * contain that phrase, so a version made conditional on the units differing
     * still passed this test — it simply fell through to the factor branch and
     * said *"a unit Draft has no name for, 1 mm"*. **The mutation changed WHICH
     * sentence appeared, and the assertion could not see it.**
     */
    const line = said.find((x) => x.text.includes("drawn in"));
    expect(line, all(said)).toBeDefined();
    expect(line!.text).toContain("millimeters");
    expect(line!.text, "fell through to the factor branch").not.toContain("no name for");
  });

  it("⚠ it is INFO, never an error — nothing went wrong", async () => {
    const { said } = await importing("box-refkernel-inch.step", "inches");
    const line = said.find((x) => x.text.includes("drawn in"));
    expect(line?.severity).toBe("info");
  });

  it("⚠⚠ the unit is NAMED from Draft's table, not from the file's raw token", async () => {
    /**
     * ⛔ The file says `MILLI METRE` — with a space. Rendered raw a drafter
     * reads *"drawn in MILLI METRE"*, which looks like a typo in our software
     * rather than a fact about their file, and is in a language nobody chose.
     */
    const { said } = await importing("box-refkernel.step", "inches");
    const line = said.find((x) => x.text.includes("drawn in"))!;
    expect(line.text).not.toContain("MILLI METRE");
    // ⚠ Not the raw token. Draft's own word is "millimeters", from the table;
    // the file's is "MILLI METRE".
    expect(line.text).toContain("millimeters");
  });
});

beforeAll(async () => {
  // The plan outline is projected by manifold, which is wasm and asynchronous.
  await loadKernel();
});

beforeEach(() => {
  vi.mocked(readStepBodies).mockClear();
});

describe("⚠⚠ a body withheld for incomplete faces SAYS it was withheld", () => {
  /**
   * ⛔ **The file this block was written about no longer withholds.** At kernel
   * 0.0.2 `nist-ftc-11-mm.stp` builds all six faces and is placed, so the
   * withholding sentences are asserted on `partial-body-offset-surface.step`
   * in the block below — which landed BEFORE the pin moved, so they were never
   * unwitnessed. What this file now pins is the other direction: **a body that
   * built whole must not be told it was left out.**
   */
  it("⛔ the file that used to be withheld is now placed, and says nothing of withholding", async () => {
    const { said, placed } = await importing("nist-ftc-11-mm.stp");
    expect(placed, "all six faces build at kernel 0.0.2 — the body must reach the drawing").toBe(1);
    expect(all(said)).not.toContain("A body was left out");
    expect(all(said)).not.toContain("Some faces could not be built");
  });

  it("⚠⚠ and does NOT claim that none of them could be built", async () => {
    /**
     * The regression assertion. Before the fix this read *"none of its 2
     * surfaces could be built"* over four that were, and no other line
     * contradicted it.
     *
     * ⚠ Asserted on the phrase rather than on a key, because the defect was a
     * true sentence being replaced by a false one — a key-level check would
     * have passed on the wrong string just as happily.
     */
    const { said } = await importing("nist-ftc-11-mm.stp");
    expect(all(said)).not.toContain("none of its");
    expect(all(said)).not.toContain("Draft cannot yet read solids from this file");
  });

  it("⚠ and says nothing about a FURTHER body, because none was placed", async () => {
    /**
     * ⚠⚠ The trap in this fix. `stepBodiesDropped` reads *"{count} further body
     * could not be built and was left out"*, and the catalogue names it the
     * MIXED file — both presume something WAS placed. `bodiesWithoutGeometry`
     * is 1 on this file, so moving the loss loop out of the early return
     * without leaving this behind would have swapped one false sentence for
     * another.
     */
    const { said } = await importing("nist-ftc-11-mm.stp");
    expect(all(said)).not.toContain("further body");
  });
});

/**
 * ⚠⚠ **The same three sentences, on a file that will STILL withhold its body
 * after the next kernel pin.** `nist-ftc-11-mm.stp` builds 6 of 6 at the
 * kernel's closed-circle fix, so the block above goes red at the pin move —
 * correctly — and without this one the withholding sentence would have no
 * witness at all. `partial-body-offset-surface.step`: 5 faces built, 1 refused,
 * body withheld, measured identical at both kernel commits.
 */
describe("⚠⚠ the withholding sentences, on a witness that survives the kernel fix", () => {
  const FILE = "partial-body-offset-surface.step";

  it("names the withholding, and places nothing", async () => {
    const { said, placed } = await importing(FILE);
    expect(placed, "nothing should be placed — the body is withheld").toBe(0);
    expect(all(said)).toContain("A body was left out because some of its faces could not be built");
    expect(all(said)).toContain("Some faces could not be built and are absent");
  });

  it("⚠⚠ and does NOT claim none were built, or a further body", async () => {
    const { said } = await importing(FILE);
    expect(all(said)).not.toContain("none of its");
    expect(all(said)).not.toContain("Draft cannot yet read solids from this file");
    expect(all(said)).not.toContain("further body");
  });

  it("⚠ and says the exact surfaces were NOT kept, because nothing was placed", async () => {
    const { said } = await importing(FILE);
    expect(all(said)).toContain("not held as exact surfaces");
    expect(all(said)).not.toContain("are kept with the body");
  });
});

describe("⚠⚠ a loss report must stop when the loss stops", () => {
  it("says the exact surfaces are KEPT, once they are", async () => {
    /**
     * ⚠⚠ **`step.lost.exactSurfaces` went on firing inside the commit that
     * fixed the loss.** *"Curved faces are approximated by triangles, NOT HELD
     * as exact surfaces"* — at ERROR severity, on a file whose 144 exact
     * surfaces were sitting on the entity. **A drafter would have re-exported
     * from their CAD system to recover something Draft already had.**
     */
    const { said } = await importing("nist-ftc-06-inch.stp");
    expect(all(said)).toContain("the exact surfaces they were read from are kept");
    expect(all(said), "still claiming they are not held").not.toContain("not held as exact surfaces");
  });

  it("⚠ and it is a NOTICE, because nothing was lost", async () => {
    // Severity is part of the claim. An error here would tell a drafter to act
    // on something that went right.
    const { said } = await importing("nist-ftc-06-inch.stp");
    const line = said.find((s) => s.text.includes("are kept with the body"));
    expect(line?.severity ?? "info").toBe("info");
  });

  it("⚠⚠ but the OLD sentence still fires when the surfaces were NOT kept", async () => {
    /**
     * ⚠ **The condition is per import, not permanent.** `nist-ftc-11-mm.stp`
     * withholds its body, so nothing was placed and no surfaces were kept — and
     * for that file "not held as exact surfaces" is exactly right. **A build
     * emitting only the new sentence would lie in the other direction**, which
     * is why both keys stay.
     *
     * ⚠ Asked of `partial-body-offset-surface.step` since kernel 0.0.2, when
     * `nist-ftc-11-mm.stp` began building whole and keeping its surfaces.
     */
    const { said } = await importing("partial-body-offset-surface.step");
    expect(all(said)).toContain("not held as exact surfaces");
    expect(all(said)).not.toContain("are kept with the body");
  });

  it("⚠ the picture is still an approximation, and the sentence still says so", async () => {
    // The half that stayed TRUE, and the reason the key was replaced rather than
    // filtered: dropping it would have traded a false statement for a missing
    // one, and this is the fact `worstDeviation` exists to quantify.
    const { said } = await importing("nist-ftc-06-inch.stp");
    expect(all(said)).toContain("drawn as triangles");
  });
});

describe("the cases that still have to work", () => {
  it("a body that builds is placed, and its losses still reported", async () => {
    const { said, placed } = await importing("box-refkernel-inch.step");
    expect(placed).toBe(1);
    expect(all(said)).toContain("1 body imported");
    // ⚠ The loop moved; these must not have stopped arriving with it.
    expect(all(said)).toContain("The bodies arrive as meshes");
    // ⚠⚠ This asserted "approximated by triangles, not held as exact surfaces"
    // until Draft started KEEPING them. **The test was right and then the world
    // changed under it** — which is the same shape as the sentence it checks, one
    // level up: a expectation outliving the thing it describes.
    expect(all(said)).toContain("the exact surfaces they were read from are kept");
  });

  it("⚠ the 144-face part imports and reports, on an INCH file", async () => {
    // The population that can show a unit-frame defect: every STEP fixture here
    // was millimetres until this one, and a wrong frame is invisible in mm.
    const { said, placed } = await importing("nist-ftc-06-inch.stp");
    expect(placed).toBe(1);
    expect(all(said)).toContain("1 body imported");
  });
});

/**
 * ⚠⚠ **NO FIXTURE REACHES EITHER OF THESE, so they are driven through the
 * reader.** Since the kernel learned to derive trimming loops there is no file
 * here that meshes NOTHING, and none that parses to zero bodies without
 * refusing a face. The branch is the unit under test, so the reader is replaced
 * rather than the file — and the two cases above keep the real reader.
 */
const reportWith = (over: Partial<{ facesMeshed: number; facesRefused: number; lost: string[] }>) =>
  ({
    ok: true as const,
    value: {
      solids: [],
      report: {
        lengthUnit: { name: "MILLI METRE", millimetres: 1 },
        statedUncertainty: 1e-6,
        tolerance: { modelling: 1e-6, tessellation: 0.05 },
        metRequestedTolerance: true,
        requestedTolerance: 0.05,
        bodiesOverTolerance: [],
        facesMeshed: 0,
        facesRefused: 0,
        lost: [],
        bodiesWithoutGeometry: 0,
        planUnavailable: false,
        ...over,
      },
    },
  }) as unknown as ReturnType<typeof readStepBodies>;

describe("⚠ the two outcomes no file here produces", () => {
  it("a file with no solids at all is a NOTICE, not an error", async () => {
    // An assembly structure or a drawing. Nothing failed, so nothing is wrong —
    // and telling a drafter their supplier sent a broken file would be the same
    // false statement about somebody else's work, in the other direction.
    vi.mocked(readStepBodies).mockReturnValueOnce(reportWith({}));
    const { said } = await importing("box-refkernel.step");
    const only = outcomes(said);
    expect(only).toHaveLength(1);
    expect(only[0].text).toContain("contains no solid bodies");
    expect(only[0].severity ?? "info").toBe("info");
  });

  it("⚠⚠ nothing meshed says so, and the number it prints is the file's TOTAL", async () => {
    /**
     * ⚠ **This assertion cannot fail on the bug it documents, and that is worth
     * writing down.** The slot is named `faces` and the sentence says "its
     * {faces} surfaces", but in THIS branch `facesMeshed` is zero, so the total
     * and the refused count are the same number — which is precisely why
     * passing the wrong one read as correct for as long as it did.
     *
     * **What actually fixed the wrong number is the branch above**: the partial
     * case, where refused and total genuinely differ, no longer renders this
     * template at all. This test pins the sentence and the severity; the case
     * that could distinguish the two figures is the one three tests up, which
     * asserts this string is ABSENT.
     */
    vi.mocked(readStepBodies).mockReturnValueOnce(
      reportWith({ facesMeshed: 0, facesRefused: 6, lost: ["step.lost.nothingMeshed"] }),
    );
    const { said } = await importing("box-refkernel.step");
    expect(all(said)).toContain("none of its 6 surfaces could be built");
    // ⚠ The first OUTCOME, not the first line — the units receipt precedes it.
    expect(outcomes(said)[0].severity).toBe("error");
    // ⚠ And the loss loop runs here too — the early return skipped it in every
    // zero-body case, not only the withheld one.
    expect(all(said)).toContain("None of the file's faces could be built");
  });

  it("⚠ a MIXED file still reports the body it left behind", async () => {
    // `stepBodiesDropped`'s own case: something was placed and something was
    // not, which is the one reading under which "further body" is true.
    vi.mocked(readStepBodies).mockReturnValueOnce({
      ok: true,
      value: {
        solids: [{ kind: "imported", mesh: { verts: [0, 0, 0], tris: [] }, plan: [], file: "f", name: "", closed: true }],
        report: {
          lengthUnit: { name: "MILLI METRE", millimetres: 1 },
          statedUncertainty: 1e-6,
          tolerance: { modelling: 1e-6, tessellation: 0.05 },
          metRequestedTolerance: true,
          requestedTolerance: 0.05,
          bodiesOverTolerance: [],
          facesMeshed: 6,
          facesRefused: 2,
          lost: [],
          bodiesWithoutGeometry: 1,
          planUnavailable: false,
        },
      },
    } as unknown as ReturnType<typeof readStepBodies>);
    const { said } = await importing("box-refkernel.step");
    expect(all(said)).toContain("1 body imported");
    expect(all(said)).toContain("further body could not be built");
  });
});
