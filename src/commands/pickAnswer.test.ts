import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { pt } from "../engine/geometry/vec";
import { makeText } from "../engine/scene/entity";
import type { CommandContext, CommandDef } from "./types";

/**
 * Does a click ANSWER what is pending? (spec.md §1.1, §2.5; `plan.md` §4.)
 *
 * A gate rather than a test of one case, and it exists because the answer was
 * kept in TWO places that disagreed. `session.pointerPick` resolves a point, a
 * distance or an angle; `DrawingView` routed a click to it for a point or a
 * distance and left the angle branch — written and reachable from nowhere — as
 * this project's ninth mechanism built and unreachable. ROTATE previewed its
 * rotation under the cursor and the click that should have committed it started
 * a selection marquee.
 *
 * The property asserted is the AGREEMENT: for every kind of request the session
 * can be waiting on, `pickIsAnswer` is true exactly when a pick resolves it.
 * Exhaustive over the kinds, so a new request kind that a pick can satisfy
 * cannot be added without either wiring it or failing here.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

/** Every kind `pendingKind` can report, and one request that produces it. */
const CASES: {
  kind: string;
  ask: (ctx: CommandContext) => Promise<{ kind: string }>;
}[] = [
  { kind: "point", ask: (ctx) => ctx.getPoint({ prompt: "p" }) },
  { kind: "value", ask: (ctx) => ctx.getValue({ prompt: "v" }) },
  { kind: "distance", ask: (ctx) => ctx.getDistance({ prompt: "d", basePoint: pt(0, 0) }) },
  { kind: "angle", ask: (ctx) => ctx.getAngle({ prompt: "a", measures: "direction", basePoint: pt(0, 0) }) },
  { kind: "string", ask: (ctx) => ctx.getString({ prompt: "s" }) },
  { kind: "selection", ask: (ctx) => ctx.getSelection({ prompt: "sel" }) },
  {
    kind: "editText",
    ask: (ctx) =>
      ctx.editText({ prompt: "t", entity: makeText("t1", pt(0, 0), "hi", 2.5, "0") }),
  },
];

/** The kinds a click is supposed to answer — the other half of the agreement. */
const ANSWERABLE = new Set(["point", "distance", "angle"]);

describe("a click answers exactly the requests the session can resolve", () => {
  it("covers every pending kind, so the sweep below cannot be vacuous", () => {
    // The union in `pendingKind`'s own type, spelled out. Without this the file
    // would still pass having quietly stopped testing a kind somebody added.
    expect(CASES.map((c) => c.kind).sort()).toEqual(
      ["angle", "distance", "editText", "point", "selection", "string", "value"].sort(),
    );
    // And it has to be a mix, or "true exactly when" is satisfied by a constant.
    expect(CASES.filter((c) => ANSWERABLE.has(c.kind)).length).toBe(3);
    expect(CASES.filter((c) => !ANSWERABLE.has(c.kind)).length).toBe(4);
  });

  for (const c of CASES) {
    it(`${c.kind}: pickIsAnswer agrees with what a pick does`, async () => {
      const { session } = harness();
      let answered: { kind: string } | null = null;
      const def: CommandDef = {
        id: `test.${c.kind}`,
        title: c.kind,
        aliases: [`t${c.kind}`],
        async run(ctx) {
          answered = await c.ask(ctx);
        },
      };
      const running = session.run(def);
      await settle();

      expect(session.pendingKind).toBe(c.kind);
      const claimed = session.pickIsAnswer;
      expect(claimed).toBe(ANSWERABLE.has(c.kind));

      // A pick on empty space, which is the case that matters: it names no
      // entity, so a selection step has nothing to take from it and only a
      // coordinate request can be satisfied.
      session.pointerPick(pt(3, 4), null);
      await settle();
      expect(answered !== null).toBe(claimed);

      // Leave nothing hanging: a request the pick did not answer is still
      // pending, and the command would keep the suite waiting on it.
      session.cancel();
      await running;
    });
  }
});

describe("what a pick MEASURES", () => {
  it("answers a distance request from the BASE point, not from the origin", async () => {
    const { session } = harness();
    let value: number | null = null;
    const def: CommandDef = {
      id: "test.rad",
      title: "Rad",
      aliases: ["trad"],
      async run(ctx) {
        const r = await ctx.getDistance({ prompt: "Specify radius", basePoint: pt(10, 0) });
        if (r.kind === "distance") value = r.value;
      },
    };
    const running = session.run(def);
    await settle();
    // 3 from the base, 13 from the origin: a base point AT the origin — which
    // the sweep above uses — cannot tell those apart, and a mutation replacing
    // the measurement with `hypot(world)` survived until this existed.
    session.pointerPick(pt(13, 0), null);
    await running;
    expect(value).toBeCloseTo(3, 12);
  });
});

describe("the angle a pick lands on", () => {
  it("is the bearing from the base point to the picked coordinate", async () => {
    const { session } = harness();
    let radians: number | null = null;
    const def: CommandDef = {
      id: "test.rot",
      title: "Rot",
      aliases: ["trot"],
      async run(ctx) {
        const r = await ctx.getAngle({ prompt: "Specify rotation angle", measures: "turn", basePoint: pt(2, 2) });
        if (r.kind === "angle") radians = r.radians;
      },
    };
    const running = session.run(def);
    await settle();
    // Straight up from the base: a quarter turn, and NOT the bearing from the
    // origin, which the same pick would make 45°. A fixture symmetric about the
    // base point could not tell those apart.
    session.pointerPick(pt(2, 9), null);
    await running;
    expect(radians).toBeCloseTo(Math.PI / 2, 12);
  });
});
