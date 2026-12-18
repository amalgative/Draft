/**
 * Regeneration into a real `Drawing` — **the path the WALL command actually takes.**
 *
 * `joinWalls.test.ts` proves the geometry; this proves the geometry arrives in the drawing,
 * that re-running changes nothing, and that one ⌘Z undoes a whole regeneration. Written as a
 * test rather than checked in a screenshot because a screenshot proves it once and this
 * proves it on every commit.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { historyFor } from "../../engine/commands/historyFor";
import { dist } from "../../engine/geometry/vec";
import { detach } from "../../engine/scene/generated";
import { syncEmitted } from "./sync";
import { BIM_4D_MATERIAL_IDS, BIM_MATERIAL_IDS } from "./materials";
import { regenerate } from "./solve";
import { junctionKey } from "./join/junctions";
import { fromDocument, toDocument, totalDrops } from "../io/ambd";
import { setScheduleStatusDocument } from "../state/bimDocumentStore";
import { ElementModel } from "./model";
import { IdMinter } from "./ids";
import type { Element } from "./element";

const P = (x: number, y: number) => ({ x, y });

let drawing: Drawing;
let model: ElementModel;
let minter: IdMinter;
let levelId: string;
let typeId: string;

beforeEach(() => {
  drawing = new Drawing("d", "Plan");
  historyFor(drawing).clear();
  drawing.setLayers(defaultLayers());
  minter = new IdMinter("syn");
  model = new ElementModel(minter);
  levelId = minter.next();
  model.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
  typeId = minter.next();
  model.addType({
    id: typeId,
    category: "wall",
    name: "200",
    parameters: [],
    values: { thickness: 200 },
  });
});

function wall(id: string, start: { x: number; y: number }, end: { x: number; y: number }): Element {
  const e: Element = {
    id,
    category: "wall",
    typeId,
    host: { kind: "level", id: levelId },
    level: levelId,
    location: { kind: "line", start, end },
    parameters: {},
  };
  const refusal = model.addElement(e);
  if (refusal) throw new Error(refusal);
  return e;
}

/** Every point of every LINE in the drawing. */
const allPoints = () =>
  [...drawing.modelSpace().all()].flatMap((e) => (e.type === "line" ? [e.a, e.b] : []));

/**
 * What one wall emits: a boundary line per layer, plus its body solid.
 *
 * A single-layer wall is therefore **three** entities — two boundaries and a solid. Named
 * rather than written as `3` at each call site, so the day a wall emits something else these
 * tests say what changed instead of just disagreeing about a number.
 */
const PER_SINGLE_LAYER_WALL = 3;

describe("an L arrives in the drawing MITRED", () => {
  it("puts the corner points in the drawing, not the raw offsets", () => {
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(5000, 0), P(5000, 4000));

    const result = syncEmitted(drawing, model);
    expect(result.reports).toEqual([]);
    expect(result.added).toBe(2 * PER_SINGLE_LAYER_WALL);

    const pts = allPoints();
    // The mitre points — the same ones `joinWalls.test.ts` asserts, now via the real drawing.
    expect(pts.some((p) => dist(p, P(5100, -100)) < 1e-6)).toBe(true);
    expect(pts.some((p) => dist(p, P(4900, 100)) < 1e-6)).toBe(true);
    // And NOT the unmitred offsets, which is what would be here if the joiner were bypassed.
    expect(pts.some((p) => dist(p, P(5000, 100)) < 1e-6)).toBe(false);
    expect(pts.some((p) => dist(p, P(5000, -100)) < 1e-6)).toBe(false);
  });
});

describe("regeneration is idempotent", () => {
  it("changes nothing on a second run", () => {
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(5000, 0), P(5000, 4000));
    syncEmitted(drawing, model);

    const again = syncEmitted(drawing, model);
    // ⚠ The property that makes a regeneration cheap and a file diff readable. It holds
    // because emitted ids are DERIVED rather than minted — see `solve.ts`.
    expect(again).toMatchObject({ added: 0, changed: 0, removed: 0 });
  });

  it("re-mitres a neighbour when a new wall joins it", () => {
    wall("w1", P(0, 0), P(5000, 0));
    syncEmitted(drawing, model);
    // Before the corner exists, w1's faces run the full length.
    expect(allPoints().some((p) => dist(p, P(5000, 100)) < 1e-6)).toBe(true);

    wall("w2", P(5000, 0), P(5000, 4000));
    const result = syncEmitted(drawing, model);

    // ⚠ w1's existing geometry was CHANGED, not just w2's added — which is why the WALL
    // command regenerates the whole set rather than emitting one wall. Its solid changes too,
    // because the body is extruded from the *mitred* footprint.
    expect(result.added).toBe(PER_SINGLE_LAYER_WALL);
    expect(result.changed).toBe(PER_SINGLE_LAYER_WALL);
    expect(allPoints().some((p) => dist(p, P(5000, 100)) < 1e-6)).toBe(false);
  });
});

describe("a whole regeneration is ONE undo step", () => {
  it("restores the previous geometry in one ⌘Z", () => {
    wall("w1", P(0, 0), P(5000, 0));
    syncEmitted(drawing, model, "Wall");
    const before = JSON.stringify([...drawing.modelSpace().all()]);

    wall("w2", P(5000, 0), P(5000, 4000));
    syncEmitted(drawing, model, "Wall");
    expect([...drawing.modelSpace().all()]).toHaveLength(2 * PER_SINGLE_LAYER_WALL);

    historyFor(drawing).undo();

    // ⚠ Both halves come back together: w2's faces go, and w1's re-mitred faces revert. If
    // these were separate steps, one undo would leave a corner solved against a wall that no
    // longer exists.
    expect(JSON.stringify([...drawing.modelSpace().all()])).toBe(before);
  });
});

describe("stale geometry is removed", () => {
  it("takes out the faces of a deleted wall", () => {
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(5000, 0), P(5000, 4000));
    syncEmitted(drawing, model);
    expect([...drawing.modelSpace().all()]).toHaveLength(2 * PER_SINGLE_LAYER_WALL);

    model.deleteElement("w2");
    const result = syncEmitted(drawing, model);

    expect(result.removed).toBe(PER_SINGLE_LAYER_WALL);
    // w1's corner is gone too, so its faces went back to full length — and its solid with them.
    expect(result.changed).toBe(PER_SINGLE_LAYER_WALL);
    expect([...drawing.modelSpace().all()]).toHaveLength(PER_SINGLE_LAYER_WALL);
  });
});

describe("⚠ DETACHED geometry survives every later regeneration", () => {
  it("is invisible to the reconcile, which is what makes detaching a way OUT", () => {
    wall("w1", P(0, 0), P(5000, 0));
    syncEmitted(drawing, model);
    const faces = [...drawing.modelSpace().all()].filter((e) => e.type === "line");
    expect(faces).toHaveLength(2);

    // Detach one face, as §3.5's DETACH does.
    drawing.replace(detach(faces[0]));

    // Now delete the wall and regenerate: the generated face goes, the detached one stays.
    model.deleteElement("w1");
    syncEmitted(drawing, model);

    const left = [...drawing.modelSpace().all()];
    expect(left).toHaveLength(1);
    expect(left[0].id).toBe(faces[0].id);
    expect(left[0].generatedBy).toBeUndefined();
  });
});

describe("an unsolvable join is FILED as an issue, not echoed and forgotten", () => {
  it("comes back as an §0.6 Error with a place to put a marker", () => {
    wall("w1", P(0, 0), P(1000, 0));
    wall("w2", P(1000, 0), P(2000, 0));
    const result = syncEmitted(drawing, model);

    // ⚠ The `issues` channel, not `reports`: it stays true until someone fixes the model, which
    // is what makes it a standing fact rather than a one-time message.
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].kind).toBe("unsolvableJoin");
    expect(result.issues[0].message).toContain("no corner to clean up");
    // A place, so the in-view marker has somewhere to land.
    expect(result.issues[0].at).toEqual({ x: 1000, y: 0 });
    expect(result.reports).toEqual([]);
    // The geometry is still there — a reported join is not a refused wall.
    expect([...drawing.modelSpace().all()]).toHaveLength(2 * PER_SINGLE_LAYER_WALL);
  });
});

describe("⚠ a GRID is visible, and its geometry dies with it (spec.md §2.2)", () => {
  const grid = (id: string, x: number) =>
    model.addGrid({
      id,
      name: id.toUpperCase(),
      sequence: "number",
      start: P(x, -1000),
      end: P(x, 5000),
      bubbleStart: true,
      bubbleEnd: true,
      bottomLevelId: null,
      topLevelId: null,
    });

  it("emits a line for the datum, so what inference aligns to can be seen", () => {
    // ⚠ The gap this closed: `GRID` created the model object and §3.2's inference aligned to it
    // by name, while nothing drew it. A drafter was aligning to something invisible.
    grid("g1", 3000);
    syncEmitted(drawing, model);
    const line = [...drawing.modelSpace().all()].find((e) => e.id === "g1:line");
    expect(line).toBeDefined();
    expect(line!.generatedBy).toBe("grid:g1");
  });

  it("draws it with the Center linetype, which is the drafting convention", () => {
    grid("g1", 3000);
    syncEmitted(drawing, model);
    expect([...drawing.modelSpace().all()].find((e) => e.id === "g1:line")!.linetype).toBe("Center");
  });

  it("⚠ removes the line when the grid goes — the reconcile covers EVERY Build namespace", () => {
    // A reconcile that only matched `element:` would leave this line in the drawing for ever,
    // with nothing able to remove it: geometry outliving its datum.
    grid("g1", 3000);
    syncEmitted(drawing, model);
    expect([...drawing.modelSpace().all()]).toHaveLength(1);

    // `ElementModel` has no grid deletion yet; rebuilding the model is how a caller would do it.
    const fresh = new ElementModel(new IdMinter("syn"));
    fresh.addLevel({ id: levelId, name: "L0", elevation: 0, story: true, generatesPlan: true });
    const result = syncEmitted(drawing, fresh);

    expect(result.removed).toBe(1);
    expect([...drawing.modelSpace().all()]).toHaveLength(0);
  });

  it("⚠ emits NO bubble, deliberately — §13.1 sizes annotation in paper units", () => {
    // There is no paper yet (sheets are Phase 3), so a bubble would have to be sized in model
    // units — the one thing §13.1 forbids. Emitting it at a guessed size would bake a wrong
    // answer into every drawing made before Phase 3.
    grid("g1", 3000);
    syncEmitted(drawing, model);
    const kinds = [...drawing.modelSpace().all()].map((e) => e.type);
    expect(kinds).toEqual(["line"]);
    expect(kinds).not.toContain("text");
    expect(kinds).not.toContain("circle");
  });
});

describe("⚠ §4.3's join overrides are AUTHORED and persist", () => {
  it("changes the geometry, and clearing it puts the mitre back", () => {
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(5000, 0), P(5000, 4000));
    const { junctions } = regenerate(model);
    expect(junctions).toHaveLength(1);
    const key = junctionKey(junctions[0]);

    syncEmitted(drawing, model);
    const mitred = JSON.stringify([...drawing.modelSpace().all()]);

    model.setJoinOverride(key, "none");
    syncEmitted(drawing, model);
    const disallowed = JSON.stringify([...drawing.modelSpace().all()]);
    expect(disallowed).not.toBe(mitred);

    // ⚠ `mitre` is the default, so setting it CLEARS the override rather than recording one —
    // otherwise the file would carry a decision indistinguishable from never having made one,
    // and it would survive a change to what the default IS.
    model.setJoinOverride(key, "mitre");
    expect(model.allJoinOverrides()).toEqual([]);
    syncEmitted(drawing, model);
    expect(JSON.stringify([...drawing.modelSpace().all()])).toBe(mitred);
  });

  it("survives a save and reopen", () => {
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(5000, 0), P(5000, 4000));
    const key = junctionKey(regenerate(model).junctions[0]);
    model.setJoinOverride(key, "butt");

    const { model: reopened, drops } = fromDocument(toDocument(model, "Joins"));
    expect(totalDrops(drops)).toBe(0);
    // ⚠ The decision outlives the session, which is the whole point of §4.3's clause: a user
    // who cannot override a join "will draw a fake line over the top of it forever".
    expect(reopened.joinOverride(key)).toBe("butt");
  });

  it("⚠ keys by JUNCTION, so two walls meeting twice keep separate decisions", () => {
    // A short return touching the same wall at both ends. A wall-PAIR key would apply one
    // decision to both junctions.
    wall("w1", P(0, 0), P(5000, 0));
    wall("w2", P(0, 0), P(0, 2000));
    wall("w3", P(5000, 0), P(5000, 2000));
    const keys = regenerate(model).junctions.map(junctionKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("4D schedule status tinting on 3D BIM solids", () => {
  it("applies 4D status PBR materials when scheduleStatus is loaded and restores base materials on clear", () => {
    model.addPhase({ id: "p-found", name: "Substructure", order: 1 });
    model.addPhase({ id: "p-super", name: "Superstructure", order: 2 });
    const w1 = wall("w1", P(0, 0), P(4000, 0));
    w1.parameters = { phaseCreated: "p-found" };
    const w2 = wall("w2", P(0, 2000), P(4000, 2000));
    w2.parameters = { phaseCreated: "p-super" };

    setScheduleStatusDocument(drawing, {
      schemaVersion: 1,
      project: { name: "Phase 4D", number: "4D-1" },
      dataDate: "2026-05-15",
      entries: [
        {
          kind: "phase",
          key: "Substructure",
          start: "2026-05-01",
          finish: "2026-05-10",
          actualStart: "2026-05-01",
          actualFinish: "2026-05-10",
          percentComplete: 100,
          status: "complete",
        },
        {
          kind: "phase",
          key: "Superstructure",
          start: "2026-05-11",
          finish: "2026-05-30",
          actualStart: "2026-05-11",
          actualFinish: null,
          percentComplete: 35,
          status: "inProgress",
        },
      ],
    });
    syncEmitted(drawing, model, "Apply 4D");

    const s1 = drawing.get("w1:solid");
    const s2 = drawing.get("w2:solid");
    expect(s1?.material).toBe(BIM_4D_MATERIAL_IDS.complete);
    expect(s2?.material).toBe(BIM_4D_MATERIAL_IDS.inProgress);
    expect(drawing.material(BIM_4D_MATERIAL_IDS.complete)).toBeDefined();
    expect(drawing.material(BIM_4D_MATERIAL_IDS.inProgress)).toBeDefined();

    setScheduleStatusDocument(drawing, null);
    syncEmitted(drawing, model, "Clear 4D");
    expect(drawing.get("w1:solid")?.material).toBe(BIM_MATERIAL_IDS.wallGypsum);
    expect(drawing.get("w2:solid")?.material).toBe(BIM_MATERIAL_IDS.wallGypsum);
  });
});
