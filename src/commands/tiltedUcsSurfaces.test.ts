import { describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";
import { mirrorCommand, moveCommand, rotateCommand, scaleCommand } from "./modify/transformCommands";
import { alignCommand, move3dCommand } from "./draw3d/alignCommands";
import { rotate3dCommand } from "./draw3d/rotate3dCommand";
import { threeDRotateCommand } from "./draw3d/threeDRotateCommand";
import { gizmoAnchorOf } from "./draw3d/subobjectEdit";
import type { Entity, SolidEntity, SurfaceEntity } from "../engine/scene/entity";
import type { Point3 } from "../engine/geometry/plane";
import { pt } from "../engine/geometry/vec";
import {
  constructionElevation,
  fromUcs,
  rotatedAboutX,
  rotatedAboutY,
  ucsPlane,
  worldPoint,
  WORLD_UCS,
  type Ucs,
} from "../engine/scene/ucs";
import { KINDS, solid } from "../engine/geometry/__fixtures__/solidOracle";
import { SURFACE_PLACEMENTS, sheet, surfaceMappedDefect } from "../engine/geometry/__fixtures__/surfaceOracle";

/**
 * ROTATE, MIRROR, MOVE, SCALE, 3DROTATE, 3DMOVE, ALIGN and ROTATE3D on a TILTED
 * SURFACE, through the COMMANDS, on a tilted UCS whose origin is lifted
 * (feat/066-surface-tilt; the ruling of 2026-10-06: surfaces get a tilt).
 *
 * ⚠ The UCS's in-plane `angle` is 0, for the reason `rotateSolids.test.ts`
 * gives: a typed angle is offset by it, which is a question about the angle
 * prompt — being changed on fix/066-ucs-commands — and not about surfaces.
 *
 * ⚠⚠ 3DMOVE, ALIGN and ROTATE3D read a pick's construction-plane coordinates as
 * world ones on a tilted UCS (pinned for solids in `tiltedUcsSolids.test.ts`,
 * and being fixed on fix/066-ucs-commands). So on the tilted UCS they are held
 * to the SOLID's answer — a surface must land exactly where a solid placed the
 * same way lands, whatever the commands read — and they are measured EXACTLY in
 * the world UCS, where a pick is a world point either way. Their transform
 * functions are measured exactly in `transformSurfaces.test.ts`.
 */

const U: Ucs = { ...rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), angle: 0, origin: { x: 2, y: 3, z: 4 } };
const ELEV = 1.5;
const F = ucsPlane(U);

/** A UCS point at a height above the UCS XY plane, in the world. */
const W = (x: number, y: number, z = ELEV) => worldPoint(U, fromUcs(U, pt(x, y)), constructionElevation(U, z));
const add = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const mul = (a: Point3, k: number): Point3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const unit = (v: Point3): Point3 => mul(v, 1 / Math.hypot(v.x, v.y, v.z));
const cross = (a: Point3, b: Point3): Point3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const turnAbout = (o: Point3, k: Point3, angle: number) => (q: Point3): Point3 => {
  const v = { x: q.x - o.x, y: q.y - o.y, z: q.z - o.z };
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const d = k.x * v.x + k.y * v.y + k.z * v.z;
  const x = cross(k, v);
  return {
    x: o.x + v.x * c + x.x * s + k.x * d * (1 - c),
    y: o.y + v.y * c + x.y * s + k.y * d * (1 - c),
    z: o.z + v.z * c + x.z * s + k.z * d * (1 - c),
  };
};
const reflectIn = (o: Point3, n: Point3) => (q: Point3): Point3 => {
  const d = 2 * ((q.x - o.x) * n.x + (q.y - o.y) * n.y + (q.z - o.z) * n.z);
  return { x: q.x - d * n.x, y: q.y - d * n.y, z: q.z - d * n.z };
};

const settle = () => new Promise((r) => setTimeout(r, 0));

/** Run `cmd` on the given entities, under `ucs`; the drawing afterwards. */
async function run(entities: Entity[], cmd: CommandDef, lines: readonly string[], ucs: Ucs | null) {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  const placed = entities.map((e) => ({ ...e, id: drawing.nextId(), layerId: drawing.activeLayer }) as Entity);
  for (const e of placed) drawing.add(e);
  if (ucs) {
    drawing.setUcs(ucs);
    drawing.currentElevation = ELEV;
  }
  drawing.setSelection(placed.map((e) => e.id));
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await settle();
  session.cancel();
  await running;
  return { drawing, placed };
}

/** One surface through `cmd` on the tilted UCS; the source and what is left in its place. */
async function onTilted(extra: Partial<SurfaceEntity>, cmd: CommandDef, lines: readonly string[], ucs: Ucs | null = U) {
  const { drawing, placed } = await run([sheet(extra)], cmd, lines, ucs);
  const source = placed[0] as SurfaceEntity;
  const all = [...drawing.all()] as SurfaceEntity[];
  return { source, got: drawing.get(source.id) as SurfaceEntity, all, drawing };
}

const rot = (src: SurfaceEntity, got: SurfaceEntity, m: (q: Point3) => Point3) =>
  surfaceMappedDefect(src, got, m, { reflection: false });

const A37 = (37 * Math.PI) / 180;
const A30 = Math.PI / 6;

describe("⛔⛔ on a tilted, lifted UCS, a surface in every placement — exact", () => {
  for (const { name, extra } of SURFACE_PLACEMENTS) {
    describe(name, () => {
      it("MOVE displaces it along the UCS's own axes", async () => {
        const { source, got } = await onTilted(extra, moveCommand, ["0,0", "6,-3"]);
        const d = add(mul(F.x, 6), mul(F.y, -3));
        expect(rot(source, got, (q) => add(q, d))).toBeNull();
      });

      it("SCALE moves its placement about the base point ON the construction plane", async () => {
        // The faces never resize (`scaleEntity`): the image is the translation
        // that carries the base point to its scaled place.
        const { source, got } = await onTilted(extra, scaleCommand, ["2,1", "1.5"]);
        const o = W(2, 1);
        const base = { x: source.at.x, y: source.at.y, z: source.elevation ?? 0 };
        const d = mul(add(base, mul(o, -1)), 0.5);
        expect(rot(source, got, (q) => add(q, d))).toBeNull();
      });

      for (const copy of [false, true]) {
        it(`⛔ ROTATE turns it about the construction plane's normal${copy ? ", as a Copy" : ""}`, async () => {
          const { source, got, all } = await onTilted(extra, rotateCommand, copy ? ["7,-2", "C", "37"] : ["7,-2", "37"]);
          const result = copy ? all.find((e) => e.id !== source.id)! : got;
          expect(all.length).toBe(copy ? 2 : 1);
          expect(result.normal).toBeUndefined();
          expect(rot(source, result, turnAbout(W(7, -2), unit(U.normal), A37))).toBeNull();
          if (copy) expect(rot(source, got, (q) => q)).toBeNull();
        });
      }

      for (const erase of ["Yes", "No"] as const) {
        it(`⛔ MIRROR reflects it in the plane holding the construction plane's normal, erase ${erase}`, async () => {
          const { source, all } = await onTilted(extra, mirrorCommand, ["0,0", "3,7", erase]);
          const got = erase === "Yes" ? all[0] : all.find((e) => e.id !== source.id)!;
          expect(all.length).toBe(erase === "Yes" ? 1 : 2);
          const [a, b] = [W(0, 0), W(3, 7)];
          const n = unit(cross(add(b, mul(a, -1)), U.normal));
          expect(got.normal).toBeUndefined();
          expect(surfaceMappedDefect(source, got, reflectIn(a, n), { reflection: true })).toBeNull();
        });
      }

      it("⛔ 3DROTATE turns it about the gizmo's axis through the gizmo's origin", async () => {
        const probe = new Drawing("p", "P");
        const s = { ...sheet(extra), id: probe.nextId() } as SurfaceEntity;
        probe.add(s);
        const anchor = gizmoAnchorOf(probe, [s], 0.1)!;
        const { source, got } = await onTilted(extra, threeDRotateCommand, ["X", "30"]);
        expect(rot(source, got, turnAbout(anchor.origin, anchor.frame[0], A30))).toBeNull();
      });
    });
  }
});

describe("⛔ 3DMOVE, ALIGN and ROTATE3D: exact in the world UCS", () => {
  for (const { name, extra } of SURFACE_PLACEMENTS) {
    describe(name, () => {
      it("3DMOVE carries it by the 3D displacement", async () => {
        const { source, got } = await onTilted(extra, move3dCommand, ["0,0,0", "6,-3,2"], null);
        expect(rot(source, got, (q) => add(q, { x: 6, y: -3, z: 2 }))).toBeNull();
      });

      it("ALIGN, one pair out of the plan, carries it", async () => {
        const { source, got } = await onTilted(extra, alignCommand, ["1,1,0", "4,-2,3", ""], null);
        expect(rot(source, got, (q) => add(q, { x: 3, y: -3, z: 3 }))).toBeNull();
      });

      it("ROTATE3D about a two-point axis turns it out of the plan", async () => {
        const { source, got } = await onTilted(extra, rotate3dCommand, ["1,2,0", "4,3,2", "30"], null);
        const o = { x: 1, y: 2, z: 0 };
        expect(rot(source, got, turnAbout(o, unit({ x: 3, y: 1, z: 2 }), A30))).toBeNull();
        expect(got.tilt).toBeDefined();
      });
    });
  }
});

describe("⛔ 3DMOVE, ALIGN and ROTATE3D on the tilted UCS: a surface lands where a solid placed the same way does", () => {
  // ⚠ Whatever these commands read their picks as (fix/066-ucs-commands), a
  // surface and a solid sharing a placement share a frame, so they must share
  // the result: base point, bearing, tilt and elevation.
  const CASES: { cmd: CommandDef; lines: string[] }[] = [
    { cmd: move3dCommand, lines: ["0,0", "6,-3,2"] },
    { cmd: alignCommand, lines: ["0,0", "6,-3,2", ""] },
    { cmd: rotate3dCommand, lines: ["Z", "2,1", "30"] },
    { cmd: rotate3dCommand, lines: ["1,2", "4,3,2", "30"] },
  ];
  for (const { cmd, lines } of CASES) {
    for (const { name, extra } of SURFACE_PLACEMENTS) {
      it(`${cmd.id} ${lines.join(" ")}: ${name}`, async () => {
        const body = solid(KINDS[0].p(), extra as Partial<SolidEntity>);
        const { drawing, placed } = await run([sheet(extra), body], cmd, lines, U);
        const [s, b] = placed.map((e) => drawing.get(e.id)!) as [SurfaceEntity, SolidEntity];
        // A real move happened — the comparison is not two things left alone.
        const before = placed[0] as SurfaceEntity;
        expect(Math.hypot(s.at.x - before.at.x, s.at.y - before.at.y, (s.elevation ?? 0) - (extra.elevation ?? 0))).toBeGreaterThan(0.1);
        const near = (p: number, q: number) => Math.abs(p - q) < 1e-9;
        expect(near(s.at.x, b.at.x) && near(s.at.y, b.at.y), "base point").toBe(true);
        expect(near(s.elevation ?? 0, b.elevation ?? 0), "elevation").toBe(true);
        expect(near(s.rotation, b.rotation), "bearing").toBe(true);
        expect(s.tilt === undefined, "tilt present").toBe(b.tilt === undefined);
        if (s.tilt && b.tilt) for (const k of ["x", "y", "z", "w"] as const) expect(near(s.tilt[k], b.tilt[k]), `tilt ${k}`).toBe(true);
      });
    }
  }
});
