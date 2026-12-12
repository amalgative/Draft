import { describe, expect, it } from "vitest";
import { CommandSession } from "./session";
import { Drawing } from "../engine/scene/drawing";
import { lineCommand } from "./draw/line";
import { eraseCommand } from "./modify/erase";
import { makeLine, type LineEntity } from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import { rotatedAboutX, WORLD_UCS, worldToPlane, type Ucs } from "../engine/scene/ucs";
import { worldPathsOf } from "../engine/render3d/wireframe";
import type { CommandDef } from "./types";

/**
 * Point input FROM THE 3D PANE (spec.md §16.6, rules 1 and 2).
 *
 * The session end of it, which is where the behaviour is: the pane resolves its
 * own ray against the construction plane — that half is `ui/paneRay.test.ts` —
 * and hands over a point in the frame a command works in, plus §16.2's Z when an
 * object snap found one off the plane.
 *
 * **The fixture is a WALL**, and it is the whole argument for the feature: a
 * construction plane with normal (0, −1, 0) is edge-on to the 2D pane, so §16.3
 * refuses every pick there, for good, whatever is built later. From a 3D pane
 * looking at it, it is an ordinary plane. Every test below draws on a plane that
 * could not be drawn on with a mouse before this existed.
 */
const wall = (): Ucs => rotatedAboutX(WORLD_UCS, Math.PI / 2);

function harness(ucs: Ucs = WORLD_UCS) {
  const drawing = new Drawing("d", "D");
  drawing.setUcs(ucs);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

const lines = (drawing: Drawing): LineEntity[] =>
  [...drawing.modelSpace().all()].filter((e): e is LineEntity => e.type === "line");

describe("a click in the 3D pane answers a point prompt", () => {
  it("draws a line on a WALL, which the 2D pane refuses outright", async () => {
    const { drawing, session, echoes } = harness(wall());
    const running = session.run(lineCommand);
    await settle();

    // First, the state of things: a plan pick is refused with the reason, and the
    // prompt stays up. This is not incidental — it is the behaviour the 3D path
    // exists to complete, and if it ever stops being true these tests are
    // measuring something else.
    session.pointerPick(pt(1, 1), null);
    await settle();
    expect(echoes.some((e) => /edge-on/i.test(e))).toBe(true);
    expect(session.pendingKind).toBe("point");

    // Now the same two points, resolved by a pane that has a camera. In-plane
    // coordinates: the wall's own X is world +X and its own Y is world +Z.
    session.pointerPick3d({ point: pt(0, 0) }, null);
    await settle();
    session.pointerPick3d({ point: pt(10, 6) }, null);
    await settle();
    session.submitText(""); // finish the polyline of segments
    await running;

    const [line] = lines(drawing);
    expect(line).toBeDefined();
    // Stored in the plane's own frame, like everything drawn on a tilted plane.
    expect(line.a).toEqual({ x: 0, y: 0 });
    expect(line.b).toEqual({ x: 10, y: 6 });
    expect(line.normal).toEqual({ x: 0, y: -1, z: 0 });
    // And in the WORLD it stands 6 units up: the point of the frame, checked
    // through the accessor the 3D pane draws with rather than by re-deriving it.
    const [path] = worldPathsOf(line, 0.01);
    expect(path[0]).toEqual({ x: 0, y: 0, z: 0 });
    expect(path[1].x).toBeCloseTo(10, 9);
    expect(path[1].y).toBeCloseTo(0, 9);
    expect(path[1].z).toBeCloseTo(6, 9);
  });

  it("carries §16.2's Z when a snap found a point OFF the plane", async () => {
    // Rule 2: "object snaps override the construction plane and return true 3D
    // points". The pane converts that world point with `worldToPlane`, and what
    // arrives is in-plane coordinates plus the height — indistinguishable to a
    // command from a typed `10,20,30`.
    const { session } = harness();
    let got: { point: { x: number; y: number }; z?: number } | null = null;
    const def: CommandDef = {
      id: "test.pt3d",
      title: "P",
      aliases: ["tpt3d"],
      async run(ctx) {
        const r = await ctx.getPoint({ prompt: "Specify a point" });
        if (r.kind === "point") got = { point: r.point, z: r.z };
      },
    };
    const running = session.run(def);
    await settle();
    session.pointerPick3d(worldToPlane(WORLD_UCS, { x: 3, y: 4, z: 12 }), null);
    await running;
    expect(got!.point).toEqual({ x: 3, y: 4 });
    expect(got!.z).toBe(12);
  });

  it("states NO Z for a pick that landed on the plane", async () => {
    // §16.2: an absent Z means "the input did not say", and a command reads
    // `z ?? currentElevation`. A pick on the construction plane IS at the current
    // elevation, so stating a number would be the same answer said less honestly —
    // and `toEqual` treats a property set to `undefined` as absent, so the key
    // list is what has to be asserted.
    const { session } = harness();
    let keys: string[] = [];
    const def: CommandDef = {
      id: "test.pt3dz",
      title: "P",
      aliases: ["tpt3dz"],
      async run(ctx) {
        const r = await ctx.getPoint({ prompt: "Specify a point" });
        keys = Object.keys(r);
      },
    };
    const running = session.run(def);
    await settle();
    session.pointerPick3d({ point: pt(1, 2) }, null);
    await running;
    expect(keys.sort()).toEqual(["kind", "point"]);
  });

  it("refuses when the view looks ALONG the plane, and keeps the prompt", async () => {
    // The pane passes null when its ray grazes the construction plane — the
    // edge-on refusal generalised (§16.3). It is a refusal with a reason and the
    // command is left waiting, exactly as the 2D pane's is: typing still works.
    const { session, echoes } = harness(wall());
    const running = session.run(lineCommand);
    await settle();
    session.pointerPick3d(null, null);
    await settle();
    expect(echoes.some((e) => /looks along the construction plane/i.test(e))).toBe(true);
    expect(session.pendingKind).toBe("point");
    session.cancel();
    await running;
  });
});

describe("the cursor the 3D pane sets", () => {
  it("previews the command's own geometry from it", async () => {
    const { session } = harness(wall());
    const running = session.run(lineCommand);
    await settle();
    session.pointerPick3d({ point: pt(0, 0) }, null);
    await settle();
    // A move, and the rubber band exists — the ghost is the command's, drawn in the
    // construction plane's frame, so the 3D pane feeds it exactly as the 2D one does.
    expect(session.ghost.isEmpty).toBe(true);
    session.pointerMove3d({ point: pt(4, 4) });
    expect(session.ghost.isEmpty).toBe(false);
    session.cancel();
    await running;
  });

  it("is the direction a bare number measures along — direct distance entry", async () => {
    // §1.1's direct distance entry needs a direction, and the cursor is it. That
    // the 3D pane can supply one is not obvious: the session's cursor used to be a
    // PLAN point, which this pane has none of.
    const { drawing, session } = harness(wall());
    const running = session.run(lineCommand);
    await settle();
    session.pointerPick3d({ point: pt(0, 0) }, null);
    await settle();
    // Pointing straight UP the wall, then typing 7: seven units up the wall's own
    // Y, which is world +Z. A cursor along the wall's X would make it 7 across, so
    // the direction is doing the work rather than the number.
    session.pointerMove3d({ point: pt(0, 3) });
    session.submitText("7");
    await settle();
    session.submitText("");
    await running;
    const [line] = lines(drawing);
    expect(line.b.x).toBeCloseTo(0, 9);
    expect(line.b.y).toBeCloseTo(7, 9);
  });
});

describe("a selection step, from the 3D pane", () => {
  it("hands the command what was picked there", async () => {
    // The invisible half of this pane's selecting: it set `drawing.selected`
    // directly, which looks identical and is not the same thing — a command is
    // handed the ids the SESSION collected. Verb-then-noun from this pane found
    // nothing at all, while noun-then-verb worked, so the broken case was the one
    // nobody drove from here.
    const { drawing, session } = harness();
    drawing.add(makeLine("A", pt(0, 0), pt(5, 0), drawing.activeLayer));
    drawing.add(makeLine("B", pt(0, 9), pt(5, 9), drawing.activeLayer));
    const running = session.run(eraseCommand);
    await settle();
    expect(session.pendingKind).toBe("selection");

    session.pointerPick3d(null, "A");
    await settle();
    session.submitText(""); // Enter finishes the selection step
    await running;

    expect(lines(drawing).map((l) => l.id)).toEqual(["B"]);
  });
});
