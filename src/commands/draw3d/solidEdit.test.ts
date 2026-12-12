import { beforeEach, describe, expect, it } from "vitest";
import { solidEditCommand } from "./solidEditCommand";
import { pressPullCommand } from "./pressPullCommand";
import { severWarnCommand } from "../settings/severWarnCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import type { BoxParams } from "../../engine/scene/solid";
import { solidTopology } from "../../engine/render3d/subobject";
import {
  setSubobjectSelection,
  subobjectSelection,
} from "../../engine/render3d/subobjectSelection";
import { useSettingsStore } from "../../state/settingsStore";
import { history } from "../../engine/commands/history";
import { historyFor } from "../../engine/commands/historyFor";
import { pt } from "../../engine/geometry/vec";
import type { CommandDef } from "../types";
import { unavailableReason, availabilityOf } from "../availability";
import {
  constructionElevation,
  fromUcs,
  rotatedAboutX,
  rotatedAboutY,
  ucsFrame,
  worldPoint,
  WORLD_UCS,
  type Ucs,
} from "../../engine/scene/ucs";
import { sameVertexSet } from "../../engine/geometry/__fixtures__/solidOracle";

/**
 * §16.13's subobject editing, driven through a real session — so the prompts,
 * the keywords, the warning and the undo step are exercised the way a drafter
 * reaches them rather than by calling the geometry directly.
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

const box: BoxParams = { kind: "box", length: 10, width: 6, height: 4 };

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
  return { drawing, session, echoes, id: solid.id };
}

/** Sub-select the top face, as a Ctrl+click in the 3D pane would. */
function selectTop(drawing: Drawing, id: string): void {
  const e = drawing.get(id) as SolidEntity;
  const topo = solidTopology(e, 0.1);
  setSubobjectSelection({
    entity: id,
    kind: "face",
    index: topo.faces.findIndex((f) => f.normal.z > 0.99),
    tolerance: 0.1,
  });
}

function selectVerticalEdge(drawing: Drawing, id: string): void {
  const e = drawing.get(id) as SolidEntity;
  const topo = solidTopology(e, 0.1);
  setSubobjectSelection({
    entity: id,
    kind: "edge",
    index: topo.edges.findIndex(
      (g) => Math.abs(topo.points[g.a].z - topo.points[g.b].z) > 1e-9,
    ),
    tolerance: 0.1,
  });
}

const heights = (drawing: Drawing, id: string) =>
  solidFacesOf(drawing.get(id) as SolidEntity, 0.1)
    .flat()
    .map((p) => p.z);

beforeEach(() => {
  setSubobjectSelection(null);
  history.clear();
  useSettingsStore.getState().setDrafting({ warnOnSever: true });
});

describe("SOLIDEDIT", () => {
  it("is UNAVAILABLE with nothing sub-selected, and names the gesture", () => {
    const { drawing } = harness();
    const why = unavailableReason(solidEditCommand, availabilityOf(drawing));
    expect(why).toMatch(/Ctrl\+click/);
  });

  it("PUSHES the selected face along its own normal", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Push", "3"]);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(7, 9);
    expect(h.echoes.join(" ")).toMatch(/pulled out 3/);
  });

  it("PRESSES it in on a negative distance", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Push", "-1"]);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(3, 9);
  });

  it("reads OFFSET as the same displacement, and says as much in the spec", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Offset", "2"]);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(6, 9);
  });

  it("MOVES a face by a displacement, in three dimensions", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Move", "0,0,0", "2,0,1"]);
    const f = solidFacesOf(h.drawing.get(h.id) as SolidEntity, 0.1).flat();
    // The top slid 2 along X and rose 1 — a parallelepiped no box could express.
    expect(Math.max(...f.map((p) => p.z))).toBeCloseTo(5, 9);
    expect(Math.max(...f.map((p) => p.x))).toBeCloseTo(7, 9);
  });

  it("ROTATES a face about an axis", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Rotate", "Y", "0,0", "90"]);
    // Turned a quarter about Y through the origin at z = 0: the top face's
    // corners swing from z = 4 out to x = ±4.
    const f = solidFacesOf(h.drawing.get(h.id) as SolidEntity, 0.1).flat();
    expect(Math.max(...f.map((p) => p.x))).toBeCloseTo(5, 9);
    expect(Math.max(...f.map((p) => p.z))).toBeCloseTo(5, 9);
  });

  it("MOVES a selected EDGE, and does not offer it the face options", async () => {
    const h = harness();
    selectVerticalEdge(h.drawing, h.id);
    // No option keyword: an edge has one thing §16.13 says can be done to it.
    await run(h.session, solidEditCommand, ["Yes", "0,0,0", "0,0,2"]);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(6, 9);
    // ONE corner rose, not the whole top: this is a mesh edit, not a parameter.
    expect(heights(h.drawing, h.id).filter((z) => z > 4.5).length).toBeLessThan(8);
  });

  it("SEVERS the history: the body is a mesh with no operands afterwards", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Push", "1"]);
    const after = h.drawing.get(h.id) as SolidEntity;
    expect(after.primitive.kind).toBe("boolean");
    expect(after.primitive.kind === "boolean" && after.primitive.operandIds).toEqual([]);
  });

  it("commits ONE undoable step, and undo puts the box back", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Push", "3"]);
    historyFor(h.drawing).undo();
    const back = h.drawing.get(h.id) as SolidEntity;
    expect(back.primitive).toEqual(box);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(4, 9);
  });

  it("keeps the face SELECTED across the edit, so it can be pushed again", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Yes", "Push", "1"]);
    expect(subobjectSelection()).not.toBeNull();
    // The second push acts on the same face and asks NOTHING about severing —
    // the body has no history left to lose.
    await run(h.session, solidEditCommand, ["Push", "1"]);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(6, 9);
  });
});

describe("§16.9's warning", () => {
  it("REFUSES the edit on No, and changes nothing", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["No"]);
    expect((h.drawing.get(h.id) as SolidEntity).primitive).toEqual(box);
    expect(h.echoes.join(" ")).toMatch(/Nothing changed/);
  });

  it("takes an empty Enter as NO, because the default must be the safe one", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    // The two lines AFTER the Enter are what makes this a real test: if the
    // default were read as Yes the command would still be running and would
    // swallow them as an option and a distance, and the box would have grown.
    // Asserting only that nothing changed passes either way, because a
    // cancelled command changes nothing either.
    await run(h.session, solidEditCommand, ["", "Push", "3"]);
    expect((h.drawing.get(h.id) as SolidEntity).primitive).toEqual(box);
    expect(h.echoes.join(" ")).toMatch(/Nothing changed/);
  });

  it("SUPPRESSES itself on Always, and SEVERWARN brings it back", async () => {
    const h = harness();
    selectTop(h.drawing, h.id);
    await run(h.session, solidEditCommand, ["Always", "Push", "1"]);
    expect(useSettingsStore.getState().drafting.warnOnSever).toBe(false);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(5, 9);

    await run(h.session, severWarnCommand, ["1"]);
    expect(useSettingsStore.getState().drafting.warnOnSever).toBe(true);
  });

  it("does not ask at all once the setting is off", async () => {
    const h = harness();
    useSettingsStore.getState().setDrafting({ warnOnSever: false });
    selectTop(h.drawing, h.id);
    // Straight to the option prompt: no Yes needed.
    await run(h.session, solidEditCommand, ["Push", "2"]);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(6, 9);
  });
});

describe("PRESSPULL on a sub-selected face", () => {
  it("pushes the SELECTED face rather than asking for a pick", async () => {
    const h = harness();
    // The side face, which §16.11's own PRESSPULL cannot reach — "a face OTHER
    // than the far one is not reachable" is the gap this closes.
    const e = h.drawing.get(h.id) as SolidEntity;
    const topo = solidTopology(e, 0.1);
    setSubobjectSelection({
      entity: h.id,
      kind: "face",
      index: topo.faces.findIndex((f) => f.normal.x > 0.99),
      tolerance: 0.1,
    });
    await run(h.session, pressPullCommand, ["Yes", "4"]);
    const xs = solidFacesOf(h.drawing.get(h.id) as SolidEntity, 0.1)
      .flat()
      .map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(9, 9);
  });

  it("REFUSES an edge by name rather than falling through to a pick", async () => {
    const h = harness();
    selectVerticalEdge(h.drawing, h.id);
    await run(h.session, pressPullCommand, []);
    expect(h.echoes.join(" ")).toMatch(/no normal to press along/);
    expect((h.drawing.get(h.id) as SolidEntity).primitive).toEqual(box);
  });

  it("still massages a plain solid when nothing is sub-selected", async () => {
    // Nothing that worked before changed: the pick loop is untouched.
    const h = harness();
    await run(h.session, pressPullCommand, ["5,0", "2"]);
    expect(Math.max(...heights(h.drawing, h.id))).toBeCloseTo(6, 9);
    expect((h.drawing.get(h.id) as SolidEntity).primitive.kind).toBe("box");
  });
});

/**
 * ⛔⛔ SOLIDEDIT's Move and Rotate on a TILTED UCS read their picks through it
 * (fix/066-ucs-commands). They share 3DMOVE's point prompt and ROTATE3D's axis
 * prompt, which read a construction-plane point as a WORLD one and named X, Y
 * and Z as the world's. The oracle is the same edit on the WORLD UCS with the
 * same points typed as the world coordinates the tilted UCS names.
 */
describe("SOLIDEDIT on a tilted, turned, lifted UCS", () => {
  const U: Ucs = { ...rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), angle: 0.5, origin: { x: 2, y: 3, z: 4 } };
  const F = ucsFrame(U);
  const W = (x: number, y: number, z: number) => worldPoint(U, fromUcs(U, pt(x, y)), constructionElevation(U, z));
  const typed = (q: { x: number; y: number; z: number }) => [q.x, q.y, q.z].map((v) => v.toFixed(12)).join(",");

  async function edited(ucs: Ucs, lines: readonly string[]) {
    const h = harness();
    selectTop(h.drawing, h.id);
    h.drawing.setUcs(ucs);
    await run(h.session, solidEditCommand, lines);
    return solidFacesOf(h.drawing.get(h.id) as SolidEntity, 0.1).flat();
  }

  it("MOVES a face by the displacement the UCS names", async () => {
    const got = await edited(U, ["Yes", "Move", "0,0,0", "2,0,1"]);
    const want = await edited(WORLD_UCS, ["Yes", "Move", typed(W(0, 0, 0)), typed(W(2, 0, 1))]);
    expect(sameVertexSet(got, want)).toBeNull();
  });

  it("ROTATES a face about the UCS's own Y axis", async () => {
    const got = await edited(U, ["Yes", "Rotate", "Y", "0,0", "90"]);
    const o = W(0, 0, 0);
    const along = { x: o.x + F.y.x, y: o.y + F.y.y, z: o.z + F.y.z };
    const want = await edited(WORLD_UCS, ["Yes", "Rotate", typed(o), typed(along), "90"]);
    expect(sameVertexSet(got, want)).toBeNull();
    // And it is not the face turned about the WORLD's Y through that point.
    const world = await edited(WORLD_UCS, ["Yes", "Rotate", "Y", typed(o), "90"]);
    expect(sameVertexSet(got, world)).not.toBeNull();
  });
});
