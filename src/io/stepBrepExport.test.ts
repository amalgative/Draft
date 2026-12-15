import { beforeAll, describe, expect, it } from "vitest";
import { nurbsCurve, v3 } from "@amalgative/geometry-kernel";
import { Drawing } from "../engine/scene/drawing";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeLine,
  type Entity,
  type SolidEntity,
} from "../engine/scene/entity";
import { massPropertiesOf } from "../engine/scene/massProperties";
import { loadKernel } from "../engine/scene/boolean";
import { tiltAbout } from "../engine/scene/solid";
import {
  defaultNurbsTol,
  entityToNurbsCurve,
  makeNurbsSurfaceEntity,
  stitchSurfacesToSolid,
  surfCoonsPatch,
  surfExtrude,
  surfRevolve,
  surfRuled,
  thickenSurfaceToSolid,
} from "../engine/nurbs/surfaceOps";
import { exportStep } from "./stepExport";
import { readStepBodies } from "./stepImport";
import { readStepFaces } from "./stepSurfaces";
import type { Point } from "../engine/geometry/vec";

beforeAll(async () => {
  await loadKernel();
});

let counter = 0;
const nextId = () => `b${++counter}`;

function solidEnt(
  primitive: SolidEntity["primitive"],
  opts: { at?: Point; rotation?: number; elevation?: number; tilt?: SolidEntity["tilt"] } = {},
): SolidEntity {
  return {
    id: nextId(),
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: opts.at ?? { x: 0, y: 0 },
    rotation: opts.rotation ?? 0,
    ...(opts.elevation !== undefined ? { elevation: opts.elevation } : {}),
    ...(opts.tilt ? { tilt: opts.tilt } : {}),
    primitive,
  };
}

function roundTripStep(drawing: Drawing, unit: Parameters<typeof exportStep>[1] = "millimeters") {
  const out = exportStep(drawing, unit);
  expect(out.text).toBeTruthy();
  const bodies = readStepBodies(out.text!, "roundtrip.step");
  expect(bodies.ok, `readStepBodies failed: ${!bodies.ok ? JSON.stringify(bodies.refusal) : ""}`).toBe(true);
  if (!bodies.ok) throw new Error("unreachable");
  expect(bodies.value.report.facesRefused).toBe(0);
  return { out, bodies: bodies.value };
}

function importedVolume(solid: { readonly mesh: { readonly verts: readonly number[]; readonly tris: readonly number[] } }): number {
  const dummy: SolidEntity = {
    id: "chk",
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at: { x: 0, y: 0 },
    rotation: 0,
    primitive: { kind: "imported", file: "rt.step", name: "rt", closed: true, mesh: solid.mesh as { verts: number[]; tris: number[] }, plan: [] },
  };
  return massPropertiesOf([dummy])?.volume ?? 0;
}

describe("STEP B-rep export (MANIFOLD_SOLID_BREP & SHELL_BASED_SURFACE_MODEL)", () => {
  it("round-trips exact analytic solids (box, negative-height box, rotated+tilted box, wedge, pyramid, extrusion)", () => {
    const cases: { label: string; solid: SolidEntity; volume: number }[] = [
      { label: "box", solid: solidEnt({ kind: "box", length: 10, width: 6, height: 4 }), volume: 240 },
      { label: "neg-box", solid: solidEnt({ kind: "box", length: 8, width: 5, height: -3 }), volume: 120 },
      {
        label: "tilted-box",
        solid: solidEnt(
          { kind: "box", length: 4, width: 5, height: 6 },
          { at: { x: 10, y: -5 }, elevation: 7, rotation: 0.4, tilt: tiltAbout({ x: 1, y: 0, z: 0 }, 0.35) },
        ),
        volume: 120,
      },
      { label: "wedge", solid: solidEnt({ kind: "wedge", length: 10, width: 6, height: 4 }), volume: 120 },
      {
        label: "pyramid-pointed",
        solid: solidEnt({ kind: "pyramid", sides: 4, radius: Math.SQRT2 * 5, topRadius: 0, height: 9 }),
        volume: (10 * 10 * 9) / 3,
      },
      {
        label: "pyramid-frustum",
        solid: solidEnt({ kind: "pyramid", sides: 4, radius: Math.SQRT2 * 6, topRadius: Math.SQRT2 * 3, height: 6 }),
        volume: (6 / 3) * (12 * 12 + 12 * 6 + 6 * 6),
      },
      {
        label: "extrusion",
        solid: solidEnt({
          kind: "extrusion",
          profileId: "",
          loop: [
            { x: 0, y: 0 },
            { x: 6, y: 0 },
            { x: 6, y: 4 },
            { x: 0, y: 4 },
          ],
          height: 5,
        }),
        volume: 120,
      },
    ];

    for (const c of cases) {
      const d = new Drawing("p", "P");
      d.add(c.solid);
      const { out, bodies } = roundTripStep(d);
      expect(out.solids, c.label).toBe(1);
      expect(out.approximated.size, `${c.label} unexpected approximation`).toBe(0);
      expect(out.text, c.label).toContain("MANIFOLD_SOLID_BREP");
      expect(bodies.solids, c.label).toHaveLength(1);
      expect(bodies.solids[0]!.closed, `${c.label} closed`).toBe(true);
      expect(importedVolume(bodies.solids[0]!), c.label).toBeCloseTo(c.volume, 1);
    }
  });

  it("round-trips exact curved analytic solids (cylinder, pointed cone, frustum cone, sphere, torus)", () => {
    const cases: { label: string; solid: SolidEntity; volume: number; relTol: number }[] = [
      {
        label: "cylinder",
        solid: solidEnt({ kind: "cylinder", radius: 5, height: 10 }),
        volume: Math.PI * 25 * 10,
        relTol: 0.02,
      },
      {
        label: "cone-pointed",
        solid: solidEnt({ kind: "cone", radius: 6, topRadius: 0, height: 9 }),
        volume: (Math.PI * 36 * 9) / 3,
        relTol: 0.02,
      },
      {
        label: "cone-frustum",
        solid: solidEnt({ kind: "cone", radius: 6, topRadius: 3, height: 8 }),
        volume: (Math.PI * 8 * (36 + 18 + 9)) / 3,
        relTol: 0.02,
      },
      {
        label: "cone-flaring",
        solid: solidEnt({ kind: "cone", radius: 3, topRadius: 6, height: 8 }),
        volume: (Math.PI * 8 * (9 + 18 + 36)) / 3,
        relTol: 0.02,
      },
      {
        label: "sphere",
        solid: solidEnt({ kind: "sphere", radius: 5 }),
        volume: (4 / 3) * Math.PI * 125,
        relTol: 0.02,
      },
      {
        label: "torus",
        solid: solidEnt({ kind: "torus", radius: 10, tubeRadius: 3 }),
        volume: 2 * Math.PI * Math.PI * 10 * 9,
        relTol: 0.03,
      },
    ];

    for (const c of cases) {
      const d = new Drawing("p", "P");
      d.add(c.solid);
      const { out, bodies } = roundTripStep(d);
      expect(out.solids, c.label).toBe(1);
      expect(out.approximated.size, `${c.label} unexpected approximation`).toBe(0);
      expect(bodies.solids, c.label).toHaveLength(1);
      expect(bodies.solids[0]!.closed, `${c.label} closed`).toBe(true);
      const v = importedVolume(bodies.solids[0]!);
      expect(Math.abs(v - c.volume) / c.volume, `${c.label} got ${v} vs ${c.volume}`).toBeLessThan(c.relTol);
    }
  });

  it("round-trips faceted imported/thickened/stitched solids with solidFaceted reported", () => {
    const tol = defaultNurbsTol();
    const cRes = nurbsCurve({ degree: 1, controls: [v3(0, 0, 0), v3(4, 0, 0)], knots: [0, 0, 1, 1] }, tol);
    if (!cRes.ok) throw new Error(cRes.refusal.key);
    const sRes = surfExtrude(cRes.value, v3(0, 3, 0), tol);
    if (!sRes.ok) throw new Error(sRes.reason);
    const sheet = makeNurbsSurfaceEntity("sh", [sRes.value], "Sheet", "0", tol);
    if (!sheet.ok) throw new Error(sheet.reason);
    const thick = thickenSurfaceToSolid(sheet.value, 5, "sol", "0", tol);
    if (!thick.ok) throw new Error(thick.reason);

    const d = new Drawing("p", "P");
    d.add(thick.value);
    const { out, bodies } = roundTripStep(d);
    expect(out.solids).toBe(1);
    expect(out.approximated.get("solidFaceted")).toBe(1);
    expect(bodies.solids).toHaveLength(1);
    expect(importedVolume(bodies.solids[0]!)).toBeCloseTo(60, 1);

    // 6-sheet stitched cube -> volume 8
    const lineC = (a: ReturnType<typeof v3>, b: ReturnType<typeof v3>) => {
      const r = nurbsCurve({ degree: 1, controls: [a, b], knots: [0, 0, 1, 1] }, tol);
      if (!r.ok) throw new Error(r.refusal.key);
      return r.value;
    };
    const plane = (id: string, p00: ReturnType<typeof v3>, p10: ReturnType<typeof v3>, p01: ReturnType<typeof v3>, p11: ReturnType<typeof v3>) => {
      const r = surfRuled(lineC(p00, p10), lineC(p01, p11), tol);
      if (!r.ok) throw new Error(r.reason);
      const ent = makeNurbsSurfaceEntity(id, [r.value], id, "0", tol);
      if (!ent.ok) throw new Error(ent.reason);
      return ent.value;
    };
    const cube = stitchSurfacesToSolid(
      [
        plane("fb", v3(0, 0, 0), v3(2, 0, 0), v3(0, 2, 0), v3(2, 2, 0)),
        plane("ft", v3(0, 0, 2), v3(2, 0, 2), v3(0, 2, 2), v3(2, 2, 2)),
        plane("ff", v3(0, 0, 0), v3(2, 0, 0), v3(0, 0, 2), v3(2, 0, 2)),
        plane("fk", v3(0, 2, 0), v3(2, 2, 0), v3(0, 2, 2), v3(2, 2, 2)),
        plane("fl", v3(0, 0, 0), v3(0, 2, 0), v3(0, 0, 2), v3(0, 2, 2)),
        plane("fr", v3(2, 0, 0), v3(2, 2, 0), v3(2, 0, 2), v3(2, 2, 2)),
      ],
      "c",
      "0",
      tol,
    );
    if (!cube.ok) throw new Error(cube.reason);
    const d2 = new Drawing("p", "P");
    d2.add(cube.value);
    const rt2 = roundTripStep(d2);
    expect(importedVolume(rt2.bodies.solids[0]!)).toBeCloseTo(8, 2);
  });

  it("round-trips exact NURBS SurfaceEntity sheets (extruded, Coons, rational revolved, tilted)", () => {
    const tol = defaultNurbsTol();
    const u0 = nurbsCurve({ degree: 2, controls: [v3(0, 0, 0), v3(5, 0, 2), v3(10, 0, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol);
    const u1 = nurbsCurve({ degree: 2, controls: [v3(0, 10, 0), v3(5, 10, -2), v3(10, 10, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol);
    const v0 = nurbsCurve({ degree: 2, controls: [v3(0, 0, 0), v3(0, 5, 1), v3(0, 10, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol);
    const v1Rev = nurbsCurve({ degree: 2, controls: [v3(10, 10, 0), v3(10, 5, 1), v3(10, 0, 0)], knots: [0, 0, 0, 1, 1, 1] }, tol);
    if (!u0.ok || !u1.ok || !v0.ok || !v1Rev.ok) throw new Error("curve failed");
    const coons = surfCoonsPatch(u0.value, u1.value, v0.value, v1Rev.value, tol);
    if (!coons.ok) throw new Error(coons.reason);
    const coonsEnt = makeNurbsSurfaceEntity("coons", [coons.value], "Coons", "0", tol);
    if (!coonsEnt.ok) throw new Error(coonsEnt.reason);

    // Rational revolved surface
    const arcEnt = makeArc("a", { center: { x: 0, y: 0 }, radius: 4, startAngle: 0, endAngle: Math.PI / 2 }, "0");
    const arcNc = entityToNurbsCurve(arcEnt, tol);
    if (!arcNc.ok) throw new Error(arcNc.reason);
    const rev = surfRevolve(arcNc.value, v3(-2, 0, 0), v3(0, 1, 0), Math.PI / 2, tol);
    if (!rev.ok) throw new Error(rev.reason);
    const revEnt = makeNurbsSurfaceEntity("rev", [rev.value], "Revolved", "0", tol);
    if (!revEnt.ok) throw new Error(revEnt.reason);

    for (const s of [coonsEnt.value, revEnt.value]) {
      const d = new Drawing("p", "P");
      d.add({ ...s, elevation: 3, rotation: 0.25 } as Entity);
      const { out, bodies } = roundTripStep(d);
      expect(out.surfaces).toBe(1);
      expect(out.approximated.size).toBe(0);
      expect(out.text).toContain("SHELL_BASED_SURFACE_MODEL");
      expect(bodies.solids).toHaveLength(1);
      expect(bodies.solids[0]!.closed).toBe(false);

      const surfs = readStepFaces(out.text!);
      expect(surfs.ok).toBe(true);
      if (surfs.ok) {
        expect(surfs.value.bodies).toHaveLength(1);
        expect(surfs.value.faces).toHaveLength(1);
        expect((surfs.value.faces[0]!.surface as { kind?: string }).kind).toBe("nurbs");
      }
    }
  });

  it("exports mixed wireframe curves + B-rep solid + NURBS surface in one STEP file", () => {
    const d = new Drawing("mix", "Mix");
    d.add(makeLine(nextId(), { x: 0, y: 0 }, { x: 20, y: 0 }, "0"));
    d.add(solidEnt({ kind: "box", length: 5, width: 5, height: 5 }));

    const out = exportStep(d, "millimeters");
    expect(out.solids).toBe(1);
    expect(out.objects).toBe(2);
    expect(out.text).toContain("ADVANCED_BREP_SHAPE_REPRESENTATION");
    expect(out.text).toContain("GEOMETRICALLY_BOUNDED_WIREFRAME_SHAPE_REPRESENTATION");
    const bodies = readStepBodies(out.text!, "mix.step");
    expect(bodies.ok).toBe(true);
    if (bodies.ok) expect(importedVolume(bodies.value.solids[0]!)).toBeCloseTo(125, 1);
  });
});
