import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { pt } from "../engine/geometry/vec";
import { WORLD_UCS } from "../engine/scene/ucs";
import type { CommandDef } from "./types";

/**
 * §16.2's POINT FILTERS, through the SESSION.
 *
 * The state machine is `pointFilter.test.ts`. This is the half that machine
 * cannot state: that a filter is reachable by TYPING at a point prompt, that a
 * PICK can supply one of its ordinates — which is the entire reason the feature
 * exists — and that the axes are the UCS's rather than the world's.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("Plan", "Plan");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

/** A command that asks for ONE point and hands it back. */
function asks(): { def: CommandDef; got: { at: unknown } } {
  const got: { at: unknown } = { at: null };
  const def: CommandDef = {
    id: "test.askpoint",
    title: "Ask Point",
    // ⚠ NOT empty: `session.run` echoes `aliases[0]` as the transcript's input
    // line, so a command with none throws before it asks anything.
    aliases: ["askpoint"],
    async run(ctx) {
      const res = await ctx.getPoint({ prompt: "Specify a point" });
      got.at = res.kind === "point" ? { point: res.point, z: res.z } : res.kind;
    },
  };
  return { def, got };
}

describe("a filter is typed at any point prompt", () => {
  it("takes X from one answer and Y from another", async () => {
    const { session } = harness();
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.submitText("7,100"); // X comes from here
    await settle();
    session.submitText("100,3"); // Y from here
    await settle();
    await running;
    expect(got.at).toEqual({ point: pt(7, 3), z: undefined });
  });

  it("prompts for what it still needs, in the drafter's words", async () => {
    const { session, echoes } = harness();
    const { def } = asks();
    void session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.submitText("7,100");
    await settle();
    const said = echoes.join("\n");
    expect(said).toContain("Take X of:");
    expect(said).toContain("(need YZ)");
    session.cancel();
  });

  it("⚠ takes an ordinate from a PICK, which is the whole feature", async () => {
    // `.x`, then click something — in the app that click is snapped, so this is
    // "the X of that endpoint". The state machine cannot state this: it is about
    // the pick path reaching the filter at all.
    const { session } = harness();
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.pointerPick(pt(7, 100), null);
    await settle();
    session.pointerPick(pt(100, 3), null);
    await settle();
    await running;
    expect(got.at).toEqual({ point: pt(7, 3), z: undefined });
  });

  it("mixes a typed ordinate with a picked one", async () => {
    const { session } = harness();
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.submitText("7,100");
    await settle();
    session.pointerPick(pt(100, 3), null);
    await settle();
    await running;
    expect(got.at).toEqual({ point: pt(7, 3), z: undefined });
  });

  it("composes a THIRD source with a second filter", async () => {
    const { session } = harness();
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.submitText("7,100");
    await settle();
    session.submitText(".y");
    await settle();
    session.submitText("100,3");
    await settle();
    session.submitText("0,0,9");
    await settle();
    await running;
    expect(got.at).toEqual({ point: pt(7, 3), z: 9 });
  });
});

describe("a Z-only prompt takes a bare number (§16.2)", () => {
  it("⚠ reads `5` as the ELEVATION, not as a distance", async () => {
    // Found by DRIVING: §16.2 said "a Z prompt takes a bare number" and the code
    // answered "Invalid point." — a bare number at a point prompt is DIRECT
    // DISTANCE ENTRY, which needs a locked vector, and at `(need Z)` there is
    // none. The section had a good argument, so the code learned it rather than
    // the sentence being struck.
    const { session } = harness();
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".xy");
    await settle();
    session.submitText("2,2");
    await settle();
    session.submitText("5");
    await settle();
    await running;
    expect(got.at).toEqual({ point: pt(2, 2), z: 5 });
  });

  it("takes a POINT at that prompt too, so the number is an addition", async () => {
    // The vacuity guard: if the bare number were the ONLY thing accepted there,
    // the branch would have broken the ordinary answer.
    const { session } = harness();
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".xy");
    await settle();
    session.submitText("2,2");
    await settle();
    session.submitText("0,0,9");
    await settle();
    await running;
    expect(got.at).toEqual({ point: pt(2, 2), z: 9 });
  });

  it("does NOT read a bare number at a `(need YZ)` prompt", async () => {
    // ⚠ Confined to a step taking Z ALONE. At `(need YZ)` a bare number is still
    // ambiguous between an ordinate and a distance, and guessing would break
    // direct-distance entry where it still means something. Here there is no
    // locked vector, so it is refused — and the prompt stays open.
    const { session, echoes } = harness();
    const { def } = asks();
    void session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.submitText("7,100");
    await settle();
    session.submitText("5");
    await settle();
    expect(echoes.join("\n")).toContain("Invalid point");
    expect(session.prompt).toContain("(need YZ)");
    session.cancel();
  });
});

describe("the LIVE prompt, not just the echo", () => {
  it("⚠ says what the filter wants, not what the command asked", async () => {
    // Found by DRIVING: the echo said "Take X of:" and "(need YZ)" while the
    // prompt beside the cursor — the line a drafter actually reads — went on
    // saying "Specify a point" throughout. Third time on this branch that the
    // surface being READ disagreed with what the app was doing.
    const { session } = harness();
    const { def } = asks();
    void session.run(def);
    await settle();
    expect(session.prompt).toContain("Specify a point");

    session.submitText(".x");
    await settle();
    expect(session.prompt).toBe("Take X of: ");

    session.submitText("7,100");
    await settle();
    expect(session.prompt).toContain("(need YZ)");
    session.cancel();
  });

  it("offers NO keywords mid-composition", async () => {
    // §10.2 makes keywords clickable, so `Close` at a `(need YZ)` prompt is a
    // button that would close a polyline with half a point in hand.
    const { session } = harness();
    const got: { at: unknown } = { at: null };
    const def: CommandDef = {
      id: "test.askkw",
      title: "Ask With Keywords",
      aliases: ["askkw"],
      async run(ctx) {
        const res = await ctx.getPoint({ prompt: "Next point", keywords: ["Close", "Undo"] });
        got.at = res.kind;
      },
    };
    void session.run(def);
    await settle();
    expect(session.keywords).toEqual(["Close", "Undo"]);

    session.submitText(".x");
    await settle();
    expect(session.keywords).toEqual([]);
    session.cancel();
    await settle();
    expect(got.at).toBe("cancelled");
  });

  it("gives the keywords BACK when the filter is cancelled", async () => {
    // The vacuity guard for the test above: keywords that never came back would
    // satisfy "empty mid-composition" and break every command after one.
    const { session } = harness();
    const def: CommandDef = {
      id: "test.askkw2",
      title: "Ask With Keywords",
      aliases: ["askkw2"],
      async run(ctx) {
        await ctx.getPoint({ prompt: "Next point", keywords: ["Close"] });
      },
    };
    void session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    expect(session.keywords).toEqual([]);
    session.cancel();
    await settle();

    void session.run(def);
    await settle();
    expect(session.keywords).toEqual(["Close"]);
    session.cancel();
  });
});

describe("what a filter must NOT swallow", () => {
  it("⚠ leaves `.5,3` as the COORDINATE it has always been", async () => {
    // The collision the strict token check exists for, asserted where a drafter
    // would meet it rather than only in the parser.
    const { session } = harness();
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".5,3");
    await settle();
    await running;
    expect(got.at).toEqual({ point: pt(0.5, 3), z: undefined });
  });

  it("refuses an axis already in hand rather than overwriting it", async () => {
    const { session, echoes } = harness();
    const { def } = asks();
    void session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.submitText("7,100");
    await settle();
    session.submitText(".x");
    await settle();
    expect(echoes.join("\n")).toContain("Already have X");
    session.cancel();
  });
});

describe("a half-composed filter dies with its prompt", () => {
  it("⚠ does not eat the NEXT command's first pick", async () => {
    // The defect this prevents is invisible: type `.x`, press Escape, start
    // another command, and its first click is silently taken as an ordinate —
    // a command that appears to ignore a pick with nothing on screen to say why.
    const { session } = harness();
    const first = asks();
    void session.run(first.def);
    await settle();
    session.submitText(".x");
    await settle();
    session.cancel();
    await settle();

    const second = asks();
    const running = session.run(second.def);
    await settle();
    session.pointerPick(pt(4, 5), null);
    await settle();
    await running;
    // The point ITSELF, not an ordinate taken from it.
    expect(second.got.at).toEqual({ point: pt(4, 5), z: undefined });
  });
});

describe("the axes are the UCS's (§16.3)", () => {
  it("takes the ordinate along the FRAME's axis, not the world's", async () => {
    // ⚠ Under a frame rotated 90°, the UCS X axis points along world +Y — so
    // "the X of (7, 100)" is a different world coordinate from the world X, and
    // a filter computing in the wrong frame lands somewhere else entirely. The
    // fixture is rotated by a right angle deliberately: it makes the two answers
    // maximally far apart rather than subtly different.
    const { drawing, session } = harness();
    drawing.ucs.set({ ...WORLD_UCS, name: null, angle: Math.PI / 2 });
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.submitText("7,0");
    await settle();
    session.submitText("0,3");
    await settle();
    await running;
    // UCS (7, 3) with the frame turned 90° is world (−3, 7).
    const at = got.at as { point: { x: number; y: number } };
    expect(at.point.x).toBeCloseTo(-3, 9);
    expect(at.point.y).toBeCloseTo(7, 9);
  });

  it("converts a PICKED ordinate into the frame too", async () => {
    // ⚠ A MUTATION SURVIVOR: the test above types both answers, so the PICK
    // path's conversion was never exercised under a rotated frame and feeding it
    // world coordinates changed no result. Two routes into one composition, and
    // only one of them asserted — the same shape as §7.4's two toggles.
    //
    // The frame is turned 90°, so its X axis runs along world +Y: a pick at
    // world (0, 7) has UCS x = 7, and one at world (−3, 0) has UCS y = 3.
    const { drawing, session } = harness();
    drawing.ucs.set({ ...WORLD_UCS, name: null, angle: Math.PI / 2 });
    const { def, got } = asks();
    const running = session.run(def);
    await settle();
    session.submitText(".x");
    await settle();
    session.pointerPick(pt(0, 7), null);
    await settle();
    session.pointerPick(pt(-3, 0), null);
    await settle();
    await running;
    const at = got.at as { point: { x: number; y: number } };
    expect(at.point.x).toBeCloseTo(-3, 9);
    expect(at.point.y).toBeCloseTo(7, 9);
  });
});
