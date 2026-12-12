import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";
import { moveCommand, scaleCommand } from "./modify/transformCommands";
import { alignCommand, move3dCommand } from "./draw3d/alignCommands";
import { rotate3dCommand } from "./draw3d/rotate3dCommand";
import { threeDRotateCommand } from "./draw3d/threeDRotateCommand";
import { gizmoAnchorOf } from "./draw3d/subobjectEdit";
import { makeCircle, makeLine, type CircleEntity, type Entity, type LineEntity, type SolidEntity } from "../engine/scene/entity";
import { place, planeFrame, type Point3 } from "../engine/geometry/plane";
import { pt } from "../engine/geometry/vec";
import {
  constructionElevation,
  fromUcs,
  planToPlane,
  rotatedAboutX,
  rotatedAboutY,
  ucsFrame,
  worldPoint,
  worldToPlane,
  WORLD_UCS,
  type Ucs,
} from "../engine/scene/ucs";
import { CURVED, KINDS, PLACEMENTS, mappedDefect, solid } from "../engine/geometry/__fixtures__/solidOracle";

/**
 * MOVE, SCALE, 3DROTATE, 3DMOVE, ALIGN and ROTATE3D on a solid, on a TILTED UCS
 * whose origin is lifted and whose X is turned in its plane — measured with the
 * solid oracle over every kind.
 *
 * - MOVE was right: 18 of 18 (fix/066-tilted-ucs-solids).
 * - SCALE scaled about a point off the construction plane — 18 of 18 wrong. It
 *   read ELEV without the UCS origin's own lift. Fixed there.
 * - 3DROTATE was right about the gizmo's frame, which is the world's — but its
 *   TYPED angle had the UCS's in-plane angle added (fix/066-ucs-commands).
 * - ⛔⛔ 3DMOVE, ALIGN and ROTATE3D read a picked point's CONSTRUCTION-PLANE
 *   coordinates as WORLD ones — 18 of 18 each, for any kind of object, pinned
 *   by fix/066-tilted-ucs-solids. Fixed by fix/066-ucs-commands: the picks go
 *   through the UCS (`get3d`, `getAxis`), and ROTATE3D's named X, Y and Z are
 *   the UCS's own axes (decided 2026-10-06, as they are in other CAD programs).
 *
 * ⚠ The UCS's in-plane `angle` is NOT zero, and must not be. It was held at 0
 * while a typed angle was offset by it; at 0 the UCS's X and the plane frame's
 * derived X coincide, so "ROTATE3D X is the UCS's X" could not be told from
 * "it is the plane's", and a typed turn could not be told from a typed bearing.
 */

const U: Ucs = { ...rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), angle: 0.5, origin: { x: 2, y: 3, z: 4 } };
const ELEV = 1.5;
/** The UCS's own axes in the world — X and Y turned by `angle`, Z its normal. */
const F = ucsFrame(U);

/** A UCS point at a height above the UCS XY plane, in the world. */
const W = (x: number, y: number, z = ELEV) => worldPoint(U, fromUcs(U, pt(x, y)), constructionElevation(U, z));
const add = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const mul = (a: Point3, k: number): Point3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const unit = (v: Point3): Point3 => mul(v, 1 / Math.hypot(v.x, v.y, v.z));
const turnAbout = (o: Point3, k: Point3, angle: number) => (q: Point3): Point3 => {
  const v = { x: q.x - o.x, y: q.y - o.y, z: q.z - o.z };
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const d = k.x * v.x + k.y * v.y + k.z * v.z;
  const x = { x: k.y * v.z - k.z * v.y, y: k.z * v.x - k.x * v.z, z: k.x * v.y - k.y * v.x };
  return {
    x: o.x + v.x * c + x.x * s + k.x * d * (1 - c),
    y: o.y + v.y * c + x.y * s + k.y * d * (1 - c),
    z: o.z + v.z * c + x.z * s + k.z * d * (1 - c),
  };
};

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Run `cmd` on `operands` on the tilted UCS, with ELEV set. */
async function onTilted<T extends Entity>(
  operands: (d: Drawing) => T[],
  cmd: CommandDef,
  lines: readonly (string | { pick: { x: number; y: number } })[],
) {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  const sources = operands(drawing);
  for (const s of sources) drawing.add(s);
  drawing.setUcs(U);
  drawing.currentElevation = ELEV;
  drawing.setSelection(sources.map((s) => s.id));
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    if (typeof l === "string") session.submitText(l);
    else session.pointerPick(l.pick, null);
  }
  await settle();
  await settle();
  session.cancel();
  await running;
  return { drawing, sources, got: sources.map((s) => drawing.get(s.id) as T) };
}

/** One solid of kind `p`, tilted and turned. */
const oneSolid = (p: () => SolidEntity["primitive"]) => (d: Drawing) => [
  { ...solid(p(), PLACEMENTS[2].extra), id: d.nextId(), layerId: d.activeLayer } as SolidEntity,
];

const defect = (src: SolidEntity, got: SolidEntity, m: (q: Point3) => Point3) =>
  mappedDefect(src, got, m, { reflection: false, curved: CURVED.has(src.primitive.kind) });

const A30 = Math.PI / 6;
/** 3DMOVE's and ALIGN's typed pair: from 0,0 at ELEV to 6,-3 at height 2 above the UCS XY plane — in the UCS's own axes. */
const DISPLACEMENT = add(add(mul(F.x, 6), mul(F.y, -3)), mul(F.z, 2 - ELEV));

describe("on a tilted, lifted, turned UCS, every solid kind", () => {
  for (const { name, p } of KINDS) {
    describe(name, () => {
      it("MOVE displaces it along the UCS's own axes", async () => {
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), moveCommand, ["0,0", "6,-3"]);
        const d = add(mul(F.x, 6), mul(F.y, -3));
        expect(defect(source, got, (q) => add(q, d))).toBeNull();
      });

      it("⛔ SCALE scales it about the base point ON the construction plane", async () => {
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), scaleCommand, ["2,1", "1.5"]);
        const o = W(2, 1);
        expect(defect(source, got, (q) => add(o, mul(sub(q, o), 1.5)))).toBeNull();
      });

      it("⛔ 3DROTATE turns it by the TYPED angle about the gizmo's axis through the gizmo's origin", async () => {
        const probe = new Drawing("p", "P");
        const s = { ...solid(p(), PLACEMENTS[2].extra), id: probe.nextId() } as SolidEntity;
        probe.add(s);
        const anchor = gizmoAnchorOf(probe, [s], 0.1)!;
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), threeDRotateCommand, ["Z", "30"]);
        expect(defect(source, got, turnAbout(anchor.origin, anchor.frame[2], A30))).toBeNull();
      });

      it("⛔⛔ 3DMOVE moves it by the picks read in the UCS", async () => {
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), move3dCommand, ["0,0", "6,-3,2"]);
        expect(defect(source, got, (q) => add(q, DISPLACEMENT))).toBeNull();
      });

      it("⛔⛔ ALIGN with one pair moves it by the picks read in the UCS", async () => {
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), alignCommand, ["0,0", "6,-3,2", ""]);
        expect(defect(source, got, (q) => add(q, DISPLACEMENT))).toBeNull();
      });

      it("⛔⛔ ROTATE3D about the UCS's Z, through a point on the construction plane", async () => {
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), rotate3dCommand, ["Z", "2,1", "30"]);
        expect(defect(source, got, turnAbout(W(2, 1), F.z, A30))).toBeNull();
      });

      it("⛔⛔ ROTATE3D about the UCS's X — not the world's, and not the plane frame's", async () => {
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), rotate3dCommand, ["X", "2,1", "30"]);
        expect(defect(source, got, turnAbout(W(2, 1), F.x, A30))).toBeNull();
      });

      it("⛔⛔ ROTATE3D about two points, each read in the UCS with its own height", async () => {
        const { sources: [source], got: [got] } = await onTilted(oneSolid(p), rotate3dCommand, ["2,1", "5,4,3", "30"]);
        expect(defect(source, got, turnAbout(W(2, 1), unit(sub(W(5, 4, 3), W(2, 1))), A30))).toBeNull();
      });
    });
  }
});

describe("⛔⛔ ALIGN with two pairs on the tilted UCS turns about the UCS's Z", () => {
  // Pair one: 0,0 → 6,-3. Pair two runs along the UCS's X from the first source
  // and along its Y from the first destination, so the turn is a quarter about
  // the UCS's Z — derived here from the UCS, not from the placement ALIGN fits.
  for (const { name, p } of KINDS.slice(0, 7)) {
    it(name, async () => {
      const { sources: [source], got: [got] } = await onTilted(oneSolid(p), alignCommand, ["0,0", "6,-3", "4,0", "6,1", "", "No"]);
      const turned = turnAbout(W(0, 0), F.z, Math.PI / 2);
      expect(defect(source, got, (q) => add(turned(q), sub(W(6, -3), W(0, 0))))).toBeNull();
    });
  }
});

describe("⛔ a PICKED turn on the tilted UCS is measured in the plane, from the UCS X axis", () => {
  // The angle prompt's base point is where a picked angle is measured from, and
  // it is a construction-plane point. 3DROTATE handed it the gizmo origin's
  // WORLD x and y, and ROTATE3D its axis point's — the same point only in plan.
  // The pick is a plan point; the UCS puts it on the construction plane.
  const P = pt(9, -4);
  const onPlane = planToPlane(U, ELEV, P)!;
  const pickedTurn = (from: { x: number; y: number }) => Math.atan2(onPlane.y - from.y, onPlane.x - from.x) - U.angle;

  for (const { name, p } of KINDS.slice(0, 7)) {
    it(`3DROTATE, ${name}`, async () => {
      const probe = new Drawing("p", "P");
      const s = { ...solid(p(), PLACEMENTS[2].extra), id: probe.nextId() } as SolidEntity;
      probe.add(s);
      const anchor = gizmoAnchorOf(probe, [s], 0.1)!;
      const { sources: [source], got: [got] } = await onTilted(oneSolid(p), threeDRotateCommand, ["Z", { pick: P }]);
      const turn = pickedTurn(worldToPlane(U, anchor.origin).point);
      expect(defect(source, got, turnAbout(anchor.origin, anchor.frame[2], turn))).toBeNull();
    });

    it(`ROTATE3D, ${name}`, async () => {
      const { sources: [source], got: [got] } = await onTilted(oneSolid(p), rotate3dCommand, ["Z", "2,1", { pick: P }]);
      const turn = pickedTurn(fromUcs(U, pt(2, 1)));
      expect(defect(source, got, turnAbout(W(2, 1), F.z, turn))).toBeNull();
    });
  }
});

describe("⛔⛔ 3DMOVE and ALIGN move PLANAR objects by the picks read in the UCS too", () => {
  // A plan line, and a circle on the tilted plane itself — the two places a
  // planar entity's own coordinates and the world's agree and disagree.
  const operands = (d: Drawing): Entity[] => [
    makeLine(d.nextId(), pt(1, 2), pt(7, -1), d.activeLayer),
    { ...makeCircle(d.nextId(), pt(3, 4), 2, d.activeLayer), normal: U.normal, elevation: 5 } as CircleEntity,
  ];
  /** Every defining point of a line or a circle, in the world. */
  const worldPointsOf = (e: Entity): Point3[] => {
    const f = planeFrame(e.normal ?? { x: 0, y: 0, z: 1 });
    const h = e.elevation ?? 0;
    if (e.type === "line") return [place((e as LineEntity).a, f, h), place((e as LineEntity).b, f, h)];
    const c = e as CircleEntity;
    return [c.center, pt(c.center.x + c.radius, c.center.y), pt(c.center.x, c.center.y + c.radius)].map((q) => place(q, f, h));
  };
  const near = (a: Point3[], b: Point3[]) => {
    expect(a.length).toBe(b.length);
    a.forEach((q, i) => {
      expect(q.x).toBeCloseTo(b[i].x, 9);
      expect(q.y).toBeCloseTo(b[i].y, 9);
      expect(q.z).toBeCloseTo(b[i].z, 9);
    });
  };
  for (const [label, cmd, lines] of [
    ["3DMOVE", move3dCommand, ["0,0", "6,-3,2"]],
    ["ALIGN", alignCommand, ["0,0", "6,-3,2", ""]],
  ] as const) {
    it(label, async () => {
      const { sources, got } = await onTilted(operands, cmd, lines);
      sources.forEach((s, i) => {
        near(worldPointsOf(got[i]), worldPointsOf(s).map((q) => add(q, DISPLACEMENT)));
        expect(got[i].normal).toEqual(s.normal);
      });
    });
  }
});
