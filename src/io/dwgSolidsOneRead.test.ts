import { beforeAll, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⛔⛔ S2 — A DWG OR DXF SOLID IS READ ONCE: ONE PARSE, EVERY FACE MESHED ONCE.
 *
 * Every ACIS model used to be written as STEP text and then read TWICE: the
 * kernel's `importStep` parsed and meshed it for the body, and `readStepFaces`
 * parsed and meshed it again for the exact faces. `readStepOnce`
 * (`stepSurfaces.ts`) makes one parse and one `meshFace` per face, and builds
 * the body from those meshes the way the kernel's `importSolid` does.
 *
 * ## ⚠⚠ What "changed nothing" is measured against
 *
 * **The old path, kept callable HERE and nowhere else** (`oldPath`, line for
 * line what `acisModelEntities` did before). Each model is placed both ways
 * and the entities compared DEEP and STRICT — every vertex double, every
 * triangle index, every face's surface, rings, deviation and plan — on the
 * synthetic models and on EVERY model of the library model, the committed
 * `library-final-model-AC1032.dwg` (839 models, the 2018 save of the model
 * whose 2000, 2004 and DXF saves `dwgR2000Import`, `dwgR2004Import` and
 * `dxfSolidsLibrary` hold to it).
 *
 * ⚠ The kernel is counted at its own exports, not at Draft's wrappers: a later
 * edit calling `importStep` directly would walk past a count kept one layer up.
 */

vi.mock("@amalgative/geometry-kernel", async () => {
  const actual = await vi.importActual<typeof import("@amalgative/geometry-kernel")>("@amalgative/geometry-kernel");
  return {
    ...actual,
    parseStepFile: vi.fn(actual.parseStepFile),
    meshFace: vi.fn(actual.meshFace),
    importStep: vi.fn(actual.importStep),
    importStepFile: vi.fn(actual.importStepFile),
  };
});

import { importStep, importStepFile, meshFace, parseStepFile } from "@amalgative/geometry-kernel";
import { readSab, type AcisModel } from "./acisSab";
import { acisToStep } from "./acisBrep";
import { acisModelEntities } from "./dwgSolids";
import { readStepBodies, STEP_TOLERANCE } from "./stepImport";
import { readStepOnce, stepEntitiesFor } from "./stepSurfaces";
import { readDwgAcDs } from "./convert/dwgAcDs";
import { assembleDwgSection, readDwgPageMap, readDwgSectionMap, readDwgSystemHeader } from "./convert/dwg";
import { loadKernel } from "../engine/scene/boolean";
import type { Entity } from "../engine/scene/entity";
import { box, cylinder, halfCylinder, sphere } from "./__fixtures__/acisSab";

beforeAll(async () => {
  await loadKernel();
}, 120_000);

/** ⛔ THE OLD PATH — `acisModelEntities` before S2, line for line. Here only. */
function oldPath(model: AcisModel, nextId: () => string, mmPerUnit: number) {
  const step = acisToStep(model);
  if (!step.ok) return null;
  const tessellation = Math.max(STEP_TOLERANCE.tessellation / mmPerUnit, 0.005 * step.value.largestRadius);
  const bodies = readStepBodies(step.value.text, "", tessellation);
  if (!bodies.ok || bodies.value.solids.length === 0) return null;
  if (Number(bodies.value.report.facesRefused) > 0) return null;
  return stepEntitiesFor(bodies.value, step.value.text, "", nextId, "L", "millimeters", tessellation).entities;
}

/** Both paths, each with its own id counter from 0, so equal output means equal ids too. */
function both(model: AcisModel): { old: Entity[] | null; now: Entity[] | null } {
  let a = 0;
  let b = 0;
  const old = oldPath(model, () => `e${++a}`, 25.4);
  const placed = acisModelEntities(model, "", "L", () => `e${++b}`, 25.4);
  return { old, now: placed.ok ? placed.value.entities : null };
}

const sabModel = (bytes: Uint8Array): AcisModel => {
  const r = readSab(bytes);
  if (!r.ok) throw new Error("fixture did not read");
  return r.value;
};

const counts = () => ({
  parse: vi.mocked(parseStepFile).mock.calls.length,
  mesh: vi.mocked(meshFace).mock.calls.length,
  importStep: vi.mocked(importStep).mock.calls.length + vi.mocked(importStepFile).mock.calls.length,
});

describe("⛔⛔ one parse, one mesh per face", () => {
  it("a column (three faces) is parsed ONCE and each face meshed ONCE; `importStep` is not called", () => {
    const model = sabModel(cylinder([0, 0, 0], 5, 10));
    const before = counts();
    const placed = acisModelEntities(model, "", "L", () => "x", 1);
    const after = counts();
    expect(placed.ok).toBe(true);
    expect(after.parse - before.parse).toBe(1);
    expect(after.mesh - before.mesh).toBe(3);
    expect(after.importStep - before.importStep).toBe(0);
  });

  it("⚠ the control: the OLD path calls `importStep` AND parses and meshes every face again", () => {
    // ⚠ `importStep` parses and meshes INSIDE the kernel, through its own
    // module's bindings, which the mock above cannot see — so its read shows
    // as one `importStep`, and the second read as one parse and three meshes.
    // That is why the test above asserts `importStep` is ZERO rather than
    // only counting parses.
    const model = sabModel(cylinder([0, 0, 0], 5, 10));
    const before = counts();
    oldPath(model, () => "x", 1);
    const after = counts();
    expect(after.importStep - before.importStep).toBe(1);
    expect(after.parse - before.parse).toBe(1);
    expect(after.mesh - before.mesh).toBe(3);
  });
});

describe("⛔⛔ the same entities as the old path, deep and strict", () => {
  it.each([
    ["a box, three planes stored reversed", box([0, 0, 0], [10, 20, 30])],
    ["a column", cylinder([3, 4, 5], 5, 10)],
    ["a whole sphere", sphere([1, 2, 3], 7)],
    ["a half cylinder (arcs run one way)", halfCylinder(4, 9)],
    ["a sheet (double-sided box: a SURFACE)", box([0, 0, 0], [1, 1, 1], { doubleSided: true })],
    ["a rotated box", box([0, 0, 0], [2, 3, 4], { transform: { rows: [[0, 1, 0], [-1, 0, 0], [0, 0, 1]], t: [10, 0, 0] } })],
  ])("%s", (_what, bytes) => {
    const { old, now } = both(sabModel(bytes));
    expect(old).not.toBeNull();
    expect(now).toStrictEqual(old);
  });

  it("⚠⚠ at a coordinate of 1e10 — where the kernel coarsens to the representation floor — the BODY is `importStep`'s", () => {
    // ⚠ 8 ulps of 1e10 is 1.5e-5, above the 1e-6 the model states, so here
    // `importStepFile` meshes at a coarser tolerance than `readContext` gives.
    // `readStepOnce` must apply the same floor or its bodies are not the kernel's.
    const model = sabModel(cylinder([1e10, 0, 0], 5, 10));
    const step = acisToStep(model);
    if (!step.ok) throw new Error("no step");
    const kernel = readStepBodies(step.value.text, "", 0.05);
    const once = readStepOnce(step.value.text, "", 0.05);
    expect(kernel.ok && once?.ok).toBe(true);
    if (!kernel.ok || !once?.ok) return;
    expect(once.value.bodies.solids.length).toBeGreaterThan(0);
    expect(once.value.bodies.solids).toStrictEqual(kernel.value.solids);
    // The floor bit: the tolerance worked at is the coarsened one, on both sides.
    expect(once.value.bodies.report.tolerance).toStrictEqual(kernel.value.report.tolerance);
    expect((once.value.bodies.report.tolerance as { modelling: number }).modelling).toBeGreaterThan(1e-6);
  });

  it.each([
    // ⚠ Its curved face has a non-zero deviation, so `worstSurfaceDeviation`
    // says whether each body's worst was carried. (A tolerance of 1e-9 here
    // makes the kernel THROW — `Math.max(...steps)` overflows the stack in
    // `asWrappingRing` — on both paths; Draft's floor of 0.05 mm keeps it far
    // from that.)
    ["a column", cylinder([3, 4, 5], 5, 10), 0.05],
    ["a sheet", box([0, 0, 0], [1, 1, 1], { doubleSided: true }), 0.05],
    // ⚠ The kernel refuses one face; the body must be WITHHELD (no mesh), not placed with a hole.
    ["a box whose plane is off its edges", box([0, 0, 0], [10, 10, 10], { displacePlane: 5 }), 0.05],
  ])("⚠⚠ %s: bodies and report agree with `importStep`'s, field by field", (_what, bytes, tessellation) => {
    const step = acisToStep(sabModel(bytes));
    if (!step.ok) throw new Error("no step");
    const kernel = readStepBodies(step.value.text, "", tessellation);
    const once = readStepOnce(step.value.text, "", tessellation);
    if (!kernel.ok || !once?.ok) throw new Error("a read refused");
    expect(once.value.bodies.solids).toStrictEqual(kernel.value.solids);
    const { lost, ...report } = once.value.bodies.report;
    const { lost: kernelLost, ...kernelReport } = kernel.value.report;
    expect(report).toStrictEqual(kernelReport);
    // ⚠ `lost` is a SUBSET: this read runs no edge analysis (see `readStepOnce`).
    for (const key of lost) expect(kernelLost).toContain(key);
  });

  it("⚠ a text it cannot read the same way — a placed body — is handed back as `null`, for the two-read path", () => {
    expect(readStepOnce("#1=REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION();", "", 0.05)).toBeNull();
  });
});

/**
 * ⛔⛔ EVERY model of the library model, both ways. Always runs: the 2018
 * save is a committed fixture (`fixtures/dwg/PROVENANCE.md`).
 *
 * ⚠ Measured 2026-10-02 under a load average of ~50: ~25 s for the two paths
 * together; the old path is the larger part.
 */
describe("⛔⛔ witness: every one of the 839 models of the library model (always runs)", () => {
  it("each placed model gives the SAME entities both ways; the same models are refused", () => {
    const bytes = new Uint8Array(readFileSync("fixtures/dwg/library-final-model-AC1032.dwg"));
    const system = readDwgSystemHeader(bytes)!;
    const pages = readDwgPageMap(bytes, system.pageMapAddress)!;
    const page = pages.find((p) => p.number === system.sectionMapId)!;
    const sections = readDwgSectionMap(bytes, page.address)!;
    const section = assembleDwgSection(bytes, pages, sections.find((s) => s.name === "AcDb:AcDsPrototype_1b")!)!;
    const models = readDwgAcDs(section)!.flatMap((r) => {
      const m = readSab(r.data);
      return m.ok ? [m.value] : [];
    });
    expect(models).toHaveLength(839);
    let compared = 0;
    let refusedBoth = 0;
    const disagreements: number[] = [];
    models.forEach((m, i) => {
      const { old, now } = both(m);
      if (old === null && now === null) refusedBoth++;
      else {
        compared++;
        // ⚠ Strict deep equality, model by model; collected so a failure names
        // every model that moved rather than the first.
        try {
          expect(now).toStrictEqual(old);
        } catch {
          disagreements.push(i);
        }
      }
    });
    expect(disagreements).toEqual([]);
    expect(compared + refusedBoth).toBe(839);
    // ⚠ All 839 since the negative-cosine walls are read (`dwgSolidsCurved.test.ts`).
    expect(compared).toBe(839);
  }, 600_000);
});
