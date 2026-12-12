import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { makeLine, type LineEntity } from "../../engine/scene/entity";
import { stretchCommand } from "./stretchArrayCommands";
import { pt } from "../../engine/geometry/vec";
import type { Point3 } from "../../engine/geometry/plane";

/**
 * STRETCH from a 3D marquee (spec.md §6.6, §16.6's last item).
 *
 * The engine half is gated in `stretchFrustum.test.ts`; what is here is the
 * COMMAND — that it accepts a window with no box at all, reads each vertex
 * through its entity's own plane before asking, and still refuses a selection
 * that carries no window whatever.
 */
const L = "0";
const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  drawing.setLayers(defaultLayers());
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

/**
 * ⚠ A projection that is NOT axis-aligned in plan — screen x is `world.x −
 * world.y`. A camera looking straight down would make the frustum a box again,
 * and this whole test would pass against the build that only had boxes.
 */
const diagonalWindow = (minX: number, maxX: number) => (p: Point3) =>
  p.x - p.y >= minX && p.x - p.y <= maxX;

/** Run STRETCH, answering its selection with a WORLD window and then two points. */
async function stretchWith(
  session: CommandSession,
  ids: readonly string[],
  worldCapture: (p: Point3) => boolean,
  base: string,
  to: string,
): Promise<void> {
  const running = session.run(stretchCommand);
  await settle();
  session.pointerPickMany(ids, { crossing: true, worldCapture });
  await settle();
  session.submitText("");
  await settle();
  session.submitText(base);
  await settle();
  session.submitText(to);
  await settle();
  await running;
}

describe("a 3D window reaches STRETCH", () => {
  it("moves the vertex the frustum caught and anchors the other", async () => {
    const { drawing, session } = harness();
    // Two vertices sharing an x: no axis-aligned x-range separates them, and
    // `x − y` does. That is the whole difference between a box and a frustum.
    const line = makeLine(drawing.nextId(), pt(0, 0), pt(0, 10), L);
    drawing.add(line);

    await stretchWith(session, [line.id], diagonalWindow(-11, -4), "0,0", "3,0");

    const out = drawing.get(line.id) as LineEntity;
    expect(out.a).toEqual(pt(0, 0));
    expect(out.b).toEqual(pt(3, 10));
  });

  it("reads each vertex through its entity's own PLANE", async () => {
    // §16.1: a vertex is two numbers in the entity's plane. On a wall — normal
    // (0, −1, 0) — in-plane y is world Z, so a window selecting by HEIGHT is
    // deciding on a coordinate no plan box ever sees. Read as plan coordinates
    // instead, this window would catch the wrong end.
    const { drawing, session } = harness();
    const normal = { x: 0, y: -1, z: 0 };
    const wall: LineEntity = {
      ...makeLine(drawing.nextId(), pt(0, 0), pt(0, 10), L),
      normal,
    };
    drawing.add(wall);
    // The UCS is set to that plane because it is what the drafter would have done
    // to draw the wall in the first place.
    //
    // ⚠⚠ It is NO LONGER load-bearing, and this comment used to say it was:
    // "§16.1's rule, enforced by `requireSamePlane` … without this the command
    // refuses". STRETCH crossed planes on 2026-08-31 and stopped calling that
    // guard, so COMMENTING THIS LINE OUT CHANGES NOTHING — measured, the mutant
    // survives. The delta here, (2, 0, 0), lies in the wall's plane AND in the
    // plan, so the two frames cannot disagree about it; what the fixture cannot
    // distinguish is the reason, not the test. A delta the frames DO disagree
    // about is `crossPlaneStretch.test.ts`'s "reads the delta in the ENTITY's
    // frame, not the construction plane's", which is where that lives.
    drawing.setUcs({ name: null, origin: { x: 0, y: 0, z: 0 }, normal, angle: 0 });

    // Catch only what is HIGH in the world.
    await stretchWith(session, [wall.id], (p) => p.z >= 5, "0,0", "2,0");

    const out = drawing.get(wall.id) as LineEntity;
    expect(out.a).toEqual(pt(0, 0));
    expect(out.b).toEqual(pt(2, 10));
  });

  it("still refuses a selection that carries NO window", async () => {
    // The refusal is what STRETCH has always done for a typed or pre-existing
    // selection, and widening the window's shape must not have widened that.
    const { drawing, session, echoes } = harness();
    const line = makeLine(drawing.nextId(), pt(0, 0), pt(10, 0), L);
    drawing.add(line);

    const running = session.run(stretchCommand);
    await settle();
    session.pointerPickMany([line.id]);
    await settle();
    session.submitText("");
    await settle();
    await running;

    expect(echoes.join("\n")).toMatch(/needs a crossing window/);
    expect(drawing.get(line.id)).toEqual(line);
  });
});
