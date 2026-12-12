import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession, measured } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, makeLine, solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import { solidTopology } from "../../engine/render3d/subobject";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { useSettingsStore } from "../../state/settingsStore";
import { worldPathsOf } from "../../engine/render3d/wireframe";
import { nearestOnLineToRay } from "../../engine/geometry/plane";
import { pt } from "../../engine/geometry/vec";
import { rectangleCommand } from "../draw/polyline";
import { selectCommand } from "../modify/selectCommand";
import { solidEditCommand } from "./solidEditCommand";
import { pressPullCommand } from "./pressPullCommand";
import { filletSolidCommand } from "./filletCommand";
import { sweepCommand } from "./sweepCommand";
import { loftCommand } from "./loftCommand";
import { coalescedPreview } from "./prompts";
import type { CommandContext, CommandDef } from "../types";

/**
 * The follow-ups to §16's live previews (owner, 2026-09-29): a pushed FACE and
 * its normal (SOLIDEDIT, PRESSPULL on a selected face), and the three previews
 * that need real geometry work per frame — SWEEP, LOFT, and the solid FILLET's
 * kernel run — which go through `coalescedPreview`.
 *
 * ⚠ The property asserted everywhere is the owner's: the committed result must
 * equal the last preview, and Esc must leave nothing behind. Compared as the EDGES the
 * 3D pane draws, so a copy that drifted shows up as geometry.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));
/** Long enough for a coalesced run to finish: it is one macrotask, plus the kernel. */
const computed = async () => {
  await settle();
  await settle();
};
const paths = (e: Entity) => worldPathsOf(e, 0.01);

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

async function drive(session: CommandSession, def: CommandDef, lines: string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  return running;
}

function box(drawing: Drawing, at = pt(0, 0)): SolidEntity {
  const solid: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at,
    rotation: 0,
    primitive: { kind: "box", length: 10, width: 6, height: 4 },
  };
  drawing.add(solid);
  return solid;
}

/** Sub-select a face by its outward normal, as a Ctrl+click in the 3D pane does. */
function selectFace(drawing: Drawing, id: string, pick: (n: { x: number; y: number; z: number }) => boolean) {
  const topo = solidTopology(drawing.get(id) as SolidEntity, 0.1);
  setSubobjectSelection({ entity: id, kind: "face", index: topo.faces.findIndex((f) => pick(f.normal)), tolerance: 0.1 });
}

const solidOf = (d: Drawing, id: string) => d.get(id) as SolidEntity;

beforeEach(() => {
  setSubobjectSelection(null);
  // The sever question is asked and answered in the flows below.
  useSettingsStore.getState().setDrafting({ warnOnSever: true });
});

describe("nearestOnLineToRay — the 3D pane's tracking along a face normal", () => {
  it("finds the point on the line nearest a skew ray", () => {
    // Line: the Z axis. Ray: along +X, passing 5 up and 2 behind it.
    const hit = nearestOnLineToRay({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { origin: { x: -9, y: 2, z: 5 }, dir: { x: 1, y: 0, z: 0 } })!;
    expect(hit.t).toBeCloseTo(5, 12);
    expect(hit.point).toEqual({ x: 0, y: 0, z: 5 });
  });

  it("refuses a ray parallel to the line", () => {
    expect(nearestOnLineToRay({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { origin: { x: 1, y: 0, z: 0 }, dir: { x: 0, y: 0, z: -1 } })).toBeNull();
  });
});

describe("measured — ALONG a world direction (a face's normal)", () => {
  const req = { prompt: "", basePoint: { x: 5, y: 0 }, along: { origin: { x: 5, y: 0, z: 2 }, dir: { x: 0, y: -1, z: 0 } } };
  const world = (at: { point: { x: number; y: number }; z?: number }) => ({ x: at.point.x, y: at.point.y, z: at.z ?? 0 });

  it("a pick with a Z is its signed distance along the direction", () => {
    expect(measured(req, { point: { x: 5, y: -3 }, z: 2 }, world)).toBeCloseTo(3, 12);
    expect(measured(req, { point: { x: 5, y: 1 }, z: 9 }, world)).toBeCloseTo(-1, 12);
  });

  it("a PLAN pick is its offset along the direction's horizontal part", () => {
    expect(measured(req, { point: { x: 8, y: -4 } }, world)).toBeCloseTo(4, 12);
  });

  it("for a direction straight up, a plan pick is the plan distance (the height rule)", () => {
    const up = { ...req, along: { origin: { x: 0, y: 0, z: 4 }, dir: { x: 0, y: 0, z: 1 } } };
    expect(measured(up, { point: { x: 3, y: 4 } }, world)).toBeCloseTo(5, 12);
  });
});

describe("SOLIDEDIT and PRESSPULL on a selected FACE — the face and its normal, live", () => {
  it("Push previews the pushed body and the normal, and commits the last preview", async () => {
    const { drawing, session } = harness();
    const b = box(drawing);
    selectFace(drawing, b.id, (n) => n.z > 0.99);
    const running = session.run(solidEditCommand);
    for (const l of ["Yes", "Push"]) {
      await settle();
      session.submitText(l);
    }
    await settle();
    expect(session.pendingAlong).not.toBeNull();
    // Two cursor positions — the preview FOLLOWS.
    session.pointerMove3d({ point: { x: 0, y: 0 }, z: 5 });
    const first = session.ghost.bodyEntities.map(paths);
    session.pointerMove3d({ point: { x: 0, y: 0 }, z: 6.5 });
    const [preview] = session.ghost.bodyEntities;
    expect(paths(preview)).not.toEqual(first[0]);
    // The NORMAL is drawn: a world line straight up from the face's centre.
    const normal = session.ghost.bodies(0.01).find((p) => p.length === 2 && p[0].z === 4);
    expect(normal?.[1]).toMatchObject({ x: 0, y: 0 });
    expect(normal?.[1].z).toBeCloseTo(6.5, 9);

    session.pointerPick3d({ point: { x: 0, y: 0 }, z: 6.5 }, null);
    await settle();
    session.cancel();
    await running;
    expect(paths(solidOf(drawing, b.id))).toEqual(paths(preview));
  });

  it("PRESSPULL on a selected face takes the same prompt, and Esc leaves nothing", async () => {
    const { drawing, session } = harness();
    const b = box(drawing);
    const before = JSON.stringify(drawing.get(b.id));
    selectFace(drawing, b.id, (n) => n.x > 0.99);
    const running = session.run(pressPullCommand);
    await settle();
    session.submitText("Yes");
    await settle();
    expect(session.pendingAlong?.dir).toMatchObject({ x: 1 });
    // A PLAN pick: along the +X normal, 3 beyond the face at x = 5.
    session.pointerMove({ x: 8, y: 0 });
    expect(session.ghost.bodyEntities).toHaveLength(1);
    session.cancel();
    await running;
    expect(session.ghost.isEmpty).toBe(true);
    expect(JSON.stringify(drawing.get(b.id))).toBe(before);
  });

  it("Rotate previews the turned body and commits it", async () => {
    const { drawing, session } = harness();
    const b = box(drawing);
    selectFace(drawing, b.id, (n) => n.z > 0.99);
    const running = session.run(solidEditCommand);
    for (const l of ["Yes", "Rotate", "Y", "0,0"]) {
      await settle();
      session.submitText(l);
    }
    await settle();
    session.pointerMove({ x: 0, y: 10 });
    const [preview] = session.ghost.bodyEntities;
    expect(preview).toBeDefined();
    session.pointerPick({ x: 0, y: 10 }, null);
    await settle();
    session.cancel();
    await running;
    expect(paths(solidOf(drawing, b.id))).toEqual(paths(preview));
  });
});

describe("coalescedPreview — expensive previews off the pointer event", () => {
  const ctxWith = (refreshes: { n: number }) =>
    ({ refreshPreview: () => void refreshes.n++ }) as unknown as CommandContext;

  it("answers with the LAST GOOD value while the next computes, and runs only the newest", async () => {
    const runs: number[] = [];
    const refreshes = { n: 0 };
    const live = coalescedPreview(ctxWith(refreshes), { key: String, compute: (k: number) => (runs.push(k), k * 10) });
    expect(live.get(1)).toBeNull();
    await computed();
    expect(live.get(1)).toBe(10);
    // Three moves before the loop is free: the old value stands in, and only
    // the NEWEST is computed.
    expect(live.get(2)).toBe(10);
    expect(live.get(3)).toBe(10);
    expect(live.get(4)).toBe(10);
    await computed();
    expect(runs).toEqual([1, 4]);
    expect(live.get(4)).toBe(40);
    // Each finished run asked for a redraw at the resting cursor.
    expect(refreshes.n).toBe(2);
  });

  it("settle() hands back the very object previewed, and stop() drops a queued run", async () => {
    const live = coalescedPreview(ctxWith({ n: 0 }), { key: String, compute: (k: number) => ({ k }) });
    live.get(7);
    await computed();
    const shown = live.get(7);
    expect(live.settle(7)).toBe(shown);
    live.get(8);
    live.stop();
    await computed();
    // Nothing arrived after the stop: 8 was never computed.
    expect(live.get(8)).toBe(shown);
  });
});

describe("the FILLET radius, through the kernel, coalesced", () => {
  it("previews the rounded body and commits exactly it; Esc leaves nothing", async () => {
    const { drawing, session } = harness();
    const b = box(drawing);
    drawing.setSelection([b.id]);
    const running = session.run(filletSolidCommand);
    await settle();
    session.pointerMove({ x: 1, y: 0 }); // radius 1 from the body's base point
    expect(session.ghost.bodyEntities).toHaveLength(0); // still computing
    await computed();
    const [preview] = session.ghost.bodyEntities;
    expect(preview?.type).toBe("solid");
    expect((preview as SolidEntity).primitive).toMatchObject({ kind: "fillet", radius: 1 });
    expect(session.ghost.bodies(0.01, { x: 1, y: -1, z: 1 }).length).toBeGreaterThan(0);
    session.pointerPick({ x: 1, y: 0 }, null);
    await running;
    const made = [...drawing.modelSpace().all()].find((e) => e.type === "solid" && !e.consumedBy) as SolidEntity;
    expect(made.primitive).toMatchObject({ kind: "fillet", radius: 1 });
    // ⚠ Compared as FACES: a rounded body has no creases, so its crease-edges
    // are empty for both and comparing them would pass on anything.
    expect(solidFacesOf(made, 0.01)).toEqual(solidFacesOf(preview as SolidEntity, 0.01));
    // And the pane DRAWS it, by its silhouette toward the viewer — which is
    // what made the preview visible at all (`GhostBuffer.bodies`).
    expect(paths(preview)).toEqual([]);
  });

  it("Esc mid-compute leaves no body and no ghost", async () => {
    const { drawing, session } = harness();
    const b = box(drawing);
    const before = JSON.stringify([...drawing.modelSpace().all()]);
    drawing.setSelection([b.id]);
    const running = session.run(filletSolidCommand);
    await settle();
    session.pointerMove({ x: 1, y: 0 });
    session.cancel();
    await running;
    await computed();
    expect(session.ghost.isEmpty).toBe(true);
    expect(JSON.stringify([...drawing.modelSpace().all()])).toBe(before);
  });
});

describe("SWEEP and LOFT preview the body before the last pick", () => {
  it("SWEEP previews the sweep along the path under the cursor, and commits it", async () => {
    const { drawing, session } = harness();
    await drive(session, rectangleCommand, ["0,0", "2,1"]);
    drawing.add(makeLine("P", pt(20, 0), pt(20, 30), "0"));
    await drive(session, selectCommand, ["W -1,-1 3,2", ""]);
    const running = session.run(sweepCommand);
    await settle();
    session.pointerMove({ x: 20, y: 15 });
    await computed();
    const [preview] = session.ghost.bodyEntities;
    expect((preview as SolidEntity)?.primitive).toMatchObject({ kind: "sweep", pathId: "P" });
    session.pointerPick({ x: 20, y: 15 }, null);
    await running;
    const made = [...drawing.modelSpace().all()].find((e) => e.type === "solid") as SolidEntity;
    expect(paths(made)).toEqual(paths(preview));
  });

  it("LOFT previews the stack plus the section under the cursor, and commits it", async () => {
    const { drawing, session } = harness();
    await drive(session, rectangleCommand, ["0,0", "10,10"]);
    drawing.currentElevation = 8;
    await drive(session, rectangleCommand, ["2,2", "8,8"]);
    drawing.currentElevation = 0;
    const running = session.run(loftCommand);
    await settle();
    session.submitText("0,0"); // the first section, at its corner
    await settle();
    session.pointerMove({ x: 2, y: 2 });
    await computed();
    const [preview] = session.ghost.bodyEntities;
    expect((preview as SolidEntity)?.primitive).toMatchObject({ kind: "loft" });
    session.pointerPick({ x: 2, y: 2 }, null);
    await settle();
    session.submitText(""); // Enter: loft what was picked
    await running;
    const made = [...drawing.modelSpace().all()].find((e) => e.type === "solid") as SolidEntity;
    expect(paths(made)).toEqual(paths(preview));
  });
});
