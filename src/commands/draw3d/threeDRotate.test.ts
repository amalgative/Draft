import { beforeEach, describe, expect, it } from "vitest";
import { threeDRotateCommand } from "./threeDRotateCommand";
import { rotate3dCommand } from "./rotate3dCommand";
import { registry } from "../registry";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeLine,
  normalOf,
  solidFacesOf,
  type SolidEntity,
} from "../../engine/scene/entity";
import { isUpright, type BoxParams } from "../../engine/scene/solid";
import { solidTopology } from "../../engine/render3d/subobject";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { gizmoAnchorOf } from "./subobjectEdit";
import { WORLD_FRAME } from "../../engine/render3d/gizmo";
import { useSettingsStore } from "../../state/settingsStore";
import { history } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";

/**
 * 3DROTATE — the gizmo invoked as a command (spec.md §16.13).
 *
 * The box is 20 × 10 × 8 based at the origin, so its gizmo sits at (0, 0, 4) and
 * every assertion below is about a number that is in the fixture.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

const box: BoxParams = { kind: "box", length: 20, width: 10, height: 8 };

function harness() {
  const drawing = new Drawing("d", "D");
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
  drawing.setSelection([solid.id]);
  return { drawing, session, echoes, id: solid.id };
}

const solidOf = (h: ReturnType<typeof harness>) => h.drawing.get(h.id) as SolidEntity;
const corners = (h: ReturnType<typeof harness>) => solidFacesOf(solidOf(h), 0.1).flat();
const span = (vs: number[]) => ({ min: Math.min(...vs), max: Math.max(...vs) });

/** The distinct corners: a severed body reports each one once per triangle. */
const distinct = (ps: { x: number; y: number; z: number }[]) => {
  const seen = new Set<string>();
  return ps.filter((p) => {
    const k = `${p.x},${p.y},${p.z}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/** Sub-select a face whose normal points the given way. */
function selectFace(h: ReturnType<typeof harness>, pick: (n: { x: number; y: number; z: number }) => boolean) {
  const topo = solidTopology(solidOf(h), 0.1);
  setSubobjectSelection({
    entity: h.id,
    kind: "face",
    index: topo.faces.findIndex((f) => pick(f.normal)),
    tolerance: 0.1,
  });
}

beforeEach(() => {
  setSubobjectSelection(null);
  history.clear();
  useSettingsStore.getState().setDrafting({ warnOnSever: true });
});

describe("the alias §15 promises", () => {
  it("gives `3R` and `3DROTATE` to THIS command, not to ROTATE3D", () => {
    // The bug this command was built out of: §15's table assigns them here, and
    // ROTATE3D held them while nothing else existed to claim them.
    expect(registry.search("3r")[0].id).toBe("draw3d.threedrotate");
    expect(registry.search("3drotate")[0].id).toBe("draw3d.threedrotate");
    expect(rotate3dCommand.aliases).not.toContain("3r");
  });

  it("gives the two commands DIFFERENT titles, since both are in one menu", () => {
    expect(threeDRotateCommand.title).not.toBe(rotate3dCommand.title);
  });
});

describe("3DROTATE on a selection", () => {
  it("turns about the gizmo's Z, through the gizmo's own centre", () => {
    // A quarter turn about the vertical through (0,0,4) swaps the box's plan
    // extents: 20 × 10 becomes 10 × 20, and it stays centred where it was.
    return (async () => {
      const h = harness();
      await run(h.session, threeDRotateCommand, ["Z", "90"]);
      const c = corners(h);
      expect(span(c.map((p) => p.x)).max).toBeCloseTo(5, 9);
      expect(span(c.map((p) => p.y)).max).toBeCloseTo(10, 9);
      // Untouched in height: a turn about Z cannot lift anything.
      expect(span(c.map((p) => p.z))).toEqual({ min: 0, max: 8 });
    })();
  });

  it("turns about the gizmo's X, and the CENTRE is what stops it flying off", () => {
    // Tipped a quarter turn about the horizontal through (0, 0, 4): the body
    // stays straddling that height rather than swinging about the world origin.
    // Half of 8 above and below is what the box had; after the tip it is half of
    // 10, because the width is what now runs vertically.
    return (async () => {
      const h = harness();
      await run(h.session, threeDRotateCommand, ["X", "90"]);
      const c = corners(h);
      // Close-to rather than equal: a quaternion turn puts a rounding error in
      // the last bit, and asserting an exact −1 would be asserting that the
      // rotation happens to be implemented with a matrix that has an exact zero.
      const z = span(c.map((p) => p.z));
      expect(z.min).toBeCloseTo(-1, 9);
      expect(z.max).toBeCloseTo(9, 9);
      const x = span(c.map((p) => p.x));
      expect(x.min).toBeCloseTo(-10, 9);
      expect(x.max).toBeCloseTo(10, 9);
    })();
  });

  it("defaults to Z on an empty Enter, which is the turn a drafter means", async () => {
    const h = harness();
    await run(h.session, threeDRotateCommand, ["", "90"]);
    expect(span(corners(h).map((p) => p.z))).toEqual({ min: 0, max: 8 });
    expect(span(corners(h).map((p) => p.y)).max).toBeCloseTo(10, 9);
  });

  it("commits ONE undoable step", async () => {
    const h = harness();
    await run(h.session, threeDRotateCommand, ["Z", "90"]);
    historyFor(h.drawing).undo();
    expect(isUpright(solidOf(h).tilt)).toBe(true);
    expect(span(corners(h).map((p) => p.x)).max).toBeCloseTo(10, 9);
  });

  it("refuses a rotation of zero rather than committing nothing", async () => {
    const h = harness();
    await run(h.session, threeDRotateCommand, ["Z", "0"]);
    expect(h.echoes.join(" ")).toMatch(/rotation of zero/);
    expect(isUpright(solidOf(h).tilt)).toBe(true);
  });

  it("turns 2D geometry out of the plane WITH the solid (fix/066-small-five)", async () => {
    // ⚠⚠ This REFUSED the whole selection until fix/066-small-five, on the
    // reason that a line turned out of the XY plane had nowhere to live. It
    // has: a 2D entity carries a normal, so it goes onto the turned plane.
    const h = harness();
    const line = makeLine(h.drawing.nextId(), pt(0, 0), pt(5, 0), h.drawing.activeLayer);
    h.drawing.add(line);
    h.drawing.setSelection([h.id, line.id]);
    await run(h.session, threeDRotateCommand, ["X", "90"]);
    expect(h.echoes.join(" ")).not.toMatch(/out of its plane/);
    expect(isUpright(solidOf(h).tilt)).toBe(false);
    const after = h.drawing.get(line.id);
    if (after?.type !== "line") throw new Error("type");
    // About the gizmo's X axis: the line runs ALONG X, so it stays parallel to
    // it but now lies on a vertical plane.
    expect(Math.abs(normalOf(after).z)).toBeCloseTo(0, 9);
  });

  it("ALLOWS the same selection to turn about Z, which stays in the plane", async () => {
    const h = harness();
    const line = makeLine(h.drawing.nextId(), pt(0, 0), pt(5, 0), h.drawing.activeLayer);
    h.drawing.add(line);
    h.drawing.setSelection([h.id, line.id]);
    await run(h.session, threeDRotateCommand, ["Z", "90"]);
    expect(h.echoes.join(" ")).not.toMatch(/out of its plane/);
    expect(span(corners(h).map((p) => p.y)).max).toBeCloseTo(10, 9);
  });
});

describe("gizmoAnchorOf — the ONE place the pane and the command agree", () => {
  // The pane cannot be unit-tested (it needs a WebGL context), so this is the
  // only cover the sharing claim has: a mutation that made the anchor ignore the
  // sub-selection survived every command test, because the command reads the
  // subobject directly and only the PANE goes through the fallback.

  it("takes a sub-selected face's centroid and its normal", () => {
    const h = harness();
    selectFace(h, (n) => n.z > 0.99);
    const a = gizmoAnchorOf(h.drawing, [solidOf(h)], 0.1)!;
    expect(a.origin).toEqual({ x: 0, y: 0, z: 8 });
    expect(a.frame[2].z).toBeCloseTo(1, 9);
  });

  it("falls back to the selection's own CENTRE in world axes", () => {
    const h = harness();
    const a = gizmoAnchorOf(h.drawing, [solidOf(h)], 0.1)!;
    expect(a.origin).toEqual({ x: 0, y: 0, z: 4 });
    expect(a.frame).toEqual(WORLD_FRAME);
  });

  it("IGNORES a sub-selection belonging to a body it was not asked about", () => {
    // The anchor answers for the entities that are about to move. A face of some
    // other solid must not decide where THIS selection turns.
    const h = harness();
    const other: SolidEntity = {
      ...solidOf(h),
      id: h.drawing.nextId(),
      at: pt(100, 100),
    };
    h.drawing.add(other);
    selectFace(h, (n) => n.z > 0.99);
    const a = gizmoAnchorOf(h.drawing, [other], 0.1)!;
    expect(a.origin.x).toBeCloseTo(100, 9);
    expect(a.frame).toEqual(WORLD_FRAME);
  });

  it("has nothing to say about an empty set", () => {
    const h = harness();
    expect(gizmoAnchorOf(h.drawing, [], 0.1)).toBeNull();
  });
});

describe("3DROTATE with a subobject sub-selected", () => {
  it("turns the FACE, not the body, and severs the history", async () => {
    const h = harness();
    selectFace(h, (n) => n.z > 0.99);
    await run(h.session, threeDRotateCommand, ["Yes", "X", "90"]);
    const after = solidOf(h);
    expect(after.primitive.kind).toBe("boolean");
    // The BASE is untouched — its four corners are exactly where the box put
    // them — while the top face's four have swung about the gizmo. Asserting
    // "the lowest point is still z = 0" would be wrong AND weaker: the top face
    // turned a quarter about a horizontal axis through its own centre at z = 8,
    // so half of it is now BELOW the base.
    const base = distinct(corners(h)).filter((p) => Math.abs(p.z) < 1e-9);
    expect(base).toHaveLength(4);
    expect(span(base.map((p) => p.x))).toEqual({ min: -10, max: 10 });
    expect(span(base.map((p) => p.y))).toEqual({ min: -5, max: 5 });
    expect(h.echoes.join(" ")).toMatch(/Face turned about the gizmo's X axis/);
  });

  it("takes its AXES from the face, so Z is that face's own normal", async () => {
    // The whole reason this command is not a second spelling of ROTATE3D. The
    // +X face's normal is horizontal, so turning about the gizmo's Z spins that
    // face in a VERTICAL plane — an axis ROTATE3D cannot name (§16.6 has no way
    // to pick a point off the construction plane).
    const h = harness();
    selectFace(h, (n) => n.x > 0.99);
    await run(h.session, threeDRotateCommand, ["Yes", "Z", "90"]);
    const c = corners(h);
    // The face turned about its own normal — a horizontal axis through its
    // centre at (10, 0, 4) — so its corners swept out of the box's own extent.
    expect(span(c.map((p) => p.z)).max).toBeGreaterThan(8.5);
    expect(span(c.map((p) => p.y)).max).toBeCloseTo(5, 9);
  });

  it("REFUSES a vertex, because a point on its own axis does not move", async () => {
    const h = harness();
    const topo = solidTopology(solidOf(h), 0.1);
    setSubobjectSelection({ entity: h.id, kind: "vertex", index: 0, tolerance: 0.1 });
    expect(topo.vertices.length).toBeGreaterThan(0);
    await run(h.session, threeDRotateCommand, []);
    expect(h.echoes.join(" ")).toMatch(/does not move/);
    expect(solidOf(h).primitive.kind).toBe("box");
  });

  it("asks the SEVERING question, and No changes nothing", async () => {
    const h = harness();
    selectFace(h, (n) => n.z > 0.99);
    await run(h.session, threeDRotateCommand, ["No", "X", "90"]);
    expect(solidOf(h).primitive).toEqual(box);
    expect(h.echoes.join(" ")).toMatch(/Nothing changed/);
  });

  it("defaults to the FACE'S OWN NORMAL, which is the point of aligning", async () => {
    // An empty Enter at the axis prompt. The top face's normal is world +Z
    // through its centre at z = 8, so the face spins in plan and stays flat —
    // where a default of the frame's X would tip it out of its own plane.
    const h = harness();
    selectFace(h, (n) => n.z > 0.99);
    await run(h.session, threeDRotateCommand, ["Yes", "", "90"]);
    const top = distinct(corners(h)).filter((p) => Math.abs(p.z - 8) < 1e-9);
    expect(top).toHaveLength(4);
    expect(span(top.map((p) => p.x)).max).toBeCloseTo(5, 9);
    expect(span(top.map((p) => p.y)).max).toBeCloseTo(10, 9);
  });

  it("does not ask a body that has already been severed", async () => {
    const h = harness();
    selectFace(h, (n) => n.z > 0.99);
    await run(h.session, threeDRotateCommand, ["Yes", "X", "30"]);
    expect(solidOf(h).primitive.kind).toBe("boolean");
    // No `Yes` this time: the first line is read as the axis.
    selectFace(h, (n) => n.z > 0.5);
    await run(h.session, threeDRotateCommand, ["Z", "45"]);
    expect(h.echoes.join(" ")).toMatch(/turned about the gizmo's Z axis/);
  });
});

describe("ROTATE3D's two-point axis keeps the Z the drafter gave it", () => {
  /**
   * ⚠⚠ Review list 4.18. `getAxis` built the axis from the two points' X and Y
   * only, at the current elevation, on the grounds that "§16.6 has no way yet to
   * pick a point off the plane" — but §16.2 lets a point be TYPED with a Z (and
   * picked with one in the 3D pane), and `PointResult.z` carries it. So a typed
   * `10,0,10` was silently flattened: a sloping axis turned the body about a
   * horizontal one, and a vertical axis typed as two points was refused as
   * "the same point".
   */
  it("a VERTICAL axis typed as two points turns the body about it", async () => {
    const h = harness();
    await run(h.session, rotate3dCommand, ["0,0,0", "0,0,10", "90"]);
    expect(h.echoes.join(" ")).not.toMatch(/same point/i);
    const c = corners(h);
    // The box is centred on the origin, 20 × 10: a quarter turn makes it 10 × 20.
    expect(span(c.map((p) => p.x)).max).toBeCloseTo(5, 9);
    expect(span(c.map((p) => p.y)).max).toBeCloseTo(10, 9);
    expect(span(c.map((p) => p.z)).max).toBeCloseTo(8, 9);
  });

  it("a SLOPING axis is the axis, not its plan", async () => {
    // A half turn about (1,0,1)/√2 through the origin takes (x, y, z) to
    // (z, −y, x): the 20-long edge, centred on the origin, stands up. About its
    // plan — the X axis — it would go to (x, −y, −z) and sink below the plane.
    const h = harness();
    await run(h.session, rotate3dCommand, ["0,0,0", "10,0,10", "180"]);
    const c = corners(h);
    expect(span(c.map((p) => p.z)).min).toBeCloseTo(-10, 9);
    expect(span(c.map((p) => p.z)).max).toBeCloseTo(10, 9);
    expect(span(c.map((p) => p.x)).max).toBeCloseTo(8, 9);
  });

  it("a point with no Z is still on the current elevation, as §16.2 says", async () => {
    const h = harness();
    await run(h.session, rotate3dCommand, ["0,0", "10,0", "180"]);
    const c = corners(h);
    expect(span(c.map((p) => p.z)).min).toBeCloseTo(-8, 9);
    expect(span(c.map((p) => p.z)).max).toBeCloseTo(0, 9);
  });
});
