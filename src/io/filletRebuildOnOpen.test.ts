import { describe, expect, it } from "vitest";
import { serialize, deserialize } from "./amdr";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { filletSolidCommand } from "../commands/draw3d/filletCommand";
import { mirrorCommand } from "../commands/modify/transformCommands";
import { DEFAULT_APPEARANCE, solidFacesOf, type Entity, type SolidEntity } from "../engine/scene/entity";
import {
  featureEdges,
  meshFaces,
  profilePoint,
  solidFootprint,
  tiltAbout,
  tiltThen,
  NO_TILT,
  type FilletParams,
  type MeshCache,
  type SolidPrimitive,
} from "../engine/scene/solid";
import { filletSolidMesh, kernelFrameShift } from "../engine/scene/fillet";
import { chamferPlan } from "../engine/scene/chamfer";
import { filletDefects } from "../engine/scene/filletRepair";
import { mirrorEntity, rotateEntity, scaleEntity, translateEntity } from "../engine/geometry/transform";
import { pt } from "../engine/geometry/vec";

/**
 * Rebuild on open (decided 2026-10-03): a filleted solid an earlier build
 * saved out of place is rebuilt as the file is READ, from its kept source and
 * its stored radius.
 *
 * ⚠⚠ **Two censuses, and the first is the one that matters.** A rebuild of a
 * CORRECT fillet marks the drawing modified and can undo an edit, so the
 * detector must never fire on one: every kind, turned 0°, 90° and 37°, upright
 * and tilted, on the ground and raised, and then moved, turned, scaled and
 * mirrored WITH its source and turned in 3D WITHOUT it — and every one opens
 * byte-for-byte as it was saved. The second census is old files: what the
 * pre-2026-10-03 builder wrote, kind by kind, rebuilt — and the old fillets that
 * were never wrong left alone.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));
const R = 1;

const rev = (pts: [number, number][]): SolidPrimitive =>
  ({
    kind: "revolution",
    profileId: "p",
    section: pts.map(([t, r]) => profilePoint({ alongAxis: t, outFromAxis: r })),
  }) as SolidPrimitive;

const KINDS: SolidPrimitive[] = [
  { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive,
  { kind: "cylinder", radius: 6, height: 10 } as SolidPrimitive,
  { kind: "cone", radius: 10, topRadius: 2, height: 20 } as SolidPrimitive,
  { kind: "cone", radius: 10, topRadius: 0, height: 20 } as SolidPrimitive,
  { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive,
  { kind: "pyramid", sides: 5, radius: 10, topRadius: 4, height: 12 } as SolidPrimitive,
  { kind: "pyramid", sides: 4, radius: 10, topRadius: 0, height: 12 } as SolidPrimitive,
  {
    kind: "extrusion",
    profileId: "p",
    loop: [pt(0, 0), pt(10, 0), pt(12, 6), pt(0, 8)],
    height: 5,
  } as SolidPrimitive,
  rev([[2, 0], [12, 0], [12, 5], [2, 5]]),
  rev([[0, 3], [10, 3], [10, 6], [0, 6]]),
];
/**
 * ⚠ Built DOWNWARD — a negative height, which every height prompt takes. They
 * could not be filleted at all until fix/066-extrude-tilted (Draft's limit and
 * the kernel both read `height > 0`), so no OLD file holds one and they join
 * only the no-false-positive census: a correct downward wedge fillet sits at
 * z in [height, 0], and a detector reading `0 <= z <= height` rebuilt it on
 * every open.
 */
const DOWNWARD: SolidPrimitive[] = KINDS.filter((p) => p.kind !== "revolution").map(
  (p) => ({ ...p, height: -(p as { height: number }).height }) as SolidPrimitive,
);
const label = (p: SolidPrimitive) => `${p.kind} ${JSON.stringify(p).slice(16, 50)}…`;
const MISPLACED = (p: SolidPrimitive) => p.kind === "wedge" || p.kind === "revolution";

const TILT = tiltAbout({ x: 1, y: 0.3, z: 0 }, 0.6);
const PLACEMENTS: { name: string; extra: Partial<SolidEntity> }[] = [];
for (const deg of [0, 90, 37]) {
  for (const tilted of [false, true]) {
    for (const elevation of [0, 7]) {
      PLACEMENTS.push({
        name: `${deg}°${tilted ? " tilted" : ""}${elevation ? " raised" : ""}`,
        extra: {
          at: pt(100 + deg, 50 - deg),
          rotation: (deg * Math.PI) / 180,
          ...(elevation ? { elevation } : {}),
          ...(tilted ? { tilt: TILT } : {}),
        },
      });
    }
  }
}

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  return { drawing, session };
}

function addSolid(drawing: Drawing, primitive: SolidPrimitive, extra: Partial<SolidEntity>): SolidEntity {
  const s: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive,
    ...extra,
  };
  drawing.add(s);
  return s;
}

/** The real command's fillet of `src`, as a drafter makes one today. */
async function filletNow(drawing: Drawing, session: CommandSession, src: SolidEntity): Promise<SolidEntity> {
  drawing.setSelection([src.id]);
  const running = session.run(filletSolidCommand);
  await settle();
  session.submitText(String(R));
  await settle();
  await settle();
  await running;
  const source = drawing.get(src.id) as SolidEntity;
  const made = drawing.get(source.consumedBy ?? "") as SolidEntity | undefined;
  if (!made) throw new Error(`${label(src.primitive)} was not filleted`);
  return made;
}

const reopen = (d: Drawing) => deserialize(JSON.parse(JSON.stringify(serialize(d))), "back");

/** Every entity, as it is in `d`, by id. */
const byId = (d: Drawing) => new Map([...d.all()].map((e) => [e.id, JSON.parse(JSON.stringify(e)) as Entity]));

describe("⛔⛔ a CORRECT fillet is never rebuilt — no false positives", () => {
  for (const p of [...KINDS, ...DOWNWARD]) {
    it(`${label(p)}: 12 placements, then moved, turned, scaled and mirrored with its source, and turned in 3D without it`, async () => {
      const { drawing, session } = harness();
      const made: { fillet: SolidEntity; source: SolidEntity }[] = [];
      for (const { extra } of PLACEMENTS) {
        const src = addSolid(drawing, p, extra);
        const fillet = await filletNow(drawing, session, src);
        made.push({ fillet, source: drawing.get(src.id) as SolidEntity });
      }
      // The 37°, tilted, raised one, edited every way a drafter can.
      const { fillet: f, source: s } = made[made.length - 1];
      const pair = (fn: (e: Entity) => Entity) => {
        const [nf, ns] = [fn(f), fn(s)].map((e) => ({ ...e, id: drawing.nextId() }) as SolidEntity);
        // A copy, so its own source: rewired as COPY does.
        drawing.add({ ...ns, consumedBy: nf.id } as SolidEntity);
        drawing.add({ ...nf, primitive: { ...(nf.primitive as FilletParams), sourceId: ns.id } } as SolidEntity);
      };
      pair((e) => translateEntity(e, 250, -40));
      pair((e) => rotateEntity(e, pt(10, 10), 1.1));
      pair((e) => scaleEntity(e, pt(-5, 3), 2.5));
      pair((e) => scaleEntity(e, pt(0, 0), 0.01));
      pair((e) => mirrorEntity(e, pt(0, 0), pt(3, 7)));
      // 3DROTATE takes the fillet and NOT its consumed source: two turned off
      // their sources' orientation, and one tilted fillet turned back UPRIGHT
      // while its source stays tilted — the pair nearest the tilt signature.
      const turn = tiltAbout({ x: 0, y: 1, z: 0.2 }, 0.9);
      for (const { fillet } of made.slice(0, 2)) {
        const once = { ...fillet, tilt: tiltThen(fillet.tilt ?? NO_TILT, turn), at: pt(fillet.at.x + 3, fillet.at.y) };
        drawing.replace(once);
      }
      const undo = { x: -TILT.x, y: -TILT.y, z: -TILT.z, w: TILT.w };
      drawing.replace({ ...made[2].fillet, tilt: tiltThen(TILT, undo) });

      const fillets = [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && e.primitive.kind === "fillet");
      expect(fillets.length).toBe(12 + 5);
      // ⚠ Asked of the detector directly first, so a failure names the fillet.
      for (const e of fillets) {
        const src = drawing.get((e.primitive as FilletParams).sourceId) as SolidEntity;
        expect(filletDefects(e, src), `${e.id} at ${e.rotation} rad`).toEqual([]);
      }
      const before = byId(drawing);
      const { drawing: opened, rebuiltFillets } = reopen(drawing);
      expect(rebuiltFillets).toBe(0);
      expect(byId(opened)).toEqual(before);
      expect(opened.modified).toBe(false);
    });
  }

  /**
   * ⚠⚠ fix/066-mirror-solids: MIRROR now flips a fillet's mesh with its
   * source's loop. The census above mirrors every kind already, but its
   * extrusion is a convex quad; this is the CHIRAL case the defect lived in —
   * an L, which no rotation of itself can mirror — through the real MIRROR,
   * with the source erased and kept.
   */
  for (const erase of ["Yes", "No"] as const) {
    it(`⚠ an L-shaped extrusion's fillet, MIRRORED (erase source ${erase}): opens as saved, and its source rebuilds it exactly`, async () => {
      const L = {
        kind: "extrusion",
        profileId: "p",
        // OPEN, as every fillet fixture here is: the kernel refuses a repeated
        // closing point as a zero-length side.
        loop: [pt(0, 0), pt(12, 0), pt(12, 3), pt(4, 3), pt(4, 9), pt(0, 9)],
        height: 5,
      } as SolidPrimitive;
      const { drawing, session } = harness();
      const src = addSolid(drawing, L, { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 4, tilt: TILT });
      const fillet = await filletNow(drawing, session, src);

      drawing.setSelection([fillet.id]);
      const running = session.run(mirrorCommand);
      for (const line of ["0,0", "3,7", erase]) {
        await settle();
        session.submitText(line);
      }
      await settle();
      await running;

      const mirrored = [...drawing.all()].find(
        (e): e is SolidEntity => e.type === "solid" && e.primitive.kind === "fillet" && (erase === "Yes" || e.id !== fillet.id),
      )!;
      const fp = mirrored.primitive as FilletParams;
      const source = drawing.get(fp.sourceId) as SolidEntity;
      const key = (m: MeshCache) =>
        new Set(Array.from({ length: m.verts.length / 3 }, (_, i) => m.verts.slice(3 * i, 3 * i + 3).map((v) => v.toFixed(6)).join(",")));
      // ⚠ TEETH: the mesh really was flipped — every vertex's local Y negated —
      // so this is not passing because nothing moved. ⚠ As a SET of points since
      // 2026-10-20: a fillet now follows its source, so the source's own
      // replacement inside MIRROR rounds the mirrored source again, and the
      // kernel lists the same points in its own order.
      const was = (fillet.primitive as FilletParams).mesh.verts;
      const flippedWas = { verts: was.map((v, i) => (i % 3 === 1 ? -v : v)), tris: [] };
      expect(key(fp.mesh)).toEqual(key(flippedWas));
      // The fillet rebuilt from its MIRRORED source is the mirrored fillet, as
      // a set of points — the source was flipped consistently with it.
      const again = filletSolidMesh(source.primitive, R);
      if (!again.ok) throw new Error("the mirrored source no longer fillets");
      expect(key(again.mesh)).toEqual(key(fp.mesh));

      expect(filletDefects(mirrored, source)).toEqual([]);
      const before = byId(drawing);
      const { drawing: opened, rebuiltFillets } = reopen(drawing);
      expect(rebuiltFillets).toBe(0);
      expect(byId(opened)).toEqual(before);
      expect(opened.modified).toBe(false);
    });
  }
});

/** The stored mesh, put back into the KERNEL's frame — where the old builder left it. */
function intoKernelFrame(p: SolidPrimitive, m: MeshCache): MeshCache {
  const v = m.verts.slice();
  for (let i = 0; i + 2 < v.length; i += 3) {
    if (p.kind === "revolution") {
      // Draft (X, Y, Z) is the kernel's (z, x, y).
      const [X, Y, Z] = [v[i], v[i + 1], v[i + 2]];
      [v[i], v[i + 1], v[i + 2]] = [Y, Z, X];
    } else {
      const s = kernelFrameShift(p);
      v[i] -= s.x;
      v[i + 1] -= s.y;
      v[i + 2] -= s.z;
    }
  }
  return { verts: v, tris: m.tris.slice() };
}

/**
 * What FILLET wrote before 2026-10-03, read off `filletCommand.ts` at
 * 7c7676b3: the kernel's mesh unmoved, the plan cut from the TURNED world faces,
 * and nine fields copied one by one — no `tilt`.
 */
function oldFillet(id: string, src: SolidEntity): SolidEntity {
  const out = filletSolidMesh(src.primitive, R);
  if (!out.ok) throw new Error(`fixture refused: ${out.refusal.key}`);
  const mesh = intoKernelFrame(src.primitive, out.mesh);
  const baseZ = src.elevation ?? 0;
  const world = meshFaces(mesh, src.at, baseZ, src.rotation ?? 0);
  return {
    id,
    type: "solid",
    layerId: src.layerId,
    color: src.color,
    linetype: src.linetype,
    lineweight: src.lineweight,
    elevation: src.elevation,
    at: { ...src.at },
    rotation: src.rotation ?? 0,
    primitive: {
      kind: "fillet",
      sourceId: src.id,
      radius: R,
      mesh,
      plan: featureEdges(world, { x: 0, y: 0, z: 1 }).map((edge) =>
        edge.map((q) => ({ x: q.x - src.at.x, y: q.y - src.at.y })),
      ),
    },
  };
}

/** An old file: `src` consumed by its pre-fix fillet. */
function oldPair(drawing: Drawing, p: SolidPrimitive, extra: Partial<SolidEntity>): { src: SolidEntity; fillet: SolidEntity } {
  const src = addSolid(drawing, p, { ...extra, material: "steel", transparency: 30 });
  const id = drawing.nextId();
  const fillet = oldFillet(id, src);
  drawing.replace({ ...src, consumedBy: id });
  drawing.add(fillet);
  return { src: { ...src, consumedBy: id }, fillet };
}

const bounds = (pts: { x: number; y: number; z?: number }[]) => {
  const ax = (k: "x" | "y" | "z") => pts.map((q) => q[k] ?? 0);
  return (["x", "y", "z"] as const).flatMap((k) => [Math.min(...ax(k)), Math.max(...ax(k))]);
};

describe("⛔⛔ an OLD file's fillets are rebuilt — and its correct ones left alone", () => {
  for (const p of KINDS) {
    it(`${label(p)}: turned 37°, tilted, and the untouched control`, () => {
      const drawing = new Drawing("old", "OLD");
      const turned = oldPair(drawing, p, { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 4 });
      const tilted = oldPair(drawing, p, { at: pt(-60, 20), rotation: 0, tilt: TILT });
      const control = oldPair(drawing, p, { at: pt(0, -80), rotation: 0, elevation: 7 });

      const { drawing: opened, rebuiltFillets } = reopen(drawing);
      // The turned one's plan, the tilted one's tilt — and the control only
      // where its MESH was misplaced, which is the wedge and the revolution.
      expect(rebuiltFillets).toBe(MISPLACED(p) ? 3 : 2);

      for (const { src, fillet } of [turned, tilted, ...(MISPLACED(p) ? [control] : [])]) {
        const got = opened.get(fillet.id) as SolidEntity;
        const fp = got.primitive as FilletParams;
        // ⚠ What the command builds TODAY from the same source and radius.
        const today = filletSolidMesh(src.primitive, R);
        if (!today.ok) throw new Error("refused");
        expect(fp.mesh).toEqual(today.mesh);
        expect(fp.plan).toEqual(chamferPlan(today.mesh));
        expect(fp).toMatchObject({ kind: "fillet", sourceId: src.id, radius: R });
        // The fields the old builder dropped come back from the source; the
        // ones it kept are as they were.
        expect(got.tilt).toEqual(src.tilt);
        expect(got.material).toBe("steel");
        expect(got.transparency).toBe(30);
        expect(got.at).toEqual(fillet.at);
        expect(got.rotation).toBe(fillet.rotation);
        expect(got.elevation).toBe(fillet.elevation);
        // And it stands where its source does, in plan and in 3D.
        const source = opened.get(src.id) as SolidEntity;
        const [a, b] = [bounds(solidFootprint(got.at, got.rotation, fp).flat()), bounds(solidFootprint(source.at, source.rotation, source.primitive, 1e-4).flat())];
        const [c, d] = [bounds(solidFacesOf(got).flat()), bounds(solidFacesOf(source, 1e-4).flat())];
        for (let i = 0; i < 4; i++) expect(Math.abs(a[i] - b[i]), `plan side ${i}`).toBeLessThan(5 * R);
        for (let i = 0; i < 6; i++) expect(Math.abs(c[i] - d[i]), `3D side ${i}`).toBeLessThan(5 * R);
      }
      if (!MISPLACED(p)) {
        // ⚠ The control: an old fillet that was never wrong opens exactly as saved.
        expect(JSON.parse(JSON.stringify(opened.get(control.fillet.id)))).toEqual(JSON.parse(JSON.stringify(control.fillet)));
      }
    });
  }

  it("⚠ a fillet inside a BLOCK and on a SHEET is rebuilt too — every reader gets the repair", () => {
    const drawing = new Drawing("old", "OLD");
    const wedge = { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive;
    const scratch = new Drawing("s", "S");
    const { src, fillet } = oldPair(scratch, wedge, { at: pt(0, 0), rotation: 0 });
    drawing.setBlocks([{ id: "B", name: "B", basePoint: pt(0, 0), entities: [src, fillet] }]);
    const layout = drawing.addLayout("Sheet", { width: 420, height: 297 } as never);
    drawing.setActiveSpace(layout.id);
    const sheet = oldPair(drawing, wedge, { at: pt(10, 10), rotation: 0 });
    const { drawing: opened, rebuiltFillets } = reopen(drawing);
    expect(rebuiltFillets).toBe(2);
    const inBlock = opened.blocks().find((b) => b.id === "B")!.entities.find((e) => e.id === fillet.id) as SolidEntity;
    expect(filletDefects(inBlock, src)).toEqual([]);
    const onSheet = opened.everyEntity().find((e) => e.id === sheet.fillet.id) as SolidEntity;
    expect(opened.spaceOf(sheet.fillet.id)).toBe(layout.id);
    expect(filletDefects(onSheet, sheet.src)).toEqual([]);
  });

  it("⚠⚠ PINNED: an old build's MIRRORED extrusion fillet — mesh never flipped — is NOT seen", async () => {
    // Before fix/066-mirror-solids, MIRROR carried a fillet's frame across and
    // flipped its source's loop, and left the fillet's MESH as it was. On a
    // chiral profile that is a fillet of the wrong hand, sitting outside its own
    // source. `filletRepair.ts` says why the detector was not widened for it;
    // this goes red the day it is, and says so.
    const L = {
      kind: "extrusion",
      profileId: "p",
      loop: [pt(0, 0), pt(12, 0), pt(12, 3), pt(4, 3), pt(4, 9), pt(0, 9)],
      height: 5,
    } as SolidPrimitive;
    const { drawing, session } = harness();
    const src = addSolid(drawing, L, { at: pt(100, 50), rotation: (37 * Math.PI) / 180 });
    const fillet = await filletNow(drawing, session, src);
    const source = drawing.get(src.id) as SolidEntity;
    const flipped = mirrorEntity(fillet, pt(0, 0), pt(3, 7)) as SolidEntity;
    // ⚠ The SOURCE first: a fillet follows its source since 2026-10-20, so
    // replacing the source after would round it again and heal the very state
    // this pins. What an old build SAVED is what is being built here.
    drawing.replace(mirrorEntity(source, pt(0, 0), pt(3, 7)));
    drawing.replace({ ...flipped, primitive: fillet.primitive });
    const old = drawing.get(fillet.id) as SolidEntity;
    const mirroredSource = drawing.get(src.id) as SolidEntity;
    // It IS wrong: rebuilt from its own source it would be the other hand.
    const again = filletSolidMesh(mirroredSource.primitive, R);
    if (!again.ok) throw new Error("refused");
    const pts = (m: MeshCache) =>
      new Set(Array.from({ length: m.verts.length / 3 }, (_, i) => m.verts.slice(3 * i, 3 * i + 3).map((v) => v.toFixed(6)).join(",")));
    const [want, have] = [pts(again.mesh), pts((old.primitive as FilletParams).mesh)];
    expect([...have].filter((k) => !want.has(k)).length).toBeGreaterThan(have.size / 4);
    // ...and nothing on OPEN says so.
    expect(filletDefects(old, mirroredSource)).toEqual([]);
    expect(reopen(drawing).rebuiltFillets).toBe(0);
  });

  it("⚠ a fillet whose source is gone is still repaired where it can be: its plan, from its own mesh", () => {
    const drawing = new Drawing("old", "OLD");
    const { src, fillet } = oldPair(drawing, KINDS[0], { at: pt(100, 50), rotation: (37 * Math.PI) / 180 });
    drawing.remove([src.id]);
    const { drawing: opened, rebuiltFillets } = reopen(drawing);
    expect(rebuiltFillets).toBe(1);
    const got = opened.get(fillet.id) as SolidEntity;
    expect((got.primitive as FilletParams).mesh).toEqual((fillet.primitive as FilletParams).mesh);
    expect((got.primitive as FilletParams).plan).toEqual(chamferPlan((fillet.primitive as FilletParams).mesh));
  });

  it("⚠ the drafter's own edits since are kept: a moved, raised, 3D-turned old fillet keeps where it was put", () => {
    const drawing = new Drawing("old", "OLD");
    const wedge = { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive;
    const { src, fillet } = oldPair(drawing, wedge, { at: pt(0, 0), rotation: 0, elevation: 5, tilt: TILT });
    // Moved and turned in 3D on its own: a tilt of its own, elevation cleared.
    const mine = { ...fillet, at: pt(30, 30), elevation: undefined, tilt: tiltAbout({ x: 0, y: 0, z: 1 }, 0.3), color: "#00ff00" };
    drawing.replace(mine);
    const { drawing: opened, rebuiltFillets } = reopen(drawing);
    expect(rebuiltFillets).toBe(1);
    const got = opened.get(fillet.id) as SolidEntity;
    expect(got.at).toEqual(pt(30, 30));
    expect(got.elevation).toBeUndefined();
    expect(got.tilt).toEqual(mine.tilt);
    expect(got.color).toBe("#00ff00");
    expect(got.tilt).not.toEqual(src.tilt);
  });
});
