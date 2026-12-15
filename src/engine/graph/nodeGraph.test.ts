import { describe, expect, it } from "vitest";
import { connectionRefusal, evaluationOrder, kindName, nodeKey, type NodeGraph } from "./nodeGraph";
import { nodeTypeOf } from "./nodeTypes";
import { evaluateGraph } from "./evaluate";
import { matchLengths, value, type ValueKind } from "./values";
import { t } from "../../i18n/t";

/**
 * §17's graph — the model, the connect-time type check, and evaluation.
 *
 * Every claim here is one §17 makes in words, turned into a question with an
 * answer: lists never trees, a refusal that says why, a DAG, entities that are
 * real and stamped.
 */
const defOf = (t: string) => nodeTypeOf(t);
const node = (id: string, type: string, params: Record<string, number | string | boolean> = {}) =>
  ({ id, type, params });

let n = 0;
const ids = () => { n = 0; return () => `g${++n}`; };
const run = (g: NodeGraph) => evaluateGraph(g, { nextId: ids(), layerId: "0" });

describe("§17.2's list rule", () => {
  it("matches per index and REPORTS a truncation", () => {
    const m = matchLengths([value("number", [1, 2, 3]), value("number", [1, 2, 3, 4, 5])]);
    expect(m).toEqual({ count: 3, truncated: true });
  });

  it("⚠⚠ a SINGLE value does NOT broadcast — by ruling, §17.2 as written", () => {
    // A radius of 5 against three centres matches ONE and reports the
    // truncation. The first version broadcast, giving three; §17.2 states one
    // rule for matching rather than a rule for lists plus an unstated exception
    // for scalars, and the reading needing an exception nobody wrote is wrong.
    const m = matchLengths([value("point", [1, 2, 3]), value("number", [9])]);
    expect(m).toEqual({ count: 1, truncated: true });
  });

  it("an EMPTY input is nothing to do", () => {
    expect(matchLengths([value("number", []), value("number", [1, 2])])).toEqual({
      count: 0,
      truncated: true,
    });
  });
});

describe("§17.2's connection is type-checked WHEN IT IS MADE", () => {
  const g: NodeGraph = {
    nodes: [node("a", "number"), node("b", "circle"), node("c", "point")],
    wires: [],
  };

  it("refuses a mismatch in the words §17.2 asks for", () => {
    const why = connectionRefusal(g, defOf, {
      from: { node: "a", socket: "value" },
      to: { node: "b", socket: "centre" },
    });
    expect(why?.key).toBe("graph.refuse.typeMismatch");
    // ⚠ And the sentence itself is still pinned, rendered here, because §17.2
    // quotes it verbatim — "this input takes a curve; that output is a number".
    expect(t(why!.key, why!.params)).toBe("this input takes a point; that output is a number");
  });

  it("allows a match", () => {
    expect(
      connectionRefusal(g, defOf, {
        from: { node: "a", socket: "value" },
        to: { node: "b", socket: "radius" },
      }),
    ).toBeNull();
  });

  it("names a socket that does not exist rather than failing later", () => {
    expect(
      connectionRefusal(g, defOf, {
        from: { node: "a", socket: "nope" },
        to: { node: "b", socket: "radius" },
      })?.key,
    ).toBe("graph.refuse.noOutput");
  });

  it("refuses a SECOND wire into an occupied input — there are no trees to merge", () => {
    const wired: NodeGraph = {
      ...g,
      wires: [{ from: { node: "a", socket: "value" }, to: { node: "b", socket: "radius" } }],
    };
    expect(
      connectionRefusal(wired, defOf, {
        from: { node: "a", socket: "value" },
        to: { node: "b", socket: "radius" },
      })?.key,
    ).toBe("graph.refuse.occupied");
  });

  it("⚠ refuses a LOOP at the gesture, not at evaluation (§17.9)", () => {
    const chain: NodeGraph = {
      nodes: [node("p", "point"), node("l", "line")],
      wires: [{ from: { node: "p", socket: "point" }, to: { node: "l", socket: "start" } }],
    };
    // point → line exists; wiring line's curve back would need a curve input on
    // point, so use the two-node self-reach case the walk actually guards.
    expect(
      connectionRefusal(chain, defOf, {
        from: { node: "p", socket: "point" },
        to: { node: "p", socket: "x" },
      })?.key,
    ).toBe("graph.refuse.selfWire");
  });
});

describe("evaluation order", () => {
  it("puts upstream first", () => {
    const g: NodeGraph = {
      nodes: [node("l", "line"), node("p", "point"), node("x", "number")],
      wires: [
        { from: { node: "x", socket: "value" }, to: { node: "p", socket: "x" } },
        { from: { node: "p", socket: "point" }, to: { node: "l", socket: "start" } },
      ],
    };
    expect(evaluationOrder(g)!.map((n) => n.id)).toEqual(["x", "p", "l"]);
  });

  it("returns null on a cycle rather than hanging (§17.9)", () => {
    const g: NodeGraph = {
      nodes: [node("a", "point"), node("b", "point")],
      wires: [
        { from: { node: "a", socket: "point" }, to: { node: "b", socket: "x" } },
        { from: { node: "b", socket: "point" }, to: { node: "a", socket: "x" } },
      ],
    };
    expect(evaluationOrder(g)).toBeNull();
    expect(run(g).refusal?.key).toBe("graph.refuse.hasLoop");
  });
});

describe("§17.3 — what the graph makes is REAL entities", () => {
  /**
   * Ten circles, ten centres and TEN RADII.
   *
   * ⚠⚠ The radii come from a second `series` with a step of ZERO — `[5, 5, …]` —
   * and that is the fixture doing what §17.2 asks a drafter to do now that a
   * single value does not broadcast. It is clunkier than a scalar and it is
   * meant to be: *"paying it in an explicit reusable thing is better than paying
   * it in an invisible one."* Ten identical numbers on a wire is the explicit
   * thing; a 5 quietly becoming ten 5s was the invisible one.
   */
  const ten: NodeGraph = {
    nodes: [
      node("start", "number", { value: 0 }),
      node("step", "number", { value: 10 }),
      node("s", "series", { count: 10 }),
      node("zero", "number", { value: 0 }),
      node("sy", "series", { count: 10 }),
      node("p", "point"),
      node("r", "number", { value: 5 }),
      node("sr", "series", { count: 10 }),
      node("c", "circle"),
      // §17.3's sink. Without it the circles are computed and never committed.
      node("d", "draw"),
    ],
    wires: [
      { from: { node: "start", socket: "value" }, to: { node: "s", socket: "start" } },
      { from: { node: "step", socket: "value" }, to: { node: "s", socket: "step" } },
      { from: { node: "s", socket: "values" }, to: { node: "p", socket: "x" } },
      // Ten zeroes for y, and ten fives for the radius: step 0 repeats a value.
      { from: { node: "zero", socket: "value" }, to: { node: "sy", socket: "start" } },
      { from: { node: "zero", socket: "value" }, to: { node: "sy", socket: "step" } },
      { from: { node: "sy", socket: "values" }, to: { node: "p", socket: "y" } },
      { from: { node: "p", socket: "point" }, to: { node: "c", socket: "centre" } },
      { from: { node: "r", socket: "value" }, to: { node: "sr", socket: "start" } },
      { from: { node: "zero", socket: "value" }, to: { node: "sr", socket: "step" } },
      { from: { node: "sr", socket: "values" }, to: { node: "c", socket: "radius" } },
      { from: { node: "c", socket: "curve" }, to: { node: "d", socket: "curve" } },
    ],
  };

  it("authors one entity per item, and STAMPS each with the node that DREW it", () => {
    const r = run(ten);
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(10);
    // ⚠ The SINK, not the circle node that computed them (§17.3). `generatedBy`
    // answers "which node owns this entity", and with a sink model that is the
    // node that committed it. Nothing anywhere reads which node COMPUTED it —
    // every consumer tests presence or the `node:` prefix.
    expect(r.entities.every((e) => e.generatedBy === nodeKey("d"))).toBe(true);
    expect(r.undrawn).toBe(0);
    expect(r.entities.every((e) => e.type === "circle")).toBe(true);
    // Spaced by the series, and every radius supplied explicitly.
    const xs = r.entities.map((e) => (e as { center: { x: number } }).center.x);
    expect(xs).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
  });

  it("⚠ REPLACES rather than reconciles — fresh ids each pass (decided 2026-09-01)", () => {
    const a = run(ten).entities.map((e) => e.id);
    const b = run(ten).entities.map((e) => e.id);
    // Same ids only because the fixture restarts its counter; what matters is
    // that nothing is carried across, so a caller must not hold a reference.
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(10);
  });

  it("⚠⚠ computes but COMMITS NOTHING without a draw node, and says how much", () => {
    /**
     * §17.3's loud empty. This is the failure mode the sink model buys with one
     * hand and has to pay for with the other: in the tool this is modelled on,
     * forgetting to bake is the commonest beginner mistake and its symptom is a
     * graph that looks right and draws nothing.
     *
     * ⚠ Draft's answer is deliberately NOT an implicit sink — that would put
     * the ambiguity straight back — it is that the count comes out and the
     * surface says it. So this asserts the COUNT, not merely that it is
     * non-zero: a report that cannot say how much was thrown away is an
     * observation rather than an instruction.
     */
    const noSink: NodeGraph = {
      nodes: [
        node("z", "number", { value: 0 }), node("r", "number", { value: 5 }),
        node("p", "point"), node("c", "circle"),
      ],
      wires: [
        { from: { node: "z", socket: "value" }, to: { node: "p", socket: "x" } },
        { from: { node: "z", socket: "value" }, to: { node: "p", socket: "y" } },
        { from: { node: "p", socket: "point" }, to: { node: "c", socket: "centre" } },
        { from: { node: "r", socket: "value" }, to: { node: "c", socket: "radius" } },
      ],
    };
    const r = run(noSink);
    expect(r.refusal).toBeNull();
    expect(r.entities).toHaveLength(0);
    expect(r.undrawn).toBe(1);
  });

  it("⚠ a graph that computed NOTHING is not the loud-empty case", () => {
    // The distinction the report rests on. An empty drawing because a gate is
    // off is a drafter's choice; an empty drawing because nothing was committed
    // is a mistake. Reporting both would make the message worthless.
    const gated: NodeGraph = {
      nodes: [node("p", "point"), node("g", "gate", { on: false }), node("c", "circle")],
      wires: [
        { from: { node: "p", socket: "point" }, to: { node: "g", socket: "in" } },
        { from: { node: "g", socket: "out" }, to: { node: "c", socket: "centre" } },
      ],
    };
    const r = run(gated);
    expect(r.entities).toHaveLength(0);
    expect(r.undrawn).toBe(0);
  });

  it("⚠⚠ series' clamp is EQUIVALENT — `array`'s identical-looking one is not", () => {
    /**
     * ⚠⚠ **Two clamps that read the same, one load-bearing and one not, and the
     * difference is what CONSUMES the count.** Both `series` and `array` carry
     * `Math.max(0, Math.floor(...))` with the same comment about a number a
     * drafter typed. Mutating them out:
     *
     * - `array` → **KILLED**. It counts with `for (k = 0; k < count; k++)`, a
     *   float comparison, so 3.9 yields FOUR copies.
     * - `series` → **SURVIVES**. It builds with `Array.from({ length: count })`,
     *   and `Array.from` applies ToLength — which already floors and clamps to
     *   zero. `Array.from({length: 3.9})` is 3; `{length: -2}` is empty.
     *
     * So `series`'s clamp is equivalent by design, recorded here rather than
     * deleted: it states the intent, and it stops being equivalent the moment
     * anything but `Array.from` reads that count. **I predicted this mutant
     * would be killed and it was not** — the assertions below are what the code
     * actually guarantees, not what the comment implied.
     */
    const values = (count: number) => {
      const g: NodeGraph = {
        nodes: [
          node("one", "number", { value: 1 }), node("s", "series", { count }),
          node("p", "point"), node("c", "circle"), node("d", "draw"),
        ],
        wires: [
          { from: { node: "one", socket: "value" }, to: { node: "s", socket: "start" } },
          { from: { node: "one", socket: "value" }, to: { node: "s", socket: "step" } },
          { from: { node: "s", socket: "values" }, to: { node: "p", socket: "x" } },
          { from: { node: "s", socket: "values" }, to: { node: "p", socket: "y" } },
          { from: { node: "p", socket: "point" }, to: { node: "c", socket: "centre" } },
          { from: { node: "s", socket: "values" }, to: { node: "c", socket: "radius" } },
          { from: { node: "c", socket: "curve" }, to: { node: "d", socket: "curve" } },
        ],
      };
      const r = run(g);
      expect(r.refusal).toBeNull();
      return r.entities.length;
    };
    expect(values(3.9)).toBe(3);
    expect(values(-2)).toBe(0);
  });

  it("⚠ a draw node commits exactly what reaches it, and has no output to chain", () => {
    // §17.3: the sink is a leaf. An output would let geometry be committed
    // halfway along a chain, which is the ambiguity this model removes.
    expect(defOf("draw")?.outputs ?? []).toHaveLength(0);
  });

  it("an UNWIRED input authors nothing rather than defaulting to zero", () => {
    /**
     * ⚠⚠ The sink is here because without it this test PASSED FOR THE WRONG
     * REASON. After §17.3's reversal a graph with no `draw` node commits
     * nothing whatever its inputs are, so "expect 0 entities" was satisfied by
     * the absence of the sink rather than by the unwired input. It is wired
     * now, and the zero is the circle node's own doing.
     */
    const lonely: NodeGraph = {
      nodes: [node("c", "circle"), node("d", "draw")],
      wires: [{ from: { node: "c", socket: "curve" }, to: { node: "d", socket: "curve" } }],
    };
    const r = run(lonely);
    expect(r.entities).toHaveLength(0);
    // Nothing was COMPUTED either, so this is not the loud-empty case.
    expect(r.undrawn).toBe(0);
  });

  it("refuses a circle of no radius, as §5.1 does", () => {
    const g: NodeGraph = {
      // ⚠ Sink included, or the zero below is the missing `draw` rather than
      // the refused radius — the same wrong-reason pass as the test above.
      nodes: [
        node("p", "point"), node("z", "number", { value: 0 }),
        node("c", "circle"), node("d", "draw"),
      ],
      wires: [
        { from: { node: "z", socket: "value" }, to: { node: "p", socket: "x" } },
        { from: { node: "z", socket: "value" }, to: { node: "p", socket: "y" } },
        { from: { node: "p", socket: "point" }, to: { node: "c", socket: "centre" } },
        { from: { node: "z", socket: "value" }, to: { node: "c", socket: "radius" } },
        { from: { node: "c", socket: "curve" }, to: { node: "d", socket: "curve" } },
      ],
    };
    expect(run(g).entities).toHaveLength(0);
  });

  it("reports WHICH node truncated (§17.2)", () => {
    const g: NodeGraph = {
      nodes: [
        node("a", "number", { value: 0 }), node("b", "number", { value: 1 }),
        node("s3", "series", { count: 3 }), node("s5", "series", { count: 5 }),
        node("p", "point"),
      ],
      wires: [
        { from: { node: "a", socket: "value" }, to: { node: "s3", socket: "start" } },
        { from: { node: "b", socket: "value" }, to: { node: "s3", socket: "step" } },
        { from: { node: "a", socket: "value" }, to: { node: "s5", socket: "start" } },
        { from: { node: "b", socket: "value" }, to: { node: "s5", socket: "step" } },
        { from: { node: "s3", socket: "values" }, to: { node: "p", socket: "x" } },
        { from: { node: "s5", socket: "values" }, to: { node: "p", socket: "y" } },
      ],
    };
    expect(run(g).truncated).toEqual(["p"]);
  });
});

/**
 * ⚠⚠ **The patch for `graph.kind.`'s entry in `i18n.test.ts`'s TEMPLATED list.**
 *
 * That list buys a prefix silence from the orphan sweep, and its own header says
 * *"every entry here is a hole in this guard"* — so each one is paired with a
 * check that the keys behind it exist and match the union they are built from.
 * This is that check. Without it, a ninth `ValueKind` would ship rendering a raw
 * key into a refusal a drafter reads, and nothing anywhere would notice.
 */
describe("⚠ every ValueKind has a name a drafter can read", () => {
  const KINDS: ValueKind[] = [
    "number", "point", "vector", "angle", "string", "boolean", "curve", "surface", "solid",
  ];

  it("the list here IS the union — a new kind fails this before it ships", () => {
    // A compile-time exhaustiveness check: if `ValueKind` gains a member, this
    // record stops satisfying `Record<ValueKind, true>` and tsc says so.
    const seen: Record<ValueKind, true> = {
      number: true, point: true, vector: true, angle: true,
      string: true, boolean: true, curve: true, surface: true, solid: true,
    };
    expect(Object.keys(seen).sort()).toEqual([...KINDS].sort());
  });

  it("resolves to a word, not to its own key", () => {
    for (const k of KINDS) {
      const name = kindName(k);
      expect(name, `graph.kind.${k} rendered its own key`).not.toContain("graph.kind.");
      expect(name.length, `graph.kind.${k} is empty`).toBeGreaterThan(0);
    }
  });
});

/**
 * ⚠⚠ **TWO NODES WITH ONE ID — the door neither UI surface leaves open.**
 *
 * `NODEADD` loops `nextNodeId()` until the id is free; the graph TEXT editor
 * refuses a duplicate by line, naming it. **A graph loaded from a FILE was
 * checked by nothing** — `amdr.ts` drops dangling wires and never asks about id
 * uniqueness, and §17.8 deliberately allows files from builds this one does not
 * understand.
 *
 * ⚠⚠ **The old behaviour was not one behaviour.** Probed across four shapes
 * before a line was written, and the point of writing them down is that a fix
 * derived from ONE of them would have been aimed at the wrong symptom:
 *
 * ```
 * duplicate `number`, simple graph   1 entity, no refusal   the duplicate was IGNORED
 * same, node order reversed          1 entity, no refusal   IGNORED
 * duplicate `number`, longer graph   0 entities, NO refusal SILENT LOSS
 * duplicate `line` (same type)       0 entities, hasLoop    ⛔ A CYCLE THAT IS NOT THERE
 * ```
 *
 * ⚠ The last is the expensive one. *Silent loss costs a drafter the drawing; a
 * wrong cause costs them the afternoon*, because the search for a loop in a
 * graph that has none ends only when they give up.
 */
describe("⚠⚠ a graph with two nodes of one id is refused, by that name", () => {
  const wireOf = (fn: string, fs: string, tn: string, ts: string) =>
    ({ from: { node: fn, socket: fs }, to: { node: tn, socket: ts } });

  /** One line from (0,0) to (10,0), drawn — the shape all four probes started from. */
  const CLEAN: NodeGraph = {
    nodes: [
      node("z", "number", { value: 0 }), node("ten", "number", { value: 10 }),
      node("a", "point"), node("b", "point"), node("l", "line"), node("out", "draw"),
    ],
    wires: [
      wireOf("z", "value", "a", "x"), wireOf("z", "value", "a", "y"),
      wireOf("ten", "value", "b", "x"), wireOf("z", "value", "b", "y"),
      wireOf("a", "point", "l", "start"), wireOf("b", "point", "l", "end"),
      wireOf("l", "curve", "out", "curve"),
    ],
  };

  /**
   * ⚠ The control, and it is not decoration: three of the four cases below
   * assert that something is REFUSED, and a graph that refused for its own
   * reasons would make all three pass while proving nothing.
   */
  it("the control graph draws its line and refuses nothing", () => {
    const r = run(CLEAN);
    expect(r.refusal).toBeNull();
    expect(r.entities.length).toBe(1);
  });

  it("⚠ the case that used to be IGNORED is now refused, and names the id", () => {
    const r = run({ ...CLEAN, nodes: [...CLEAN.nodes, node("ten", "number", { value: 999 })] });
    expect(r.refusal?.key).toBe("graph.refuse.duplicateNode");
    expect(r.refusal?.params?.id, "a graph has 26 node types — 'one of them' is not a place to look")
      .toBe("ten");
    expect(r.entities.length).toBe(0);
  });

  it("⚠ the case that used to be SILENTLY EMPTY is now refused", () => {
    const r = run({
      ...CLEAN,
      nodes: [...CLEAN.nodes, node("a", "point")],
    });
    expect(r.refusal?.key).toBe("graph.refuse.duplicateNode");
    expect(r.refusal?.params?.id).toBe("a");
  });

  /**
   * ⚠⚠ **THE ONE THAT LIED, and it asserts the ABSENCE of the old key.**
   *
   * Two nodes of the same type sharing an id used to fall through to
   * `evaluationOrder` and come back `graph.refuse.hasLoop`. **Asserting only
   * that this refuses would pass again the day a refactor restored the wrong
   * cause** — a refusal is still a refusal. So it names what it must NOT be.
   */
  it("⚠⚠ and the case that reported a LOOP no longer does", () => {
    const r = run({ ...CLEAN, nodes: [...CLEAN.nodes, node("l", "line")] });
    expect(r.refusal?.key, "the wrong cause is back — this graph has no cycle").not.toBe(
      "graph.refuse.hasLoop",
    );
    expect(r.refusal?.key).toBe("graph.refuse.duplicateNode");
    expect(r.refusal?.params?.id).toBe("l");
  });

  /**
   * ⚠ A REAL loop must still say so — otherwise the check above could have been
   * implemented by deleting the loop refusal, and every test here would pass.
   */
  it("⚠ a genuine cycle still reports a loop", () => {
    const r = run({
      nodes: [node("m1", "math", { op: "add" }), node("m2", "math", { op: "add" })],
      wires: [wireOf("m1", "value", "m2", "a"), wireOf("m2", "value", "m1", "a")],
    });
    expect(r.refusal?.key).toBe("graph.refuse.hasLoop");
  });

  it("⚠ and the message renders, with the id substituted", () => {
    expect(t("graph.refuse.duplicateNode", { id: "n7" })).toContain("n7");
  });
});
