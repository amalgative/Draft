import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { ucsCommand } from "./ucsCommand";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../../engine/scene/entity";
import type { BoxParams } from "../../engine/scene/solid";
import { solidTopology } from "../../engine/render3d/subobject";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { pt } from "../../engine/geometry/vec";
import { ucsFrame, WORLD_UCS, type Ucs } from "../../engine/scene/ucs";

/**
 * `UCS Face` — adopt a sub-selected solid face as the construction plane
 * (spec.md §16.3, `plan.md` 4.10(c)).
 *
 * ⚠⚠ **The option refused for months on a reason that was struck as stale on
 * 2026-08-14, and the limit that replaced it was real**: faces had been derived
 * since `render3d/subobject.ts` shipped, but nothing adopted one as the UCS.
 * Nothing tested the refusal either, which is why the false half of it survived
 * a comment sweep that was looking for exactly that.
 *
 * The box is 20 x 10 x 8 based at the origin, so it spans x -10..10, y -5..5,
 * z 0..8 — the same fixture `threeDRotate.test.ts` uses, and every number
 * asserted below is one of those.
 */

const box: BoxParams = { kind: "box", length: 20, width: 10, height: 8 };
const settle = () => new Promise((r) => setTimeout(r, 0));
const near = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(tol);

function harness(ucs: Ucs = WORLD_UCS) {
  const drawing = new Drawing("d", "D");
  drawing.setUcs(ucs);
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  const solid: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive: box,
  };
  drawing.add(solid);
  return { drawing, session, echoes, id: solid.id };
}

type H = ReturnType<typeof harness>;

const solidOf = (h: H) => h.drawing.get(h.id) as SolidEntity;

/** Sub-select the face whose normal points the given way, as Ctrl+click does. */
function selectFace(h: H, pick: (n: { x: number; y: number; z: number }) => boolean): number {
  const topo = solidTopology(solidOf(h), 0.1);
  const index = topo.faces.findIndex((f) => pick(f.normal));
  expect(index, "the fixture has no such face — the test, not the code").toBeGreaterThanOrEqual(0);
  setSubobjectSelection({ entity: h.id, kind: "face", index, tolerance: 0.1 });
  return index;
}

/** Run `UCS`, answer `Face`, then feed the adjust loop and cancel out of it. */
async function runUcsFace(h: H, adjust: readonly string[] = []) {
  const running = h.session.run(ucsCommand);
  await settle();
  h.session.submitText("Face");
  for (const a of adjust) {
    await settle();
    h.session.submitText(a);
  }
  await settle();
  h.session.cancel();
  await settle();
  await running;
  return h;
}

const EAST = (n: { x: number }) => n.x > 0.9;
const UP = (n: { z: number }) => n.z > 0.9;

beforeEach(() => {
  setSubobjectSelection(null);
});

describe("UCS Face adopts the sub-selected face", () => {
  it("takes the face's own normal, so a side face gives a vertical plane", async () => {
    const h = harness();
    selectFace(h, EAST);
    await runUcsFace(h);

    const u = h.drawing.ucs.current;
    expect(u.normal).toEqual({ x: 1, y: 0, z: 0 });
  });

  it("puts the origin at the face's centroid, not at the solid's", async () => {
    // The east face of a box spanning x -10..10, y -5..5, z 0..8 has its centre
    // at (10, 0, 4). The solid's own anchor is (0, 0) — so an implementation
    // that reached for the entity instead of the face would still produce a
    // plausible-looking frame, and this is what tells them apart.
    const h = harness();
    selectFace(h, EAST);
    await runUcsFace(h);

    const o = h.drawing.ucs.current.origin;
    near(o.x, 10);
    near(o.y, 0);
    near(o.z, 4);
  });

  it("gives the plan back when the face is the top one", async () => {
    const h = harness();
    selectFace(h, UP);
    await runUcsFace(h);

    const n = h.drawing.ucs.current.normal;
    expect(n).toEqual({ x: 0, y: 0, z: 1 });
  });
});

describe("what it refuses, and in whose words", () => {
  it("refuses with the SHARED sentence when nothing is sub-selected", async () => {
    const h = harness();
    await runUcsFace(h);

    // Deliberately the sentence `subobject.refuse.nothingSelected` already
    // carries: it names the gesture and it is already translated. A second
    // wording of one instruction is how two of them come to disagree.
    expect(h.echoes.some((e) => /Ctrl\+click/i.test(e))).toBe(true);
    expect(h.drawing.ucs.current).toEqual(WORLD_UCS);
  });

  it("refuses an EDGE, which sub-selects the same way a face does", async () => {
    const h = harness();
    setSubobjectSelection({ entity: h.id, kind: "edge", index: 0, tolerance: 0.1 });
    await runUcsFace(h);

    expect(
      h.echoes.some((e) => /must be sub-selected|sous-s\u00e9lectionn\u00e9e/i.test(e)),
    ).toBe(true);
    expect(h.drawing.ucs.current).toEqual(WORLD_UCS);
  });
});

describe("the adjust keywords §16.3 asks for", () => {
  it("Flip reverses the normal and KEEPS the left-to-right axis", async () => {
    const h = harness();
    selectFace(h, EAST);
    await runUcsFace(h, ["Flip"]);

    const u = h.drawing.ucs.current;
    expect(u.normal).toEqual({ x: -1, y: 0, z: 0 });

    // X is kept on purpose: flipping which way a plane FACES should not also
    // mirror what a drafter reads left to right.
    const plain = harness();
    selectFace(plain, EAST);
    await runUcsFace(plain);
    const before = ucsFrame(plain.drawing.ucs.current).x;
    const after = ucsFrame(u).x;
    near(after.x, before.x, 1e-9);
    near(after.y, before.y, 1e-9);
    near(after.z, before.z, 1e-9);
  });

  /**
   * ⚠ **This one cannot see a Flip that does nothing** — a no-op Flip passes it,
   * because twice-nothing is also the face's own plane. It was planted and it
   * survived here; the test above kills it. Stated rather than left silent,
   * because a round-trip assertion reads like coverage it does not have.
   */
  it("Flip twice comes back to the face's own plane", async () => {
    const h = harness();
    selectFace(h, EAST);
    await runUcsFace(h, ["Flip", "Flip"]);

    expect(h.drawing.ucs.current.normal).toEqual({ x: 1, y: 0, z: 0 });
  });

  it("Xrotate turns the plane a quarter turn about the face's OWN X", async () => {
    const h = harness();
    selectFace(h, EAST);
    await runUcsFace(h);
    const axis = ucsFrame(h.drawing.ucs.current).x;

    const turned = harness();
    selectFace(turned, EAST);
    await runUcsFace(turned, ["Xrotate"]);
    const f = ucsFrame(turned.drawing.ucs.current);

    // The axis turned about is unmoved, and the normal has swung a right angle.
    near(f.x.x, axis.x, 1e-9);
    near(f.x.y, axis.y, 1e-9);
    near(f.x.z, axis.z, 1e-9);
    const n0 = ucsFrame(h.drawing.ucs.current).z;
    const dot = n0.x * f.z.x + n0.y * f.z.y + n0.z * f.z.z;
    near(dot, 0, 1e-9);
  });
});
