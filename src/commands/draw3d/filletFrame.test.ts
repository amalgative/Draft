import { describe, expect, it } from "vitest";
import { filletSolidCommand } from "./filletCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import { profilePoint, solidFootprint, tiltAbout, type FilletParams, type SolidPrimitive } from "../../engine/scene/solid";
import { pt } from "../../engine/geometry/vec";
import { serialize, deserialize } from "../../io/amdr";

/**
 * FILLET on a solid, driven through a real session, asking ONE question: does
 * the rounded body stand where its source stood — in plan, in 3D, raised,
 * turned and tilted?
 *
 * ⚠⚠ Two defects lived here until 2026-10-03, both invisible to every volume:
 * the plan was derived from the already-turned world faces and then turned
 * AGAIN by `solidFootprint` (a box at 90° drew its outline at 180°, which for a
 * 40 × 30 box is the unrotated outline), and the result was built field by
 * field with no `tilt`, so a tilted box came back upright. The 0° case is the
 * CONTROL: it passed with both defects, and is here to say so.
 *
 * ⚠ The allowance is `fillet`'s derived one (`engine/scene/filletFrame.test.ts`):
 * a round pulls a side in by at most r/sin(θ/2), θ the sharpest edge.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { drawing, session, echoes };
}

function add(drawing: Drawing, primitive: SolidPrimitive, extra: Partial<SolidEntity> = {}): SolidEntity {
  const solid: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive,
    ...extra,
  };
  drawing.add(solid);
  return solid;
}

/** Select `src`, run FILLET, type the radius: the rounded body it made. */
async function fillet(drawing: Drawing, session: CommandSession, src: SolidEntity, radius: number): Promise<SolidEntity> {
  drawing.setSelection([src.id]);
  const running = session.run(filletSolidCommand);
  await settle();
  session.submitText(String(radius));
  await settle();
  await settle();
  await running;
  const made = [...drawing.all()].find(
    (e): e is SolidEntity => e.type === "solid" && !e.consumedBy && e.primitive.kind === "fillet",
  );
  if (!made) throw new Error("no filleted solid");
  return made;
}

const BOX = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;
const RIGHT_ANGLES = Math.PI / 2;
const R = 2;

type Box = number[];
const bounds3 = (faces: { x: number; y: number; z: number }[][]): Box => {
  const pts = faces.flat();
  return [
    Math.min(...pts.map((q) => q.x)),
    Math.max(...pts.map((q) => q.x)),
    Math.min(...pts.map((q) => q.y)),
    Math.max(...pts.map((q) => q.y)),
    Math.min(...pts.map((q) => q.z)),
    Math.max(...pts.map((q) => q.z)),
  ];
};
const bounds2 = (loops: { x: number; y: number }[][]): Box => bounds3(loops.map((l) => l.map((q) => ({ ...q, z: 0 })))).slice(0, 4);

/** `got` inside `src`, within `allow` of each side, and centred on it. */
function expectLandsOn(got: Box, src: Box, allow: number, what: string): void {
  const slack = 1e-3;
  for (let i = 0; i < got.length; i++) {
    const inward = i % 2 === 0 ? got[i] - src[i] : src[i] - got[i];
    expect(inward, `${what}, side ${i}: ${got[i]} against ${src[i]}`).toBeGreaterThanOrEqual(-slack);
    expect(inward, `${what}, side ${i}: ${got[i]} against ${src[i]}`).toBeLessThanOrEqual(allow);
  }
  for (let a = 0; a < got.length; a += 2) {
    const off = Math.abs((got[a] + got[a + 1]) / 2 - (src[a] + src[a + 1]) / 2);
    expect(off, `${what}, centre on axis ${a / 2}`).toBeLessThanOrEqual(allow / 2);
  }
}

/** The filleted body against its source: plan outline and 3D extent. */
function expectInPlace(src: SolidEntity, made: SolidEntity, sharpest: number, radius = R): void {
  const allow = radius / Math.sin(sharpest / 2);
  expectLandsOn(
    bounds2(solidFootprint(made.at, made.rotation, made.primitive)),
    bounds2(solidFootprint(src.at, src.rotation, src.primitive, 1e-4)),
    allow,
    "plan",
  );
  expectLandsOn(bounds3(solidFacesOf(made)), bounds3(solidFacesOf(src, 1e-4)), allow, "3D");
}

describe("FILLET: the rounded body stands where its source stood", () => {
  for (const deg of [0, 90, 37]) {
    it(`a box turned ${deg}°${deg === 0 ? " (the control: it passed before the fix)" : ""}`, async () => {
      const { drawing, session } = harness();
      const src = add(drawing, BOX, { at: pt(100, 50), rotation: (deg * Math.PI) / 180 });
      const made = await fillet(drawing, session, src, R);
      expect(made.rotation).toBeCloseTo(src.rotation, 12);
      expectInPlace(src, made, RIGHT_ANGLES);
    });
  }

  it("⚠⚠ the plan is cached LOCAL: unturned, whatever the entity's rotation", async () => {
    const { drawing, session } = harness();
    const src = add(drawing, BOX, { at: pt(100, 50), rotation: Math.PI / 2 });
    const made = await fillet(drawing, session, src, R);
    // Length 40 runs along LOCAL x — so the cached plan is 40 across in x and
    // 30 in y, about the base point, and `solidFootprint` turns it.
    const [x0, x1, y0, y1] = bounds2((made.primitive as FilletParams).plan);
    expect([x0, x1, y0, y1].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([-20, 20, -15, 15]);
  });

  it("an ELEVATED box keeps its elevation, and its body sits on it", async () => {
    const { drawing, session } = harness();
    const src = add(drawing, BOX, { at: pt(-30, 12), rotation: 0.4, elevation: 10 });
    const made = await fillet(drawing, session, src, R);
    expect(made.elevation).toBe(10);
    const [, , , , z0, z1] = bounds3(solidFacesOf(made));
    expect(z0).toBeCloseTo(10, 9);
    expect(z1).toBeCloseTo(30, 9);
    expectInPlace(src, made, RIGHT_ANGLES);
  });

  it("⚠⚠ a TILTED box stays tilted — the tilt is carried, and the body is where the tilted box was", async () => {
    const { drawing, session } = harness();
    const tilt = tiltAbout({ x: 1, y: 0.3, z: 0 }, 0.6);
    const src = add(drawing, BOX, { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 5, tilt });
    const made = await fillet(drawing, session, src, R);
    expect(made.tilt).toEqual(tilt);
    expectInPlace(src, made, RIGHT_ANGLES);
  });

  it("⚠ every field of the source is carried but the two that describe its CONSUMPTION", async () => {
    const { drawing, session } = harness();
    const src = add(drawing, BOX, {
      at: pt(5, 6),
      rotation: 0.3,
      elevation: 2,
      tilt: tiltAbout({ x: 0, y: 1, z: 0 }, 0.2),
      color: "#ff0000",
      material: "steel",
      transparency: 40,
      thickness: 3,
    });
    const made = await fillet(drawing, session, src, R);
    const { id: _a, primitive: _b, ...kept } = src;
    const { id: _c, primitive: _d, ...got } = made;
    expect(got).toEqual(kept);
    expect(made.consumedBy).toBeUndefined();
    expect(made.hidden).toBeUndefined();
    // The source, meanwhile, is consumed BY the result.
    expect((drawing.get(src.id) as SolidEntity).consumedBy).toBe(made.id);
  });

  it("⚠⚠ a WEDGE, turned and raised, lands on its source — not (L/2, W/2) off it", async () => {
    const { drawing, session } = harness();
    const wedge = { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive;
    const src = add(drawing, wedge, { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 4 });
    const made = await fillet(drawing, session, src, R);
    expectInPlace(src, made, Math.atan2(20, 40));
  });

  it("⚠⚠ a REVOLUTION, turned and raised, lies on its side as its source does — not stood on end", async () => {
    const { drawing, session } = harness();
    const tube = {
      kind: "revolution",
      profileId: "p",
      section: [
        [0, 3],
        [10, 3],
        [10, 6],
        [0, 6],
      ].map(([t, r]) => profilePoint({ alongAxis: t, outFromAxis: r })),
    } as SolidPrimitive;
    const src = add(drawing, tube, { at: pt(100, 50), rotation: (37 * Math.PI) / 180, elevation: 4 });
    const made = await fillet(drawing, session, src, 1);
    expectInPlace(src, made, RIGHT_ANGLES, 1);
  });
});

describe("FILLET: a SAVED body is stored, and rebuilt on OPEN only when it is wrong", () => {
  /**
   * ⚠⚠ **Re-aimed 2026-10-03, when "Rebuild on open" was chosen.** This pinned
   * that OPEN gave back a fillet's mesh and plan verbatim, wrong or not, so that
   * a load-time repair would be a decision rather than an accident. The decision
   * was made (`engine/scene/filletRepair.ts`), so the pin now holds both halves
   * of it: a CORRECT fillet is still stored and returned untouched — its bytes
   * are the drafter's — and a WRONG one, here a plan turned the pre-fix way, is
   * rebuilt from its source. `io/filletRebuildOnOpen.test.ts` has the census.
   */
  it("a CORRECT fillet opens with exactly the mesh and plan it was saved with", async () => {
    const { drawing, session } = harness();
    const src = add(drawing, BOX, { at: pt(100, 50), rotation: Math.PI / 2 });
    const made = await fillet(drawing, session, src, R);
    const p = made.primitive as FilletParams;
    const { drawing: back, rebuiltFillets } = deserialize(JSON.parse(JSON.stringify(serialize(drawing))), "d2");
    expect(rebuiltFillets).toBe(0);
    const opened = back.get(made.id) as SolidEntity;
    expect((opened.primitive as FilletParams).plan).toEqual(p.plan);
    expect((opened.primitive as FilletParams).mesh).toEqual(p.mesh);
  });

  it("⚠ a plan turned the pre-fix way is REBUILT, and the drawing's plan stands where its box does", async () => {
    const { drawing, session } = harness();
    const src = add(drawing, BOX, { at: pt(100, 50), rotation: Math.PI / 2 });
    const made = await fillet(drawing, session, src, R);
    const p = made.primitive as FilletParams;
    // The pre-fix plan: the local one turned by the rotation, cached, and then
    // turned again by `solidFootprint` on every read.
    const turned = p.plan.map((loop) => loop.map((q) => ({ x: -q.y, y: q.x })));
    drawing.replace({ ...made, primitive: { ...p, plan: turned } });
    const { drawing: back, rebuiltFillets } = deserialize(JSON.parse(JSON.stringify(serialize(drawing))), "d2");
    expect(rebuiltFillets).toBe(1);
    const opened = back.get(made.id) as SolidEntity;
    expect((opened.primitive as FilletParams).plan).not.toEqual(turned);
    expectInPlace(back.get(src.id) as SolidEntity, opened, RIGHT_ANGLES);
  });
});
