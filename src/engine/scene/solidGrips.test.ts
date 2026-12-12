import { describe, expect, it } from "vitest";
import {
  FACE_GRIP_MODES,
  cornerGrip,
  faceMode,
  nextFaceGripMode,
  pushGrip,
  solidGrips,
  type FaceGripMode,
  type SolidGrip,
} from "./solidGrips";
import { DEFAULT_APPEARANCE, solidFacesOf, type SolidEntity } from "./entity";
import type { SolidPrimitive, Point3 } from "./solid";
import { meshEdit } from "./meshEdit";
import { solidTopology } from "../render3d/subobject";

/**
 * §6.11 / §16.9's GRIPS ON A SOLID (owner, 2026-09-29) — the geometry half. The
 * edit is a command (`solidGripCommand.test.ts`); these are what it computes.
 */

const solid = (primitive: SolidPrimitive, over: Partial<SolidEntity> = {}): SolidEntity => ({
  id: "S",
  type: "solid",
  layerId: "0",
  ...DEFAULT_APPEARANCE,
  at: { x: 0, y: 0 },
  rotation: 0,
  primitive,
  ...over,
});
const box = (over: Partial<SolidEntity> = {}) =>
  solid({ kind: "box", length: 10, width: 6, height: 4 } as SolidPrimitive, over);
const grip = (e: SolidEntity, id: string): SolidGrip => {
  const g = solidGrips(e).find((x) => x.id === id);
  if (!g) throw new Error(`no grip ${id}`);
  return g;
};

/** Extent of a body along an axis, from the faces the panes draw. */
const extent = (e: SolidEntity, k: "x" | "y" | "z") => {
  const v = solidFacesOf(e, 0.01).flat().map((p) => p[k]);
  return { min: Math.min(...v), max: Math.max(...v) };
};

/** Signed volume of a closed face set — positive when wound outward. */
const volume = (e: SolidEntity) =>
  solidFacesOf(e, 0.01).reduce((acc, f) => {
    for (let i = 1; i + 1 < f.length; i++) {
      const [a, b, c] = [f[0], f[i], f[i + 1]];
      acc += (a.x * (b.y * c.z - b.z * c.y) - a.y * (b.x * c.z - b.z * c.x) + a.z * (b.x * c.y - b.y * c.x)) / 6;
    }
    return acc;
  }, 0);

describe("which grips a solid offers", () => {
  it("a BOX: a face grip per face, and its four top corners", () => {
    const ids = solidGrips(box()).map((g) => g.id);
    expect(ids).toEqual([
      "box:+x", "box:-x", "box:+y", "box:-y", "box:+z", "box:-z",
      "box:corner:0", "box:corner:1", "box:corner:2", "box:corner:3",
    ]);
    // In PLAN only what the plan can say: side faces and corners, not top/bottom.
    expect(solidGrips(box()).filter((g) => g.plan).map((g) => g.id)).not.toContain("box:+z");
    // Each face grip sits at its face's centre, pointing out.
    expect(grip(box(), "box:+x")).toMatchObject({ at: { x: 5, y: 0, z: 2 }, dir: { x: 1, y: 0, z: 0 } });
  });

  it("a CYLINDER and a CONE: a radius grip and a height grip", () => {
    expect(solidGrips(solid({ kind: "cylinder", radius: 3, height: 8 } as SolidPrimitive)).map((g) => g.kind)).toEqual([
      "radius",
      "height",
    ]);
  });

  it("an EXTRUSION: its top face, which is its height", () => {
    const e = solid({ kind: "extrusion", profileId: "P", loop: [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }], height: 5 } as SolidPrimitive);
    expect(solidGrips(e).map((g) => g.id)).toEqual(["extrusion:top"]);
  });

  it("a MESH body: a grip on each of its larger flat faces", () => {
    const b = box();
    const mesh = meshEdit(b, solidTopology(b, 0.1), new Set(), (p) => p);
    const faces = solidGrips(mesh).filter((g) => g.kind === "face");
    expect(faces.length).toBe(6);
    expect(faces.every((g) => g.face !== undefined)).toBe(true);
  });

  it("a TILTED body offers none — its base grip is all", () => {
    expect(solidGrips(box({ tilt: { x: 0.2, y: 0, z: 0, w: 0.98 } }))).toEqual([]);
  });
});

describe("PUSH/PULL — the default", () => {
  it("a box face moves, the OPPOSITE face stays, and the body stays a box", () => {
    const b = box();
    const out = pushGrip(b, grip(b, "box:+x"), 3)!;
    expect(out.primitive).toMatchObject({ kind: "box", length: 13 });
    expect(extent(out, "x")).toEqual({ min: extent(b, "x").min, max: 8 });
  });

  it("the BOTTOM face moves the base and leaves the top", () => {
    const b = box();
    const out = pushGrip(b, grip(b, "box:-z"), 2)!;
    expect(out.elevation).toBe(-2);
    expect(extent(out, "z").max).toBeCloseTo(4, 12);
  });

  it("a push through the opposite face is refused", () => {
    const b = box();
    expect(pushGrip(b, grip(b, "box:+y"), -6)).toBeNull();
  });

  it("an extrusion's top grip changes its HEIGHT and keeps its profile", () => {
    const e = solid({ kind: "extrusion", profileId: "P", loop: [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }], height: 5 } as SolidPrimitive);
    const out = pushGrip(e, grip(e, "extrusion:top"), 2)!;
    expect(out.primitive).toMatchObject({ kind: "extrusion", profileId: "P", height: 7 });
  });

  it("a cylinder's radius and height grips change those numbers", () => {
    const c = solid({ kind: "cylinder", radius: 3, height: 8 } as SolidPrimitive);
    expect(pushGrip(c, grip(c, "radius"), 1)!.primitive).toMatchObject({ radius: 4, height: 8 });
    expect(pushGrip(c, grip(c, "height"), -3)!.primitive).toMatchObject({ radius: 3, height: 5 });
    expect(pushGrip(c, grip(c, "radius"), -3)).toBeNull();
  });
});

describe("a CORNER grip changes two dimensions at once", () => {
  it("dragged out, the opposite corner stays put", () => {
    const b = box();
    const g = grip(b, "box:corner:2"); // the +x +y top corner
    expect(g.at).toMatchObject({ x: 5, y: 3 });
    const out = cornerGrip(b, g, { x: 7, y: 5 })!;
    expect(out.primitive).toMatchObject({ length: 12, width: 8 });
    expect(extent(out, "x").min).toBeCloseTo(-5, 12);
    expect(extent(out, "y").min).toBeCloseTo(-3, 12);
  });

  it("dragged through the opposite corner, it is refused", () => {
    const b = box();
    expect(cornerGrip(b, grip(b, "box:corner:2"), { x: -7, y: 5 })).toBeNull();
  });
});

describe("§6.11's MODES on a hot face grip", () => {
  it("cycle Push/Pull first, through all six, and back", () => {
    expect(FACE_GRIP_MODES[0]).toBe("pushPull");
    let m: FaceGripMode = FACE_GRIP_MODES[0];
    const seen: FaceGripMode[] = [m];
    for (let i = 0; i < FACE_GRIP_MODES.length; i++) {
      m = nextFaceGripMode(m);
      seen.push(m);
    }
    expect(seen).toEqual([...FACE_GRIP_MODES, "pushPull"]);
  });

  it("EXTRUDE FACE makes a NEW body — the face swept along its normal — and leaves the source", () => {
    const b = box();
    const { modified, created } = faceMode(b, grip(b, "box:+z"), "extrudeFace", 3);
    expect(modified).toBeNull();
    expect(created).not.toBeNull();
    // A 10 × 6 face, 3 up: 180, wound OUTWARD whichever way it went.
    expect(volume(created!)).toBeCloseTo(180, 6);
    expect(extent(created!, "z")).toEqual({ min: 4, max: 7 });
    const inward = faceMode(b, grip(b, "box:+z"), "extrudeFace", -1).created!;
    expect(volume(inward)).toBeCloseTo(60, 6);
  });

  it("OFFSET moves the face along its normal, as SOLIDEDIT's Offset does", () => {
    const b = box();
    const out = faceMode(b, grip(b, "box:+x"), "offset", 2).modified!;
    expect(extent(out, "x").max).toBeCloseTo(7, 9);
    expect(volume(out)).toBeCloseTo(12 * 6 * 4, 6);
  });

  it("MOVE FACE moves it by a displacement", () => {
    const b = box();
    const out = faceMode(b, grip(b, "box:+z"), "moveFace", { x: 2, y: 0, z: 1 } as Point3).modified!;
    expect(extent(out, "z").max).toBeCloseTo(5, 9);
    expect(extent(out, "x").max).toBeCloseTo(7, 9);
  });

  it("ROTATE FACE turns it about a hinge through its centre", () => {
    const b = box();
    const out = faceMode(b, grip(b, "box:+z"), "rotateFace", Math.PI / 12).modified!;
    const z = extent(out, "z");
    expect(z.max).toBeGreaterThan(4.1);
    // One edge of the top rises and the opposite one sinks; the base stays.
    expect(z.min).toBeCloseTo(0, 9);
    const topCorners = solidTopology(out, 0.1).points.filter((p) => p.z > 2);
    expect(Math.min(...topCorners.map((p) => p.z))).toBeLessThan(3.9);
  });

  it("TAPER shrinks the face toward its centre, and refuses to collapse it", () => {
    const b = box();
    const out = faceMode(b, grip(b, "box:+z"), "taper", 1).modified!;
    expect(volume(out)).toBeLessThan(240);
    expect(faceMode(b, grip(b, "box:+z"), "taper", 50).modified).toBeNull();
  });
});
