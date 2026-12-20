import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { resetDocuments } from "../../state/documents";
import { initSampleBimDocument } from "../loader";
import { getBimState } from "../state/bimDocumentStore";
import { syncEmitted } from "../element/sync";
import { makeView } from "../views/view";
import { makeSchedule, scheduleRows, editScheduleCell } from "../views/schedule";
import { auditModelSpecs } from "../element/specLink";
import { buildRecordHandoffZip } from "../io/recordHandoff";

describe("BIM view switching, section refresh, schedules & Record handoff", () => {
  afterEach(() => {
    resetDocuments();
  });

  it("switches Canal Library views cleanly between 2D plan and 3D isometric", async () => {
    const drawing = new Drawing("test-bim-views", "Canal Library");
    await initSampleBimDocument(drawing);
    const state = getBimState(drawing);
    expect(state).not.toBeNull();

    const views = state!.model.views();
    const planView = views.find((v) => v.type === "plan");
    const threeDView = views.find((v) => v.type === "threeD");
    expect(planView).toBeDefined();
    expect(threeDView).toBeDefined();

    state!.model.setActiveView(threeDView!.id);
    syncEmitted(drawing, state!.model, "Switch to 3D");
    expect([...drawing.modelSpace().all()].length).toBeGreaterThan(0);

    state!.model.setActiveView(planView!.id);
    syncEmitted(drawing, state!.model, "Switch to Plan");
    expect([...drawing.modelSpace().all()].length).toBeGreaterThan(0);
  });

  it("refreshes BIM section view projection when a wall moves on syncEmitted", async () => {
    const drawing = new Drawing("test-bim-sec", "Canal Library");
    await initSampleBimDocument(drawing);
    const state = getBimState(drawing)!;

    const sectionView = makeView(state.model.mint(), "Longitudinal Section", "section");
    sectionView.sectionCut = {
      start: { x: 0, y: 34000 },
      end: { x: 66000, y: 34000 },
    };
    state.model.addView(sectionView);
    state.model.setActiveView(sectionView.id);
    syncEmitted(drawing, state.model, "Activate Section");

    const beforeSig = [...drawing.modelSpace().all()]
      .filter((e) => e.generatedBy?.startsWith("element:") || e.generatedBy?.startsWith("level:"))
      .map((e) => JSON.stringify(e));
    expect(beforeSig.length).toBeGreaterThan(0);

    const wall = state.model
      .elements()
      .find((e) => e.category === "wall" && e.location?.kind === "line")!;
    if (wall.location?.kind === "line") {
      wall.location.start.y += 1500;
      wall.location.end.y += 1500;
    }
    syncEmitted(drawing, state.model, "Move Wall");

    const afterSig = [...drawing.modelSpace().all()]
      .filter((e) => e.generatedBy?.startsWith("element:") || e.generatedBy?.startsWith("level:"))
      .map((e) => JSON.stringify(e));
    expect(afterSig.length).toBeGreaterThan(0);
    expect(afterSig).not.toEqual(beforeSig);
  });

  it("edits a door schedule parameter via editScheduleCell and builds a clean Record handoff zip", async () => {
    const drawing = new Drawing("test-bim-sched", "Canal Library");
    await initSampleBimDocument(drawing);
    const state = getBimState(drawing)!;

    const def = makeSchedule("door", ["mark", "type", "fireRating"]);
    const doors = state.model.elements().filter((e) => e.category === "door");
    expect(doors.length).toBeGreaterThan(0);

    const resolved = scheduleRows(state.model, def, doors);
    const firstRow = resolved.groups[0]!.rows[0]!;
    const edited = editScheduleCell(state.model, firstRow, "fireRating", "60 min");
    expect(edited).toEqual({ changed: 1 });

    const resolvedAfter = scheduleRows(state.model, def, doors);
    expect(resolvedAfter.groups[0]!.rows[0]!.cells.fireRating).toBe("60 min");

    const audit = auditModelSpecs(state.model);
    expect(audit.manifest.assigned.length).toBeGreaterThan(0);
    expect(audit.manifest.orphanedRefs.length).toBe(0);

    const zip = buildRecordHandoffZip(state.model, state.model.spec());
    expect(zip[0]).toBe(0x50); // 'P'
    expect(zip[1]).toBe(0x4b); // 'K'
    expect(zip.byteLength).toBeGreaterThan(200);
  });
});
