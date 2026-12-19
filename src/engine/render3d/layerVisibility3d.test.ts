import { describe, expect, it } from "vitest";
import { buildFaces } from "./faces";
import { buildWireframe } from "./wireframe";
import { blockPartColours } from "./partColours";
import { pick3d } from "./pick3d";
import { Drawing } from "../scene/drawing";
import { makeLayer, type Layer } from "../scene/layer";
import { DEFAULT_APPEARANCE, makeLine, type Entity, type EntityId } from "../scene/entity";
import { makeBlockRefFields, type BlockDefinitionId } from "../scene/block";
import { pt } from "../geometry/vec";

/**
 * ⚠⚠ **The 3D pane hides what the plan hides: nothing on an OFF or FROZEN
 * layer, and that includes the PARTS of a block reference** (card 3D-1).
 *
 * The pane already filtered its top-level entities through `drawing.visible`,
 * which asks each entity's own layer. Nobody asked a block's PARTS: the 2D
 * renderer does (`entityRenderer.ts`, §7.1's table per part), and the 3D
 * expansions — `Drawing.parts3d` and `blockPartColours` — did not, so a part on
 * a frozen layer vanished from plan and still shaded in 3D.
 *
 * Built through the pane's OWN expressions (`View3D.tsx`'s `sync`): the same
 * visibility filter, the same `parts`, and `colouredParts` answering null for a
 * SELECTED reference — because the two paths are separate and each had the hole.
 *
 * ⚠ The oracle is the LAYER TABLE written into each fixture, and every solid is
 * placed at its own x (0, 10, 20, …) so a result names WHICH ones shaded rather
 * than only how many.
 */
const box = (id: string, layerId: string, x: number): Entity =>
  ({
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    at: pt(x, 0),
    rotation: 0,
    primitive: { kind: "box", length: 1, width: 1, height: 1 },
  }) as unknown as Entity;

const ref = (id: string, layerId: string, definition: string, x = 0): Entity =>
  ({
    id,
    layerId,
    ...DEFAULT_APPEARANCE,
    ...makeBlockRefFields(definition as BlockDefinitionId, { x, y: 0 }, {}),
  }) as unknown as Entity;

const layer = (name: string, patch: Partial<Layer> = {}): Layer => ({ ...makeLayer(name), ...patch });

/** A drawing with one layer of each state, plus a frozen PARENT and its child. */
function drawingWithLayers(): Drawing {
  const d = new Drawing("v", "V");
  d.addLayer(layer("ON"));
  d.addLayer(layer("OFF", { on: false }));
  d.addLayer(layer("FROZEN", { frozen: true }));
  d.addLayer(layer("PARENT", { frozen: true }));
  d.addLayer(layer("CHILD", { parent: "PARENT" as Layer["id"] }));
  return d;
}

const defaults = { color: "#d8dce3", lineweight: 0.25 };

/** `View3D.tsx`'s `sync`, reduced to what decides WHICH geometry is built. */
function paneBuild(d: Drawing, selected: ReadonlySet<string> = new Set()) {
  const shown = [...d.modelSpace().all()].filter((e) => d.visible(e));
  const colorOf = () => "#ffffff";
  const colouredParts = (e: Entity) =>
    selected.has(e.id) ? null : blockPartColours(e, (id) => d.block(id), (id) => d.layer(id), defaults);
  const parts = (e: Entity) => d.parts3d(e);
  const faces = buildFaces(shown, { tolerance: 0.01, colorOf, parts, colouredParts });
  const wire = buildWireframe(shown, { tolerance: 0.01, colorOf, parts, colouredParts });
  return { faces, wire };
}

/** Which solids shaded, named by the x each was placed at. */
function shadedAt(positions: Float32Array): number[] {
  const xs = new Set<number>();
  for (let i = 0; i < positions.length; i += 9) {
    const cx = (positions[i]! + positions[i + 3]! + positions[i + 6]!) / 3;
    xs.add(Math.round(cx / 10) * 10);
  }
  return [...xs].sort((a, b) => a - b);
}

/** Which geometry has EDGES, named the same way. */
function edgedAt(positions: Float32Array): number[] {
  const xs = new Set<number>();
  for (let i = 0; i < positions.length; i += 6) xs.add(Math.round((positions[i]! + positions[i + 3]!) / 2 / 10) * 10);
  return [...xs].sort((a, b) => a - b);
}

describe("⚠⚠ the 3D pane hides an OFF or FROZEN layer, as the plan does", () => {
  it("a solid on an OFF layer and one on a FROZEN layer shade nothing; one on a normal layer does", () => {
    const d = drawingWithLayers();
    d.addMany([box("on", "ON", 0), box("off", "OFF", 10), box("frozen", "FROZEN", 20)]);
    const { faces, wire } = paneBuild(d);
    expect(shadedAt(faces.solids.positions)).toEqual([0]);
    expect(edgedAt(wire.positions)).toEqual([0]);
  });

  it("the control: with every layer ON and thawed, all three shade", () => {
    // ⚠ Without this the test above would pass on a builder that shades nothing.
    const d = drawingWithLayers();
    d.addMany([box("on", "ON", 0), box("off", "OFF", 10), box("frozen", "FROZEN", 20)]);
    d.updateLayer("OFF", { on: true });
    d.updateLayer("FROZEN", { frozen: false });
    expect(shadedAt(paneBuild(d).faces.solids.positions)).toEqual([0, 10, 20]);
  });
});

describe("⚠⚠ a block's PARTS are asked their own layers, per part", () => {
  /** A definition holding one part on each layer state, and a reference to it on ON. */
  function blockDrawing(refLayer = "ON") {
    const d = drawingWithLayers();
    d.setBlock({
      id: "B" as BlockDefinitionId,
      name: "B",
      basePoint: { x: 0, y: 0 },
      entities: [
        box("p-on", "ON", 0),
        box("p-off", "OFF", 10),
        box("p-frozen", "FROZEN", 20),
        box("p-child", "CHILD", 30), // ⚠ its PARENT is frozen
        box("p-zero", "0", 40), // §7.4's layer-0 rule: draws on the reference's layer
      ],
    } as never);
    d.addMany([ref("r", refLayer, "B")]);
    return d;
  }

  it("⚠⚠ THE DEFECT — parts on OFF, FROZEN and frozen-parent layers shade nothing", () => {
    const { faces, wire } = paneBuild(blockDrawing());
    expect(shadedAt(faces.solids.positions)).toEqual([0, 40]);
    expect(edgedAt(wire.positions)).toEqual([0, 40]);
  });

  it("⚠ the SELECTED path agrees — a selected reference does not reveal its hidden parts", () => {
    // `colouredParts` answers null for a selected reference, which sends it down
    // `parts3d` instead: the second of the two holes.
    const { faces, wire } = paneBuild(blockDrawing(), new Set(["r"]));
    expect(shadedAt(faces.solids.positions)).toEqual([0, 40]);
    expect(edgedAt(wire.positions)).toEqual([0, 40]);
  });

  it("⚠ layer 0's OWN state does not hide a layer-0 part — it is on the reference's layer", () => {
    const d = blockDrawing();
    d.updateLayer("0", { on: false, frozen: true });
    expect(shadedAt(paneBuild(d).faces.solids.positions)).toEqual([0, 40]);
  });

  it("a reference on an OFF layer hides its contents, whatever their own layers", () => {
    const d = blockDrawing("OFF");
    const { faces, wire } = paneBuild(d);
    expect(faces.solids.triangleCount).toBe(0);
    expect(wire.segmentCount).toBe(0);
  });

  it("a reference on a FROZEN layer hides its contents too", () => {
    expect(paneBuild(blockDrawing("FROZEN")).faces.solids.triangleCount).toBe(0);
  });

  it("⚠ NESTED: an inner reference on a frozen layer takes its layer-0 parts with it", () => {
    // The 2D rule exactly: the inner reference's layer reaches its layer-0 parts
    // through §7.4's rule, and its parts on their own visible layers stay.
    const d = drawingWithLayers();
    d.setBlock({
      id: "INNER" as BlockDefinitionId,
      name: "INNER",
      basePoint: { x: 0, y: 0 },
      entities: [box("i-zero", "0", 0), box("i-on", "ON", 10)],
    } as never);
    d.setBlock({
      id: "OUTER" as BlockDefinitionId,
      name: "OUTER",
      basePoint: { x: 0, y: 0 },
      entities: [ref("inner", "FROZEN", "INNER"), box("o-on", "ON", 20)],
    } as never);
    d.addMany([ref("outer", "ON", "OUTER")]);
    expect(shadedAt(paneBuild(d).faces.solids.positions)).toEqual([10, 20]);
    expect(shadedAt(paneBuild(d, new Set(["outer"])).faces.solids.positions)).toEqual([10, 20]);
  });

  it("the control: every layer on and thawed, all five parts shade", () => {
    const d = blockDrawing();
    d.updateLayer("OFF", { on: true });
    d.updateLayer("FROZEN", { frozen: false });
    d.updateLayer("PARENT", { frozen: false });
    expect(shadedAt(paneBuild(d).faces.solids.positions)).toEqual([0, 10, 20, 30, 40]);
  });
});

describe("⚠ PICKING agrees with drawing", () => {
  it("a click on a hidden part of a block finds nothing; on a shown part, the reference", () => {
    // `pick3d` expands through `parts3d` too — `wireframeComposites.test.ts`'s
    // "what is drawn and what is picked" — so the filter reaches both at once.
    const d = drawingWithLayers();
    d.setBlock({
      id: "B" as BlockDefinitionId,
      name: "B",
      basePoint: { x: 0, y: 0 },
      entities: [makeLine("shown" as EntityId, pt(0, 0), pt(5, 0), "ON"), makeLine("hidden" as EntityId, pt(0, 10), pt(5, 10), "FROZEN")],
    } as never);
    d.addMany([ref("r", "0", "B")]);
    const shown = [...d.modelSpace().all()].filter((e) => d.visible(e));
    const project = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y, depth: 0 });
    const at = (y: number) => pick3d(shown, project, { x: 2.5, y }, 2, 0.01, (e) => d.parts3d(e)).map((h) => h.entity.id);
    expect(at(0)).toEqual(["r"]);
    expect(at(10)).toEqual([]);
  });
});

describe("⚠ switching a layer off while the pane is open", () => {
  /**
   * The pane rebuilds on `drawing.subscribe` (`View3D.tsx`), and `sync` reads
   * the layer table fresh each time. So "does it update" is two questions:
   * does a layer change NOTIFY, and does the rebuild then leave the part out.
   */
  it("updateLayer and setLayers both notify, and the rebuild drops the part", () => {
    const d = drawingWithLayers();
    d.setBlock({
      id: "B" as BlockDefinitionId,
      name: "B",
      basePoint: { x: 0, y: 0 },
      entities: [box("p", "ON", 0), box("q", "CHILD", 10)],
    } as never);
    d.updateLayer("PARENT", { frozen: false });
    d.addMany([ref("r", "0", "B")]);
    expect(shadedAt(paneBuild(d).faces.solids.positions)).toEqual([0, 10]);

    let rebuilds = 0;
    const off = d.subscribe(() => rebuilds++);
    d.updateLayer("ON", { on: false }); // the layer panel's toggle
    expect(rebuilds).toBe(1);
    expect(shadedAt(paneBuild(d).faces.solids.positions)).toEqual([10]);

    // An undoable layer command replaces the whole table.
    d.setLayers(d.layers().map((l) => (l.id === "PARENT" ? { ...l, frozen: true } : l)));
    expect(rebuilds).toBe(2);
    expect(paneBuild(d).faces.solids.triangleCount).toBe(0);
    off();
  });
});

/**
 * ⚠ **A SOURCE SWEEP, because `paneBuild` above is a COPY of the pane's wiring**
 * and no behavioural test reaches `View3D.tsx` — `partColours.test.ts`'s
 * pattern. If the pane stopped filtering through `drawing.visible`, or expanded
 * a composite some other way than `parts3d`, every test above would still pass.
 * Comments are stripped first, so a mention in prose cannot satisfy it.
 */
const PANE: Record<string, string> = import.meta.glob("../../ui/View3D.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("⚠ the 3D pane builds from what `paneBuild` copies", () => {
  it("filters through `drawing.visible`, and hands `parts3d` to both builders", () => {
    const src = Object.values(PANE)[0];
    expect(src, "View3D.tsx moved — this sweep needs to find it").toBeDefined();
    const code = src!.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    expect(code).toMatch(
      /const shown = \[\.\.\.drawing\.modelSpace\(\)\.all\(\)\]\.filter\(\(e\) => drawing\.visible\(e\)\);/,
    );
    expect(code).toMatch(
      /const faceSourceAll =[\s\S]*?\?\s*shown\.filter\(\(e\) => !instancedIdSet\.has\(e\.id\)\)\s*:\s*shown;/,
    );
    for (const call of ["buildWireframe(shown", "buildFaces(faceSourceAll"]) {
      const at = code.indexOf(call);
      expect(at, `${call} is no longer called in View3D.tsx`).toBeGreaterThan(-1);
      const args = code.slice(at, code.indexOf("});", at));
      expect(args, `${call} is not given parts3d`).toMatch(/parts: \(e\) => drawing\.parts3d\(e\)/);
    }
  });
});
