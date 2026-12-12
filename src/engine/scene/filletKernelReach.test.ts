import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { filletMesh } from "@amalgative/geometry-kernel";
import { filletSolidMesh } from "./fillet";
import { loadKernel } from "./boolean";
import type { SolidPrimitive } from "./solid";

/**
 * ⛔⛔ **EVERY KIND THE KERNEL CAN FILLET MUST BE ONE DRAFT CAN HAND IT.**
 *
 * The kernel learned to fillet `wedge` and `pyramid` on 2026-09-07. Draft's
 * `toKernelSolid` never gained a case for either, so a drafter still cannot
 * fillet one — **and nothing said so for nine days.**
 *
 * ## ⚠⚠ WHY THE GUARD THAT EXISTS COULD NOT SEE IT
 *
 * `commands/draw3d/filletKindsAgree.test.ts` was written for exactly this and
 * **reads only Draft's own sources** — `solid.ts` for the kinds, `fillet.ts` for
 * the filletable ones, `filletCommand.ts` for the header. Measured: **zero
 * references to the kernel, to `node_modules`, or to `@amalgative`.** So it
 * checks Draft's comment against Draft's code. When the kernel gained two kinds,
 * `toKernelSolid` did not change, the comment still matched, and it stayed green
 * — **correctly, by its own definition, while being structurally unable to do the
 * job its comment describes.** It compares two things on the same side of a seam
 * whose other side is where the drift happens.
 *
 * ## ⚠⚠ HOW THIS ONE READS THE KERNEL, AND WHY NOT BY GREP
 *
 * `FilletSolidInput` is `Parameters<typeof filletMesh>[0]` — **the kernel's own
 * function signature**, so its kinds are available as a TYPE rather than as text
 * in `node_modules`. `KERNEL_FILLET_KINDS` below is `satisfies
 * Record<KernelFilletKind, true>`, which makes **`tsc` fail on the next kernel
 * bump that adds a kind**, before any test runs and without anyone reading a
 * comment. A regex over the installed source would have been defeated by a file
 * move, a rename, or a JSDoc sitting between two union members.
 *
 * ## ⛔⛔ DRAFT'S SIDE IS READ FROM SOURCE, AND THE FIRST VERSION WAS WRONG
 *
 * I first asked Draft **behaviourally** — call `filletSolidMesh({ kind })` and
 * treat `unknownKind` as "no case" — on the reasoning that a mapped kind reaches
 * the kernel and returns a KERNEL refusal instead. **It reported four unreachable
 * kinds when two are.** `extrusion` and `revolution` do have cases, and both
 * open with `if (!Array.isArray(p.loop)) return null`, so a bare `{ kind }` makes
 * DRAFT return null and the refusal is `unknownKind` after all.
 *
 * ⚠⚠ So `unknownKind` means *either* "no case" *or* "a case whose input was
 * malformed", and a probe that cannot supply valid parameters for every kind
 * cannot tell them apart. Two other sessions hit the mirror image of this,
 * reading the KERNEL's `degenerate` from a `{ kind, radius }` probe as a finding.
 *
 * ⚠ Hence the asymmetry, which is principled rather than lazy: **the kernel's
 * list comes from its TYPE, because that is the side that drifts; Draft's comes
 * from Draft's own source, which cannot drift from Draft.** The seam is between
 * them, and that is exactly where the nine-day gap lived.
 */
type FilletSolidInput = Parameters<typeof filletMesh>[0];
type KernelFilletKind = FilletSolidInput extends { kind: infer K } ? K : never;

/**
 * ⚠ Every kind the installed kernel accepts. **`satisfies` is the load-bearing
 * word**: omit one and `tsc` fails here, add one the kernel does not have and it
 * fails too. This list cannot drift from the kernel without the build breaking.
 */
const KERNEL_FILLET_KINDS = {
  box: true,
  cylinder: true,
  cone: true,
  extrusion: true,
  revolution: true,
  wedge: true,
  pyramid: true,
} satisfies Record<KernelFilletKind, true>;

beforeAll(async () => {
  await loadKernel();
});

/**
 * The kinds `toKernelSolid` has a case for, read from its own body.
 *
 * ⚠ Comments are stripped first: a `case` sitting inside a JSDoc, or a JSDoc
 * between two cases, has defeated a scan in this repository before.
 */
const draftBuildableKinds = (): string[] => {
  const src = readFileSync(new URL("./fillet.ts", import.meta.url), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const start = code.indexOf("function toKernelSolid");
  expect(start, "`toKernelSolid` was renamed or moved — this guard reads nothing").toBeGreaterThan(
    -1,
  );
  const body = code.slice(start, code.indexOf("\n}", start));
  return [...body.matchAll(/case "(\w+)":/g)].map((m) => m[1]!);
};

describe("⛔⛔ Draft can reach every kind the kernel can fillet", () => {
  /**
   * ⚠ The control, and it runs first: if `draftCanBuild` said "no" for
   * everything — a broken probe, a kernel that failed to load — the assertion
   * below would pass vacuously by reporting every kind as unreachable, which
   * looks like a catastrophic finding rather than a broken instrument.
   */
  it("⛔ the source scan actually finds cases", () => {
    const kinds = draftBuildableKinds();
    expect(
      kinds.length,
      "`toKernelSolid`'s cases were not found. Every kernel kind would then read " +
        "as unreachable, which looks like a catastrophic finding and is a broken scan",
    ).toBeGreaterThan(3);
    expect(kinds, "`box` is missing, so the scan is reading the wrong body").toContain("box");
  });

  /**
   * ⚠ And the behavioural half, kept as a CONTROL rather than as the measurement:
   * a kind with no case really is refused with `unknownKind`. It cannot enumerate
   * the gap — see the header — but it proves the gap is reachable by a drafter
   * rather than being an artefact of reading source.
   */
  it("⛔ an unmapped kind really does refuse, from the command's own path", async () => {
    await loadKernel();
    const r = filletSolidMesh({ kind: "notAKindAnybodyHas" } as unknown as SolidPrimitive, 1);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect((r.refusal as { key?: string }).key).toBe("filletSolid.refuse.unknownKind");
    }
  });

  it("⛔ no kernel kind is unreachable from Draft", () => {
    const buildable = draftBuildableKinds();
    const unreachable = Object.keys(KERNEL_FILLET_KINDS).filter((k) => !buildable.includes(k));
    expect(
      unreachable,
      "the kernel can fillet these and `toKernelSolid` has no case for them, so a " +
        "drafter is refused a capability Draft already depends on. Add the case, " +
        "or if Draft deliberately declines the kind, refuse it with a reason " +
        "rather than with `unknownKind` — which means DRIFT, not a decision.",
    ).toEqual([]);
  });
});
