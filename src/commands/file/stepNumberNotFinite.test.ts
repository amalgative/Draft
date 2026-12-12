import { beforeAll, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";

/**
 * ⚠ The file is not on disk: each test hands the importer a fixture with ONE
 * literal changed, so the pair differs in that literal and nothing else.
 */
const EDITED = new Map<string, string>();
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    readTextFile: vi.fn(async (p: string) => EDITED.get(p) ?? readFileSync(p, "utf8")),
  };
});

import { parseStepFile, importStepFile, tolerance } from "@amalgative/geometry-kernel";
import { useSettingsStore } from "../../state/settingsStore";
import { importFormatFor } from "./importFormats";
import { loadKernel } from "../../engine/scene/boolean";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import type { CommandDef } from "../types";

/**
 * ⛔⛔ **A NUMBER TOO LARGE TO HOLD, AND THE SENTENCE THAT CALLED IT A TRUNCATED FILE.**
 *
 * Part 21 puts no limit on a REAL's exponent, so `1.E400` lexes to Infinity.
 * Until the kernel's `8f2de70` (reached by the pin move to `73ec76e`) such a
 * number was taken as read: a unit factor of `1.E400` imported OK and placed a
 * body at non-finite coordinates, and an uncertainty of `1.E400` imported OK.
 * Now the kernel refuses the number where it is read, as
 * `geometry.refuse.stepUnexpectedToken` with `expected: "a finite number"`.
 *
 * ⚠⚠ **The key was already mapped, and its sentence was false for this case.**
 * `fileImport.refuse.stepUnexpectedToken` says *"the file ends part-way through
 * a record"* — measured, that is what a drafter was told about a complete file
 * with one overflowing number in it. The kernel's hand-off note for the change
 * (internal, not in its public repository, 2026-10-18) said
 * *"Both keys are ones you already map; no new key"*, which is true and was the
 * reason nothing flagged it: **a mapped key is not a sentence that is true of
 * every way the key can fire.** So `stepRefusal` tells this case apart by the
 * refusal's `expected`, and it has its own sentence.
 *
 * ⚠ Face-level cases (a `CIRCLE` or `SPHERICAL_SURFACE` radius of `1.E400`)
 * change KEY too — `stepDegenerateGeometry` before — but Draft keeps refused
 * faces as a COUNT and says *"Some faces could not be built"* either way, so a
 * drafter sees no difference there. Only the whole-file refusals reach
 * `stepRefusal`, and those are what this file drives.
 */

const INCH = "fixtures/step/box-refkernel-inch.step";
const BOX = "fixtures/step/box-refkernel.step";
type Said = { text: string; severity?: string };

async function importing(path: string, text: string): Promise<{ said: Said[]; placed: number }> {
  EDITED.set(path, text);
  useSettingsStore.setState((st) => ({ units: { ...st.units, baseUnit: "millimeters" } }));
  const said: Said[] = [];
  const drawing = new Drawing("d", "D");
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `s${++n}`,
    echo: (t: string, severity?: string) => said.push({ text: t, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  await importFormatFor("step")!.importFrom(ctx, path);
  return { said, placed: [...drawing.all()].length };
}

/** The fixture with one literal replaced — and a check that it WAS replaced. */
function edited(file: string, from: string, to: string): string {
  const text = readFileSync(file, "utf8") as string;
  expect(text.split(from), `${file} no longer holds ${from} exactly once`).toHaveLength(2);
  return text.replace(from, to);
}

beforeAll(async () => {
  await loadKernel();
});

describe("⛔ a STEP number too large to represent", () => {
  const CASES = [
    // The inch box's conversion factor, 25.4 mm to the inch.
    { name: "a unit's conversion factor", slug: "unit", file: INCH, from: "LENGTH_MEASURE(25.4)" },
    // The box's stated modelling uncertainty.
    { name: "the file's stated uncertainty", slug: "uncertainty", file: BOX, from: "LENGTH_MEASURE(1.E-07)" },
  ];

  it.each(CASES)("⛔⛔ in $name: the kernel refuses it as a non-finite number", ({ file, from }) => {
    const text = edited(file, from, from.replace(/\(.*\)/, "(1.E400)"));
    const parsed = parseStepFile(text);
    expect(parsed.ok, "the edit broke the PARSE — this would witness a different refusal").toBe(true);
    if (!parsed.ok) return;
    const tol = tolerance(1e-7, 0.05);
    if (!tol.ok) throw new Error("tolerance");
    const r = importStepFile(parsed.value, tol.value);
    expect(r.ok, "the file imported — an overflowing number was taken as read").toBe(false);
    if (r.ok) return;
    expect(r.refusal.key).toBe("geometry.refuse.stepUnexpectedToken");
    // ⚠ The discriminator `stepRefusal` reads. Reworded upstream, this fails
    // HERE, rather than the drafter silently getting the truncation sentence.
    expect(r.refusal.params?.expected).toBe("a finite number");
  });

  it.each(CASES)("⛔⛔ in $name: Draft says a number is too large, not that the file is cut short", async ({ slug, file, from }) => {
    const path = `edited/${slug}.step`;
    const { said, placed } = await importing(path, edited(file, from, from.replace(/\(.*\)/, "(1.E400)")));
    expect(placed).toBe(0);
    expect(said).toHaveLength(1);
    expect(said[0].severity).toBe("error");
    expect(said[0].text).toBe(`${path} contains a number too large to represent. The file is malformed.`);
    expect(said[0].text, "the truncation sentence, about a complete file").not.toContain("part-way");
  });

  /**
   * ⚠ The control: the SAME key with a different `expected` keeps the sentence
   * it had. A file that really does end part-way through a record.
   */
  it("⚠ a file that really does end mid-record still says so", async () => {
    const text = readFileSync(BOX, "utf8") as string;
    const cut = text.slice(0, text.indexOf("#25 = CARTESIAN_POINT") + "#25 = CARTESIAN_POINT('',(0.,".length);
    const parsed = parseStepFile(cut);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.refusal.key).toBe("geometry.refuse.stepUnexpectedToken");
    expect(parsed.refusal.params?.expected).not.toBe("a finite number");
    const { said } = await importing("edited/cut.step", cut);
    expect(said.map((s) => s.text)).toEqual([
      "edited/cut.step is not readable as STEP — the file ends part-way through a record.",
    ]);
  });
});
