import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { historyFor } from "../engine/commands/historyFor";
import { beamRun, END_A_PARAMETER, END_B_PARAMETER, writeEnd } from "./element/beam";
import { getBimCanvasHooks } from "../state/bimCanvasHooks";
import { initNewBimDocument, loadBimWorkspace } from "./loader";
import { getBimState } from "./state/bimDocumentStore";
import { syncEmitted } from "./element/sync";
import { ensureDefaultElementType } from "./commands/bimContext";

describe("BIM canvas hooks", () => {
  it("supports Shift inference locking across pointer moves", async () => {
    await loadBimWorkspace();
    const drawing = new Drawing("bim-infer", "BIM-Infer");
    await initNewBimDocument(drawing);
    const state = getBimState(drawing)!;
    const hooks = getBimCanvasHooks()!;
    expect(hooks).not.toBeNull();

    const groundId = state.model.levels()[0]!.id;
    const wallTypeId = ensureDefaultElementType(
      state.model,
      "wall",
      "Generic 200 mm",
      [{ name: "thickness", kind: "length", binding: "type" }],
      { thickness: 200 },
    );
    state.model.addElement({
      id: state.model.mint(),
      category: "wall",
      typeId: wallTypeId,
      host: { kind: "level", id: groundId },
      level: groundId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } },
      parameters: {},
    });

    // Near the wall centerline/extension past end with base (0, 0): Shift locks onto the horizontal axis.
    const unlocked = hooks.infer(drawing, { x: 4500, y: 20 }, 150, { x: 0, y: 0 }, false);
    expect(unlocked).not.toBeNull();
    expect(unlocked!.locked).toBe(false);
    expect(unlocked!.point.y).toBeCloseTo(0, 6);

    const locked1 = hooks.infer(drawing, { x: 4500, y: 20 }, 150, { x: 0, y: 0 }, true);
    expect(locked1?.locked).toBe(true);
    // Moving far off in Y while Shift stays held keeps projection along the locked guide.
    const locked2 = hooks.infer(drawing, { x: 4800, y: 900 }, 150, { x: 0, y: 0 }, true);
    expect(locked2?.locked).toBe(true);
    expect(locked2?.point.x).toBeCloseTo(4800, 6);
    expect(locked2?.point.y).toBeCloseTo(0, 6);

    hooks.clearInference(drawing);
    const released = hooks.infer(drawing, { x: 4800, y: 900 }, 150, { x: 0, y: 0 }, false);
    expect(released).toBeNull();
  });

  it("drags a wall endpoint with single-step undo and pushes wall/mass faces", async () => {
    await loadBimWorkspace();
    const drawing = new Drawing("bim-gesture", "BIM-Gesture");
    await initNewBimDocument(drawing);
    const state = getBimState(drawing)!;
    const hooks = getBimCanvasHooks()!;
    const echoes: string[] = [];

    const groundId = state.model.levels()[0]!.id;
    const wallTypeId = ensureDefaultElementType(
      state.model,
      "wall",
      "Generic 200 mm",
      [{ name: "thickness", kind: "length", binding: "type" }],
      { thickness: 200 },
    );
    const wallId = state.model.mint();
    state.model.addElement({
      id: wallId,
      category: "wall",
      typeId: wallTypeId,
      host: { kind: "level", id: groundId },
      level: groundId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 3000, y: 0 } },
      parameters: {},
    });
    syncEmitted(drawing, state.model);
    const history = historyFor(drawing);
    history.clear();

    // 1. Wall end drag + undo
    const endHandle = hooks.beginGesture(drawing, { x: 3000, y: 0 }, 80);
    expect(endHandle?.kind).toBe("end");
    const endPrev = hooks.previewGesture(drawing, endHandle!, { x: 4500, y: 0 });
    expect(endPrev?.label).toContain("4500");

    const committedEnd = hooks.commitGesture(drawing, endHandle!, { x: 4500, y: 0 }, (m) => echoes.push(m));
    expect(committedEnd).toBe(true);
    const draggedWall = state.model.element(wallId)!;
    expect(draggedWall.location?.kind).toBe("line");
    if (draggedWall.location?.kind === "line") {
      expect(draggedWall.location.end.x).toBeCloseTo(4500, 6);
    }

    history.undo();
    const revertedWall = state.model.element(wallId)!;
    if (revertedWall.location?.kind === "line") {
      expect(revertedWall.location.end.x).toBeCloseTo(3000, 6);
    }

    // 2. Wall face push preview (with typeWarning) + commit
    const wallBefore = state.model.element(wallId)!;
    expect(state.model.type(wallBefore.typeId)).toBeDefined();
    // Grab near wall side face (+y from centerline; default wall thickness is 200mm -> face at y=100)
    const faceHandle = hooks.beginGesture(drawing, { x: 1500, y: 100 }, 40);
    expect(faceHandle?.kind).toBe("face");
    const facePrev = hooks.previewGesture(drawing, faceHandle!, { x: 1500, y: 200 });
    expect(facePrev?.typeWarning).toBeTruthy();

    const committedFace = hooks.commitGesture(drawing, faceHandle!, { x: 1500, y: 200 }, (m) => echoes.push(m));
    expect(committedFace).toBe(true);
    expect(echoes.some((m) => m.includes("thickness") || m.includes("Generic"))).toBe(true);

    // 3. Mass face push preview + commit
    const massTypeId = ensureDefaultElementType(
      state.model,
      "mass",
      "Conceptual Mass",
      [{ name: "height", kind: "length", binding: "instance" }],
      {},
    );
    const massId = state.model.mint();
    state.model.addElement({
      id: massId,
      category: "mass",
      typeId: massTypeId,
      host: { kind: "level", id: groundId },
      level: groundId,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: 2000 },
          { x: 2000, y: 2000 },
          { x: 2000, y: 4000 },
          { x: 0, y: 4000 },
        ],
      },
      parameters: { height: 6000 },
    });
    syncEmitted(drawing, state.model);

    const massHandle = hooks.beginGesture(drawing, { x: 1000, y: 2000 }, 40);
    expect(massHandle?.kind).toBe("massFace");
    const massPrev = hooks.previewGesture(drawing, massHandle!, { x: 1000, y: 2500 });
    expect(massPrev?.label).toBeTruthy();
    const committedMass = hooks.commitGesture(drawing, massHandle!, { x: 1000, y: 2500 }, (m) => echoes.push(m));
    expect(committedMass).toBe(true);
    const updatedMass = state.model.element(massId)!;
    expect(updatedMass.location?.kind).toBe("boundary");

    // 4. Opening slide + column move + beam endpoint drag + visible grip handles
    const doorTypeId = ensureDefaultElementType(
      state.model,
      "door",
      "900 Door",
      [{ name: "width", kind: "length", binding: "type" }],
      { width: 900 },
    );
    const doorId = state.model.mint();
    state.model.addElement({
      id: doorId,
      category: "door",
      typeId: doorTypeId,
      host: { kind: "element", id: wallId },
      level: groundId,
      parameters: { distance: 1500, width: 900 },
    });
    const floorTypeId = ensureDefaultElementType(state.model, "floor", "Slab 200", [], {});
    const floorId = state.model.mint();
    state.model.addElement({
      id: floorId,
      category: "floor",
      typeId: floorTypeId,
      host: { kind: "level", id: groundId },
      level: groundId,
      location: {
        kind: "boundary",
        points: [
          { x: 0, y: -1500 },
          { x: 2000, y: -1500 },
          { x: 2000, y: -500 },
          { x: 0, y: -500 },
        ],
      },
      parameters: {},
    });
    const beamTypeId = ensureDefaultElementType(state.model, "beam", "Beam W200", [], { width: 200, depth: 400 });
    const beamId = state.model.mint();
    state.model.addElement({
      id: beamId,
      category: "beam",
      typeId: beamTypeId,
      host: { kind: "level", id: groundId },
      level: groundId,
      parameters: {
        [END_A_PARAMETER]: writeEnd({ kind: "point", at: { x: 0, y: -3000 } }),
        [END_B_PARAMETER]: writeEnd({ kind: "point", at: { x: 3000, y: -3000 } }),
      },
    });
    syncEmitted(drawing, state.model);

    // Selected door, wall, floor, & beam grips
    const selectedIds = new Set(
      [...drawing.modelSpace().all()]
        .filter(
          (e) =>
            e.generatedBy === `element:${doorId}` ||
            e.generatedBy === `element:${wallId}` ||
            e.generatedBy === `element:${floorId}` ||
            e.generatedBy === `element:${beamId}`,
        )
        .map((e) => e.id),
    );
    const grips = hooks.getSelectedGrips(drawing, selectedIds);
    expect(grips.some((g) => g.kind === "openingSlide" && g.shape === "circle")).toBe(true);
    expect(grips.some((g) => g.kind === "end" && g.shape === "square")).toBe(true);
    expect(grips.some((g) => g.kind === "face" && g.shape === "diamond")).toBe(true);
    expect(grips.some((g) => g.kind === "pointMove" && g.shape === "square")).toBe(true);
    expect(grips.some((g) => g.kind === "linearEnd" && g.shape === "square")).toBe(true);

    // Slide door from 1500 -> 2200 + clamp at wall end (2600 -> 2500 on 3000 mm wall) + undo
    const slideHandle = hooks.beginGesture(drawing, { x: 1500, y: 0 }, 50);
    expect(slideHandle?.kind).toBe("openingSlide");
    expect(hooks.commitGesture(drawing, slideHandle!, { x: 2200, y: 0 }, (m) => echoes.push(m))).toBe(true);
    expect(state.model.element(doorId)!.parameters.distance).toBe(2200);
    expect(hooks.commitGesture(drawing, slideHandle!, { x: 2600, y: 0 }, (m) => echoes.push(m))).toBe(true);
    expect(state.model.element(doorId)!.parameters.distance).toBe(2500);
    history.undo();
    history.undo();
    expect(state.model.element(doorId)!.parameters.distance).toBe(1500);

    // Move floor corner vertex + undo
    const cornerHandle = hooks.beginGesture(drawing, { x: 0, y: -1500 }, 50);
    expect(cornerHandle?.kind).toBe("pointMove");
    expect(hooks.commitGesture(drawing, cornerHandle!, { x: 200, y: -1800 }, (m) => echoes.push(m))).toBe(true);
    expect(state.model.element(floorId)!.location).toEqual({
      kind: "boundary",
      points: [
        { x: 200, y: -1800 },
        { x: 2000, y: -1500 },
        { x: 2000, y: -500 },
        { x: 0, y: -500 },
      ],
    });

    // Drag beam endpoint
    const beamHandle = hooks.beginGesture(drawing, { x: 3000, y: -3000 }, 50);
    expect(beamHandle?.kind).toBe("linearEnd");
    expect(hooks.commitGesture(drawing, beamHandle!, { x: 4200, y: -3000 }, (m) => echoes.push(m))).toBe(true);
    const resolved = beamRun(state.model, state.model.element(beamId)!);
    expect("a" in resolved && resolved.b).toEqual({ x: 4200, y: -3000 });
  });
});
