import { describe, expect, test } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; `printDrift.test.ts` argues the case
import { readFileSync } from "node:fs";

/**
 * ⚠⚠ **THE SENTENCE THAT NAMES WHICH SOLIDS FILLET, DERIVED RATHER THAN WRITTEN.**
 *
 * `filletCommand.ts`'s header told a drafter *"Five of Draft's twelve solid
 * kinds can be filleted — box, cylinder, cone, revolution and a straight
 * extrusion."* **Both numbers were prose and neither was checked.**
 *
 * ⚠ The `twelve` was already unverifiable: `SolidPrimitive` has FOURTEEN
 * members, and twelve is exactly fourteen minus `boolean` and `fillet` — which
 * are results of operations rather than shapes a drafter draws. **So twelve was
 * defensible and fourteen was true, and the sentence did not say which question
 * it answered.** *It had survived a solid kind being added without anyone
 * noticing which reading it took, so nobody could tell whether it was maintained
 * or merely lucky.*
 *
 * ⚠⚠ **And the `five` is the one that rots silently.** A sentence listing what
 * WORKS has to be edited by whoever fixes one more, and they have no reason to
 * look at it — *the geometry kernel gained wedge and pyramid fillets on
 * 2026-09-07, and nothing in Draft would have failed when this sentence stopped
 * being true.* **This test is what fails instead.**
 */

const read = (p: string): string => readFileSync(new URL(p, import.meta.url), "utf8") as string;

/** Every member of `SolidPrimitive`, from the interfaces that declare a kind. */
const allKinds = (): string[] => {
  const src = read("../../engine/scene/solid.ts").replace(/\/\*[\s\S]*?\*\//g, "");
  return [...src.matchAll(/readonly kind: "([a-z]+)"/g)].map((m) => m[1]);
};

/** The kinds `toKernelSolid` builds — the ones that reach the kernel's filleter. */
const filletableKinds = (): string[] => {
  const src = read("../../engine/scene/fillet.ts");
  const fn = src.slice(src.indexOf("function toKernelSolid"));
  const body = fn.slice(0, fn.indexOf("\n}"));
  return [...body.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/case "([a-z]+)":/g)].map((m) => m[1]);
};

const header = (): string => {
  const src = read("./filletCommand.ts");
  return src.slice(0, src.indexOf("/** Every refusal"));
};

describe("§16.10: the sentence about which solids fillet", () => {
  test("⚠ the sweep is reading something", () => {
    // Non-vacuity: a broken slice would make every assertion below pass over an
    // empty set, which is the way this whole family of test fails silently.
    expect(allKinds().length).toBeGreaterThan(10);
    expect(filletableKinds().length).toBeGreaterThan(3);
    expect(header()).toContain("fillet");
  });

  test("⚠⚠ every kind that CANNOT be filleted is named in the header", () => {
    /**
     * ⚠ The inversion, and it is the half that matters. Naming the gap means the
     * sentence SHRINKS as the gap closes; naming the working set means it grows,
     * and a list that grows is one somebody must remember to extend.
     *
     * **Either way this test fails when the set moves** — which is the actual
     * fix. The inversion just makes the stale version say something visibly
     * false rather than something quietly incomplete.
     */
    const cannot = allKinds().filter((k) => !filletableKinds().includes(k));
    const text = header();
    const missing = cannot.filter((k) => !text.includes(k));
    expect(
      missing,
      "these solid kinds decline a fillet and the command's own header does not " +
        "name them. If the kernel has just learned one, add its case to " +
        "`toKernelSolid` — do not delete it from the sentence.",
    ).toEqual([]);
  });

  test("⚠⚠ and no kind that CAN be filleted is listed among the refusals", () => {
    /**
     * The other direction, and the one the bump will trip. When `wedge` and
     * `pyramid` gain a `toKernelSolid` case, they leave the refusal list — and
     * this fails until the sentence stops calling them refusals.
     */
    const text = header();
    const refusalList = text.slice(text.indexOf("decline"));
    const wronglyListed = filletableKinds().filter((k) => refusalList.includes(k));
    expect(
      wronglyListed,
      "the header calls these refusals and `toKernelSolid` builds them",
    ).toEqual([]);
  });

  test("⚠ the counts in the header are the derived ones", () => {
    // Both numbers, with the question they answer attached — `SolidPrimitive`'s
    // members, not "kinds a drafter can draw", which is a different set nothing
    // in the code defines.
    const text = header();
    expect(text, "the total is not the union's size").toContain(`${allKinds().length} kinds`);
    expect(text, "the filletable count moved").toContain(
      `${filletableKinds().length} of them`,
    );
  });
});
