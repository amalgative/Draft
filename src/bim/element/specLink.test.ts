import { describe, expect, it } from "vitest";
import { IdMinter } from "./ids";
import { ElementModel } from "./model";
import {
  assignSpecToType,
  assignSpecToWallLayer,
  auditModelSpecs,
  buildSpecTakeoff,
  emitKeynoteLegendEntities,
  formatSpecTakeoffCsv,
  KEYNOTE_LEGEND_GENERATED_BY,
  resolveElementKeynote,
  resolveElementSpecItem,
} from "./specLink";
import { writeLayers } from "./wallType";
import { fromDocument, toDocument } from "../io/ambd";
import { createStarterSpecDocument } from "../io/csiStarter";
import { annotateView } from "../views/annotate";
import { makeSchedule, scheduleRows } from "../views/schedule";
import { makeView } from "../views/view";

function sampleModel() {
  const minter = new IdMinter("sp");
  const model = new ElementModel(minter);
  model.project.name = "Spec House";
  model.project.number = "2026-S1";
  const lvlId = minter.next();
  model.addLevel({ id: lvlId, name: "L1", elevation: 0, story: true, generatesPlan: true });
  model.setSpec(createStarterSpecDocument("Spec House", "2026-S1"));

  const wtId = minter.next();
  model.addType({
    id: wtId,
    category: "wall",
    name: "Interior GWB Partition",
    parameters: [],
    values: {
      layers: writeLayers([
        { material: "Gypsum Board", thickness: 16, function: "finish" },
        { material: "Metal Stud", thickness: 92, function: "structure" },
      ]),
    },
  });

  const wId = minter.next();
  expect(
    model.addElement({
      id: wId,
      category: "wall",
      typeId: wtId,
      host: { kind: "level", id: lvlId },
      level: lvlId,
      location: { kind: "line", start: { x: 0, y: 0 }, end: { x: 5000, y: 0 } },
      parameters: {},
    }),
  ).toBeNull();

  const view = makeView(minter.next(), "L1 Plan", "plan", lvlId);
  model.addView(view);
  model.setActiveView(view.id);

  return { model, minter, wtId, wId, view };
}

describe("BIM Spec Link, Keynotes, Schedules & Audit", () => {
  it("resolves spec items on types and wall layers, and drives live keynotes & schedules", () => {
    const { model, minter, wtId, wId, view } = sampleModel();
    const gwb = model.specItemByCode("09 29 00")!;
    expect(gwb).toBeDefined();

    // Assign via wall layer first, verify layer link resolves
    expect(assignSpecToWallLayer(model, wtId, 0, gwb.id)).toBe(true);
    const wall = model.element(wId)!;
    expect(resolveElementSpecItem(model, wall)?.id).toBe(gwb.id);
    expect(resolveElementKeynote(model, wall)).toContain("09 29 00");

    // Live keynote tag updates dynamically when spec keynote changes
    model.addAnnotation({
      kind: "tag",
      id: minter.next(),
      viewId: view.id,
      elementId: wId,
      parameter: "keynote",
      offsetMm: { x: 0, y: 0 },
    });
    const text1 = annotateView(model, view).entities.find((e) => e.type === "text") as {
      content: string;
    };
    expect(text1.content).toBe(gwb.keynote);

    model.upsertSpecItem({ ...gwb, keynote: "KN-09A" });
    const text2 = annotateView(model, view).entities.find((e) => e.type === "text") as {
      content: string;
    };
    expect(text2.content).toBe("KN-09A");

    // Schedule computed fields read specCode, specTitle, specDivision, and keynote
    const sched = makeSchedule("wall", ["type", "specCode", "specDivision", "keynote"]);
    const res = scheduleRows(model, sched, model.elements());
    expect(res.rowCount).toBe(1);
    const cells = res.groups[0]!.rows[0]!.cells;
    expect(cells["specCode"]).toBe("09 29 00");
    expect(cells["specDivision"]).toBe("09");
    expect(cells["keynote"]).toBe("KN-09A");
  });

  it("round-trips spec through .ambd JSON DTO and undo/redo snapshots", () => {
    const { model, wtId } = sampleModel();
    const masonry = model.specItemByCode("04 20 00")!;
    const beforeSnap = model.snapshot();

    assignSpecToType(model, wtId, masonry.id);
    model.setSpecItemStatus("03 30 00" === masonry.code ? masonry.id : "spec:03-30-00", "excluded");

    const dto = toDocument(model, "SpecTest");
    const { model: reopened } = fromDocument(JSON.parse(JSON.stringify(dto)));
    expect(reopened.spec()?.items.length).toBe(model.spec()?.items.length);
    expect(reopened.specItem("spec:03-30-00")?.status).toBe("excluded");
    expect(reopened.type(wtId)?.values["specItemId"]).toBe(masonry.id);

    // Undo snapshot restores pre-edit spec status
    model.restore(beforeSnap);
    expect(model.specItem("spec:03-30-00")?.status).toBe("active");
  });

  it("builds CSI-grouped quantity takeoffs and audits orphaned/unassigned/unused specs", () => {
    const { model, minter, wtId } = sampleModel();

    // Unassigned before linking
    const auditBefore = auditModelSpecs(model);
    expect(auditBefore.findings.some((f) => f.kind === "unassignedType")).toBe(true);
    expect(auditBefore.findings.some((f) => f.kind === "unassignedMaterial")).toBe(true);
    expect(auditBefore.findings.some((f) => f.kind === "unusedSpec")).toBe(true);

    // Assign valid spec to type + broken ref to layer
    assignSpecToType(model, wtId, "spec:09-29-00");
    assignSpecToWallLayer(model, wtId, 0, "spec:missing-999");

    const takeoff = buildSpecTakeoff(model);
    expect(takeoff.unassignedCount).toBe(0);
    expect(takeoff.divisions.some((d) => d.division === "09")).toBe(true);
    const csv = formatSpecTakeoffCsv(takeoff);
    expect(csv).toContain("09 29 00");

    const auditAfter = auditModelSpecs(model);
    expect(auditAfter.manifest.orphanedRefs.length).toBe(1);
    expect(auditAfter.findings.some((f) => f.kind === "orphanedRef")).toBe(true);

    const legend = emitKeynoteLegendEntities(model, { x: 10000, y: 8000 }, 50);
    expect(legend.itemCount).toBe(1);
    expect(legend.entities.every((e) => e.generatedBy === KEYNOTE_LEGEND_GENERATED_BY)).toBe(true);
    expect(legend.entities.some((e) => e.type === "text" && e.content === "KEYNOTES")).toBe(true);
    expect(legend.entities.some((e) => e.type === "text" && e.content === "09 29 00")).toBe(true);
    expect(minter.sequence).toBeGreaterThan(0);
  });
});
