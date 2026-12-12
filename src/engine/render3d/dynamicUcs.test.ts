import { beforeEach, describe, expect, it } from "vitest";
import { dynamicUcsAt } from "./dynamicUcs";
import { solidTopology } from "./subobject";
import { setSubobjectSelection } from "./subobjectSelection";
import type { Projector } from "./pick3d";
import type { Point3 } from "./wireframe";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, type SolidEntity } from "../scene/entity";
import type { BoxParams } from "../scene/solid";
import { pt } from "../geometry/vec";
import { CommandSession } from "../../commands/session";
import { ucsCommand } from "../../commands/view/ucsCommand";
import { WORLD_UCS, type Ucs } from "../scene/ucs";

/**
 * §16.3's **Dynamic UCS**, at the level that can be asserted.
 *
 * The box is 20 x 10 x 8 at the origin in `threeDRotate.test.ts`; here it is
 * 40 x 30 x 25 so that a face's centroid — (20, 15, 25) on top — is a number no
 * other quantity in the fixture coincides with.
 *
 * The projectors are written by hand for the same reason `gizmo.test.ts` writes
 * its own: *"what does a hover at this pixel mean under this projection"* is
 * answerable exactly, where a real camera's answer is a screenshot.
 */

/** Straight down: screen x is world x, screen y is world −y, nearer is smaller. */
const top: Projector = (p: Point3) => ({ x: p.x, y: -p.y, depth: -p.z });
/** From the south: screen y is world −z, and depth grows northward. */
const front: Projector = (p: Point3) => ({ x: p.x, y: -p.z, depth: p.y });

const box: BoxParams = { kind: "box", length: 40, width: 30, height: 25 };
const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

function drawing(): { d: Drawing; id: string } {
  const d = new Drawing("d", "D");
  const solid: SolidEntity = {
    id: d.nextId(),
    type: "solid",
    layerId: d.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(20, 15),
    rotation: 0,
    primitive: box,
  };
  d.add(solid);
  return { d, id: solid.id };
}

const hover = (d: Drawing, project: Projector, x: number, y: number): Ucs | null =>
  dynamicUcsAt([...d.all()], project, { x, y }, 4, 0.1);

beforeEach(() => setSubobjectSelection(null));

describe("a hovered face lends its plane", () => {
  it("gives the TOP face looking down, not the bottom one behind it", () => {
    const { d } = drawing();
    const u = hover(d, top, 20, -15);

    expect(u, "nothing under the cursor at the middle of the box").not.toBeNull();
    expect(u!.normal).toEqual({ x: 0, y: 0, z: 1 });
    // The centroid, which is the whole point: geometry drawn here lands ON the
    // face rather than at the drawing's own elevation.
    near(u!.origin.z, 25);
  });

  it("gives a SIDE face from the front, so a circle can be drawn on it", () => {
    // §16.3's own example, as a test.
    const { d } = drawing();
    const u = hover(d, front, 20, -12);

    expect(u).not.toBeNull();
    near(u!.normal.x, 0);
    near(u!.normal.y, -1);
    near(u!.normal.z, 0);
    near(u!.origin.y, 0);
  });

  it("takes the FACE even when an edge is under the cursor too", () => {
    /**
     * ⚠ **A gap mutation found.** `pickSubobjects` returns vertices and edges
     * BEFORE faces, because the smallest thing is the right answer to
     * Ctrl+click's question. It is the wrong answer to this one: an edge has no
     * plane to lend. Hovering the middle of the top face never has an edge in
     * the pickbox, so a mutant taking "the first thing that is not a vertex"
     * survived every other test here.
     *
     * The cursor sits ON the box's north edge, where a vertex, two edges and two
     * faces are all candidates.
     */
    const { d } = drawing();
    const u = hover(d, top, 20, -30);

    expect(u, "the north edge of the top face should still lend the top face").not.toBeNull();
    expect(u!.normal).toEqual({ x: 0, y: 0, z: 1 });
  });

  it("takes the NEAREST face across two solids, not the last one found", () => {
    /**
     * ⚠⚠ **The other gap mutation found, and the FIXTURE ORDER is the test.**
     * Within one body `pickSubobjects` already sorts by depth, so "the first
     * face" is the nearest and every single-solid test here passes with or
     * without the cross-solid comparison.
     *
     * ⚠ A first draft added the NEARER box last, so dropping the comparison —
     * which makes the last solid win — still produced the right answer and the
     * mutant survived a second time. The FARTHER box is added last here, so
     * losing the rule gives the far face and the assertion fails. **A fixture
     * whose order flatters the code proves nothing.**
     */
    const d = new Drawing("two", "Two");
    const at20x15 = (elevation: number, height: number): SolidEntity => ({
      id: d.nextId(),
      type: "solid",
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      at: pt(20, 15),
      rotation: 0,
      primitive: { kind: "box", length: 10, width: 10, height },
      elevation,
    });
    d.add(at20x15(100, 5)); // NEAR to a camera looking down: top face at z 105
    d.add(at20x15(0, 25)); // FAR, and added last on purpose

    const u = hover(d, top, 20, -15);
    expect(u).not.toBeNull();
    near(u!.origin.z, 105);
  });

  it("lends nothing when the cursor is off the solid", () => {
    const { d } = drawing();
    expect(hover(d, top, 500, 500)).toBeNull();
  });

  it("lends nothing from a LINE, because a hover must not change the plane", () => {
    // A planar entity has a plane, but lending it on hover would mean the
    // construction plane changed because the cursor crossed a line. `UCS Object`
    // exists and is asked for by name.
    const d = new Drawing("d2", "D2");
    d.add(makeLine(d.nextId(), pt(0, 0), pt(40, 30), d.activeLayer));
    expect(hover(d, top, 20, -15)).toBeNull();
  });
});

describe("it is the SAME plane UCS Face gives, not a second derivation", () => {
  /**
   * ⚠⚠ **The claim that matters most.** Two doors onto one question — hover it,
   * or Ctrl+click it and type `UCS Face` — and two derivations of one answer is
   * how they come to differ by a sign nobody notices. Both go through
   * `subobjectAnchor` and `ucsFromAxes`; this drives BOTH and compares.
   */
  it("agrees exactly with the command, for the same face", async () => {
    const { d, id } = drawing();

    // The hover's answer.
    const hovered = hover(d, top, 20, -15);
    expect(hovered).not.toBeNull();

    // The command's answer for that same face, driven through a real session.
    const topo = solidTopology(d.get(id) as SolidEntity, 0.1);
    const index = topo.faces.findIndex((f) => f.normal.z > 0.9);
    expect(index).toBeGreaterThanOrEqual(0);
    setSubobjectSelection({ entity: id, kind: "face", index, tolerance: 0.1 });

    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    const running = session.run(ucsCommand);
    await new Promise((r) => setTimeout(r, 0));
    session.submitText("Face");
    await new Promise((r) => setTimeout(r, 0));
    session.cancel();
    await new Promise((r) => setTimeout(r, 0));
    await running;

    const commanded = d.ucs.current;
    expect(hovered!.normal).toEqual(commanded.normal);
    expect(hovered!.origin).toEqual(commanded.origin);
    expect(hovered!.angle).toBe(commanded.angle);
  });
});

describe("the temporary frame is temporary", () => {
  it("overrides `current` while set, and leaves `persistent` alone", () => {
    const { d } = drawing();
    const face = hover(d, top, 20, -15)!;

    expect(d.ucs.current).toEqual(WORLD_UCS);
    expect(d.ucs.isTemporary).toBe(false);

    d.ucs.setTemporary(face);
    expect(d.ucs.current.normal).toEqual(face.normal);
    expect(d.ucs.isTemporary).toBe(true);
    // §16.3: it never becomes the CURRENT UCS.
    expect(d.ucs.persistent).toEqual(WORLD_UCS);

    d.ucs.setTemporary(null);
    expect(d.ucs.current).toEqual(WORLD_UCS);
    expect(d.ucs.isTemporary).toBe(false);
  });

  it("writes NOTHING to the UCS history, so Previous cannot step into it", () => {
    // The half that makes "never becomes the current UCS" true rather than
    // merely reversible: `setTemporary` bypasses `set()`, which is what pushes.
    const { d } = drawing();
    d.ucs.setTemporary(hover(d, top, 20, -15)!);
    d.ucs.setTemporary(null);

    expect(d.ucs.previous(), "a temporary frame reached the history").toBe(false);
  });

  it("is not what a SAVE records", () => {
    // A save during a hover must write the frame the drafter chose. `snapshot`
    // reads the persistent field directly; this pins that it still does.
    const { d } = drawing();
    d.ucs.setTemporary(hover(d, top, 20, -15)!);
    expect(d.ucs.snapshot().current).toEqual(WORLD_UCS);
  });
});

/**
 * **What the BROAD scope obliges**, as ruled on 2026-09-01.
 *
 * §16.3's sentence says *"while a DRAW command is asking for a point"*, and the
 * wiring engages for every command that asks for one — which is more useful (you
 * can move something onto a face, rotate about a face's normal) and is a real
 * behaviour change beyond the spec. These are the tests that make it safe.
 */
describe("a borrowed frame does not outlive the prompt that borrowed it", () => {
  const harness = () => {
    const { d, id } = drawing();
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { d, id, session };
  };

  it("is dropped when the prompt stops wanting a POINT", async () => {
    /**
     * ⚠⚠ **The defect this was written for, and it was reachable.** FILLET asks
     * for a radius — a DISTANCE prompt, which takes a cursor — and then picks
     * entities. `requireSamePlane` compares those against `ucs.current`, so a
     * face borrowed at the radius prompt would make FILLET refuse two lines on
     * the drafter's own plane, naming a plane they never chose.
     *
     * ⚠⚠ **The observations are RECORDED here and asserted after the command
     * ends, and that is not a style choice.** `CommandSession.run` catches
     * anything a command throws — *"a command that throws must not wedge the
     * session"* — so an `expect` inside `run()` is swallowed and the test passes
     * whatever happens. An earlier draft did exactly that, and a planted mutant
     * removing the clear did not kill it. A check that cannot fail is worse than
     * no check, and mutation is the only thing that says so.
     */
    const { d, session } = harness();
    const face = hover(d, top, 20, -15)!;
    const seen: Record<string, boolean> = {};

    const probe = {
      id: "probe.twoStep",
      title: "Probe",
      aliases: ["probetwostep"],
      async run(ctx: {
        getDistance: (r: unknown) => Promise<unknown>;
        getSelection: (r: unknown) => Promise<unknown>;
      }) {
        const dist = ctx.getDistance({ prompt: "radius" });
        await new Promise((r) => setTimeout(r, 0));
        d.ucs.setTemporary(face); // what the pane does on a hover
        seen.whileAskingForADistance = d.ucs.isTemporary;
        session.submitText("5");
        await dist;

        // Now an ENTITY pick. Nothing about it takes a construction plane.
        const sel = ctx.getSelection({ prompt: "pick" });
        await new Promise((r) => setTimeout(r, 0));
        seen.duringAnEntityPick = d.ucs.isTemporary;
        session.cancel();
        await sel;
      },
    };

    await session.run(probe as never);

    expect(seen.whileAskingForADistance, "the pane could not borrow a frame at all").toBe(true);
    expect(seen.duringAnEntityPick, "a borrowed frame survived into an entity pick").toBe(false);
  });

  it("is gone once the command ends, however it ends", async () => {
    // §16.3: "It lasts for that one command, reverts on completion." Asserted
    // through `finish`, which every exit runs through — including a cancel.
    const { d, session } = harness();
    const face = hover(d, top, 20, -15)!;

    const probe = {
      id: "probe.borrow",
      title: "Probe",
      aliases: ["probeborrow"],
      async run() {
        d.ucs.setTemporary(face);
      },
    };
    await session.run(probe as never);

    expect(d.ucs.isTemporary).toBe(false);
    expect(d.ucs.current).toEqual(WORLD_UCS);
  });

  it("is gone even when the command THROWS", async () => {
    // A command that fails must not leave the drafter on a plane they never set.
    const { d, session } = harness();
    const face = hover(d, top, 20, -15)!;

    const probe = {
      id: "probe.thrower",
      title: "Probe",
      aliases: ["probethrower"],
      async run() {
        d.ucs.setTemporary(face);
        throw new Error("deliberate");
      },
    };
    await session.run(probe as never);

    expect(d.ucs.isTemporary, "a thrown command left its borrowed frame behind").toBe(false);
  });
});

describe("borrowing a frame TELLS the rest of the application", () => {
  /**
   * ⚠⚠ **Found by driving, not by any test above.** The first version never
   * notified, on the reasoning that the pane repaints itself on every pointer
   * move. It does — and the React chrome does not. The status-bar readout reads
   * `planToPlane(drawing.ucs.current, …)`, so it would have gone on reporting
   * WORLD coordinates for a click that landed on a wall. A readout that
   * disagrees with where the point goes is the same class of defect as a
   * refusal naming a false reason, which this session spent its day removing.
   *
   * Notifying on every move would repaint the application sixty times a second,
   * so the answer is neither: notify when the frame actually CHANGES, which is a
   * handful of times per drag.
   */
  it("notifies on a change, and stays quiet while the same face is hovered", () => {
    const { d } = drawing();
    const face = hover(d, top, 20, -15)!;

    let notices = 0;
    d.subscribe(() => notices++);

    d.setTemporaryUcs(face);
    expect(notices, "borrowing a frame said nothing").toBe(1);

    // The same face again — every pointer move that stays on it lands here.
    d.setTemporaryUcs(face);
    d.setTemporaryUcs({ ...face });
    expect(notices, "an unchanged frame repainted the application").toBe(1);

    d.setTemporaryUcs(null);
    expect(notices, "giving the frame back said nothing").toBe(2);

    // And clearing when nothing is borrowed is silent too — the pane calls this
    // on every move while the cursor is off the solid.
    d.setTemporaryUcs(null);
    d.setTemporaryUcs(null);
    expect(notices).toBe(2);
  });
});
