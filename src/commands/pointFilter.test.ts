import { describe, expect, it } from "vitest";
import {
  feedFilter,
  label,
  narrowFilter,
  parseFilter,
  startFilter,
  type FilterState,
} from "./pointFilter";

/**
 * §16.2's POINT FILTERS — the state machine, with no session around it.
 *
 * The claim under test is the composition rule: a filter names the axes to TAKE,
 * the complement is what gets asked for, and the answer to that may itself be a
 * filter. The session's half — that a PICK can supply an ordinate, and that the
 * frame is the UCS — is `pointFilterSession.test.ts`.
 */

describe("reading a filter token", () => {
  it("takes the six forms §16.2 names", () => {
    expect(parseFilter(".x")).toEqual(["x"]);
    expect(parseFilter(".y")).toEqual(["y"]);
    expect(parseFilter(".z")).toEqual(["z"]);
    expect(parseFilter(".xy")).toEqual(["x", "y"]);
    expect(parseFilter(".xz")).toEqual(["x", "z"]);
    expect(parseFilter(".yz")).toEqual(["y", "z"]);
  });

  it("normalises the order, so `.yx` and `.xy` are ONE state", () => {
    // Two spellings of one thing would print two different prompts and make
    // every downstream comparison ask which spelling it had.
    expect(parseFilter(".yx")).toEqual(["x", "y"]);
    expect(parseFilter(".zx")).toEqual(["x", "z"]);
  });

  it("takes them in either case, because a command line is not case-sensitive", () => {
    expect(parseFilter(".X")).toEqual(["x"]);
    expect(parseFilter(" .XY ")).toEqual(["x", "y"]);
  });

  it("⚠ leaves `.5,3` alone, because that is a COORDINATE", () => {
    // The collision this strictness exists for: a dot followed by digits has
    // meant (0.5, 3) since §1.1, and a loose check would turn a coordinate
    // drafters have typed for years into an unknown filter.
    expect(parseFilter(".5,3")).toBeNull();
    expect(parseFilter(".5")).toBeNull();
    expect(parseFilter(".25,.5")).toBeNull();
  });

  it("refuses what is not one of the six", () => {
    expect(parseFilter(".w")).toBeNull();
    expect(parseFilter(".xyz")).toBeNull();
    expect(parseFilter("x")).toBeNull();
    expect(parseFilter("..x")).toBeNull();
    expect(parseFilter(".x1")).toBeNull();
    expect(parseFilter("")).toBeNull();
  });

  it("refuses a REPEATED axis rather than reading it as one", () => {
    // `.xx` is a typo or a misunderstanding; taking it as `.x` would teach the
    // misunderstanding.
    expect(parseFilter(".xx")).toBeNull();
    expect(parseFilter(".yy")).toBeNull();
  });
});

describe("composing a point", () => {
  it("takes X from the first answer and asks for the rest", () => {
    const step = feedFilter(startFilter(["x"]), { x: 7, y: 100, z: 100 });
    expect(step.kind).toBe("need");
    if (step.kind !== "need") return;
    expect(step.prompt).toBe("(need YZ)");
    // ⚠ It took ONLY x. The answer supplied all three, and a filter that took
    // what it was given rather than what it named would be the whole feature
    // missing — asserted with distinct values so "took x" and "took the point"
    // are different outcomes.
    expect(step.state.got).toEqual({ x: 7 });
  });

  it("finishes when X and Y are both in hand", () => {
    const first = feedFilter(startFilter(["x"]), { x: 7, y: 100 });
    expect(first.kind).toBe("need");
    if (first.kind !== "need") return;
    const second = feedFilter(first.state, { x: 100, y: 3 });
    expect(second).toEqual({ kind: "done", point: { x: 7, y: 3 } });
  });

  it("keeps a Z that WAS supplied", () => {
    const first = feedFilter(startFilter(["x"]), { x: 7, y: 100 });
    if (first.kind !== "need") throw new Error("expected need");
    const second = feedFilter(first.state, { x: 0, y: 3, z: 9 });
    expect(second).toEqual({ kind: "done", point: { x: 7, y: 3, z: 9 } });
  });

  it("leaves Z ABSENT when nothing ever stated one", () => {
    // §16.2's rule unchanged rather than an exception for filters: an absent Z
    // means the input did not say, and a filter is a way of answering a prompt
    // rather than a licence to invent an ordinate.
    const first = feedFilter(startFilter(["x"]), { x: 7, y: 100 });
    if (first.kind !== "need") throw new Error("expected need");
    const second = feedFilter(first.state, { x: 0, y: 3 });
    expect(second.kind).toBe("done");
    if (second.kind !== "done") return;
    expect(Object.keys(second.point)).toEqual(["x", "y"]);
  });

  it("⚠ ASKS FOR Z after `.xy`, rather than finishing", () => {
    // The decision §16.2 argues for: `.xy` could take X and Y and stop, and then
    // it would mean exactly what picking the point means — a keystroke that does
    // nothing. Naming two axes IS saying the third comes from elsewhere.
    const step = feedFilter(startFilter(["x", "y"]), { x: 1, y: 2 });
    expect(step.kind).toBe("need");
    if (step.kind !== "need") return;
    expect(step.prompt).toBe("(need Z)");
  });

  it("finishes an `.xy` when the Z arrives", () => {
    const first = feedFilter(startFilter(["x", "y"]), { x: 1, y: 2 });
    if (first.kind !== "need") throw new Error("expected need");
    const second = feedFilter(first.state, { x: 0, y: 0, z: 5 });
    expect(second).toEqual({ kind: "done", point: { x: 1, y: 2, z: 5 } });
  });

  it("finishes an `.xy` whose Z answer states none, leaving it absent", () => {
    // The pair to the test above, and the one that says the Z prompt is not a
    // demand: a drafter who answers it with a plan pick has said "no elevation".
    const first = feedFilter(startFilter(["x", "y"]), { x: 1, y: 2 });
    if (first.kind !== "need") throw new Error("expected need");
    const second = feedFilter(first.state, { x: 0, y: 0 });
    expect(second).toEqual({ kind: "done", point: { x: 1, y: 2 } });
  });

  it("composes THREE ways: `.x`, then `.y`, then the rest", () => {
    // §16.2: "the answer to that may itself be a filter". Three different
    // sources for three ordinates, which is what the feature is for.
    const armed = startFilter(["x"]);
    const afterX = feedFilter(armed, { x: 7, y: 100, z: 100 });
    if (afterX.kind !== "need") throw new Error("expected need");

    const narrowed = narrowFilter(afterX.state, ["y"]);
    expect(typeof narrowed).not.toBe("string");
    if (typeof narrowed === "string") return;

    const afterY = feedFilter(narrowed, { x: 100, y: 3, z: 100 });
    if (afterY.kind !== "need") throw new Error("expected need");
    expect(afterY.prompt).toBe("(need Z)");
    expect(afterY.state.got).toEqual({ x: 7, y: 3 });

    const done = feedFilter(afterY.state, { x: 100, y: 100, z: 9 });
    expect(done).toEqual({ kind: "done", point: { x: 7, y: 3, z: 9 } });
  });
});

describe("narrowing", () => {
  const needYZ = (): FilterState => {
    const step = feedFilter(startFilter(["x"]), { x: 7, y: 100 });
    if (step.kind !== "need") throw new Error("expected need");
    return step.state;
  };

  it("takes only what is still outstanding", () => {
    const next = narrowFilter(needYZ(), ["y"]);
    expect(typeof next).not.toBe("string");
    if (typeof next === "string") return;
    expect(next.taking).toEqual(["y"]);
    // ⚠ And `need` is untouched: narrowing says what THIS step takes, not what
    // the composition still wants. Collapsing the two would make `.y` at a
    // `(need YZ)` prompt finish the point without a Z.
    expect(next.need).toEqual(["y", "z"]);
  });

  it("REFUSES an axis already in hand, and says what is still wanted", () => {
    // At `(need YZ)` a `.x` names an ordinate already taken, and honouring it
    // would overwrite what the drafter just supplied with a value from
    // somewhere else.
    const refusal = narrowFilter(needYZ(), ["x"]);
    expect(typeof refusal).toBe("string");
    expect(refusal).toContain("Already have X");
    expect(refusal).toContain("YZ");
  });

  it("keeps the useful half of a partly-redundant filter", () => {
    // `.xy` at `(need YZ)`: X is already in hand and Y is not, so it takes Y.
    // Refusing the whole thing would be pedantry — the drafter's meaning is
    // unambiguous.
    const next = narrowFilter(needYZ(), ["x", "y"]);
    if (typeof next === "string") throw new Error("should not refuse");
    expect(next.taking).toEqual(["y"]);
  });
});

describe("the prompt's wording", () => {
  it("names the outstanding axes in XYZ order", () => {
    expect(label(["y", "z"])).toBe("YZ");
    expect(label(["z"])).toBe("Z");
    expect(label(["x", "z"])).toBe("XZ");
  });
});
