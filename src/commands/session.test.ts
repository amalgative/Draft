import { describe, expect, test } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { pt } from "../engine/geometry/vec";
import { makeCircle, makeLine, makeText, normalOf } from "../engine/scene/entity";
import { place, planeFrame } from "../engine/geometry/plane";
import type { CommandContext, CommandDef } from "./types";

/**
 * Session-level tests, driving commands with scripted input.
 *
 * This is the harness plan.md §8 task 12 called for: a command is a coroutine over
 * requests, so it can be exercised with no DOM and no pointer at all.
 */
function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

/** Let pending microtasks settle so an awaited request resolves. */
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("keyword resolution reaches every request type", () => {
  /**
   * THE regression this locks down.
   *
   * The keyword branch used to clear `pending` but resolve only `point` and
   * `value` requests. A keyword answered on a distance, angle or string request
   * therefore left its promise dangling forever — the command hung mid-run while
   * the session reported itself idle, so it looked like the command had simply
   * exited. It silently broke CIRCLE's Diameter, ROTATE's and SCALE's
   * Copy/Reference, and every LAYER keyword.
   *
   * Each case below would hang (and time out) rather than fail loudly.
   */
  const KEYWORD = "Wibble"; // one keyword for every case, so the answer is shared
  const answer = "w";

  const cases: {
    name: string;
    request: (ctx: CommandContext) => Promise<{ kind: string; keyword?: string }>;
  }[] = [
    { name: "getPoint", request: (ctx) => ctx.getPoint({ prompt: "p", keywords: [KEYWORD] }) },
    { name: "getValue", request: (ctx) => ctx.getValue({ prompt: "v", keywords: [KEYWORD] }) },
    {
      name: "getDistance",
      request: (ctx) =>
        ctx.getDistance({ prompt: "d", keywords: [KEYWORD], basePoint: pt(0, 0) }),
    },
    {
      name: "getAngle",
      request: (ctx) => ctx.getAngle({ prompt: "a", measures: "direction", keywords: [KEYWORD], basePoint: pt(0, 0) }),
    },
    { name: "getString", request: (ctx) => ctx.getString({ prompt: "s", keywords: [KEYWORD] }) },
  ];

  for (const c of cases) {
    test(`${c.name} resolves a keyword instead of hanging`, async () => {
      const { session } = harness();
      let got: { kind: string; keyword?: string } | null = null;
      let finished = false;

      const def: CommandDef = {
        id: `test.${c.name}`,
        title: c.name,
        aliases: [c.name.toLowerCase()],
        async run(ctx) {
          got = await c.request(ctx);
          finished = true;
        },
      };

      const running = session.run(def);
      await settle();
      // Answer with a keyword prefix, as a user would.
      session.submitText(answer);
      await settle();
      await running;

      expect(finished).toBe(true);
      expect(got).toBeTruthy();
      expect(got!.kind).toBe("keyword");
      expect(got!.keyword).toBe(KEYWORD);
    });
  }
});

describe("scripted command runs", () => {
  test("a point request resolves from typed coordinates", async () => {
    const { session } = harness();
    const seen: { x: number; y: number }[] = [];
    const def: CommandDef = {
      id: "test.points",
      title: "Points",
      aliases: ["points"],
      async run(ctx) {
        const first = await ctx.getPoint({ prompt: "point" });
        if (first.kind === "point") seen.push(first.point);
        // A RELATIVE coordinate needs a base point; without one it cannot resolve
        // and the request re-prompts, which is correct behaviour.
        const second = await ctx.getPoint({
          prompt: "next point",
          basePoint: first.kind === "point" ? first.point : null,
        });
        if (second.kind === "point") seen.push(second.point);
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("3,4");
    await settle();
    session.submitText("@2,0");
    await settle();
    await running;

    expect(seen).toEqual([
      { x: 3, y: 4 },
      { x: 5, y: 4 }, // relative to the previous point
    ]);
  });

  test("Escape unwinds a command rather than wedging the session", async () => {
    const { session } = harness();
    let cancelled = false;
    const def: CommandDef = {
      id: "test.cancel",
      title: "Cancel",
      aliases: ["canceltest"],
      async run(ctx) {
        const r = await ctx.getPoint({ prompt: "point" });
        cancelled = r.kind === "cancelled";
      },
    };
    const running = session.run(def);
    await settle();
    session.cancel();
    await running;

    expect(cancelled).toBe(true);
    expect(session.isBusy).toBe(false);
    expect(session.pendingKind).toBeNull();
  });

  test("a command that throws does not leave the session busy", async () => {
    const { session, log } = harness();
    const def: CommandDef = {
      id: "test.throws",
      title: "Throws",
      aliases: ["throwtest"],
      async run() {
        throw new Error("boom");
      },
    };
    await session.run(def);
    expect(session.isBusy).toBe(false);
    expect(log.some((l) => l.includes("boom"))).toBe(true);
  });

  test("a string request takes raw text, not a parsed coordinate", async () => {
    // A layer legitimately called "10,20" must survive.
    const { session } = harness();
    let got = "";
    const def: CommandDef = {
      id: "test.string",
      title: "Str",
      aliases: ["strtest"],
      async run(ctx) {
        const r = await ctx.getString({ prompt: "name" });
        if (r.kind === "string") got = r.value;
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("10,20");
    await settle();
    await running;
    expect(got).toBe("10,20");
  });

  test("an empty submit takes a string request's default", async () => {
    const { session } = harness();
    let got = "";
    const def: CommandDef = {
      id: "test.default",
      title: "Def",
      aliases: ["deftest"],
      async run(ctx) {
        const r = await ctx.getString({ prompt: "name", defaultValue: "WALLS" });
        if (r.kind === "string") got = r.value;
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("");
    await settle();
    await running;
    expect(got).toBe("WALLS");
  });
});

describe("Enter takes the advertised default", () => {
  /**
   * The counterpart to the keyword regression above.
   *
   * A prompt reading `Specify height <2.5>` promises that Enter means 2.5. Only
   * `getString` honoured a default; on the numeric requests an empty submit
   * CANCELLED, so TEXT's rotation prompt aborted the command and its height
   * prompt threw away the last-used value — while displaying a default the whole
   * time. Each case here hangs (and times out) if the empty submit resolves
   * nothing at all.
   */
  const cases: {
    name: string;
    request: (ctx: CommandContext) => Promise<{ kind: string }>;
    expected: { kind: string } & Record<string, unknown>;
  }[] = [
    {
      name: "getValue",
      request: (ctx) => ctx.getValue({ prompt: "v", defaultValue: 7 }),
      expected: { kind: "value", value: 7 },
    },
    {
      name: "getDistance",
      request: (ctx) =>
        ctx.getDistance({ prompt: "d", basePoint: pt(0, 0), defaultValue: 2.5 }),
      expected: { kind: "distance", value: 2.5 },
    },
    {
      name: "getAngle",
      request: (ctx) => ctx.getAngle({ prompt: "a", measures: "direction", basePoint: pt(0, 0), defaultValue: 0 }),
      expected: { kind: "angle", radians: 0 },
    },
    {
      name: "getString",
      request: (ctx) => ctx.getString({ prompt: "s", defaultValue: "Standard" }),
      expected: { kind: "string", value: "Standard" },
    },
  ];

  for (const c of cases) {
    test(`${c.name} resolves an empty submit to its default`, async () => {
      const { session } = harness();
      let got: unknown = null;
      const def: CommandDef = {
        id: `test.def.${c.name}`,
        title: c.name,
        aliases: [`def${c.name.toLowerCase()}`],
        async run(ctx) {
          got = await c.request(ctx);
        },
      };
      const running = session.run(def);
      await settle();
      session.submitText(""); // bare Enter
      await settle();
      await running;

      expect(got).toEqual(c.expected);
    });
  }

  test("with NO default, an empty submit still cancels", async () => {
    // Enter must not invent a value. This is the behaviour every command without
    // a default relies on to end or abort a step.
    const { session } = harness();
    let got: { kind: string } | null = null;
    const def: CommandDef = {
      id: "test.nodefault",
      title: "NoDefault",
      aliases: ["nodefaulttest"],
      async run(ctx) {
        got = await ctx.getValue({ prompt: "v" });
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("");
    await settle();
    await running;

    expect(got!.kind).toBe("cancelled");
  });

  test("a typed value still WINS over the default", async () => {
    const { session } = harness();
    let got: { kind: string; value?: number } | null = null;
    const def: CommandDef = {
      id: "test.typedwins",
      title: "TypedWins",
      aliases: ["typedwins"],
      async run(ctx) {
        got = await ctx.getValue({ prompt: "v", defaultValue: 7 });
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("42");
    await settle();
    await running;

    expect(got).toEqual({ kind: "value", value: 42 });
  });
});

describe("unit syntax reaches every prompt (spec.md §1.1, §8.1)", () => {
  /**
   * §1.1: "Distances accept the full unit syntax of §8.1." That is only true if
   * the parser the command line uses IS the unit parser — a second, stricter
   * number reader in `coords.ts` would make `1'2"` work in the status bar and
   * fail at the prompt.
   */
  test("a feet-and-inches coordinate resolves at a point prompt", async () => {
    const { session } = harness();
    let got: { x: number; y: number } | null = null;
    const def: CommandDef = {
      id: "test.unitpoint",
      title: "UnitPoint",
      aliases: ["unitpoint"],
      async run(ctx) {
        const r = await ctx.getPoint({ prompt: "p" });
        if (r.kind === "point") got = r.point;
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText(`1'2-3/4",0`);
    await settle();
    await running;

    expect(got).toEqual({ x: 14.75, y: 0 });
  });

  test("a mixed-fraction distance resolves at a distance prompt", async () => {
    const { session } = harness();
    let got: number | null = null;
    const def: CommandDef = {
      id: "test.unitdist",
      title: "UnitDist",
      aliases: ["unitdist"],
      async run(ctx) {
        const r = await ctx.getDistance({ prompt: "d", basePoint: pt(0, 0) });
        if (r.kind === "distance") got = r.value;
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("14 1/2");
    await settle();
    await running;

    expect(got).toBe(14.5);
  });

  test("deg/min/sec resolves at an angle prompt", async () => {
    const { session } = harness();
    let got: number | null = null;
    const def: CommandDef = {
      id: "test.unitangle",
      title: "UnitAngle",
      aliases: ["unitangle"],
      async run(ctx) {
        const r = await ctx.getAngle({ prompt: "a", measures: "direction", basePoint: pt(0, 0) });
        if (r.kind === "angle") got = r.radians;
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText(`45d30'0"`);
    await settle();
    await running;

    expect(got).toBeCloseTo(((45 + 30 / 60) * Math.PI) / 180);
  });

  test("a polar coordinate takes a unit distance AND a dms angle", async () => {
    const { session } = harness();
    let got: { x: number; y: number } | null = null;
    const def: CommandDef = {
      id: "test.unitpolar",
      title: "UnitPolar",
      aliases: ["unitpolar"],
      async run(ctx) {
        const first = await ctx.getPoint({ prompt: "p" });
        const second = await ctx.getPoint({
          prompt: "q",
          basePoint: first.kind === "point" ? first.point : null,
        });
        if (second.kind === "point") got = second.point;
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("0,0");
    await settle();
    session.submitText(`@1'<90d0'0"`);
    await settle();
    await running;

    expect(got!.x).toBeCloseTo(0);
    expect(got!.y).toBeCloseTo(12); // one foot, straight up
  });

  test("a bare number at an angle prompt is still DEGREES", async () => {
    // The regression that matters most in this wiring: if the angle branch read
    // the display format, typing 90 in a radians drawing would rotate by 5157°.
    const { session } = harness();
    let got: number | null = null;
    const def: CommandDef = {
      id: "test.baredeg",
      title: "BareDeg",
      aliases: ["baredeg"],
      async run(ctx) {
        const r = await ctx.getAngle({ prompt: "a", measures: "direction", basePoint: pt(0, 0) });
        if (r.kind === "angle") got = r.radians;
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("90");
    await settle();
    await running;

    expect(got).toBeCloseTo(Math.PI / 2);
  });

  test("unreadable input re-prompts instead of resolving to a wrong point", async () => {
    const { session, log } = harness();
    let resolved = false;
    const def: CommandDef = {
      id: "test.badinput",
      title: "BadInput",
      aliases: ["badinput"],
      async run(ctx) {
        const r = await ctx.getPoint({ prompt: "p" });
        resolved = r.kind === "point";
      },
    };
    const running = session.run(def);
    await settle();
    session.submitText("1-2,0"); // ambiguous without a foot mark — refused
    await settle();
    expect(resolved).toBe(false);
    expect(log.some((l) => l.includes("Invalid point"))).toBe(true);

    session.submitText("3,4"); // still pending, so a retype works
    await settle();
    await running;
    expect(resolved).toBe(true);
  });
});

describe("new geometry is created at the current elevation (spec.md §16.8)", () => {
  const drawOneLine = async (drawing: Drawing, session: CommandSession) => {
    const def: CommandDef = {
      id: "test.drawline",
      title: "Draw Line",
      aliases: ["drawline"],
      async run(ctx) {
        ctx.commit([makeLine(ctx.nextId(), pt(0, 0), pt(10, 0), drawing.activeLayer)]);
      },
    };
    await session.run(def);
    await settle();
    return [...drawing.all()][0];
  };

  test("a flat drawing commits entities with NO elevation field", async () => {
    // Absent means zero. A purely 2D drawing must not start carrying a field
    // because 3D exists — its file, its DXF and its equality all stay as they were.
    const { drawing, session } = harness();
    const e = await drawOneLine(drawing, session);
    expect(e.elevation).toBeUndefined();
  });

  test("a non-zero current elevation is stamped onto committed entities", async () => {
    const { drawing, session } = harness();
    drawing.currentElevation = 12.5;
    const e = await drawOneLine(drawing, session);
    expect(e.elevation).toBe(12.5);
  });

  test("an entity that carries its own elevation keeps it", async () => {
    // The command's intent wins over the ambient setting — otherwise a command
    // that deliberately places geometry at a computed Z could never do so.
    const { drawing, session } = harness();
    drawing.currentElevation = 12.5;
    const def: CommandDef = {
      id: "test.drawat",
      title: "Draw At",
      aliases: ["drawat"],
      async run(ctx) {
        const line = makeLine(ctx.nextId(), pt(0, 0), pt(1, 0), drawing.activeLayer);
        ctx.commit([{ ...line, elevation: -3 }]);
      },
    };
    await session.run(def);
    await settle();
    expect([...drawing.all()][0].elevation).toBe(-3);
  });

  test("loading a drawing does NOT restamp its entities", async () => {
    // The reason the stamp lives in `commit` and not in `Drawing.add`:
    // deserialization goes through `add`, and stamping there would overwrite
    // every loaded entity's elevation with whatever the session was set to.
    const { drawing } = harness();
    drawing.currentElevation = 99;
    drawing.add({ ...makeLine("A", pt(0, 0), pt(1, 0), drawing.activeLayer), elevation: 4 });
    drawing.add(makeLine("B", pt(0, 0), pt(1, 0), drawing.activeLayer));
    const byId = new Map([...drawing.all()].map((e) => [e.id, e]));
    expect(byId.get("A")!.elevation).toBe(4);
    expect(byId.get("B")!.elevation).toBeUndefined();
  });
});

describe("thickness is stamped like elevation, but not onto annotation", () => {
  const commitVia = async (
    drawing: Drawing,
    session: CommandSession,
    make: (id: string) => import("../engine/scene/entity").Entity,
  ) => {
    const def: CommandDef = {
      id: "test.commitone",
      title: "Commit One",
      aliases: ["commitone"],
      async run(ctx) {
        ctx.commit([make(ctx.nextId())]);
      },
    };
    await session.run(def);
    await settle();
    return [...drawing.all()][0];
  };

  test("a non-zero current thickness reaches new geometry", async () => {
    const { drawing, session } = harness();
    drawing.currentThickness = 8;
    const e = await commitVia(drawing, session, (id) =>
      makeLine(id, pt(0, 0), pt(1, 0), drawing.activeLayer),
    );
    expect(e.thickness).toBe(8);
  });

  test("elevation and thickness stamp together", async () => {
    const { drawing, session } = harness();
    drawing.currentElevation = 3;
    drawing.currentThickness = 8;
    const e = await commitVia(drawing, session, (id) =>
      makeLine(id, pt(0, 0), pt(1, 0), drawing.activeLayer),
    );
    expect(e.elevation).toBe(3);
    expect(e.thickness).toBe(8);
  });

  test("TEXT is never given a thickness", async () => {
    // Annotation is flat by definition (spec.md §16.8). Offering the property
    // and ignoring it would be worse than not offering it.
    const { drawing, session } = harness();
    drawing.currentThickness = 8;
    const e = await commitVia(drawing, session, (id) =>
      makeText(id, pt(0, 0), "hello", 2.5, drawing.activeLayer),
    );
    expect(e.thickness).toBeUndefined();
  });

  test("a flat drawing still commits with neither field", async () => {
    const { drawing, session } = harness();
    const e = await commitVia(drawing, session, (id) =>
      makeLine(id, pt(0, 0), pt(1, 0), drawing.activeLayer),
    );
    expect(e.elevation).toBeUndefined();
    expect(e.thickness).toBeUndefined();
  });
});

describe("typed selection (spec.md §3.4)", () => {
  /** A command that just reports what its selection request resolved to. */
  const capture = (out: string[][]): CommandDef => ({
    id: "test.select",
    title: "Select Test",
    aliases: ["seltest"],
    async run(ctx: CommandContext) {
      const sel = await ctx.getSelection({ prompt: "Select objects" });
      out.push(sel.kind === "selection" ? [...sel.ids] : ["cancelled"]);
    },
  });

  test("ALL reaches every selectable entity, and Enter closes the set", async () => {
    // The gap this fills is bigger than the keyword: §3.1 and §3.2 describe
    // selection entirely as pointer gestures, so before this there was no way at
    // all to reach a modify command without a mouse.
    const { drawing, session } = harness();
    drawing.addMany([
      makeLine("1", pt(0, 0), pt(1, 0), "0"),
      makeLine("2", pt(0, 1), pt(1, 1), "0"),
    ]);
    const got: string[][] = [];
    void session.run(capture(got));
    await settle();
    session.submitText("all");
    session.submitText("");
    await settle();
    expect(got[0]?.sort()).toEqual(["1", "2"]);
  });

  test("ALL skips what a click could not have reached", async () => {
    // A consumed profile (§16.11) is in the drawing and is not part of it. ALL
    // handing a command something the drafter cannot see would be worse than
    // having no ALL at all.
    const { drawing, session } = harness();
    drawing.addMany([
      makeLine("1", pt(0, 0), pt(1, 0), "0"),
      { ...makeLine("2", pt(0, 1), pt(1, 1), "0"), consumedBy: "9" },
    ]);
    const got: string[][] = [];
    void session.run(capture(got));
    await settle();
    session.submitText("ALL");
    session.submitText("");
    await settle();
    expect(got[0]).toEqual(["1"]);
  });

  test("ADDS and re-prompts rather than resolving, so it composes", async () => {
    // Two ALLs in a row must not double-count, and the request must still be
    // pending after one — that is what lets ALL be followed by Shift-clicking
    // the two things you did not mean.
    const { drawing, session } = harness();
    drawing.addMany([makeLine("1", pt(0, 0), pt(1, 0), "0")]);
    const got: string[][] = [];
    void session.run(capture(got));
    await settle();
    session.submitText("all");
    expect(session.pendingKind).toBe("selection");
    session.submitText("all");
    session.submitText("");
    await settle();
    expect(got[0]).toEqual(["1"]);
  });

  test("refuses an unknown option instead of silently ignoring it", async () => {
    // Typed text at a selection prompt used to fall through every branch and do
    // nothing whatsoever, which reads as a frozen command line.
    const { drawing, session, log } = harness();
    drawing.addMany([makeLine("1", pt(0, 0), pt(1, 0), "0")]);
    const got: string[][] = [];
    void session.run(capture(got));
    await settle();
    session.submitText("wibble");
    expect(session.pendingKind).toBe("selection");
    expect(log.some((l) => l.includes("not a selection option"))).toBe(true);
    session.submitText("");
    await settle();
    expect(got[0]).toEqual([]);
  });
});

describe("a typed point carries its height to the command (spec.md §16.2)", () => {
  /** Run a command that records what every point request resolved to. */
  async function pointsFrom(inputs: string[], elevation = 0) {
    const { drawing, session } = harness();
    drawing.currentElevation = elevation;
    const seen: { x: number; y: number; z?: number }[] = [];
    const def: CommandDef = {
      id: "test.points",
      title: "Points",
      aliases: ["tp"],
      async run(ctx) {
        let base: { x: number; y: number } | null = null;
        for (let i = 0; i < inputs.length; i++) {
          const r = await ctx.getPoint({ prompt: "p", basePoint: base });
          if (r.kind !== "point") return;
          seen.push({ ...r.point, z: r.z });
          base = r.point;
        }
      },
    };
    const running = session.run(def);
    await settle();
    for (const text of inputs) {
      session.submitText(text);
      await settle();
    }
    await running;
    return seen;
  }

  test("an absolute Z reaches the command", async () => {
    // The whole point of the third ordinate: a command that wants a point off
    // the construction plane — CYLINDER's axis endpoint, ROTATE3D's axis — can
    // only have one if the session carries it.
    expect(await pointsFrom(["10,20,30"])).toEqual([{ x: 10, y: 20, z: 30 }]);
  });

  test("an omitted Z is left ABSENT, so the command applies the elevation", async () => {
    // §16.2's rule is that an omitted Z is the CURRENT ELEVATION, not zero, and
    // the session cannot apply it for the command: most commands make planar
    // geometry and never ask. Absent is how it says "not stated".
    expect(await pointsFrom(["10,20"], 60)).toEqual([{ x: 10, y: 20, z: undefined }]);
  });

  test("a relative rise is measured from the construction PLANE", async () => {
    // Working on a roof at 60, `@0,0,2` is 62 — not 2. Measuring from zero is
    // the mistake that makes the whole elevation setting pointless.
    const seen = await pointsFrom(["10,20", "@0,0,2"], 60);
    expect(seen[1]).toEqual({ x: 10, y: 20, z: 62 });
  });

  test("the spherical form arrives as a slope from the plane", async () => {
    const seen = await pointsFrom(["0,0", "@10<0<30"], 5);
    expect(seen[1].x).toBeCloseTo(10 * Math.cos(Math.PI / 6), 9);
    expect(seen[1].z).toBeCloseTo(5 + 5, 9);
  });
});

describe("typed WINDOW and CROSSING selection (spec.md §3.4)", () => {
  /** A drawing with two lines: one wholly inside the box, one straddling it. */
  function scene() {
    const h = harness();
    h.drawing.addMany([
      makeLine("in", pt(1, 1), pt(4, 4), "0"),
      makeLine("across", pt(3, 3), pt(40, 40), "0"),
      makeLine("out", pt(60, 60), pt(70, 70), "0"),
    ]);
    return h;
  }

  /** Run a bare selection command, feeding it lines, and report what it got. */
  async function select(h: ReturnType<typeof harness>, inputs: string[]) {
    let ids: string[] = [];
    const def: CommandDef = {
      id: "test.select",
      title: "Select",
      aliases: ["ts"],
      async run(ctx) {
        const sel = await ctx.getSelection({ prompt: "Select objects" });
        if (sel.kind === "selection") ids = sel.ids;
      },
    };
    const running = h.session.run(def);
    await settle();
    for (const text of inputs) {
      h.session.submitText(text);
      await settle();
    }
    h.session.submitText("");
    await settle();
    await running;
    return ids;
  }

  test("a WINDOW takes only what is wholly inside it", async () => {
    // The difference between the two is the whole reason both exist, and getting
    // it backwards is how a drafter erases the wall they were dimensioning.
    expect(await select(scene(), ["W 0,0 10,10"])).toEqual(["in"]);
  });

  test("a CROSSING takes anything it touches", async () => {
    expect((await select(scene(), ["C 0,0 10,10"])).sort()).toEqual(["across", "in"]);
  });

  test("asks for the corners when they are not given", async () => {
    // A drafter types `W` and expects to be asked. The command never learns any
    // of it happened — it made one selection request and got one answer.
    const h = scene();
    expect(await select(h, ["W", "0,0", "10,10"])).toEqual(["in"]);
    expect(h.log.join(" ")).toMatch(/first corner of the window/i);
    expect(h.log.join(" ")).toMatch(/opposite corner/i);
  });

  test("takes the full name as well as the letter", async () => {
    expect(await select(scene(), ["window 0,0 10,10"])).toEqual(["in"]);
    expect((await select(scene(), ["crossing 0,0 10,10"])).sort()).toEqual(["across", "in"]);
  });

  test("a WPOLYGON takes what is wholly inside an arbitrary shape", async () => {
    // The shape a rectangle cannot express — and `scene()`'s two lines are
    // separated diagonally, so a polygon that takes one and not the other is a
    // claim no bounding box could make.
    expect(await select(scene(), ["WP", "-1,-1", "11,-1", "11,11", "-1,11", ""])).toEqual(["in"]);
  });

  test("a CPOLYGON takes anything it touches", async () => {
    expect(
      (await select(scene(), ["CP", "-1,-1", "11,-1", "11,11", "-1,11", ""])).sort(),
    ).toEqual(["across", "in"]);
  });

  test("`W` is still a WINDOW, not a WPolygon with a missing letter", async () => {
    // The two option names share a first letter, so the polygon forms have to be
    // matched before the box ones — otherwise `wp` reads as a window followed by
    // a stray `p` and the drafter is asked for corners they did not want.
    expect(await select(scene(), ["W 0,0 10,10"])).toEqual(["in"]);
  });

  test("a polygon of fewer than three points is refused, not silently empty", async () => {
    const h = scene();
    expect(await select(h, ["WP", "0,0", "10,10", ""])).toEqual([]);
    expect(h.log.join(" ")).toMatch(/at least three points/i);
  });

  test("⚠ an empty Enter at a typed window's corner abandons the WINDOW, not the command", async () => {
    // Review list 7.12 (docs/internal/STATUS.md, the SUBTRACT drive): Enter at "Specify first
    // corner of the window" resolved the whole SELECTION with nothing picked, so
    // the command ended silently. A polygon or fence short of points already
    // says so and goes back to "Select objects"; a box now does the same.
    const h = scene();
    expect(await select(h, ["W", "", "W 0,0 10,10"]), "the command ended at the empty Enter").toEqual(["in"]);
    expect(h.log.join(" ")).toMatch(/window needs two corners/i);
  });

  test("⚠ …and with one corner given, a CROSSING says the same", async () => {
    const h = scene();
    expect((await select(h, ["C", "0,0", "", "C 0,0 10,10"])).sort()).toEqual(["across", "in"]);
    expect(h.log.join(" ")).toMatch(/crossing window needs two corners/i);
  });

  test("a FENCE needs two points, and says so with one", async () => {
    const h = scene();
    expect(await select(h, ["F", "0,0", ""])).toEqual([]);
    expect(h.log.join(" ")).toMatch(/at least two points/i);
  });

  test("a fence catches what it CROSSES", async () => {
    // `in` runs (1,1)–(4,4) and `across` runs (3,3)–(40,40), so a fence at x = 8
    // cuts `across` alone — the opposite of what the polygon forms above did with
    // the same region, and a claim only a line-shaped selector can make.
    expect(await select(scene(), ["F", "8,0", "8,20", ""])).toEqual(["across"]);
  });

  test("LAST selects what was most recently created", async () => {
    // §3.4's Last. The state nothing tracked until now: the drawing is an
    // id-keyed map with no insertion order to ask about, so what a commit
    // created has to be recorded on the way in.
    const h = scene();
    h.drawing.markCreated(["across"]);
    expect(await select(h, ["L"])).toEqual(["across"]);
    expect(await select(h, ["last"])).toEqual(["across"]);
  });

  test("LAST means the whole batch, not the last of it", async () => {
    // One command routinely makes several — EXTRUDE over a window of profiles,
    // an ARRAY — and a drafter who types `L` afterwards means the thing they
    // just made, not whichever piece happened to be written last.
    const h = scene();
    h.drawing.markCreated(["in", "across"]);
    expect((await select(h, ["L"])).sort()).toEqual(["across", "in"]);
  });

  test("LAST will not resurrect what has since been ERASED", async () => {
    // The record is of ids, and an id whose entity has gone selects nothing —
    // rather than throwing, or handing the command a ghost.
    const h = scene();
    h.drawing.markCreated(["in"]);
    h.drawing.remove(["in"]);
    expect(await select(h, ["L"])).toEqual([]);
  });

  test("PREVIOUS selects what was selected before the command", async () => {
    // §3.4's Previous. Captured when the command starts, because a
    // selection-first command clears the drawing's set as it takes it over —
    // asking afterwards would always answer nothing.
    const h = scene();
    h.drawing.setSelection(["in", "out"]);
    expect((await select(h, ["P"])).sort()).toEqual(["in", "out"]);
  });

  test("PREVIOUS is the selection at the START, not whatever the command has picked", async () => {
    // The distinction that makes it useful: `W 0,0 10,10` then `P` must still
    // mean what was selected before, so a drafter can add the old set back to a
    // new one. If it tracked the LIVE selection, P would be a no-op that
    // re-found whatever had just been picked.
    //
    // With its own request rather than the shared helper's, because this needs a
    // command that does NOT take the existing selection — one that did would
    // consume it at the door and never read a typed option at all. And the box
    // is given by the ASKED form, which is the path that writes the drawing's
    // selection as it goes: with the corners on one line the live selection never
    // changes, and a Previous that tracked it would pass by accident.
    const h = scene();
    h.drawing.setSelection(["out"]);
    let ids: string[] = [];
    const def: CommandDef = {
      id: "test.prev",
      title: "Prev",
      aliases: ["tp"],
      async run(ctx) {
        const sel = await ctx.getSelection({ prompt: "Select objects", useExisting: false });
        if (sel.kind === "selection") ids = [...sel.ids];
      },
    };
    const running = h.session.run(def);
    await settle();
    for (const text of ["W", "0,0", "10,10", "P"]) {
      h.session.submitText(text);
      await settle();
    }
    h.session.submitText("");
    await settle();
    await running;
    expect(ids.sort()).toEqual(["in", "out"]);
  });

  test("PREVIOUS recalls the set the LAST COMMAND used, once nothing is selected", async () => {
    // The reading that makes Previous worth having, and the one driving the app
    // exposed. A completed command leaves nothing highlighted, so "the selection
    // before this command" taken literally is empty exactly when a drafter
    // reaches for P — right after moving something and wanting to move it again.
    const h = scene();
    expect(await select(h, ["W 0,0 10,10"])).toEqual(["in"]);
    // Cleared EXPLICITLY, which is what a real command does when it finishes —
    // other CAD programs leave nothing highlighted after a MOVE. The harness
    // command here does not, so the state has to be set up rather than assumed;
    // the claim is that Previous still answers once the live selection has gone.
    h.drawing.clearSelection();
    expect(h.drawing.selected.size).toBe(0);
    expect(await select(h, ["P"])).toEqual(["in"]);
  });

  test("neither hands back what a click could not reach", async () => {
    // A consumed profile is not selectable, and Last must not be a side door
    // into it — the same rule ALL follows.
    const h = scene();
    const e = h.drawing.get("in")!;
    h.drawing.replace({ ...e, consumedBy: "S" });
    h.drawing.markCreated(["in"]);
    expect(await select(h, ["L"])).toEqual([]);
  });

  test("REPORTS the box, so STRETCH can use a typed window", async () => {
    // STRETCH is the one command that needs the window and not just the ids:
    // which vertices move depends on what the box captured (§6.6). A typed
    // selection that resolved the right objects but reported no window was
    // refused by it — the ids were right and the command still could not run.
    const h = scene();
    let got: { box?: { minX: number; maxX: number }; crossing: boolean } | undefined;
    const def: CommandDef = {
      id: "test.window",
      title: "Window",
      aliases: ["tw"],
      async run(ctx) {
        const sel = await ctx.getSelection({ prompt: "Select objects" });
        if (sel.kind === "selection") got = sel.windows?.[sel.windows.length - 1];
      },
    };
    const running = h.session.run(def);
    await settle();
    h.session.submitText("C 0,0 10,10");
    await settle();
    h.session.submitText("");
    await settle();
    await running;
    expect(got?.crossing).toBe(true);
    expect(got?.box?.minX).toBe(0);
    expect(got?.box?.maxX).toBe(10);
  });

  test("reports a WINDOW as a window, not a crossing", async () => {
    // The flag is what tells STRETCH whether it is stretching or moving, so a
    // box reported with the wrong one is worse than no box at all.
    const h = scene();
    let crossing: boolean | undefined;
    const def: CommandDef = {
      id: "test.window2",
      title: "Window2",
      aliases: ["tw2"],
      async run(ctx) {
        const sel = await ctx.getSelection({ prompt: "Select objects" });
        if (sel.kind === "selection") crossing = sel.windows?.[sel.windows.length - 1]?.crossing;
      },
    };
    const running = h.session.run(def);
    await settle();
    h.session.submitText("W");
    await settle();
    h.session.submitText("0,0");
    await settle();
    h.session.submitText("10,10");
    await settle();
    h.session.submitText("");
    await settle();
    await running;
    expect(crossing).toBe(false);
  });

  test("COMPOSES with a second box, as §3.4 requires", async () => {
    // "An option ADDS to the selection in progress and re-prompts with a count."
    const ids = await select(scene(), ["W 0,0 10,10", "W 50,50 80,80"]);
    expect(ids.sort()).toEqual(["in", "out"]);
  });

  test("an ASKED box adds to what is already selected", async () => {
    // The composing rule has to hold on BOTH paths — the one that takes its
    // corners from the line, and the one that asks for them. Only the second
    // keeps the half-finished box in the session, which is where it could
    // quietly replace the selection instead of adding to it.
    const ids = await select(scene(), ["W 50,50 80,80", "W", "0,0", "10,10"]);
    expect(ids.sort()).toEqual(["in", "out"]);
  });

  test("takes its corners either way round", async () => {
    // A drafter types the corner they are nearest, which is as often the top
    // right as the bottom left. An un-normalised box selects nothing at all.
    expect(await select(scene(), ["W 10,10 0,0"])).toEqual(["in"]);
    expect(await select(scene(), ["W 10,0 0,10"])).toEqual(["in"]);
  });

  test("refuses a malformed box rather than selecting something else", async () => {
    const h = scene();
    expect(await select(h, ["W 0,0"])).toEqual([]);
    expect(h.log.join(" ")).toMatch(/not a selection option/);
  });

  test("re-prompts for a bad corner instead of abandoning the box", async () => {
    const h = scene();
    expect(await select(h, ["W", "nonsense", "0,0", "10,10"])).toEqual(["in"]);
    expect(h.log.join(" ")).toMatch(/Invalid point/);
  });
});

describe("ALIGN, at the command level (spec.md §16.13)", () => {
  /** Feed a command a scripted set of lines and return what the drawing holds. */
  async function run(h: ReturnType<typeof harness>, def: CommandDef, inputs: string[]) {
    const running = h.session.run(def);
    await settle();
    for (const text of inputs) {
      h.session.submitText(text);
      await settle();
    }
    await running;
  }

  test("turns 2D geometry onto the plane the alignment names (fix/066-small-five)", async () => {
    // ⚠⚠ This REFUSED until fix/066-small-five, on the reason that §16.1 keeps
    // 2D geometry planar so the result had nowhere to live. It has: every 2D
    // entity carries a `normal` and an elevation, and ROTATE and MIRROR about a
    // tilted axis already store one (`rotateEntityInWorld`). A line swung up
    // out of the plan is a line on a vertical plane.
    const h = harness();
    h.drawing.addMany([makeLine("L", pt(0, 0), pt(10, 0), "0")]);
    const { alignCommand } = await import("./draw3d/alignCommands");
    await run(h, alignCommand, [
      "all", "",
      "0,0", "5,5",        // first pair: carried to 5,5 (a move as well as a turn)
      "10,0", "5,5,10",    // second pair: turns the span up out of the plane
      "", "no",
    ]);
    const line = h.drawing.get("L");
    if (line?.type !== "line") throw new Error("type");
    const f = planeFrame(normalOf(line));
    const a = place(line.a, f, line.elevation ?? 0);
    const b = place(line.b, f, line.elevation ?? 0);
    for (const [got, want] of [[a, { x: 5, y: 5, z: 0 }], [b, { x: 5, y: 5, z: 10 }]] as const) {
      expect(got.x).toBeCloseTo(want.x, 9);
      expect(got.y).toBeCloseTo(want.y, 9);
      expect(got.z).toBeCloseTo(want.z, 9);
    }
    expect(h.log.join(" ")).not.toMatch(/out of its plane/);
  });

  test("three pairs carry a circle onto a vertical plane, with the solid beside it", async () => {
    // The full placement, and a MIXED selection: before the fix the line or
    // circle refused the whole selection, so the solid did not move either.
    const h = harness();
    h.drawing.addMany([
      { ...makeCircle("C", pt(5, 5), 2, "0") },
      {
        id: "S",
        type: "solid",
        layerId: "0",
        color: "ByLayer",
        lineweight: "ByLayer",
        linetype: "ByLayer",
        at: pt(0, 0),
        rotation: 0,
        primitive: { kind: "box", length: 4, width: 4, height: 4 },
      },
    ]);
    const { alignCommand } = await import("./draw3d/alignCommands");
    // The plan's X stays X and its Y turns up to world Z: the XZ plane.
    await run(h, alignCommand, ["all", "", "0,0", "0,0", "10,0", "10,0", "0,10", "0,0,10"]);
    const c = h.drawing.get("C");
    if (c?.type !== "circle") throw new Error("type");
    const n = normalOf(c);
    expect(Math.abs(n.y)).toBeCloseTo(1, 9);
    const centre = place(c.center, planeFrame(n), c.elevation ?? 0);
    expect(centre.x).toBeCloseTo(5, 9);
    expect(centre.y).toBeCloseTo(0, 9);
    expect(centre.z).toBeCloseTo(5, 9);
    expect(c.radius).toBeCloseTo(2, 9);
    const s = h.drawing.get("S");
    if (s?.type !== "solid") throw new Error("type");
    expect(s.tilt).toBeDefined();
    expect(h.log.join(" ")).not.toMatch(/out of its plane/);
  });

  test("tips an EXTRUDEd solid, whose consumed profile travels with it", async () => {
    // ⚠ The profile is hidden and unselectable, but comes along (§16.11) — and
    // it is 2D, so the refusal caught EVERY extrusion: ALIGN could not tip a
    // solid EXTRUDE made, whatever else was selected.
    const h = harness();
    const { rectangleCommand } = await import("./draw/polyline");
    const { extrudeCommand } = await import("./draw3d/extrudeCommand");
    const { alignCommand } = await import("./draw3d/alignCommands");
    await run(h, rectangleCommand, ["0,0", "10,4"]);
    await run(h, extrudeCommand, ["all", "", "3"]);
    const solid = [...h.drawing.modelSpace().all()].find((e) => e.type === "solid");
    if (!solid) throw new Error("no solid");
    await run(h, alignCommand, ["all", "", "0,0", "0,0", "10,0", "0,0,10", "", "no"]);
    const after = h.drawing.get(solid.id);
    if (after?.type !== "solid") throw new Error("type");
    expect(after.tilt).toBeDefined();
    expect(h.log.join(" ")).not.toMatch(/out of its plane/);
  });

  test("aligns 2D geometry WITHIN its plane, lifting it if asked", async () => {
    // The other half of the same rule: a turn about Z and a rise are both things
    // §16.1 already allows a planar entity, so this one goes through.
    const h = harness();
    h.drawing.addMany([makeLine("L", pt(0, 0), pt(10, 0), "0")]);
    const { alignCommand } = await import("./draw3d/alignCommands");
    await run(h, alignCommand, [
      "all", "",
      "0,0", "0,0,5",      // stays over the origin, lifted to 5
      "10,0", "0,10,5",    // the span turns a quarter turn in plan
      "", "no",
    ]);
    const line = h.drawing.get("L");
    if (line?.type !== "line") throw new Error("type");
    expect(line.b.x).toBeCloseTo(0, 9);
    expect(line.b.y).toBeCloseTo(10, 9);
    expect(line.elevation).toBeCloseTo(5, 9);
  });

  test("keeps a solid's existing lean, composing rather than replacing it", async () => {
    // ALIGN on something already leaning has to COMPOSE with what is there. A
    // placement that replaced the orientation would stand a tipped column back
    // up as a side effect of moving it, which nothing in the prompt suggests.
    const h = harness();
    const { tiltAbout } = await import("../engine/scene/solid");
    const leaning = tiltAbout({ x: 1, y: 0, z: 0 }, 0.4);
    h.drawing.addMany([
      {
        id: "S",
        type: "solid",
        layerId: "0",
        color: "ByLayer",
        lineweight: "ByLayer",
        linetype: "ByLayer",
        at: pt(0, 0),
        rotation: 0,
        tilt: leaning,
        primitive: { kind: "box", length: 4, width: 4, height: 4 },
      },
    ]);
    const { alignCommand } = await import("./draw3d/alignCommands");
    // One pair: a pure move, which turns nothing and so must change nothing
    // about which way the body leans.
    await run(h, alignCommand, ["all", "", "0,0", "50,0", ""]);
    const after = h.drawing.get("S");
    if (after?.type !== "solid") throw new Error("type");
    expect(after.at.x).toBeCloseTo(50, 9);
    expect(after.tilt?.x).toBeCloseTo(leaning.x, 9);
    expect(after.tilt?.w).toBeCloseTo(leaning.w, 9);
  });

  test("3DMOVE lifts anything, which is all it adds to MOVE", async () => {
    const h = harness();
    h.drawing.addMany([makeLine("L", pt(0, 0), pt(10, 0), "0")]);
    const { move3dCommand } = await import("./draw3d/alignCommands");
    await run(h, move3dCommand, ["all", "", "0,0", "@0,0,12"]);
    const line = h.drawing.get("L");
    expect(line?.elevation).toBeCloseTo(12, 9);
  });
});
