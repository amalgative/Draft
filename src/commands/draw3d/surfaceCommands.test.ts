import { describe, expect, it } from "vitest";
import { nurbsCurve, surfacePointAt, v3, type Result, type Vec3 } from "@amalgative/geometry-kernel";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type SolidEntity, type SurfaceEntity } from "../../engine/scene/entity";
import { massPropertiesOf } from "../../engine/scene/massProperties";
import {
  defaultNurbsTol,
  deserializeNurbsSurface,
  makeNurbsSurfaceEntity,
  surfExtrude,
  surfRuled,
} from "../../engine/nurbs/surfaceOps";
import { selectCommand } from "../modify/selectCommand";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandDef } from "../types";
import {
  surfExtrudeCommand,
  surfLoftCommand,
  surfLoftGuidedCommand,
  surfOffsetCommand,
  surfPatchCommand,
  surfRevolveCommand,
  surfSculptCommand,
  surfSweepCommand,
  thickenCommand,
} from "./surfaceCommands";

const settle = () => new Promise((r) => setTimeout(r, 0));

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

const surfacesOf = (d: Drawing): SurfaceEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SurfaceEntity => e.type === "surface");

const solidsOf = (d: Drawing): SolidEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.refusal.key);
  return r.value;
}

describe("Freeform NURBS surface commands", () => {
  it("SURFEXTRUDE creates an exact NURBS SurfaceEntity and supports undo", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("l1", { x: 0, y: 0 }, { x: 10, y: 0 }, "0"));
    await selectAll(session);
    await drive(session, surfExtrudeCommand, ["5"]);

    const surfs = surfacesOf(drawing);
    expect(surfs).toHaveLength(1);
    expect(surfs[0]!.faces).toHaveLength(1);
    expect((surfs[0]!.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");

    historyFor(drawing).undo();
    expect(surfacesOf(drawing)).toHaveLength(0);
  });

  it("SURFREVOLVE revolves a curve around a two-point axis", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("l1", { x: 5, y: 0 }, { x: 5, y: 4 }, "0"));
    await selectAll(session);
    await drive(session, surfRevolveCommand, ["0,0", "0,4", "180"]);

    const surfs = surfacesOf(drawing);
    expect(surfs).toHaveLength(1);
    expect((surfs[0]!.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");
  });

  it("SURFLOFT lofts across selected section curves", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("l1", { x: 0, y: 0 }, { x: 6, y: 0 }, "0"));
    drawing.add(makeLine("l2", { x: 0, y: 4 }, { x: 6, y: 4 }, "0"));
    await selectAll(session);
    await drive(session, surfLoftCommand, []);

    const surfs = surfacesOf(drawing);
    expect(surfs).toHaveLength(1);
    expect((surfs[0]!.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");
  });

  it("SURFSWEEP sweeps a profile curve along a rail curve", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("prof", { x: 0, y: 0 }, { x: 2, y: 0 }, "0"));
    drawing.add(makeLine("rail", { x: 0, y: 0 }, { x: 0, y: 6 }, "0"));
    await selectAll(session);
    await drive(session, surfSweepCommand, []);

    const surfs = surfacesOf(drawing);
    expect(surfs).toHaveLength(1);
    expect((surfs[0]!.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");
  });

  it("SURFPATCH creates ruled (2 curves) and Coons (4 curves) patches and refuses 3 curves", async () => {
    // 2 curves -> ruled surface
    {
      const { drawing, session } = harness();
      drawing.add(makeLine("u0", { x: 0, y: 0 }, { x: 4, y: 0 }, "0"));
      drawing.add(makeLine("u1", { x: 0, y: 3 }, { x: 4, y: 3 }, "0"));
      await selectAll(session);
      await drive(session, surfPatchCommand, []);
      expect(surfacesOf(drawing)).toHaveLength(1);
      expect((surfacesOf(drawing)[0]!.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");
    }

    // 4 curves -> Coons patch
    {
      const { drawing, session } = harness();
      drawing.add(makeLine("u0", { x: 0, y: 0 }, { x: 4, y: 0 }, "0"));
      drawing.add(makeLine("u1", { x: 0, y: 3 }, { x: 4, y: 3 }, "0"));
      drawing.add(makeLine("v0", { x: 0, y: 0 }, { x: 0, y: 3 }, "0"));
      drawing.add(makeLine("v1", { x: 4, y: 0 }, { x: 4, y: 3 }, "0"));
      await selectAll(session);
      await drive(session, surfPatchCommand, []);
      expect(surfacesOf(drawing)).toHaveLength(1);
    }

    // 3 curves -> refused
    {
      const { drawing, session, refusals } = harness();
      drawing.add(makeLine("u0", { x: 0, y: 0 }, { x: 4, y: 0 }, "0"));
      drawing.add(makeLine("u1", { x: 0, y: 3 }, { x: 4, y: 3 }, "0"));
      drawing.add(makeLine("v0", { x: 0, y: 0 }, { x: 0, y: 3 }, "0"));
      await selectAll(session);
      await drive(session, surfPatchCommand, []);
      expect(surfacesOf(drawing)).toHaveLength(0);
      expect(refusals.length).toBeGreaterThan(0);
    }
  });

  it("SURFOFFSET creates an offset NURBS surface at the specified distance", async () => {
    const tol = defaultNurbsTol();
    const sRes = surfExtrude(
      unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(4, 0, 0)], knots: [0, 0, 1, 1] }, tol)),
      v3(0, 3, 0),
      tol,
    );
    if (!sRes.ok) throw new Error(sRes.reason);
    const entRes = makeNurbsSurfaceEntity("s0", [sRes.value], "Sheet", "0", tol);
    if (!entRes.ok) throw new Error(entRes.reason);

    const { drawing, session } = harness();
    drawing.add(entRes.value);
    await selectAll(session);
    await drive(session, surfOffsetCommand, ["2"]);

    const surfs = surfacesOf(drawing);
    expect(surfs).toHaveLength(2);
    const offsetNs = deserializeNurbsSurface(surfs[1]!.faces[0]!.surface, tol)!;
    expect(Math.abs(surfacePointAt(offsetNs, 0.5, 0.5).z)).toBeCloseTo(2, 4);
  });

  it("THICKEN turns a 4x3 NURBS surface into a watertight solid with volume 60", async () => {
    const tol = defaultNurbsTol();
    const sRes = surfExtrude(
      unwrap(nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(4, 0, 0)], knots: [0, 0, 1, 1] }, tol)),
      v3(0, 3, 0),
      tol,
    );
    if (!sRes.ok) throw new Error(sRes.reason);
    const entRes = makeNurbsSurfaceEntity("s0", [sRes.value], "Sheet", "0", tol);
    if (!entRes.ok) throw new Error(entRes.reason);

    const { drawing, session } = harness();
    drawing.add(entRes.value);
    await selectAll(session);
    await drive(session, thickenCommand, ["5"]);

    const solids = solidsOf(drawing);
    expect(solids).toHaveLength(1);
    expect(massPropertiesOf([solids[0]!])?.volume).toBeCloseTo(60, 2);
  });

  it("SURFSCULPT refuses open shells and stitches 6 cube faces into volume 8 with undo", async () => {
    const tol = defaultNurbsTol();
    const lineC = (a: Vec3, b: Vec3) =>
      unwrap(nurbsCurve({ degree: 1, controls: [a, b], knots: [0, 0, 1, 1] }, tol));
    const makePlane = (id: string, p00: Vec3, p10: Vec3, p01: Vec3, p11: Vec3) => {
      const r = surfRuled(lineC(p00, p10), lineC(p01, p11), tol);
      if (!r.ok) throw new Error(r.reason);
      const ent = makeNurbsSurfaceEntity(id, [r.value], id, "0", tol);
      if (!ent.ok) throw new Error(ent.reason);
      return ent.value;
    };

    const faces = [
      makePlane("fb", v3(0, 0, 0), v3(2, 0, 0), v3(0, 2, 0), v3(2, 2, 0)),
      makePlane("ft", v3(0, 0, 2), v3(2, 0, 2), v3(0, 2, 2), v3(2, 2, 2)),
      makePlane("ff", v3(0, 0, 0), v3(2, 0, 0), v3(0, 0, 2), v3(2, 0, 2)),
      makePlane("fk", v3(0, 2, 0), v3(2, 2, 0), v3(0, 2, 2), v3(2, 2, 2)),
      makePlane("fl", v3(0, 0, 0), v3(0, 2, 0), v3(0, 0, 2), v3(0, 2, 2)),
      makePlane("fr", v3(2, 0, 0), v3(2, 2, 0), v3(2, 0, 2), v3(2, 2, 2)),
    ];

    // 5 faces (open shell) -> refused
    {
      const { drawing, session, refusals } = harness();
      for (const f of faces.slice(0, 5)) drawing.add(f);
      await selectAll(session);
      await drive(session, surfSculptCommand, []);
      expect(solidsOf(drawing)).toHaveLength(0);
      expect(refusals.length).toBeGreaterThan(0);
    }

    // 6 faces -> watertight solid with volume 8, undo removes it
    {
      const { drawing, session } = harness();
      for (const f of faces) drawing.add(f);
      await selectAll(session);
      await drive(session, surfSculptCommand, []);

      const solids = solidsOf(drawing);
      expect(solids).toHaveLength(1);
      expect(massPropertiesOf([solids[0]!])?.volume).toBeCloseTo(8, 3);

      historyFor(drawing).undo();
      expect(solidsOf(drawing)).toHaveLength(0);
    }
  });

  it("SURFLOFTGUIDE lofts sections with guide curve or centerline and supports undo", async () => {
    const { drawing, session } = harness();
    drawing.add(makeLine("s1", { x: 0, y: 0 }, { x: 6, y: 0 }, "0"));
    drawing.add(makeLine("s2", { x: 0, y: 8 }, { x: 6, y: 8 }, "0"));
    drawing.add(makeLine("g1", { x: 3, y: 0 }, { x: 3, y: 8 }, "0"));

    // Select section curves first
    drawing.setSelection(["s1", "s2"]);
    await drive(session, surfLoftGuidedCommand, ["Guides", "all", ""], true);

    expect(surfacesOf(drawing)).toHaveLength(1);
    historyFor(drawing).undo();
    expect(surfacesOf(drawing)).toHaveLength(0);
  });
});
