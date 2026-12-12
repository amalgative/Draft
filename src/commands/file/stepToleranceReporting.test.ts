import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return { ...actual, readTextFile: vi.fn(async (p: string) => readFileSync(p, "utf8")) };
});

vi.mock("../../io/stepImport", async () => {
  const actual = await vi.importActual<typeof import("../../io/stepImport")>("../../io/stepImport");
  // ⚠ The REAL reader unless a test overrides it — and only the last block does.
  return { ...actual, readStepBodies: vi.fn(actual.readStepBodies) };
});

import { useSettingsStore } from "../../state/settingsStore";
import { importFormatFor } from "./importFormats";
import { readStepBodies } from "../../io/stepImport";
import { loadKernel } from "../../engine/scene/boolean";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import type { CommandDef } from "../types";

/**
 * ⛔⛔ **A STEP BODY OUTSIDE THE REQUESTED ACCURACY WAS PLACED WITH NOTHING SAID.**
 *
 * `stepImport.ts` copied the kernel's `metRequestedTolerance` into Draft's
 * report and nothing a drafter sees read it. The kernel reports real files
 * delivering a body 0.25 mm off where 0.05 was asked; the drafter was told
 * *"1 body imported"* and nothing else.
 *
 * ## ⚠⚠ THE WITNESS MOVED WITH THE KERNEL PIN, AS PLANNED
 *
 * `sphere-corner-r015.step` is one eighth of a sphere of radius 0.15 mm — the
 * corner of a filleted box. Up to kernel `db442e8` it was delivered
 * `0.15 × (1 − 1/√3)` = 0.0634 mm off: its three quarter-circle edges were one
 * chord each, the face ONE triangle, and a triangle with only boundary edges
 * could not be refined. **That was a kernel defect**, fixed in `5e63af9`, and
 * the pin move to `73ec76e` (2026-09-23) brought the fix: measured through
 * Draft, r015 now MEETS 0.05 with 3 triangles, 0.15 × (1 − 1/√2) = 0.0439 off.
 *
 * ▶ So the real-file witness of the warning is `sphere-corner-r100000.step`,
 * adopted before the move for exactly this, and it misses for a reason no
 * kernel fix removes — the triangle budget. **Nothing is stubbed on that path**:
 * file, kernel, reader, import row and catalogue are all the real ones. r015
 * stays, re-pinned as a body that meets its accuracy and is silent about it.
 *
 * ⚠ `sphere-corner-r10.step` is the SAME FILE with the radius changed, and
 * r100000 is r10 with the radius changed again — each pair differs in one
 * thing (`PROVENANCE.md` says why that is the only kind of pair that can
 * attribute a difference).
 */

const FIX = "fixtures/step";
type Said = { text: string; severity?: string };

async function importing(
  file: string,
  drawingUnit: "inches" | "millimeters",
): Promise<{ said: Said[]; placed: number }> {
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

const overLines = (said: Said[]) => said.filter((s) => s.text.includes("less accurately"));
const all = (said: Said[]) => said.map((s) => s.text).join(" | ");

beforeAll(async () => {
  await loadKernel();
});

beforeEach(() => {
  vi.mocked(readStepBodies).mockClear();
});

describe("⛔ the reader carries WHICH placed bodies missed, against WHAT", () => {
  const read = (file: string) => {
    const r = readStepBodies(readFileSync(`${FIX}/${file}`, "utf8"), file);
    if (!r.ok) throw new Error("the fixture must read");
    return r.value.report;
  };

  /**
   * ⛔⛔ **RE-PINNED AT THE MOVE TO `73ec76e`.** This asserted the MISS —
   * `false`, one body, r(1 − 1/√3) = 0.0634 — and went red on the pin move, as
   * its own note said it would when the kernel's `5e63af9` landed. It now pins
   * the MEET, exactly: 3 triangles and r(1 − 1/√2) = 0.0439, so a regression to
   * the one-triangle mesh fails here by name rather than by a count.
   */
  it("⛔⛔ the r = 0.15 corner now MEETS: 3 triangles, 0.0439 mm, nothing listed", () => {
    const r = readStepBodies(readFileSync(`${FIX}/sphere-corner-r015.step`, "utf8"), "r015");
    if (!r.ok) throw new Error("the fixture must read");
    const report = r.value.report;
    expect(report.metRequestedTolerance, "the kernel's own verdict on this file").toBe(true);
    expect(report.requestedTolerance).toBe(0.05);
    expect(report.bodiesOverTolerance).toEqual([]);
    expect(r.value.solids).toHaveLength(1);
    expect(r.value.solids[0].mesh.tris.length / 3, "the one-triangle mesh is back").toBe(3);
    expect(report.worstSurfaceDeviation).toBeCloseTo(0.15 * (1 - 1 / Math.sqrt(2)), 12);
  });

  it("⚠ its twin at r = 10 meets the same request, and lists nothing", () => {
    const report = read("sphere-corner-r10.step");
    expect(report.metRequestedTolerance).toBe(true);
    expect(report.bodiesOverTolerance).toEqual([]);
  });

  it("⚠ the r = 0.15 withheld corner is withheld — a plain refused-face witness, NOT the exclusion's", () => {
    /**
     * `-withheld` is the r = 0.15 corner plus a second face the kernel refuses
     * (`OFFSET_SURFACE`), so the body is withheld whole.
     *
     * ⛔⛔ **IT STOPPED WITNESSING THE EXCLUSION AT THE PIN MOVE TO `73ec76e`.**
     * Up to `db442e8` the kernel said `false` and 0.0634 about this withheld
     * body, so an empty list here proved Draft's `mesh.tris.length > 0` filter
     * held a MISSED body back. The kernel's `5e63af9` makes the sphere face meet
     * (0.0439, `true`), so the list is empty for the plainer reason that nothing
     * missed, and deleting the filter failed nothing here (measured). The
     * verdict is pinned `true` so that stays visible rather than assumed.
     * ▶ The exclusion's witness is now `sphere-corner-r100000-withheld.step`,
     * the block below.
     */
    const report = read("sphere-corner-r015-withheld.step");
    expect(report.metRequestedTolerance, "the kernel's verdict — it MET at 73ec76e").toBe(true);
    expect(report.bodiesWithoutGeometry).toBe(1);
    expect(report.facesRefused).toBe(1);
  });
});

/**
 * ⛔⛔ **A WITHHELD BODY IS NOT LISTED, EVEN WHEN IT MISSES** — Draft's rule, and
 * since the pin move to `73ec76e` the only real file that exercises it.
 *
 * The kernel's `metRequestedTolerance` and its per-body worst are about every
 * body it MESHED, including one it then withholds because another of its faces
 * was refused. A drafter is told about accuracy only for bodies that were
 * PLACED (`bodiesOverTolerance` keeps a body only if it has triangles); a
 * withheld body is reported as withheld, and that is all.
 *
 * `sphere-corner-r100000-withheld.step` is `sphere-corner-r015-withheld.step`
 * with its ten radius literals `0.15` → `100000.` (the kernel session, 09-24).
 * The sphere face is budget-bound exactly as in `sphere-corner-r100000.step`,
 * so it MISSES; the `OFFSET_SURFACE` face is refused, so the body is withheld.
 * Measured through Draft at `73ec76e`, 0.05 mm: `false`, 89.0 mm at the report
 * level (the kernel also reports 89.0 on the solid), 1 face meshed, 1 refused,
 * nothing placed, the list EMPTY. ⚠ Deleting the `tris.length > 0` test from
 * the list's filter lists it — this is the test that says so; the r015 one
 * above does not (both measured).
 *
 * ⚠ Asserted is the STABLE part: missed, withheld, not listed, said withheld.
 * The 89.0 is NOT pinned — the kernel's pending pole fix (P4) touches this
 * octant's pole corner and may move it. It depends on the triangle budget still
 * binding (`DEFAULT_TRIANGLE_BUDGET`, `MAX_FACE_TRIANGLES`) and on
 * `OFFSET_SURFACE` staying refused (kernel `de00260`); see `PROVENANCE.md`.
 * ⚠ Pinned at Draft's 0.05 only: at 0.005 the kernel refuses the sphere face
 * too (`polygonTooManyVertices`) and reads `true` with nothing meshed.
 * ⚠ ONE import (~4-5 s, budget-bound); the report is the one that import read.
 */
describe("⛔⛔ a WITHHELD body over its accuracy is reported withheld, never listed", () => {
  const FILE = "sphere-corner-r100000-withheld.step";

  it("⛔⛔ missed, withheld, said withheld — and absent from the accuracy listing", async () => {
    const { said, placed } = await importing(FILE, "millimeters");
    // ⚠ The report THIS import acted on — the real reader, called once.
    expect(vi.mocked(readStepBodies).mock.calls, "the import read the file more than once").toHaveLength(1);
    const read = vi.mocked(readStepBodies).mock.results[0].value as ReturnType<typeof readStepBodies>;
    if (!read.ok) throw new Error("the fixture must read");
    const report = read.value.report;

    // The premise: the kernel says this file MISSED. Were it to meet, this test
    // would stop witnessing the exclusion — which is how r015-withheld lost it.
    expect(report.metRequestedTolerance, "the premise is gone: the kernel now says it met").toBe(false);
    expect(report.worstSurfaceDeviation).toBeGreaterThan(report.requestedTolerance);
    expect(report.requestedTolerance).toBe(0.05);
    // …and WITHHELD: one face meshed, one refused, no body placed.
    expect(report.facesMeshed).toBe(1);
    expect(report.facesRefused).toBe(1);
    expect(report.bodiesWithoutGeometry).toBe(1);
    expect(read.value.solids).toHaveLength(0);
    expect(placed).toBe(0);
    // ⚠ The whole `lost` list, pinned here rather than in `stepImport.test.ts`'s
    // table so this budget-bound file is read once.
    expect([...report.lost]).toEqual([
      "step.lost.parametricHistory",
      "step.lost.exactSurfaces",
      "step.lost.openShellHasNoVolume",
      "step.lost.refusedFaces",
      "step.lost.incompleteBodyWithheld",
    ]);

    // ⛔⛔ THE RULE: not listed, not said to be placed coarsely…
    expect(report.bodiesOverTolerance, "a withheld body was listed as placed less accurately").toEqual([]);
    expect(overLines(said), all(said)).toEqual([]);
    // …and the withholding IS said.
    expect(all(said)).toContain("A body was left out");
  }, 60_000);
});

/**
 * ⚠⚠ **What the four tests on r015 said, now said about r100000.** Until the pin
 * move to `73ec76e` a block here imported r015 four times, once per claim — the
 * millimetre figures, the inch figures, the severity, the order. r015 no longer
 * misses, and r100000 is budget-bound and takes seconds, so the millimetre
 * claims are asserted inside the one real import the block below already makes,
 * and the INCH claim moved to the stubbed block at the end of this file, where
 * the unit conversion — `stepToleranceLines`, which is what that test was about
 * — still runs for real.
 */
/**
 * ⛔⛔ **THE WITNESS THAT OUTLIVES A KERNEL FIX.** `sphere-corner-r015.step`
 * missed by 0.0634 mm because of a kernel DEFECT — a face meshed as one triangle
 * whose every edge is boundary could never be refined — and the kernel's
 * `5e63af9` fixed it: since the pin move to `73ec76e` r015 MEETS (3 triangles,
 * 0.0439, measured through Draft). This file is now the ONLY real file here
 * that misses, so every real-path claim about the warning is asserted on it.
 *
 * `sphere-corner-r100000.step` is `sphere-corner-r10.step` with its seven radius
 * literals changed to 100000, built by the kernel session. It misses for an
 * HONEST reason: meeting it needs 1,574,218 triangles (measured, kernel fe34a65;
 * first estimated at ~900,000) and the kernel's default
 * budget is 100,000, so refinement stops at the cap. No sizing fix can make it
 * meet; only a larger `DEFAULT_TRIANGLE_BUDGET` (past about 1.6M) or Draft passing a
 * larger `triangleBudget` could. The kernel records this file beside that
 * constant as Draft's dependency.
 *
 * ⚠ Asserted is the MECHANISM, not the incidental figures, on the kernel
 * session's advice: missed, nothing refused, one face, and AT THE CAP
 * (>= 99,000 triangles). The exact count (a round can overshoot by a split) and
 * the 89.0 deviation (whichever region was coarse when the budget ran out) both
 * move with any change to how a round spends its budget, so neither is pinned.
 * ⚠ It takes seconds to import, budget-bound; no tight timeout belongs near it.
 */
describe("⛔⛔ a body that cannot meet its accuracy within the triangle budget", () => {
  const FILE = "sphere-corner-r100000.step";

  it("⛔⛔ is placed, misses, and says so — for a reason no kernel fix removes", async () => {
    const r = readStepBodies(readFileSync(`${FIX}/${FILE}`, "utf8"), FILE);
    if (!r.ok) throw new Error("the fixture must read");
    const report = r.value.report;
    expect(report.metRequestedTolerance, "the kernel's own verdict").toBe(false);
    expect(report.facesRefused).toBe(0);
    expect(report.facesMeshed).toBe(1);
    expect(report.bodiesOverTolerance).toHaveLength(1);
    expect(report.bodiesOverTolerance[0].worstDeviation).toBeGreaterThan(report.requestedTolerance);
    // ⚠ This fixture's `lost`, pinned whole here rather than in
    // `stepImport.test.ts`'s table, so this budget-bound file is read once.
    // Unchanged across the move to `73ec76e` (measured at both pins).
    expect([...report.lost]).toEqual([
      "step.lost.parametricHistory",
      "step.lost.exactSurfaces",
      "step.lost.openShellHasNoVolume",
    ]);
  }, 60_000);

  it("⛔ and it is AT THE CAP — the mechanism that makes it a stable witness", async () => {
    useSettingsStore.setState((st) => ({ units: { ...st.units, baseUnit: "millimeters" } }));
    const drawing = new Drawing("d", "D");
    let n = 0;
    const said: Said[] = [];
    const ctx = {
      drawing,
      history: new History(),
      nextId: () => `s${++n}`,
      echo: (text: string, severity?: string) => said.push({ text, severity }),
    } as unknown as Parameters<CommandDef["run"]>[0];
    await importFormatFor("step")!.importFrom(ctx, `${FIX}/${FILE}`);
    // ⚠ An OPEN shell is placed as a SURFACE, which keeps a mesh per face — not a
    // solid's `params.mesh`. Reading the solid path here counted 0, twice.
    const placed = [...drawing.all()] as unknown as {
      type: string;
      faces?: readonly { mesh: { tris: number[] } }[];
    }[];
    expect(placed, "the body must be placed, not withheld").toHaveLength(1);
    expect(placed[0].type).toBe("surface");
    const triangles = (placed[0].faces ?? []).reduce((sum, f) => sum + f.mesh.tris.length / 3, 0);
    expect(triangles, `${triangles} triangles — below the cap means it is no longer budget-bound`).toBeGreaterThanOrEqual(99_000);
    const lines = overLines(said);
    expect(lines, `the import did not say so: ${all(said)}`).toHaveLength(1);
    // ⛔ The deviation and the aim, each with its unit. The deviation's DIGITS
    // are incidental (see above), so only its unit is pinned; the aim is exact.
    expect(lines[0].text).toContain("1 body is drawn less accurately");
    expect(lines[0].text).toMatch(/stray up to [\d.]+ millimeters from the true surface/);
    expect(lines[0].text).toContain("where the aim is 0.05 millimeters");
    // ⚠ A NOTICE, not an error — the body is placed and usable.
    expect(lines[0].severity).toBe("info");
    // ⛔ Directly under the count of what was placed, and says it is placed.
    const count = said.findIndex((s) => s.text.includes("1 body imported"));
    expect(count, all(said)).toBeGreaterThan(-1);
    expect(said.indexOf(lines[0])).toBe(count + 1);
    expect(lines[0].text).toContain("It is placed and usable");
  }, 60_000);
});

describe("⛔ a body that met its accuracy produces NO such line — the control", () => {
  it("⛔⛔ the same corner at r = 10, curved and within 0.05 mm, is silent", async () => {
    const { said, placed } = await importing("sphere-corner-r10.step", "millimeters");
    expect(placed).toBe(1);
    expect(overLines(said), all(said)).toEqual([]);
  });

  /**
   * ⛔ The former witness, silent since the pin move to `73ec76e`: the body it
   * was warned about now meets 0.05 (3 triangles, 0.0439). A warning that went
   * on firing here would be the kernel's old defect reported as news.
   */
  it("⛔⛔ and so is the r = 0.15 corner, now that it meets", async () => {
    const { said, placed } = await importing("sphere-corner-r015.step", "millimeters");
    expect(placed).toBe(1);
    expect(overLines(said), all(said)).toEqual([]);
  });

  it("⛔ and a withheld body says it was withheld — not that it was placed coarsely", async () => {
    const { said, placed } = await importing("sphere-corner-r015-withheld.step", "millimeters");
    expect(placed).toBe(0);
    expect(overLines(said), all(said)).toEqual([]);
    expect(all(said)).toContain("A body was left out");
  });

  it("⚠ and so is a flat box, and a 144-face inch part", async () => {
    for (const file of ["box-refkernel.step", "nist-ftc-06-inch.stp"]) {
      const { said } = await importing(file, "inches");
      expect(overLines(said), `${file}: ${all(said)}`).toEqual([]);
    }
  });
});

/**
 * ⚠⚠ **STUBBED, and only these.** No file here has a NAMED body over its
 * accuracy, or two of them, or one a hair over — the one real miss, r100000, is
 * unnamed and far over. The reader is replaced with a report carrying those
 * lists; what runs is the real import row, `stepToleranceLines` and the
 * catalogue. The wiring from a real file is the block above.
 *
 * ⚠ `Once`, because the import reads the file twice — `stepEntitiesFor` calls
 * the reader again for the placed entities — and only the FIRST report decides
 * what is said. The second gets the real box, which is harmless here.
 */
const withOver = (over: { name: string; worstDeviation: number }[]) =>
  ({
    ok: true as const,
    value: {
      solids: over.map(() => ({
        kind: "imported",
        mesh: { verts: [0, 0, 0, 1, 0, 0, 0, 1, 0], tris: [0, 1, 2] },
        plan: [],
        file: "f",
        name: "",
        closed: true,
      })),
      report: {
        lengthUnit: { name: "MILLI METRE", millimetres: 1 },
        statedUncertainty: 1e-6,
        tolerance: { modelling: 1e-7, tessellation: 0.05 },
        metRequestedTolerance: false,
        requestedTolerance: 0.05,
        bodiesOverTolerance: over,
        worstSurfaceDeviation: Math.max(...over.map((b) => b.worstDeviation)),
        facesMeshed: over.length,
        facesRefused: 0,
        lost: [],
        bodiesWithoutGeometry: 0,
        planUnavailable: false,
      },
    },
  }) as unknown as ReturnType<typeof readStepBodies>;

describe("⚠ which body, and how many — driven through a stubbed report", () => {
  it("⚠ one NAMED body is named", async () => {
    vi.mocked(readStepBodies).mockReturnValueOnce(withOver([{ name: "Bracket", worstDeviation: 0.25 }]));
    const { said } = await importing("box-refkernel.step", "millimeters");
    const line = overLines(said)[0];
    expect(line?.text, all(said)).toContain("The body Bracket is drawn less accurately");
    expect(line.text).toContain("0.25 millimeters");
  });

  it("⚠ several are COUNTED, with the worst of them", async () => {
    vi.mocked(readStepBodies).mockReturnValueOnce(
      withOver([
        { name: "A", worstDeviation: 0.07 },
        { name: "B", worstDeviation: 0.29 },
      ]),
    );
    const { said } = await importing("box-refkernel.step", "millimeters");
    const lines = overLines(said);
    expect(lines, all(said)).toHaveLength(1);
    expect(lines[0].text).toContain("2 bodies are drawn less accurately");
    expect(lines[0].text).toContain("0.29 millimeters");
  });

  it("⚠⚠ a body a HAIR over is not rounded into agreeing with the aim", async () => {
    // At two significant figures 0.0501 and 0.05 are one text — "up to 0.05,
    // where the aim is 0.05". The figures widen until they differ.
    vi.mocked(readStepBodies).mockReturnValueOnce(withOver([{ name: "", worstDeviation: 0.0501 }]));
    const { said } = await importing("box-refkernel.step", "millimeters");
    const line = overLines(said)[0];
    expect(line?.text, all(said)).toContain("0.0501 millimeters");
    expect(line.text).toContain("0.05 millimeters");
  });

  /**
   * ⛔⛔ **IN AN INCH DRAWING THE BODY IS STATED IN INCHES — not the kernel's
   * millimetres.** This ran on r015's real 0.0634 mm miss until the pin move to
   * `73ec76e` made r015 meet; the figure is kept, stubbed, because the claim is
   * about `stepToleranceLines`' conversion, which runs for real here.
   * 0.0634 mm = 0.002496 in, and 0.05 mm = 0.001969 in.
   */
  it("⛔⛔ in an INCH drawing the figures are inches, not the kernel's millimetres", async () => {
    vi.mocked(readStepBodies).mockReturnValueOnce(
      withOver([{ name: "", worstDeviation: 0.15 * (1 - 1 / Math.sqrt(3)) }]),
    );
    const { said } = await importing("box-refkernel.step", "inches");
    const line = overLines(said)[0];
    expect(line, all(said)).toBeDefined();
    expect(line.text).toContain("0.0025 inches");
    expect(line.text).toContain("0.002 inches");
    expect(line.text, "a millimetre figure leaked into an inch drawing").not.toContain("millimeter");
    expect(line.text).not.toContain("0.063");
  });
});
