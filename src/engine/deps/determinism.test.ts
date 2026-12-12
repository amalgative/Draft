import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { DependencyGraph, type NodeId } from "./graph";
import { Drawing } from "../scene/drawing";
import { makeLine, DEFAULT_APPEARANCE, type DimensionEntity } from "../scene/entity";
import { makeDimensionFields } from "../scene/dimension";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠⚠ **BUILD'S INVARIANT 11, WHICH DRAFT HAD AS A PROPERTY AND NOT AS A
 * PROMISE.**
 *
 * `MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history) §11.3 answered Build with: *"Ordered: yes, and better
 * than the spec assumed. Deterministic: evidenced but not guaranteed, and there
 * is no guard."* It then said the guard *"is a small, well-shaped piece of work
 * and Draft should do it whether or not `.amsys` happens"*. This is it.
 *
 * ## ⚠⚠ What determinism here does NOT mean, measured before this was written
 *
 * `invalidate()` does not return a canonical order, and that is not a defect.
 * Measured on a four-node graph where `d` reads `a` and `b`, `e` reads `d`, and
 * `f` reads `a`:
 *
 *     seeds [a,b]        -> ["d","e","f"]
 *     seeds [b,a]        -> ["f","d","e"]
 *     built a-then-b     -> ["d","e","f"]
 *     built b-then-a     -> ["f","d","e"]
 *
 * Both are valid topological orders. `seeds` is a `Set` iterated in the
 * caller's order and `reverse` is a `Set` iterated in insertion order, so the
 * traversal follows how the drawing was built and which entity was touched.
 *
 * **So the invariant is not "the same order" — it is "the same RESULT".** A
 * guard asserting byte-equal orders would fail on correct code the first time
 * somebody loaded a drawing whose entities arrived in a different sequence, and
 * would be deleted rather than understood. What must hold is:
 *
 *   1. every returned order is a VALID topological order — each node after
 *      everything it reads;
 *   2. the SET of nodes to recompute does not depend on order;
 *   3. recomputing produces byte-identical geometry either way.
 *
 * ⚠ (3) is the one Build actually depends on, and the only one a drafter can
 * see. (1) and (2) are here because a failure of either would make (3) fail
 * intermittently, which is the worst way to find out.
 */

/* -- 1. the graph ---------------------------------------------------------- */

/** `d` reads `a` and `b`; `e` reads `d`; `f` reads `a`; `g` reads `e` and `f`. */
function graph(insertion: "forwards" | "backwards"): DependencyGraph {
  const edges: [NodeId, NodeId[]][] = [
    ["d", ["a", "b"]],
    ["e", ["d"]],
    ["f", ["a"]],
    ["g", ["e", "f"]],
  ];
  const g = new DependencyGraph();
  for (const [dependent, sources] of insertion === "forwards" ? edges : [...edges].reverse()) {
    g.setDependencies(dependent, insertion === "forwards" ? sources : [...sources].reverse());
  }
  return g;
}

/** What each node reads, for checking an order is topological. */
const READS: Record<string, string[]> = { d: ["a", "b"], e: ["d"], f: ["a"], g: ["e", "f"] };

function isTopological(order: readonly string[]): true | string {
  const seen = new Set<string>();
  for (const id of order) {
    for (const source of READS[id] ?? []) {
      // A source outside the order is a seed or unaffected — already current.
      if (order.includes(source) && !seen.has(source)) {
        return `${id} is recomputed before ${source}, which it reads`;
      }
    }
    seen.add(id);
  }
  return true;
}

describe("⛔ invalidate() is order-INDEPENDENT, not order-identical", () => {
  const variants: [string, DependencyGraph, NodeId[]][] = [
    ["built forwards, seeds a,b", graph("forwards"), ["a", "b"]],
    ["built forwards, seeds b,a", graph("forwards"), ["b", "a"]],
    ["built backwards, seeds a,b", graph("backwards"), ["a", "b"]],
    ["built backwards, seeds b,a", graph("backwards"), ["b", "a"]],
  ];

  it("⚠ the variants really do differ — otherwise this proves nothing", () => {
    const orders = variants.map(([, g, seeds]) => g.invalidate(seeds).order.join(","));
    expect(
      new Set(orders).size,
      `every variant produced the same order (${orders[0]}), so the fixture cannot ` +
        "distinguish 'order-independent' from 'always identical' and the tests below are vacuous",
    ).toBeGreaterThan(1);
  });

  for (const [label, g, seeds] of variants) {
    it(`⛔ ${label} — a VALID topological order`, () => {
      expect(isTopological(g.invalidate(seeds).order)).toBe(true);
    });
  }

  it("⛔ the SET of nodes to recompute is the same however you get there", () => {
    const sets = variants.map(([, g, seeds]) => [...g.invalidate(seeds).order].sort().join(","));
    expect(new Set(sets).size, `the work list itself depended on order: ${sets.join(" | ")}`).toBe(1);
    // ⚠ And it is the right set: everything downstream of a or b, seeds excluded.
    expect(sets[0]).toBe("d,e,f,g");
  });

  /**
   * ⚠ The negative control. `isTopological` must be able to FAIL, or every
   * assertion above is satisfied by a function that returns true.
   */
  it("⚠ the topological check can fail — proved on a deliberately wrong order", () => {
    expect(isTopological(["e", "d", "f", "g"])).toContain("e is recomputed before d");
    expect(isTopological(["d", "e", "f", "g"])).toBe(true);
  });
});

/**
 * ⚠⚠ **A CYCLE IS REPORTED, AND WHICH NODE IS NAMED DEPENDS ON WHERE YOU
 * STARTED.** Measured on `x` reads `y` reads `x`:
 *
 *     invalidate(["x"])  ->  cycle: ["x"]
 *     invalidate(["y"])  ->  cycle: ["y"]
 *
 * Both are correct — each names a node genuinely in the cycle — and the
 * catalogue string is careful about it: *"Associativity cycle **involving**
 * {ids}"*.
 *
 * ⛔ **`MESSAGE_TO_BUILD.md` (removed 2026-10-27; in git history) is NOT that careful, and it is what Build is
 * sizing work against.** It tells them §3.2's *"cycles are reported naming the
 * cycle, not merely refused"* is closed **outright**. What Draft does is name
 * one node involved in it. That is far better than refusing, and it is not
 * naming the cycle. Corrected there; pinned here so the claim and the code
 * cannot drift apart again.
 */
describe("⛔ a cycle is detected however it is entered", () => {
  const cyclic = (): DependencyGraph => {
    const g = new DependencyGraph();
    g.setDependencies("x", ["y"]);
    g.setDependencies("y", ["x"]);
    return g;
  };

  it("⛔ from either end, a cycle is reported rather than silently truncated", () => {
    for (const seed of ["x", "y"]) {
      const { cycle } = cyclic().invalidate([seed]);
      expect(cycle.length, `entering at ${seed} reported no cycle`).toBeGreaterThan(0);
      expect(["x", "y"]).toContain(cycle[0]);
    }
  });

  it("⚠ and the pass still TERMINATES and still returns work", () => {
    const { order } = cyclic().invalidate(["x"]);
    expect(order.length).toBeGreaterThan(0);
  });

  it("⚠ CONTROL — an acyclic graph reports no cycle", () => {
    expect(graph("forwards").invalidate(["a"]).cycle).toEqual([]);
  });
});

/* -- 2. the result, which is the invariant that matters -------------------- */

/**
 * A line with an aligned dimension measuring it, plus a second independent
 * pair — so a recompute has more than one node to order.
 */
function drawing(order: "line-first" | "dim-first"): { d: Drawing; lineIds: string[]; dimIds: string[] } {
  const d = new Drawing("d1", "Drawing1");
  const lineIds: string[] = [];
  const dimIds: string[] = [];

  const pairs: [number, number][] = [
    [0, 0],
    [0, 300],
  ];
  const makePair = (y: number): void => {
    const line = makeLine(d.nextId(), pt(0, y), pt(100, y), d.activeLayer);
    const dim: DimensionEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", pt(0, y), pt(100, y), pt(50, y + 10), {
        ref1: { entityId: line.id, gripIndex: 0 },
        ref2: { entityId: line.id, gripIndex: 2 },
        measurement: 100,
      }),
    };
    // ⚠⚠ `addMany`, NOT two `add()` calls. Order-independence is a property of
    // the BATCH path — load, paste and restore all arrive that way. A single
    // `add()` of a dimension whose referent is absent really is a missing
    // referent, and de-associating is the right answer there; that boundary is
    // pinned at the bottom of this file rather than blurred here.
    d.addMany(order === "line-first" ? [line, dim] : [dim, line]);
    lineIds.push(line.id);
    dimIds.push(dim.id);
  };
  for (const [, y] of pairs) makePair(y);
  return { d, lineIds, dimIds };
}

/** Everything a drafter could observe, in a stable shape. */
const snapshot = (d: Drawing): string =>
  JSON.stringify(
    [...d.all()].map((e) => ({ ...e })).sort((a, b) => a.id.localeCompare(b.id)),
    Object.keys([...d.all()][0] ?? {}).length ? undefined : undefined,
    1,
  );

describe("⛔ recomputing produces the same geometry whatever the order", () => {
  it("⛔ the same edits, on drawings BUILT in different orders", () => {
    const a = drawing("line-first");
    const b = drawing("dim-first");
    for (const { d, lineIds } of [a, b]) {
      for (const id of lineIds) {
        const line = d.get(id)!;
        if (line.type !== "line") throw new Error("unreachable");
        d.replace({ ...line, a: pt(0, line.a.y + 40), b: pt(100, line.b.y + 40) });
      }
    }
    // ⚠ Ids are assigned in creation order, so the two drawings name things
    // differently. Compare the DIMENSION GEOMETRY, which is what is derived.
    const geom = ({ d, dimIds }: ReturnType<typeof drawing>): string =>
      JSON.stringify(
        dimIds
          .map((id) => d.get(id) as DimensionEntity)
          .map((x) => ({
            origin1: x.origin1,
            origin2: x.origin2,
            linePoint: x.linePoint,
            measurement: x.measurement,
          }))
          .sort((x, y) => (x.origin1?.y ?? 0) - (y.origin1?.y ?? 0)),
        null,
        1,
      );
    expect(geom(b), "the derived geometry depended on the order entities were added").toBe(geom(a));
  });

  it("⛔ the same edits APPLIED in the opposite order", () => {
    const forward = drawing("line-first");
    const reverse = drawing("line-first");
    const move = (r: ReturnType<typeof drawing>, ids: string[]): void => {
      for (const id of ids) {
        const line = r.d.get(id)!;
        if (line.type !== "line") throw new Error("unreachable");
        r.d.replace({ ...line, a: pt(0, line.a.y + 40), b: pt(100, line.b.y + 40) });
      }
    };
    move(forward, forward.lineIds);
    move(reverse, [...reverse.lineIds].reverse());
    expect(snapshot(reverse.d), "the result depended on which entity was edited first").toBe(
      snapshot(forward.d),
    );
  });

  /**
   * ⚠ The control that stops the two tests above passing on a drawing where
   * nothing is derived at all. If the dimension did not follow the line, both
   * comparisons would be of two identical untouched drawings.
   */
  it("⚠ CONTROL — the dimension really does follow, so there is something to be wrong about", () => {
    const { d, lineIds, dimIds } = drawing("line-first");
    const before = (d.get(dimIds[0]) as DimensionEntity).linePoint.y;
    const line = d.get(lineIds[0])!;
    if (line.type !== "line") throw new Error("unreachable");
    d.replace({ ...line, a: pt(0, 400), b: pt(100, 400) });
    const after = (d.get(dimIds[0]) as DimensionEntity).linePoint.y;
    expect(after, "nothing was derived — these tests would compare two inert drawings").not.toBe(before);
  });
});

/* -- 3. the ingredients ---------------------------------------------------- */

/**
 * ⚠⚠ **NOTHING ON THE RECOMPUTE PATH MAY CONSULT THE CLOCK OR A RANDOM
 * NUMBER.** The tests above compare two runs in one process; they cannot see a
 * difference that only shows up tomorrow, or on someone else's machine.
 *
 * ⚠ Scoped to the directories the pass actually runs through, not all of
 * `src/` — a sweep that fires on the UI would be switched off within a week,
 * which is `bundle-audit.mjs`'s reason for auditing the bundle rather than the
 * source, and the same argument applies here.
 */
const RECOMPUTE_PATH = ["src/engine/deps", "src/engine/dimension", "src/engine/geometry"];

const NONDETERMINISTIC: [RegExp, string][] = [
  [/\bMath\s*\.\s*random\s*\(/, "Math.random()"],
  [/\bDate\s*\.\s*now\s*\(/, "Date.now()"],
  [/\bnew\s+Date\s*\(\s*\)/, "new Date() with no argument"],
  [/\bperformance\s*\.\s*now\s*\(/, "performance.now()"],
];

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = `${dir}/${name}`;
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

/** ⚠ Prefix-skipped, not stripped: over-stripping HIDES a call, a false green. */
const isComment = (line: string): boolean => {
  const t = line.trim();
  return t.startsWith("*") || t.startsWith("//") || t.startsWith("/*");
};

describe("⛔ the recompute path consults no clock and no random number", () => {
  const files = RECOMPUTE_PATH.flatMap((d) => sources(d));

  it("⚠ it is reading real files", () => {
    expect(files.length, "the sweep found no sources — it is aimed at nothing").toBeGreaterThan(10);
  });

  it("⚠ the reader can tell prose from code — proved, not assumed", () => {
    const fixture = [" * ⚠ Never call Math.random() here.", "// Date.now() was removed", "const t = Date.now();"];
    const code = fixture.filter((l) => !isComment(l));
    expect(code).toHaveLength(1);
    expect(NONDETERMINISTIC.some(([re]) => re.test(code[0]))).toBe(true);
    // And the comment lines really would have matched, so the filter is load-bearing.
    expect(NONDETERMINISTIC.some(([re]) => re.test(fixture[0]))).toBe(true);
  });

  it("⛔ no nondeterministic primitive on the recompute path", () => {
    const found: string[] = [];
    for (const file of files) {
      const lines = (readFileSync(file, "utf8") as string).split("\n");
      lines.forEach((line, i) => {
        if (isComment(line)) return;
        for (const [re, what] of NONDETERMINISTIC) {
          if (re.test(line)) found.push(`${file}:${i + 1} uses ${what}`);
        }
      });
    }
    expect(
      found,
      "Regeneration must be a pure function of its inputs. A clock or a random number here " +
        "makes two runs of the same drawing differ — which the in-process tests above cannot " +
        "see, because they run in the same second on the same machine.",
    ).toEqual([]);
  });
});

/**
 * ⚠⚠ **THE BOUNDARY, PINNED — because "order does not matter" is not true
 * everywhere and a guard that implied it would be wrong.**
 *
 * A BATCH is order-independent: load, paste and restore hand over a whole
 * drawing, so a dimension listed before its geometry is a listing order, not a
 * missing referent. `io/associativitySurvivesLoadOrder.test.ts` is that case,
 * and it is a real defect fixed on 2026-08-29.
 *
 * A SINGLE `add()` is not, deliberately. One entity arriving alone whose
 * referent is absent really is absent, and `recomputeDimension` detaching the
 * end — *"the measured geometry is gone: detach this end and keep the last
 * point"* — is the right answer. Pinning it here stops someone "finishing" the
 * fix by extending it to `add()` and quietly making a paste of a lone dimension
 * hold a reference to geometry that is not in the drawing.
 */
describe("⚠ a SINGLE add of a dimension with no referent still de-associates", () => {
  it("⚠ and that is a decision, not an oversight", () => {
    const d = new Drawing("d1", "Drawing1");
    const missingId = "no-such-entity";
    const dim: DimensionEntity = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeDimensionFields("aligned", pt(0, 0), pt(100, 0), pt(50, 10), {
        ref1: { entityId: missingId, gripIndex: 0 },
        ref2: { entityId: missingId, gripIndex: 2 },
        measurement: 100,
      }),
    };
    d.add(dim);
    const stored = d.get(dim.id) as DimensionEntity;
    expect(stored.ref1, "a lone dimension kept a reference to geometry that is not here").toBeUndefined();
    expect(stored.measurement, "detaching must keep the last measured value").toBe(100);
  });
});
