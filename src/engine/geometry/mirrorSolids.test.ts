import { describe, expect, it } from "vitest";
import { mirrorEntity, mirrorEntityInWorld } from "./transform";
import { pt } from "./vec";
import { solidFacesOf, type SolidEntity } from "../scene/entity";
import { type MeshCache, type Point3, type SolidPrimitive } from "../scene/solid";
import { filletSolidMesh } from "../scene/fillet";
import {
  CURVED, KINDS, PLACEMENTS, TILT, mirrorDefect, reflect3, sameVertexSet, signedVolume, solid, sub3,
} from "./__fixtures__/solidOracle";
import { filletDefects } from "../scene/filletRepair";
import { Drawing } from "../scene/drawing";
import { rotatedAboutX, worldPoint, WORLD_UCS } from "../scene/ucs";
import { CommandSession } from "../../commands/session";
import { mirrorCommand } from "../../commands/modify/transformCommands";
import { filletSolidCommand } from "../../commands/draw3d/filletCommand";
import { serialize, deserialize } from "../../io/amdr";

/**
 * MIRROR on every solid kind, measured (fix/066-mirror-solids).
 *
 * ⚠⚠ **The oracle is the SOURCE's world geometry, reflected** — not the
 * mirrored entity's own fields. Three questions of it: the world VERTICES as a
 * set; the SURFACE, both ways, with every sample's nearest face facing the
 * same way; and the signed VOLUME, positive and equal. A body that is the right
 * shape wound inside out has every vertex in the right place and every normal
 * reversed, so the vertex set alone would pass it.
 *
 * ⚠ Every fixture is CHIRAL, or placed so that it is: an L-shaped profile, a
 * lean, a twist, a section off its axis. A symmetric fixture mirrors into
 * itself whatever the transform does with its handedness, and could not tell
 * a reflection from a rotation.
 *
 * The oracle and the fixtures live in `__fixtures__/solidOracle.ts`, shared
 * with ROTATE's tests (`rotateSolids.test.ts`).
 */

// -------------------------------------------------------------------- tests

const A1 = pt(0, 0);
const A2 = pt(3, 7);

describe("⛔⛔ MIRROR in plan gives the true mirror image of every solid kind", () => {
  it("the census covers every kind in SolidPrimitive", () => {
    const kinds = new Set(KINDS.map((k) => k.p().kind));
    // ⚠ A RECORD over the union, so a new kind is a compile error here until it
    // is listed — and then a failure until it has a fixture above.
    const all: Record<SolidPrimitive["kind"], true> = {
      box: true, cylinder: true, cone: true, pyramid: true, wedge: true, extrusion: true, sphere: true, torus: true,
      revolution: true, sweep: true, loft: true, boolean: true, fillet: true, chamfer: true, imported: true,
    };
    expect([...kinds].sort()).toEqual(Object.keys(all).sort());
  });

  for (const { name, p } of KINDS) {
    for (const { name: where, extra } of PLACEMENTS) {
      it(`${name}, ${where}`, () => {
        const source = solid(p(), extra);
        // The source is wound outward to begin with — or the comparison below
        // would be reflecting a body that was already wrong.
        expect(signedVolume(solidFacesOf(source, 0.05))).toBeGreaterThan(0);
        const mirrored = mirrorEntity(source, A1, A2) as SolidEntity;
        expect(mirrorDefect(source, mirrored, reflect3(A1, A2), CURVED.has(source.primitive.kind))).toBeNull();
      });
    }
  }
});

/** The world reflection in the plane through `o` with unit normal `n`. */
const reflectIn = (o: Point3, n: Point3) => (q: Point3): Point3 => {
  const d = 2 * ((q.x - o.x) * n.x + (q.y - o.y) * n.y + (q.z - o.z) * n.z);
  return { x: q.x - d * n.x, y: q.y - d * n.y, z: q.z - d * n.z };
};

const unit = (v: Point3): Point3 => {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};
const cross = (u: Point3, v: Point3): Point3 => ({ x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x });

describe("⛔⛔ MIRROR on a TILTED construction plane gives the true mirror image of every solid kind", () => {
  // The mirror plane holds the two picked points AND the construction plane's
  // normal, so on a tilted UCS it is not vertical: the 3D mirror Draft has.
  // There is no MIRROR3D; this is the path that reaches one.
  const axis = unit({ x: 0.35, y: -0.25, z: 1 });
  const a = { x: 0, y: 0, z: 2 };
  const b = { x: 3, y: 7, z: 2 + 0.35 * 3 - 0.25 * 7 };
  const n = unit(cross(sub3(b, a), axis));

  it("the plane really is oblique — a vertical one would test the plan case twice", () => {
    expect(Math.abs(n.z)).toBeGreaterThan(0.05);
  });

  for (const { name, p } of KINDS) {
    for (const { name: where, extra } of PLACEMENTS) {
      it(`${name}, ${where}`, () => {
        const source = solid(p(), extra);
        const mirrored = mirrorEntityInWorld(source, a, b, axis) as SolidEntity;
        // A solid places itself in 3D by its own frame. A plane normal on one is
        // a field nothing that draws a solid reads.
        expect(mirrored.normal).toBeUndefined();
        expect(mirrorDefect(source, mirrored, reflectIn(a, n), CURVED.has(source.primitive.kind))).toBeNull();
      });
    }
  }
});

// ------------------------------------------------------- through the command

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  return { drawing, session };
}

async function drive(session: CommandSession, lines: readonly string[]): Promise<void> {
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await settle();
}

const R = 1;
/** Convex, so the kernel takes it; skewed, so it has a hand. Open, for the kernel. */
const SKEWED = { kind: "extrusion", profileId: "p", loop: [pt(0, 0), pt(10, 0), pt(12, 6), pt(0, 8)], height: 5 } as SolidPrimitive;
const PLACED: Partial<SolidEntity> = { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 4, tilt: TILT };

/** A source, filleted by the real command — consumed, as a drafter leaves it. */
async function filletedPair(drawing: Drawing, session: CommandSession) {
  const src = { ...solid(SKEWED, PLACED), id: drawing.nextId(), layerId: drawing.activeLayer } as SolidEntity;
  drawing.add(src);
  drawing.setSelection([src.id]);
  const running = session.run(filletSolidCommand);
  await drive(session, [String(R)]);
  await running;
  const source = drawing.get(src.id) as SolidEntity;
  const fillet = drawing.get(source.consumedBy ?? "") as SolidEntity;
  if (!fillet) throw new Error("not filleted");
  return { source, fillet };
}

const json = <T,>(e: T): T => JSON.parse(JSON.stringify(e)) as T;

/**
 * The source with its loop CLOSED, for Draft's own faces. The kernel wants the
 * loop open and Draft's ring builder wants it closed, so the fixture above is
 * open for FILLET and closed here for the comparison — the same outline both
 * times.
 */
const closed = (e: SolidEntity): SolidEntity => {
  if (e.primitive.kind !== "extrusion") throw new Error("closed() is for the extrusion fixture");
  const loop = e.primitive.loop;
  return { ...e, primitive: { ...e.primitive, loop: [...loop, loop[0]] } };
};
const meshPoints = (m: MeshCache): Point3[] => {
  const out: Point3[] = [];
  for (let i = 0; i + 2 < m.verts.length; i += 3) out.push({ x: m.verts[i], y: m.verts[i + 1], z: m.verts[i + 2] });
  return out;
};

describe("⛔⛔ MIRROR through the command, every kind, the source erased and kept", () => {
  for (const { name, p } of KINDS) {
    for (const erase of ["Yes", "No"] as const) {
      it(`${name}, erase source ${erase}`, async () => {
        const { drawing, session } = harness();
        const original = { ...solid(p(), PLACEMENTS[2].extra), id: drawing.nextId(), layerId: drawing.activeLayer } as SolidEntity;
        drawing.add(original);
        const before = json(original);
        drawing.setSelection([original.id]);
        const running = session.run(mirrorCommand);
        await drive(session, ["0,0", "3,7", erase]);
        await running;

        const all = [...drawing.all()] as SolidEntity[];
        expect(all.length).toBe(erase === "Yes" ? 1 : 2);
        const got = erase === "Yes" ? all[0] : all.find((e) => e.id !== original.id)!;
        if (erase === "Yes") expect(got.id).toBe(original.id);
        else expect(json(drawing.get(original.id))).toEqual(before);
        expect(mirrorDefect(original, got, reflect3(A1, A2), CURVED.has(original.primitive.kind))).toBeNull();
      });
    }
  }
});

describe("⛔⛔ MIRROR of a FILLETED asymmetric extrusion, through the command", () => {
  for (const erase of ["Yes", "No"] as const) {
    it(`erase source ${erase}: the fillet AND its consumed source come out as the reflection, in one frame`, async () => {
      const { drawing, session } = harness();
      const { source, fillet } = await filletedPair(drawing, session);
      const before = json([...drawing.all()]);

      drawing.setSelection([fillet.id]);
      const running = session.run(mirrorCommand);
      await drive(session, ["0,0", "3,7", erase]);
      await running;

      const fillets = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && e.primitive.kind === "fillet");
      expect(fillets.length).toBe(erase === "Yes" ? 1 : 2);
      const got = erase === "Yes" ? fillets[0] : fillets.find((e) => e.id !== fillet.id)!;
      if (erase === "Yes") expect(got.id).toBe(fillet.id);
      const gotSource = drawing.get((got.primitive as { sourceId: string }).sourceId) as SolidEntity;
      // The copy's source is the copy's own, and still consumed by it.
      expect(gotSource.consumedBy).toBe(got.id);
      if (erase === "No") {
        expect(gotSource.id).not.toBe(source.id);
        // ⚠ The originals are untouched, byte for byte.
        expect(json([drawing.get(source.id), drawing.get(fillet.id)])).toEqual(
          before.filter((e) => e.id === source.id || e.id === fillet.id),
        );
      }

      const m = reflect3(A1, A2);
      expect(mirrorDefect(fillet, got, m)).toBeNull();
      expect(mirrorDefect(closed(source), closed(gotSource), m)).toBeNull();

      // ⚠⚠ ONE FRAME: the fillet still sits where its source does, so its mesh
      // and its source's shape are comparable in local coordinates — which is
      // what rebuild-on-open compares.
      expect([got.at, got.rotation, got.elevation, got.tilt]).toEqual([gotSource.at, gotSource.rotation, gotSource.elevation, gotSource.tilt]);
      // And the fillet REBUILT from the mirrored source is the mirrored fillet:
      // the source was mirrored consistently, not merely moved alongside.
      const again = filletSolidMesh(gotSource.primitive, R);
      if (!again.ok) throw new Error("the mirrored source no longer fillets");
      expect(sameVertexSet(meshPoints((got.primitive as { mesh: MeshCache }).mesh), meshPoints(again.mesh))).toBeNull();

      // Rebuild-on-open sees nothing wrong, and the file opens as it was saved.
      expect(filletDefects(got, gotSource)).toEqual([]);
      const saved = json([...drawing.all()]);
      const { drawing: opened, rebuiltFillets } = deserialize(json(serialize(drawing)), "back");
      expect(rebuiltFillets).toBe(0);
      expect(json([...opened.all()])).toEqual(saved);
      expect(opened.modified).toBe(false);
    });
  }

  it("⚠ mirrored twice it is the original again — the reflection is an involution", async () => {
    const { drawing, session } = harness();
    const { source, fillet } = await filletedPair(drawing, session);
    for (let i = 0; i < 2; i++) {
      drawing.setSelection([fillet.id]);
      const running = session.run(mirrorCommand);
      await drive(session, ["0,0", "3,7", "Yes"]);
      await running;
    }
    const back = drawing.get(fillet.id) as SolidEntity;
    const backSource = drawing.get(source.id) as SolidEntity;
    // ⚠ Not `mirrorDefect` with an identity map: that reverses every face, as a
    // reflection must, and the identity is not one. Asked of the stored data.
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
    expect(near(back.at.x, fillet.at.x) && near(back.at.y, fillet.at.y) && near(back.rotation, fillet.rotation)).toBe(true);
    const [m0, m2] = [(fillet.primitive as { mesh: MeshCache }).mesh, (back.primitive as { mesh: MeshCache }).mesh];
    expect(m2.tris).toEqual(m0.tris);
    expect(m2.verts).toEqual(m0.verts);
    expect(json(backSource.primitive)).toEqual(json(source.primitive));
    for (const k of ["x", "y", "z", "w"] as const) expect(near(back.tilt![k], fillet.tilt![k])).toBe(true);
  });
});

describe("⛔⛔ MIRROR on a TILTED construction plane, through the command", () => {
  for (const erase of ["Yes", "No"] as const) {
    it(`erase source ${erase}: a filleted extrusion and its source reflect in the oblique plane`, async () => {
      const { drawing, session } = harness();
      const { source, fillet } = await filletedPair(drawing, session);
      // A roof: the construction plane turned 60° about X, so the mirror plane
      // holding its normal leans.
      const roof = rotatedAboutX(WORLD_UCS, Math.PI / 3);
      drawing.setUcs(roof);
      drawing.setSelection([fillet.id]);
      const running = session.run(mirrorCommand);
      await drive(session, ["0,0", "3,7", erase]);
      await running;

      const elev = drawing.currentElevation;
      const a = worldPoint(roof, pt(0, 0), elev);
      const b = worldPoint(roof, pt(3, 7), elev);
      const n = unit(cross(sub3(b, a), roof.normal));
      expect(Math.abs(n.z)).toBeGreaterThan(0.05);

      const fillets = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && e.primitive.kind === "fillet");
      const got = erase === "Yes" ? fillets[0] : fillets.find((e) => e.id !== fillet.id)!;
      const gotSource = drawing.get((got.primitive as { sourceId: string }).sourceId) as SolidEntity;
      // ⚠ Kept OR erased. The kept branch was PINNED here carrying the roof's
      // normal: a COPY went out through `ctx.commit` as NEW geometry, and
      // `stampForCommit` put the tilted UCS's normal on it. It is committed as
      // copies now, and a solid is never given a plane (fix/066-tilted-ucs-solids).
      expect(got.normal).toBeUndefined();
      expect(gotSource.normal).toBeUndefined();
      expect(mirrorDefect(fillet, got, reflectIn(a, n))).toBeNull();
      expect(mirrorDefect(closed(source), closed(gotSource), reflectIn(a, n))).toBeNull();
      expect([got.at, got.rotation, got.elevation, got.tilt]).toEqual([gotSource.at, gotSource.rotation, gotSource.elevation, gotSource.tilt]);
      expect(filletDefects(got, gotSource)).toEqual([]);
    });
  }
});
