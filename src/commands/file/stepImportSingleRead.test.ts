import { beforeAll, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync } from "node:fs";

/**
 * ⚠⚠ **A STEP IMPORT MESHED EVERY FILE TWICE, and this pins that it does not.**
 *
 * The STEP row read the file with `readStepBodies` — the kernel's `importStep`,
 * which parses and meshes every face — and then handed the TEXT to
 * `stepEntitiesFor`, which called `readStepBodies` again for itself. Two full
 * imports of one file, the second thrown away except for its bodies. Measured
 * on FreeCAD's `linkrods.step`: about 3.2 s per read. The entity builder now
 * takes the row's read instead of making its own.
 *
 * ## ⚠⚠ What "changed nothing" is measured against
 *
 * **The old path, kept callable HERE and nowhere else.** `mode.old` makes the
 * entity builder ignore the read it is given and make a second, independent
 * one — which is exactly what it did before, line for line. Every fixture is
 * imported both ways, in both of the drawing units that take different
 * branches (`k === 1` hands the kernel's own objects through; anything else
 * copies them), and EVERYTHING the drafter gets is compared: every sentence,
 * its severity, and every entity, deep and strict.
 *
 * ⚠ **Why the two can only differ one way.** The old row took the REPORT from
 * the first read and the BODIES from the second; the new one takes both from
 * the first. So the comparison below is precisely the question "is a second
 * read of the file the same as the first", asked of the whole output rather
 * than of the reader alone.
 *
 * ⚠ **`readStepFaces` still parses and meshes the file separately**, and that
 * is NOT this defect. It meshes with the context's tolerance, unplaced and in
 * the file's units; `importStep` coarsens to the representation floor, places
 * and converts to millimetres. Sharing its meshes would change results, and
 * the kernel exposes no import from an already-parsed file.
 */

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return { ...actual, readTextFile: vi.fn(async (p: string) => readFileSync(p, "utf8")) };
});

/** Which path the entity builder takes. Hoisted, because the mock below reads it. */
const mode = vi.hoisted(() => ({ old: false }));

// ⚠ Counted at the KERNEL, not at `readStepBodies`: a later edit calling
// `importStep` directly would walk past a count kept one layer up.
vi.mock("@amalgative/geometry-kernel", async () => {
  const actual = await vi.importActual<typeof import("@amalgative/geometry-kernel")>(
    "@amalgative/geometry-kernel",
  );
  return { ...actual, importStep: vi.fn(actual.importStep) };
});

vi.mock("../../io/stepSurfaces", async () => {
  const actual = await vi.importActual<typeof import("../../io/stepSurfaces")>("../../io/stepSurfaces");
  const { readStepBodies } = await vi.importActual<typeof import("../../io/stepImport")>(
    "../../io/stepImport",
  );
  return {
    ...actual,
    stepEntitiesFor: vi.fn((...args: Parameters<typeof actual.stepEntitiesFor>) => {
      if (!mode.old) return actual.stepEntitiesFor(...args);
      // ⛔ THE OLD PATH: a second read of the same text, used in place of the
      // row's. It returned `null` if that read refused and the row fell back to
      // mesh-only entities; a second read refusing where the first succeeded is
      // exactly the disagreement this file exists to catch, so it THROWS.
      const [, text, file, ...rest] = args;
      const again = readStepBodies(text, file);
      if (!again.ok) throw new Error(`${file}: a second read refused where the first succeeded`);
      return actual.stepEntitiesFor(again.value, text, file, ...rest);
    }),
  };
});

import { importStep } from "@amalgative/geometry-kernel";
import { stepEntitiesFor } from "../../io/stepSurfaces";
import { useSettingsStore } from "../../state/settingsStore";
import { importFormatFor } from "./importFormats";
import { loadKernel } from "../../engine/scene/boolean";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import type { CommandDef } from "../types";

// ⚠ RELATIVE — `ownFolderName.test.ts` fails any file naming this checkout.
const FIX = "fixtures/step";
// ⚠ EVERY fixture, listed at run time, so one added later is compared too.
const FIXTURES = (readdirSync(FIX) as string[]).filter((f) => /\.(step|stp)$/i.test(f)).sort();

type Said = { text: string; severity?: string };

/** Fixtures whose import reached the entity builder — the ones the old path read twice. */
const reachedBuilder = new Set<string>();

async function importing(file: string, unit: "inches" | "millimeters", old: boolean) {
  useSettingsStore.setState((st) => ({ units: { ...st.units, baseUnit: unit } }));
  mode.old = old;
  vi.mocked(importStep).mockClear();
  vi.mocked(stepEntitiesFor).mockClear();
  const said: Said[] = [];
  const drawing = new Drawing("d", "D");
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `s${++n}`,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  try {
    await importFormatFor("step")!.importFrom(ctx, `${FIX}/${file}`);
  } finally {
    mode.old = false;
  }
  return {
    said,
    entities: [...drawing.all()],
    reads: vi.mocked(importStep).mock.calls.length,
    built: vi.mocked(stepEntitiesFor).mock.calls.length,
  };
}

beforeAll(async () => {
  await loadKernel();
});

describe("⚠⚠ a STEP import reads the file ONCE, and says and places exactly what two reads did", () => {
  it("the fixture list is not empty — an empty loop would pass everything below", () => {
    expect(FIXTURES.length).toBeGreaterThanOrEqual(10);
    expect(FIXTURES).toContain("nist-ftc-06-inch.stp");
  });

  it.each(FIXTURES)(
    "%s: one kernel import, and the whole result identical to the two-read path",
    async (file) => {
      for (const unit of ["inches", "millimeters"] as const) {
        const now = await importing(file, unit, false);
        const before = await importing(file, unit, true);

        expect(now.reads, `${file} in ${unit}: the import read the file more than once`).toBe(1);
        // ⚠ The OLD path read twice only where the row reached the entity
        // builder — a refused file or one with no bodies never does. Asserted
        // so a comparison against a path that was never taken cannot pass.
        expect(before.built).toBe(now.built);
        expect(before.reads, `${file}: the old path is not being exercised`).toBe(1 + before.built);
        if (now.built) reachedBuilder.add(file);

        expect(now.said, `${file} in ${unit}: what the drafter is told`).toStrictEqual(before.said);
        expect(now.entities, `${file} in ${unit}: what is placed`).toStrictEqual(before.entities);
      }
    },
    // ⚠ `sphere-corner-r100000.step` is ~10 s an import on a loaded machine,
    // and this makes four of it.
    240_000,
  );

  it("⚠ and most of them reached the entity builder, where the second read used to be", () => {
    // ⚠ Measured 2026-09-23: 10 of the 13 fixtures place something (the
    // fourteenth, `sphere-corner-r100000-withheld.step`, 09-24, places nothing). A floor
    // well under that, so it fails on a list that stopped exercising the path
    // rather than on one fixture being added or retired.
    expect(reachedBuilder.size, [...reachedBuilder].join(", ")).toBeGreaterThanOrEqual(8);
  });
});
