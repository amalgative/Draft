import { describe, expect, it } from "vitest";
import { readIfcBodies } from "./ifcImport";
import { IFC_MESHONLY, IFC_WALLS } from "./__fixtures__/ifc";
import type { PolylineEntity, SolidEntity } from "../engine/scene/entity";
import { checkMeshWatertight } from "../engine/scene/meshBevel";

let n = 0;
const nextId = () => `s${++n}`;

const wrapIfc = (body: string) => `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');
FILE_NAME('','2026-10-15T12:00:00',(''),(''),'DraftTest','DraftTest','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#2=IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.);
#3=IFCUNITASSIGNMENT((#1,#2));
#4=IFCCARTESIANPOINT((0.,0.,0.));
#5=IFCDIRECTION((0.,0.,1.));
#6=IFCDIRECTION((1.,0.,0.));
#7=IFCAXIS2PLACEMENT3D(#4,#5,#6);
#8=IFCDIRECTION((0.,1.));
#9=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#7,#8);
#10=IFCPROJECT('0001',$,'Test',$,$,$,$,(#9),#3);
#11=IFCLOCALPLACEMENT($,#7);
${body}
ENDSEC;
END-ISO-10303-21;`;

describe("IFC 3D solid import and expanded profiles/curves", () => {
  it("imports IFC_WALLS as 5 true 3D solids with exact world extents and heights", () => {
    n = 0;
    const res = readIfcBodies(IFC_WALLS, nextId, "0", 1, { include3D: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const { entities, report } = res.value;
    expect(report.solidsPlaced).toBe(5);
    expect(report.extrusionsFlattened).toBe(0);
    expect(report.productsPlaced).toBe(5);

    const solids = entities.filter((e): e is SolidEntity => e.type === "solid");
    expect(solids).toHaveLength(5);

    const col = solids.find((s) => s.primitive.kind === "cylinder")!;
    expect(col).toBeDefined();
    expect(col.at).toEqual({ x: 3000, y: 2000 });
    expect(col.elevation ?? 0).toBe(0);
    if (col.primitive.kind === "cylinder") {
      expect(col.primitive.radius).toBe(150);
      expect(col.primitive.height).toBe(2400);
    }

    const extrusions = solids.filter((s) => s.primitive.kind === "extrusion");
    expect(extrusions).toHaveLength(4);
    const heights = extrusions.map((e) => (e.primitive.kind === "extrusion" ? e.primitive.height : 0)).sort((a, b) => a - b);
    expect(heights).toEqual([200, 2400, 2400, 2400]);

    const wall0 = extrusions.find((e) => {
      if (e.primitive.kind !== "extrusion") return false;
      const xs = e.primitive.loop.map((p) => p.x);
      const ys = e.primitive.loop.map((p) => p.y);
      return Math.min(...xs) === 1000 && Math.max(...xs) === 5000 && Math.max(...ys) === 600;
    });
    expect(wall0).toBeDefined();
  });

  it("imports IFC_MESHONLY IfcTriangulatedFaceSet as a 3D imported solid when include3D is true", () => {
    n = 0;
    const res = readIfcBodies(IFC_MESHONLY, nextId, "0", 1, { include3D: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const { entities, report } = res.value;
    expect(report.solidsPlaced).toBe(1);
    expect(report.productsPlaced).toBe(1);
    expect(report.itemsNotRead).toEqual([]);
    const solids = entities.filter((e): e is SolidEntity => e.type === "solid");
    expect(solids).toHaveLength(1);
    expect(solids[0]!.primitive.kind).toBe("imported");
  });

  it("imports a closed IfcFacetedBrep box shell as a watertight 3D imported solid", () => {
    const body = `
#20=IFCCARTESIANPOINT((0.,0.,0.));
#21=IFCCARTESIANPOINT((100.,0.,0.));
#22=IFCCARTESIANPOINT((100.,50.,0.));
#23=IFCCARTESIANPOINT((0.,50.,0.));
#24=IFCCARTESIANPOINT((0.,0.,30.));
#25=IFCCARTESIANPOINT((100.,0.,30.));
#26=IFCCARTESIANPOINT((100.,50.,30.));
#27=IFCCARTESIANPOINT((0.,50.,30.));
#30=IFCPOLYLOOP((#23,#22,#21,#20));
#31=IFCPOLYLOOP((#24,#25,#26,#27));
#32=IFCPOLYLOOP((#20,#21,#25,#24));
#33=IFCPOLYLOOP((#21,#22,#26,#25));
#34=IFCPOLYLOOP((#22,#23,#27,#26));
#35=IFCPOLYLOOP((#23,#20,#24,#27));
#40=IFCFACEOUTERBOUND(#30,.T.);
#41=IFCFACEOUTERBOUND(#31,.T.);
#42=IFCFACEOUTERBOUND(#32,.T.);
#43=IFCFACEOUTERBOUND(#33,.T.);
#44=IFCFACEOUTERBOUND(#34,.T.);
#45=IFCFACEOUTERBOUND(#35,.T.);
#50=IFCFACE((#40));
#51=IFCFACE((#41));
#52=IFCFACE((#42));
#53=IFCFACE((#43));
#54=IFCFACE((#44));
#55=IFCFACE((#45));
#60=IFCCLOSEDSHELL((#50,#51,#52,#53,#54,#55));
#61=IFCFACETEDBREP(#60);
#70=IFCSHAPEREPRESENTATION(#9,'Body','Brep',(#61));
#71=IFCPRODUCTDEFINITIONSHAPE($,$,(#70));
#72=IFCBUILDINGELEMENTPROXY('g1',$,'BoxBrep',$,$,#11,#71,$,$);`;
    const res = readIfcBodies(wrapIfc(body), nextId, "0", 1, { include3D: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.report.solidsPlaced).toBe(1);
    const solid = res.value.entities[0] as SolidEntity;
    expect(solid.type).toBe("solid");
    if (solid.primitive.kind === "imported") {
      expect(solid.primitive.closed).toBe(true);
      const check = checkMeshWatertight(solid.primitive.mesh);
      expect(check.watertight).toBe(true);
      expect(check.volume).toBeCloseTo(100 * 50 * 30, 3);
    }
  });

  it("decodes IfcIndexedPolyCurve with IfcLineIndex and IfcArcIndex into exact bulged polylines", () => {
    const body = `
#20=IFCCARTESIANPOINTLIST2D(((0.,0.),(10.,0.),(15.,5.),(10.,10.),(0.,10.)));
#21=IFCINDEXEDPOLYCURVE(#20,(IFCLINEINDEX((1,2)),IFCARCINDEX((2,3,4)),IFCLINEINDEX((4,5,1))),$);
#30=IFCSHAPEREPRESENTATION(#9,'Annotation','Curve2D',(#21));
#31=IFCPRODUCTDEFINITIONSHAPE($,$,(#30));
#32=IFCANNOTATION('a1',$,'Slot',$,$,#11,#31);`;
    const res = readIfcBodies(wrapIfc(body), nextId, "0", 1);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const poly = res.value.entities[0] as PolylineEntity;
    expect(poly.type).toBe("polyline");
    expect(poly.closed).toBe(true);
    expect(poly.vertices).toHaveLength(4);
    expect(poly.vertices[0]!.bulge).toBe(0);
    // Semicircle from (10,0) through (15,5) to (10,10) has bulge tan(pi/4) = 1.
    expect(poly.vertices[1]!.bulge).toBeCloseTo(1, 6);
  });

  it("decodes I-shape, L-shape, T-shape, U-shape, and hollow rectangle/circle profiles in plan and 3D", () => {
    const makeProd = (pid: number, profId: number, x: number, idPrefix: number) => `
#${idPrefix}=IFCCARTESIANPOINT((${x}.,0.,0.));
#${idPrefix + 1}=IFCAXIS2PLACEMENT3D(#${idPrefix},$,$);
#${idPrefix + 2}=IFCLOCALPLACEMENT(#11,#${idPrefix + 1});
#${idPrefix + 3}=IFCEXTRUDEDAREASOLID(#${profId},#7,#5,500.);
#${idPrefix + 4}=IFCSHAPEREPRESENTATION(#9,'Body','SweptSolid',(#${idPrefix + 3}));
#${idPrefix + 5}=IFCPRODUCTDEFINITIONSHAPE($,$,(#${idPrefix + 4}));
#90${pid}=IFCBEAM('b${pid}',$,'P${pid}',$,$,#${idPrefix + 2},#${idPrefix + 5},$,$);`;

    const body = `
#20=IFCAXIS2PLACEMENT2D(#4,$);
#21=IFCISHAPEPROFILEDEF(.AREA.,'W',#20,200.,300.,10.,15.);
#22=IFCLSHAPEPROFILEDEF(.AREA.,'L',#20,150.,100.,12.);
#23=IFCTSHAPEPROFILEDEF(.AREA.,'T',#20,200.,180.,10.,14.);
#24=IFCUSHAPEPROFILEDEF(.AREA.,'U',#20,200.,120.,10.,14.);
#25=IFCRECTANGLEHOLLOWPROFILEDEF(.AREA.,'RH',#20,200.,100.,10.);
#26=IFCCIRCLEHOLLOWPROFILEDEF(.AREA.,'CH',#20,100.,15.);
${makeProd(1, 21, 0, 100)}
${makeProd(2, 22, 500, 110)}
${makeProd(3, 23, 1000, 120)}
${makeProd(4, 24, 1500, 130)}
${makeProd(5, 25, 2000, 140)}
${makeProd(6, 26, 2500, 150)}`;

    const plan = readIfcBodies(wrapIfc(body), nextId, "0", 1);
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      const polys = plan.value.entities.filter((e): e is PolylineEntity => e.type === "polyline");
      // 12 (I) + 6 (L) + 8 (T) + 8 (U) + 4x2 (hollow rect = 2 rings)
      expect(polys.map((p) => p.vertices.length)).toEqual([12, 6, 8, 8, 4, 4]);
      const circs = plan.value.entities.filter((e) => e.type === "circle");
      expect(circs).toHaveLength(2);
    }

    const res3d = readIfcBodies(wrapIfc(body), nextId, "0", 1, { include3D: true });
    expect(res3d.ok).toBe(true);
    if (res3d.ok) {
      expect(res3d.value.report.solidsPlaced).toBe(6);
      const solids = res3d.value.entities.filter((e): e is SolidEntity => e.type === "solid");
      expect(solids).toHaveLength(6);
      for (const s of solids) {
        if (s.primitive.kind === "imported") {
          expect(checkMeshWatertight(s.primitive.mesh).watertight).toBe(true);
        }
      }
    }
  });

  it("resolves IfcMappedItem, IfcBooleanClippingResult, and IfcTrimmedCurve", () => {
    const body = `
#20=IFCCARTESIANPOINT((0.,0.));
#21=IFCAXIS2PLACEMENT2D(#20,$);
#22=IFCCIRCLE(#21,50.);
#23=IFCTRIMMEDCURVE(#22,(IFCPARAMETERVALUE(0.)),(IFCPARAMETERVALUE(1.5707963267948966)),.T.,.PARAMETER.);
#24=IFCSHAPEREPRESENTATION(#9,'Annotation','Curve2D',(#23));
#25=IFCREPRESENTATIONMAP(#7,#24);
#26=IFCCARTESIANPOINT((100.,200.,0.));
#27=IFCCARTESIANTRANSFORMATIONOPERATOR2D($,$,#26,1.);
#28=IFCMAPPEDITEM(#25,#27);
#29=IFCSHAPEREPRESENTATION(#9,'Annotation','MappedRepresentation',(#28));
#30=IFCPRODUCTDEFINITIONSHAPE($,$,(#29));
#31=IFCANNOTATION('m1',$,'MappedArc',$,$,#11,#30);

#40=IFCRECTANGLEPROFILEDEF(.AREA.,'W',#21,200.,100.);
#41=IFCEXTRUDEDAREASOLID(#40,#7,#5,300.);
#42=IFCHALFSPACESOLID(#7,.F.);
#43=IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#41,#42);
#44=IFCSHAPEREPRESENTATION(#9,'Body','Clipping',(#43));
#45=IFCPRODUCTDEFINITIONSHAPE($,$,(#44));
#46=IFCWALL('w1',$,'ClippedWall',$,$,#11,#45,$,$);`;
    const res = readIfcBodies(wrapIfc(body), nextId, "0", 1, { include3D: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.report.solidsPlaced).toBe(1);
    const arcPoly = res.value.entities.find((e): e is PolylineEntity => e.type === "polyline")!;
    expect(arcPoly).toBeDefined();
    expect(arcPoly.vertices[0]!.x).toBeCloseTo(150, 4);
    expect(arcPoly.vertices[0]!.y).toBeCloseTo(200, 4);
    expect(arcPoly.vertices[0]!.bulge).toBeCloseTo(Math.tan(Math.PI / 8), 5);
    expect(arcPoly.vertices[1]!.x).toBeCloseTo(100, 4);
    expect(arcPoly.vertices[1]!.y).toBeCloseTo(250, 4);
  });
});
