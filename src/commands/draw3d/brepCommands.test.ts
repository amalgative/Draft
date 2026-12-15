import { describe, expect, it } from "vitest";
import { nurbsCurve, v3 } from "@amalgative/geometry-kernel";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import type { SplineEntity, SurfaceEntity } from "../../engine/scene/entity";
import { makeLine } from "../../engine/scene/entity";
import { defaultNurbsTol, makeNurbsSurfaceEntity, surfExtrude } from "../../engine/nurbs/surfaceOps";
import { historyFor } from "../../engine/commands/historyFor";
import { selectCommand } from "../modify/selectCommand";
import type { CommandDef } from "../types";
import {
  surfBlendCommand,
  surfCvEditCommand,
  surfExtractIsoCommand,
  surfIntersectCommand,
  surfNetworkCommand,
  surfRebuildCommand,
  surfSplitCommand,
  surfTrimCommand,
  surfUntrimCommand,
} from "./brepCommands";

const settle = () => new Promise((r) => setTimeout(r, 0));

function unwrap<T>(r: { ok: true; value: T } | { ok: false; reason?: string; refusal?: { key: string } }): T {
  if (!r.ok) throw new Error(r.reason ?? r.refusal?.key ?? "failed");
  return r.value;
}

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const refusals: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, level) => {
      echoes.push(text);
      if (level === "error") refusals.push(text);
    },
  });
  return { drawing, session, echoes, refusals };
}

async function drive(session: CommandSession, def: CommandDef, lines: readonly string[], keep = false) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  if (!keep) session.cancel();
  await settle();
  await running;
}

const selectAll = (session: CommandSession) => drive(session, selectCommand, ["all", ""], true);

function crossingPair() {
  const tol = defaultNurbsTol();
  const c1 = nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(10, 0, 0)], knots: [0, 0, 1, 1] }, tol);
  if (!c1.ok) throw new Error(c1.refusal.key);
  const s1 = surfExtrude(c1.value, v3(0, 6, 0), tol);
  if (!s1.ok) throw new Error(s1.reason);
  const base = makeNurbsSurfaceEntity("s1", [s1.value], "Base", "0", tol);
  if (!base.ok) throw new Error(base.reason);

  const c2 = nurbsCurve({ degree: 1, controls: [v3(4, -1, -3), v3(4, 7, -3)], knots: [0, 0, 1, 1] }, tol);
  if (!c2.ok) throw new Error(c2.refusal.key);
  const s2 = surfExtrude(c2.value, v3(0, 0, 6), tol);
  if (!s2.ok) throw new Error(s2.reason);
  const cutter = makeNurbsSurfaceEntity("s2", [s2.value], "Cutter", "0", tol);
  if (!cutter.ok) throw new Error(cutter.reason);
  return { base: base.value, cutter: cutter.value };
}

describe("NURBS B-rep surface commands (SURFINTERSECT & SURFTRIM)", () => {
  it("SURFINTERSECT creates an exact intersection SplineEntity and supports undo", async () => {
    const { base, cutter } = crossingPair();
    const { drawing, session } = harness();
    drawing.add(base);
    drawing.add(cutter);
    await selectAll(session);
    await drive(session, surfIntersectCommand, []);

    const splines = [...drawing.modelSpace().all()].filter((e): e is SplineEntity => e.type === "spline");
    expect(splines).toHaveLength(1);
    expect(splines[0]!.nurbs?.controls.length).toBeGreaterThanOrEqual(2);
    expect(splines[0]!.nurbs?.controls[0]!.x).toBeCloseTo(4, 3);

    historyFor(drawing).undo();
    expect([...drawing.modelSpace().all()].filter((e) => e.type === "spline")).toHaveLength(0);
  });

  it("SURFINTERSECT refuses disjoint surfaces", async () => {
    const tol = defaultNurbsTol();
    const { base } = crossingPair();
    const cFar = nurbsCurve({ degree: 1, controls: [v3(50, 0, 0), v3(50, 6, 0)], knots: [0, 0, 1, 1] }, tol);
    if (!cFar.ok) throw new Error(cFar.refusal.key);
    const sFar = surfExtrude(cFar.value, v3(0, 0, 4), tol);
    if (!sFar.ok) throw new Error(sFar.reason);
    const far = makeNurbsSurfaceEntity("far", [sFar.value], "Far", "0", tol);
    if (!far.ok) throw new Error(far.reason);

    const { drawing, session, refusals } = harness();
    drawing.add(base);
    drawing.add(far.value);
    await selectAll(session);
    await drive(session, surfIntersectCommand, []);

    expect([...drawing.modelSpace().all()].filter((e) => e.type === "spline")).toHaveLength(0);
    expect(refusals.length).toBeGreaterThan(0);
  });

  it("SURFTRIM trims a surface sheet on First or Second side and supports undo", async () => {
    const { base, cutter } = crossingPair();
    const styledBase: SurfaceEntity = { ...base, layerId: "L-SURF", material: "mat-1" };
    const { drawing, session } = harness();
    drawing.addLayer({
      id: "L-SURF",
      name: "Surfaces",
      color: "#00aaff",
      lineweight: 0.25,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    });
    drawing.add(styledBase);
    drawing.add(cutter);
    await selectAll(session);
    await drive(session, surfTrimCommand, ["Second"]);

    const surfs = [...drawing.modelSpace().all()].filter((e): e is SurfaceEntity => e.type === "surface");
    expect(surfs).toHaveLength(2);
    const trimmed = drawing.get(styledBase.id) as SurfaceEntity;
    expect(trimmed).toBeDefined();
    expect(trimmed.layerId).toBe("L-SURF");
    expect(trimmed.material).toBe("mat-1");
    const xs = trimmed.faces[0]!.rings.flat().map((p) => p.x);
    expect(Math.min(...xs)).toBeGreaterThan(3);

    historyFor(drawing).undo();
    const restoredSurfs = [...drawing.modelSpace().all()].filter((e) => e.type === "surface");
    expect(restoredSurfs).toHaveLength(2);
    const restored = drawing.get(styledBase.id) as SurfaceEntity;
    const restoredXs = restored.faces[0]!.rings.flat().map((p) => p.x);
    expect(Math.min(...restoredXs)).toBeCloseTo(0, 2);
    expect(Math.max(...restoredXs)).toBeCloseTo(10, 2);
  });

  it("SURFTRIM refuses disjoint surfaces", async () => {
    const tol = defaultNurbsTol();
    const { base } = crossingPair();
    const cFar = nurbsCurve({ degree: 1, controls: [v3(50, 0, 0), v3(50, 6, 0)], knots: [0, 0, 1, 1] }, tol);
    if (!cFar.ok) throw new Error(cFar.refusal.key);
    const sFar = surfExtrude(cFar.value, v3(0, 0, 4), tol);
    if (!sFar.ok) throw new Error(sFar.reason);
    const far = makeNurbsSurfaceEntity("far", [sFar.value], "Far", "0", tol);
    if (!far.ok) throw new Error(far.reason);

    const { drawing, session, refusals } = harness();
    drawing.add(base);
    drawing.add(far.value);
    await selectAll(session);
    await drive(session, surfTrimCommand, ["First"]);

    expect([...drawing.modelSpace().all()].filter((e) => e.type === "surface")).toHaveLength(2);
    expect(refusals.length).toBeGreaterThan(0);
  });

  it("SURFSPLIT splits a surface sheet into two halves and supports undo", async () => {
    const { base, cutter } = crossingPair();
    const styledBase: SurfaceEntity = { ...base, layerId: "L-SURF", material: "mat-2" };
    const { drawing, session } = harness();
    drawing.addLayer({
      id: "L-SURF",
      name: "Surfaces",
      color: "#00aaff",
      lineweight: 0.25,
      linetype: "Continuous",
      on: true,
      frozen: false,
      locked: false,
      plot: true,
    });
    drawing.add(styledBase);
    drawing.add(cutter);
    await selectAll(session);
    await drive(session, surfSplitCommand, []);

    const surfs = [...drawing.modelSpace().all()].filter((e): e is SurfaceEntity => e.type === "surface");
    expect(surfs).toHaveLength(3);
    expect(drawing.get(styledBase.id)).toBeUndefined();
    const halves = surfs.filter((s) => s.id !== cutter.id);
    expect(halves).toHaveLength(2);
    for (const half of halves) {
      expect(half.layerId).toBe("L-SURF");
      expect(half.material).toBe("mat-2");
    }

    historyFor(drawing).undo();
    expect([...drawing.modelSpace().all()].filter((e) => e.type === "surface")).toHaveLength(2);
    expect(drawing.get(styledBase.id)).toBeDefined();
  });

  it("SURFNETWORK builds a Gordon surface from U and V curve families", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("u0", { x: 0, y: 0 }, { x: 6, y: 0 }, "0"));
    drawing.add(makeLine("u1", { x: 0, y: 4 }, { x: 6, y: 4 }, "0"));
    drawing.add(makeLine("v0", { x: 0, y: 0 }, { x: 0, y: 4 }, "0"));
    drawing.add(makeLine("v1", { x: 6, y: 0 }, { x: 6, y: 4 }, "0"));

    // Pick U curves first, then pick V curves at the second prompt.
    const running = session.run(surfNetworkCommand);
    await settle();
    session.pointerPickMany(["u0", "u1"]);
    session.submitText("");
    await settle();
    session.pointerPickMany(["v0", "v1"]);
    session.submitText("");
    await settle();
    await running;

    const surfs = [...drawing.modelSpace().all()].filter((e): e is SurfaceEntity => e.type === "surface");
    expect(surfs).toHaveLength(1);
    expect((surfs[0]!.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");

    historyFor(drawing).undo();
    expect([...drawing.modelSpace().all()].filter((e) => e.type === "surface")).toHaveLength(0);
  });

  it("SURFCVEDIT moves a NURBS surface control vertex with undo and refuses out-of-range index", async () => {
    const { base } = crossingPair();
    const { drawing, session, refusals } = harness();
    drawing.add(base);
    await selectAll(session);
    await drive(session, surfCvEditCommand, ["1,1", "0,0,4"]);

    const updated = drawing.get(base.id) as SurfaceEntity;
    const controls = (updated.faces[0]!.surface as { controls: { x: number; y: number; z: number }[][] }).controls;
    expect(controls[1]![1]!.z).toBeCloseTo(4, 6);

    historyFor(drawing).undo();
    const restored = drawing.get(base.id) as SurfaceEntity;
    const restoredControls = (restored.faces[0]!.surface as { controls: { x: number; y: number; z: number }[][] }).controls;
    expect(restoredControls[1]![1]!.z).toBeCloseTo(0, 6);

    await selectAll(session);
    await drive(session, surfCvEditCommand, ["9,9"]);
    expect(refusals.length).toBeGreaterThan(0);
  });

  it("SURFREBUILD rebuilds a surface degree and CV grid and supports undo", async () => {
    const { base } = crossingPair();
    const { drawing, session } = harness();
    drawing.add(base);
    await selectAll(session);
    await drive(session, surfRebuildCommand, ["3,2", "5,4"]);

    const updated = drawing.get(base.id) as SurfaceEntity;
    const surf = updated.faces[0]!.surface as { degreeU: number; degreeV: number; controls: unknown[][] };
    expect(surf.degreeU).toBe(3);
    expect(surf.degreeV).toBe(2);
    expect(surf.controls).toHaveLength(5);
    expect(surf.controls[0]).toHaveLength(4);

    historyFor(drawing).undo();
    const restored = drawing.get(base.id) as SurfaceEntity;
    const oldSurf = restored.faces[0]!.surface as { degreeU: number; degreeV: number };
    expect(oldSurf.degreeU).toBe(1);
    expect(oldSurf.degreeV).toBe(1);
  });

  it("SURFEXTRACTISO extracts a NURBS spline isocurve and supports undo", async () => {
    const { base } = crossingPair();
    const { drawing, session, refusals } = harness();
    drawing.add(base);
    await selectAll(session);
    await drive(session, surfExtractIsoCommand, ["V", "0.5"]);

    const splines = [...drawing.modelSpace().all()].filter((e) => e.type === "spline");
    expect(splines).toHaveLength(1);
    historyFor(drawing).undo();
    expect([...drawing.modelSpace().all()].filter((e) => e.type === "spline")).toHaveLength(0);

    await selectAll(session);
    await drive(session, surfExtractIsoCommand, ["U", "2"]);
    expect(refusals.length).toBeGreaterThan(0);
  });

  it("SURFUNTRIM restores full domain coverage on a trimmed surface", async () => {
    const { base, cutter } = crossingPair();
    const { drawing, session } = harness();
    drawing.add(base);
    drawing.add(cutter);
    await selectAll(session);
    await drive(session, surfTrimCommand, ["First"]);

    const trimmed = drawing.get(base.id) as SurfaceEntity;
    const ringPtsBefore = trimmed.faces[0]!.rings.flat();
    const maxXBefore = Math.max(...ringPtsBefore.map((p) => p.x));
    expect(maxXBefore).toBeLessThan(8);

    const running = session.run(surfUntrimCommand);
    await settle();
    session.pointerPickMany([trimmed.id]);
    session.submitText("");
    await settle();
    await running;

    const untrimmed = drawing.get(trimmed.id) as SurfaceEntity;
    const maxXAfter = Math.max(...untrimmed.faces[0]!.rings.flat().map((p) => p.x));
    expect(maxXAfter).toBeCloseTo(10, 2);

    historyFor(drawing).undo();
    const reverted = drawing.get(trimmed.id) as SurfaceEntity;
    const maxXReverted = Math.max(...reverted.faces[0]!.rings.flat().map((p) => p.x));
    expect(maxXReverted).toBeCloseTo(maxXBefore, 3);
  });

  it("SURFBLEND bridges two separated surfaces with G1 or G2 continuity", async () => {
    const tol = defaultNurbsTol();
    const sA = unwrap(
      makeNurbsSurfaceEntity(
        "sA",
        [unwrap(surfExtrude(unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(4, 0, 0)], knots: [0, 0, 1, 1] }, tol)), v3(0, 6, 0), tol))],
        "A",
        "0",
        tol,
      ),
    );
    const sB = unwrap(
      makeNurbsSurfaceEntity(
        "sB",
        [unwrap(surfExtrude(unwrap(nurbsCurve({ degree: 1, controls: [v3(9, 0, 2), v3(13, 0, 2)], knots: [0, 0, 1, 1] }, tol)), v3(0, 6, 0), tol))],
        "B",
        "0",
        tol,
      ),
    );
    const { drawing, session } = harness();
    drawing.add(sA);
    drawing.add(sB);
    await selectAll(session);
    await drive(session, surfBlendCommand, ["G2"]);

    const surfs = [...drawing.modelSpace().all()].filter((e): e is SurfaceEntity => e.type === "surface");
    expect(surfs).toHaveLength(3);
    const blendSurf = surfs[2]!.faces[0]!.surface as { degreeV: number };
    expect(blendSurf.degreeV).toBe(5);
  });
});
