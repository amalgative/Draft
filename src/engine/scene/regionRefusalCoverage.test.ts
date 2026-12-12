import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { evaluateRegionBoolean } from "./regionBoolean";
import type { PolyVertex } from "./entity";

/**
 * ⚠⚠ **Every area refusal the kernel can raise has a DECIDED sentence in Draft.**
 *
 * Draft's region commands used to collapse all of them into one message:
 * *"the areas could not be combined, check that each region's boundary does not
 * cross itself."* That is right for a self-intersecting loop and **wrong advice
 * for a drawing that is perfectly fine** — which is what
 * `areaFeatureBelowTolerance` describes, and what a drafter with one hair-thin
 * edge would have been told to go and fix.
 *
 * ⚠ Worse, `evaluateRegionBoolean` passed the OPERATION's name as the reason —
 * `"union"` — so the kernel's actual key was discarded at the seam. The wrapper
 * existed to give Draft a sentence of its own, and threw away the only thing
 * that could have chosen which one.
 *
 * So this reads the kernel's `area/` sources and requires each key to be
 * ACCOUNTED FOR here: mapped to its own sentence, or explicitly recorded as one
 * the general sentence suits. **A new refusal fails this rather than inheriting
 * advice about a defect the drafter does not have.**
 *
 * ⚠ Not the same as the curve mapping in `bsplineRefusalMap.test.ts`. There, an
 * unmapped key would reach a drafter raw. Here it would reach them as a
 * plausible sentence that is simply untrue — which is worse, because nothing
 * looks wrong.
 */
const AREA_SOURCES = [
  "node_modules/@amalgative/geometry-kernel/src/area/boolean.ts",
  "node_modules/@amalgative/geometry-kernel/src/area/area.ts",
  "node_modules/@amalgative/geometry-kernel/src/area/bulge.ts",
  "node_modules/@amalgative/geometry-kernel/src/area/intersect.ts",
  "node_modules/@amalgative/geometry-kernel/src/area/split.ts",
];

/** Every key raised by a `refuse(...)` CALL — comments and prose excluded. */
function kernelAreaKeys(): string[] {
  const keys = new Set<string>();
  for (const f of AREA_SOURCES) {
    let src: string;
    try {
      src = readFileSync(f, "utf8") as string;
    } catch {
      continue;
    }
    // ⚠ Comments stripped: a key NAMED in prose is not one the code raises, and
    // demanding a decision for it would be a decision about nothing.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    for (const m of code.matchAll(/refuse\(\s*"(geometry\.refuse\.[a-zA-Z]+)"/g)) keys.add(m[1]!);
  }
  return [...keys].sort();
}

/**
 * Draft's decision for each. ⚠ `"general"` is a POSITION, not a default — it
 * records that somebody read the refusal and judged the general sentence right,
 * which is exactly what nobody had done for `areaFeatureBelowTolerance`.
 *
 * ⚠⚠ **`"unreachable"` is the third position, added 2026-09-19.** It says the
 * refusal exists in the kernel and **Draft cannot make it fire**, so writing a
 * drafter-facing sentence for it would be dead vocabulary — a translated string
 * nobody can ever see, which this codebase has removed twice before.
 *
 * ⛔ **It is the most dangerous of the three, because it is a claim about
 * Draft's own code rather than a judgement about wording, and it goes stale
 * silently the day somebody changes a call site.** So it is not allowed to stand
 * on prose: every `"unreachable"` entry needs a case below that FAILS when the
 * unreachability stops being true. See `areaFrameNotFinite`.
 */
const DECIDED: Record<string, "own sentence" | "general" | "unreachable"> = {
  // The boundary really is broken, and the general sentence says so.
  "geometry.refuse.areaLoopNotClosed": "general",
  "geometry.refuse.areaBooleanOpenResult": "general",
  // ⚠ The drawing is FINE. Its own sentence, naming the way out.
  "geometry.refuse.areaFeatureBelowTolerance": "own sentence",
  /**
   * ⚠⚠ Arrived with the kernel bump of 2026-09-04, and this gate is what
   * caught them — a dependency can add refusals, and nothing else here
   * would have noticed two new ones quietly inheriting boundary advice.
   *
   * Both get their own, and neither is dead defence: `REGION` refuses a
   * crossing boundary at creation from the same day, so any region SAVED
   * before that reaches a boolean unchecked.
   */
  "geometry.refuse.areaLoopSelfIntersects": "own sentence",
  "geometry.refuse.areaCoordinateNotFinite": "own sentence",
  /**
   * ⚠⚠ Arrived with the kernel bump of 2026-09-05 — c0a8308 — and this gate
   * caught it again. Third time a dependency has added a refusal that would
   * otherwise have inherited "your boundary crosses itself", which is FALSE
   * about a drawing whose only fault is being enormous.
   */
  "geometry.refuse.areaLoopTooLargeToMeasure": "own sentence",
  /**
   * ⚠⚠ Arrived with the kernel bump of 2026-09-19, and this gate caught it for
   * the FOURTH time. ⛔ But it is the first one Draft cannot reach: it fires when
   * the CALLER passes a `frame` whose x or y is not finite, and `frame` is an
   * optional FIFTH argument that **all three of Draft's call sites omit**.
   *
   * ⚠ So neither of the other two positions is honest. `"general"` would promise
   * that "your boundary crosses itself" is right advice for it, and it is not.
   * `"own sentence"` would add a string, a catalogue key and an fr-FR overlay
   * line for a message no drafter can ever be shown.
   */
  "geometry.refuse.areaFrameNotFinite": "unreachable",
};

describe("§5.14 every kernel area refusal has a decided sentence", () => {
  it("⚠ the sweep reads the kernel — an empty scan would pass vacuously", () => {
    const keys = kernelAreaKeys();
    expect(keys.length).toBeGreaterThanOrEqual(3);
    expect(keys).toContain("geometry.refuse.areaLoopNotClosed");
  });

  it("⚠⚠ no area refusal reaches a drafter as advice nobody chose", () => {
    const undecided = kernelAreaKeys().filter((k) => !(k in DECIDED));
    expect(
      undecided,
      "the kernel can raise these and Draft has not decided what to SAY about " +
        "them, so they would inherit the general 'your boundary crosses itself' " +
        "message. Add each to DECIDED — either its own sentence, or 'general' " +
        "once you have read the refusal and judged that sentence right.",
    ).toEqual([]);
  });

  /**
   * ⛔⛔ **THE PRICE OF THE `"unreachable"` POSITION, and it is not optional.**
   *
   * `areaFrameNotFinite` is decided as unreachable on ONE fact: every call
   * Draft makes to `areaBoolean` omits the optional fifth `frame` argument. That
   * is a statement about Draft's code, and the day somebody adds a frame it
   * becomes false — **silently**, because the DECIDED table is prose and prose
   * does not run.
   *
   * ⚠⚠ This repository has the rule already: *unreachable is a claim a fixture
   * settles.* A key called dead once turned out to fire the moment somebody
   * wrote the fixture. So this counts the arguments at every call site, by
   * balancing parentheses rather than splitting on commas — a comma inside
   * `vec(x, y)` would otherwise read as another argument.
   */
  it("⛔⛔ no call site passes a frame, which is the whole basis of `unreachable`", () => {
    const src = readFileSync("src/engine/scene/regionBoolean.ts", "utf8") as string;
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

    /** Top-level argument count of each `areaBoolean(...)` call. */
    const arities: number[] = [];
    for (const m of code.matchAll(/\bareaBoolean\(/g)) {
      let depth = 1;
      let args = 1;
      let i = m.index! + m[0].length;
      for (; i < code.length && depth > 0; i++) {
        const c = code[i]!;
        if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") depth--;
        else if (c === "," && depth === 1) args++;
      }
      arities.push(args);
    }

    // ⚠ Vacuity: a renamed function or a changed call shape would make the
    // sweep find nothing and pass, which is the failure this whole file exists
    // to refuse. Three call sites, measured 2026-09-19.
    expect(arities.length, "the sweep found no `areaBoolean` calls — it is broken, not clean").toBe(
      3,
    );
    expect(
      arities.filter((n) => n > 4),
      "a call site now passes a 5th argument (`frame`), so `areaFrameNotFinite` IS reachable " +
        "and its DECIDED entry must change from 'unreachable' to a real sentence.",
    ).toEqual([]);
  });

  it("⚠⚠ a region that is FINE but too fine gets its own refusal, not the boundary one", () => {
    /**
     * The case that motivated all of this: a 100-unit region with one 1e-6 edge.
     * It opens, renders and hatches perfectly. Before this, combining it told the
     * drafter to check their boundary for self-crossings.
     *
     * ⚠ Reachable only because Draft scales its tolerance to the geometry — the
     * edge is fine against its own length and tiny against the region's extent,
     * which is why the kernel checks the shortest EDGE rather than the bounds.
     */
    const big = (notch: number): PolyVertex[] => [
      { x: 0, y: 0, bulge: 0 },
      { x: 100, y: 0, bulge: 0 },
      { x: 100, y: 100, bulge: 0 },
      { x: 50 + notch, y: 100, bulge: 0 },
      { x: 50, y: 100, bulge: 0 },
      { x: 0, y: 100, bulge: 0 },
    ];
    const other: PolyVertex[] = [
      { x: 50, y: 50, bulge: 0 },
      { x: 150, y: 50, bulge: 0 },
      { x: 150, y: 150, bulge: 0 },
      { x: 50, y: 150, bulge: 0 },
    ];

    // An ordinary notch combines.
    expect(evaluateRegionBoolean("union", [[big(1)], [other]], 1).ok).toBe(true);

    // A hair-thin one refuses, and says the RIGHT thing.
    const r = evaluateRegionBoolean("union", [[big(1e-6)], [other]], 1);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.key).toBe("regionBoolean.refuse.tooFine");
    // ⚠ Explicitly NOT the boundary message. Asserted so a future refactor that
    // collapses them again fails here rather than in front of a drafter.
    expect(r.refusal.key).not.toBe("regionBoolean.refuse.kernel");
  });
});
