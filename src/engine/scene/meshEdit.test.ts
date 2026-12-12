import { describe, expect, it } from "vitest";
import { hasHistory, meshEdit } from "./meshEdit";
import { solidTopology } from "../render3d/subobject";
import { DEFAULT_APPEARANCE, entityBounds, solidFacesOf, type SolidEntity } from "./entity";
import {
  solidFootprint,
  tiltAbout,
  type BooleanParams,
  type BoxParams,
  type ExtrusionParams,
  type Point3,
} from "./solid";
import { pt } from "../geometry/vec";

/**
 * Severing a solid's history (spec.md §16.9, §16.13).
 *
 * The box is 10 × 6 × 4 with its base on z = 0 and its base point at the origin,
 * so its top face sits at z = 4 and every assertion about "the top" is a
 * statement about a number that is in the fixture.
 */

const box: BoxParams = { kind: "box", length: 10, width: 6, height: 4 };

const solid = (over: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "s1",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: pt(0, 0),
  rotation: 0,
  primitive: box,
  ...over,
});

const topFace = (e: SolidEntity) => {
  const t = solidTopology(e, 0.1);
  const i = t.faces.findIndex((f) => f.normal.z > 0.99);
  return { topo: t, index: i, face: t.faces[i] };
};

const up = (d: number) => (p: Point3) => ({ ...p, z: p.z + d });

const meshOf = (e: SolidEntity): BooleanParams => {
  if (e.primitive.kind !== "boolean") throw new Error("not severed");
  return e.primitive;
};

describe("hasHistory", () => {
  it("is true of a primitive, because its PARAMETERS are its definition", () => {
    // §16.9: "a primitive kind with parameters, OR an operation with inputs".
    // A box has as much to lose as an extrusion does.
    expect(hasHistory(solid())).toBe(true);
  });

  it("is true of an operation with operands", () => {
    const b: BooleanParams = {
      kind: "boolean",
      op: "union",
      operandIds: ["a", "b"],
      targets: 1,
      mesh: { verts: [], tris: [] },
      plan: [],
    };
    expect(hasHistory(solid({ primitive: b }))).toBe(true);
  });

  it("is FALSE once severed, so a second edit asks nothing", () => {
    const t = topFace(solid());
    expect(hasHistory(meshEdit(solid(), t.topo, new Set(), (p) => p))).toBe(false);
  });
});

describe("meshEdit", () => {
  it("turns a body into an operand-less mesh, which nothing can dirty", () => {
    const t = topFace(solid());
    const severed = meshEdit(solid(), t.topo, new Set(), (p) => p);
    const m = meshOf(severed);
    expect(m.operandIds).toEqual([]);
    expect(m.mesh.verts).toHaveLength(8 * 3);
    // Twelve triangles: two per face of a box.
    expect(m.mesh.tris).toHaveLength(12 * 3);
  });

  it("changes NOTHING about the shape when it moves no points", () => {
    // Severing is not an edit. A body that has only lost its history stands
    // exactly where it stood, which is what makes "sever, then move" one path.
    const before = solidFacesOf(solid(), 0.1);
    const severed = meshEdit(solid(), topFace(solid()).topo, new Set(), (p) => p);
    const after = solidFacesOf(severed, 0.1);
    expect(cloud(after)).toEqual(cloud(before));
    expect(entityBounds(severed)).toEqual(entityBounds(solid()));
  });

  it("BAKES the frame, so a turned body keeps its shape with no rotation left", () => {
    const turned = solid({ rotation: Math.PI / 2, tilt: tiltAbout({ x: 1, y: 0, z: 0 }, 0.4) });
    const before = solidFacesOf(turned, 0.1);
    const severed = meshEdit(turned, solidTopology(turned, 0.1), new Set(), (p) => p);
    expect(severed.rotation).toBe(0);
    expect(severed.tilt).toBeUndefined();
    // The geometry is where it was: the frame went INTO the vertices rather than
    // being thrown away.
    expect(cloud(solidFacesOf(severed, 0.1))).toEqual(cloud(before));
  });

  it("moves ONLY the targeted points, and the sides follow them", () => {
    // The whole reason the topology welds. A pushed top that took its own four
    // corners and left the sides behind would tear the box open.
    const t = topFace(solid());
    const pushed = meshEdit(solid(), t.topo, new Set(t.face.points), up(3));
    const b = entityBounds(pushed);
    expect(solidFacesOf(pushed, 0.1).flat().every((p) => p.z === 0 || p.z === 7)).toBe(true);
    // The plan outline is untouched: the body grew upward and not outward.
    expect(b).toEqual(entityBounds(solid()));
  });

  it("PRESSES a face down when the distance is negative", () => {
    const t = topFace(solid());
    const pressed = meshEdit(solid(), t.topo, new Set(t.face.points), up(-1.5));
    expect(Math.max(...solidFacesOf(pressed, 0.1).flat().map((p) => p.z))).toBeCloseTo(2.5, 9);
  });

  it("moves a SIDE face sideways, which no parameter of a box could express", () => {
    // §16.9's reason for severing at all: there is no way to re-derive this from
    // a box's length. The result is a wedge-ish prism that is no primitive.
    const t = solidTopology(solid(), 0.1);
    const i = t.faces.findIndex((f) => f.normal.x > 0.99);
    const skewed = meshEdit(solid(), t, new Set(t.faces[i].points), (p) => ({ ...p, y: p.y + 4 }));
    const ys = solidFacesOf(skewed, 0.1).flat().map((p) => p.y);
    expect(Math.max(...ys)).toBeCloseTo(7, 9);
    expect(Math.min(...ys)).toBeCloseTo(-3, 9);
  });

  it("writes a PLAN OUTLINE that follows the edit", () => {
    // A footprint left behind would leave the 2D pane drawing the old body and
    // picking where it used to be.
    const t = solidTopology(solid(), 0.1);
    const i = t.faces.findIndex((f) => f.normal.x > 0.99);
    const wider = meshEdit(solid(), t, new Set(t.faces[i].points), (p) => ({ ...p, x: p.x + 5 }));
    const xs = solidFootprint(wider.at, wider.rotation, wider.primitive)
      .flat()
      .map((p) => p.x);
    expect(Math.max(...xs)).toBeCloseTo(10, 9);
  });

  it("stores its mesh in the body's own LOCAL frame", () => {
    // As every other operation solid's cache is — which is what lets a severed
    // body move, turn, scale and mirror like anything else.
    const placed = solid({ at: pt(100, 50), elevation: 7 });
    const severed = meshEdit(placed, solidTopology(placed, 0.1), new Set(), (p) => p);
    const m = meshOf(severed);
    for (let i = 0; i < m.mesh.verts.length; i += 3) {
      expect(Math.abs(m.mesh.verts[i])).toBeLessThanOrEqual(5.000001);
      expect(Math.abs(m.mesh.verts[i + 1])).toBeLessThanOrEqual(3.000001);
    }
    // And it still draws where the body is.
    expect(entityBounds(severed)).toEqual(entityBounds(placed));
  });

  it("keeps a consumed source consumed, and the appearance and layer alike", () => {
    // Severing stops the body FOLLOWING its profile; it does not hand the
    // profile back. A plan whose walls reappeared on top of the massing the
    // moment a face was pushed would be the more surprising of the two.
    const ext: ExtrusionParams = {
      kind: "extrusion",
      profileId: "p1",
      loop: [pt(0, 0), pt(4, 0), pt(4, 4), pt(0, 4)],
      height: 2,
    };
    const e = solid({ primitive: ext, layerId: "WALLS", color: "#ff0000" });
    const severed = meshEdit(e, solidTopology(e, 0.1), new Set(), (p) => p);
    expect(severed.layerId).toBe("WALLS");
    expect(severed.color).toBe("#ff0000");
    expect(severed.id).toBe(e.id);
  });
});

/**
 * The DISTINCT corners, sorted — so a body's shape can be compared before and
 * after severing without the comparison being about how it was triangulated.
 * Six quads is 24 points and twelve triangles is 36, and both describe the same
 * eight corners.
 */
const cloud = (faces: readonly Point3[][]): string[] =>
  [...new Set(faces.flat().map((p) => `${round(p.x)},${round(p.y)},${round(p.z)}`))].sort();

const round = (v: number) => Math.round(v * 1e9) / 1e9;
