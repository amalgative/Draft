import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { boxCommand } from "./boxCommand";
import { wedgeCommand } from "./wedgeCommand";
import { cylinderCommand } from "./cylinderCommand";
import { coneCommand } from "./coneCommand";
import { lineCommand } from "../draw/line";
import { circleCommand } from "../draw/circle";
import { rectangleCommand } from "../draw/polyline";
import { solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import type { Point } from "../../engine/geometry/vec";
import type { Point3 } from "../../engine/geometry/plane";
import { worldPathsOf } from "../../engine/render3d/wireframe";
import { mappedDefect, signedVolume } from "../../engine/geometry/__fixtures__/solidOracle";
import { rotatedAboutX, rotatedAboutY, rotatedAboutZ, ucsFrame, withOrigin, WORLD_UCS, type Ucs } from "../../engine/scene/ucs";
import { fmtLen } from "../format";
import { t } from "../../i18n/t";

/**
 * §16.10's ALTERNATIVE ENTRY MODES — BOX's **Center**, **Cube** and
 * **Length**; CYLINDER's and CONE's **3P**, **2P** and **Ttr** base circles.
 *
 * Each mode is an input convenience, not a new shape: the body it makes is one
 * the default flow can also make. So the oracle for every mode is twofold —
 * numbers written by hand (position, sides, radius, volume), and on a UCS that
 * is moved, tilted and turned in its plane, the same answers typed on the
 * WORLD UCS carried by that UCS's own frame (`carry`), compared as world
 * geometry (`mappedDefect`), as `profileSolidsOnPlane.test.ts` does for the
 * default flows. "A UCS is an input convention" (§16.3).
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

type H = ReturnType<typeof harness>;
function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (s) => echoes.push(s),
  });
  return { drawing, session, echoes };
}

/** Run `cmd` with these answers; whatever it is still asking afterwards is cancelled. */
async function drive(h: H, cmd: CommandDef, lines: readonly string[]) {
  const running = h.session.run(cmd);
  for (const l of lines) {
    await settle();
    h.session.submitText(l);
  }
  await settle();
  await settle();
  h.session.cancel();
  await settle();
  await running;
}

const solids = (d: Drawing): SolidEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid");
const only = (d: Drawing): SolidEntity => {
  const s = solids(d);
  if (s.length !== 1) throw new Error(`expected one solid, found ${s.length}`);
  return s[0]!;
};

/** The 30° roof, lifted to (2, 3, 4). */
const ROOF: Ucs = withOrigin(rotatedAboutX(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 4 });
/** A compound tilt turned 0.5 rad within its plane — the frame that tells the plane's axes from the UCS's. */
const SKEW: Ucs = { ...rotatedAboutZ(rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), 0.5), origin: { x: 2, y: 3, z: 4 } };
/** A plan UCS turned 30° and moved — no tilt at all. */
const PLAN30: Ucs = withOrigin(rotatedAboutZ(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 0 });
const FRAMES: { name: string; u: Ucs }[] = [
  { name: "the 30° roof", u: ROOF },
  { name: "a compound tilt turned in its plane", u: SKEW },
  { name: "a plan UCS turned 30°", u: PLAN30 },
];

/** A UCS point, with a Z along the UCS's normal, in the world. */
const carry = (u: Ucs) => (q: Point3): Point3 => {
  const f = ucsFrame(u);
  const o = u.origin;
  return {
    x: o.x + f.x.x * q.x + f.y.x * q.y + f.z.x * q.z,
    y: o.y + f.x.y * q.x + f.y.y * q.y + f.z.y * q.z,
    z: o.z + f.x.z * q.x + f.y.z * q.y + f.z.z * q.z,
  };
};

async function inFrame(u: Ucs, run: (h: H) => Promise<void>): Promise<H> {
  const h = harness();
  h.drawing.setUcs(u);
  await run(h);
  return h;
}

const box = (e: SolidEntity) => e.primitive as { kind: "box"; length: number; width: number; height: number };
const round = (e: SolidEntity) => e.primitive as { kind: string; radius: number; height: number; topRadius?: number };
const near = (p: Point, q: Point) => {
  expect(p.x).toBeCloseTo(q.x, 9);
  expect(p.y).toBeCloseTo(q.y, 9);
};
const paths = (e: Entity) => worldPathsOf(e, 0.01);

/** A point of the world in the UCS's own X, Y and Z (`carry`'s inverse). */
const intoUcs = (u: Ucs) => (q: Point3): Point3 => {
  const f = ucsFrame(u);
  const d = { x: q.x - u.origin.x, y: q.y - u.origin.y, z: q.z - u.origin.z };
  const dot = (a: Point3) => d.x * a.x + d.y * a.y + d.z * a.z;
  return { x: dot(f.x), y: dot(f.y), z: dot(f.z) };
};
/** A solid's extent in the UCS's own axes, rounded to 1e-9 so it compares exactly. */
const extent = (e: Entity, u: Ucs) => {
  const pts = solidFacesOf(e as SolidEntity).flat().map(intoUcs(u));
  const r = (v: number) => Math.round(v * 1e9) / 1e9 + 0;
  const of = (k: "x" | "y" | "z") => [r(Math.min(...pts.map((q) => q[k]))), r(Math.max(...pts.map((q) => q[k])))];
  return { x: of("x"), y: of("y"), z: of("z") };
};
const EXTENT = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => ({
  x: [x0, x1],
  y: [y0, y1],
  z: [z0, z1],
});
/** The UCS X of a wedge's top edge — its high end, §16.10's "first corner". */
const ridgeX = (e: Entity, u: Ucs) => {
  const pts = solidFacesOf(e as SolidEntity).flat().map(intoUcs(u));
  const top = Math.max(...pts.map((q) => q.z));
  const xs = pts.filter((q) => q.z > top - 1e-9).map((q) => Math.round(q.x * 1e9) / 1e9 + 0);
  return [...new Set(xs)];
};

// ── BOX ──────────────────────────────────────────────────────────────────

describe("BOX Center, Cube and Length (§16.10)", () => {
  it("offers Center at the first prompt, and Cube and Length at the second", async () => {
    const h = harness();
    const running = h.session.run(boxCommand);
    await settle();
    expect(h.session.keywords).toEqual(["Center"]);
    h.session.submitText("1,2");
    await settle();
    expect(h.session.keywords).toEqual(["Cube", "Length"]);
    h.session.cancel();
    await running;
  });

  it("Center: the point is the box's MIDDLE in 3D — half of it below the plane — and the corner is a corner of its footprint", async () => {
    // Owner, 2026-10-19: "Centre in 3D". Until then the point was the centre
    // of the BASE, which sat on the plane: Z 3 to 7 here.
    const h = harness();
    h.drawing.currentElevation = 3;
    await drive(h, boxCommand, ["Center", "5,5", "8,7", "4"]);
    const b = only(h.drawing);
    near(b.at, { x: 5, y: 5 });
    expect(box(b)).toMatchObject({ length: 6, width: 4, height: 4 });
    expect(b.rotation).toBe(0);
    expect(b.elevation).toBe(1);
    expect(extent(b, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, 1, 5));
    expect(signedVolume(solidFacesOf(b))).toBeCloseTo(96, 9);
  });

  it("Center: the prompt says CENTER, not base center", async () => {
    const h = harness();
    const running = h.session.run(boxCommand);
    await settle();
    h.session.submitText("Center");
    await settle();
    expect(h.session.prompt).toContain(t("solid.prompt.center"));
    expect(h.session.prompt).not.toContain(t("solid.prompt.baseCenter"));
    h.session.cancel();
    await running;
  });

  it("Center: a base that lands at Z 0 carries no elevation field, as every solid at Z 0 does", async () => {
    const h = harness();
    h.drawing.currentElevation = 2;
    await drive(h, boxCommand, ["Center", "5,5", "8,7", "4"]);
    const b = only(h.drawing);
    expect("elevation" in b).toBe(false);
    expect(extent(b, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, 0, 4));
  });

  it("Center: a typed NEGATIVE height makes the same centred box, stored positive", async () => {
    const h = harness();
    await drive(h, boxCommand, ["Center", "5,5", "8,7", "-4"]);
    const b = only(h.drawing);
    expect(box(b)).toMatchObject({ length: 6, width: 4, height: 4 });
    expect(b.elevation).toBe(-2);
    expect(extent(b, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, -2, 2));
  });

  it("Center: a corner on the far side of the centre makes the same box", async () => {
    const h = harness();
    await drive(h, boxCommand, ["Center", "5,5", "2,3", "4"]);
    near(only(h.drawing).at, { x: 5, y: 5 });
    expect(box(only(h.drawing))).toMatchObject({ length: 6, width: 4, height: 4 });
  });

  it("Cube from a corner: one length, every side, and no height prompt", async () => {
    const h = harness();
    const running = h.session.run(boxCommand);
    for (const l of ["1,2", "Cube", "3"]) {
      await settle();
      h.session.submitText(l);
    }
    await running;
    const b = only(h.drawing);
    near(b.at, { x: 2.5, y: 3.5 });
    expect(box(b)).toMatchObject({ length: 3, width: 3, height: 3 });
    expect(signedVolume(solidFacesOf(b))).toBeCloseTo(27, 9);
  });

  it("Cube: a TYPED negative runs back along X and Y, and still stands up", async () => {
    const h = harness();
    await drive(h, boxCommand, ["1,2", "Cube", "-3"]);
    near(only(h.drawing).at, { x: -0.5, y: 0.5 });
    expect(box(only(h.drawing))).toMatchObject({ length: 3, width: 3, height: 3 });
  });

  it("Cube about a centre: centred in all three directions", async () => {
    const h = harness();
    await drive(h, boxCommand, ["Center", "5,5", "Cube", "4"]);
    near(only(h.drawing).at, { x: 5, y: 5 });
    expect(box(only(h.drawing))).toMatchObject({ length: 4, width: 4, height: 4 });
    expect(extent(only(h.drawing), WORLD_UCS)).toEqual(EXTENT(3, 7, 3, 7, -2, 2));
  });

  it("Length: length along X, width along Y, then the height", async () => {
    const h = harness();
    await drive(h, boxCommand, ["1,2", "Length", "6", "4", "5"]);
    const b = only(h.drawing);
    near(b.at, { x: 4, y: 4 });
    expect(box(b)).toMatchObject({ length: 6, width: 4, height: 5 });
    expect(signedVolume(solidFacesOf(b))).toBeCloseTo(120, 9);
  });

  it("Length: a typed negative length runs back along X; the width is unaffected", async () => {
    const h = harness();
    await drive(h, boxCommand, ["1,2", "Length", "-6", "4", "5"]);
    near(only(h.drawing).at, { x: -2, y: 4 });
    expect(box(only(h.drawing))).toMatchObject({ length: 6, width: 4, height: 5 });
  });

  it("Length about a centre: the sides AND the height are centred on it", async () => {
    const h = harness();
    await drive(h, boxCommand, ["Center", "5,5", "Length", "6", "4", "3"]);
    near(only(h.drawing).at, { x: 5, y: 5 });
    expect(box(only(h.drawing))).toMatchObject({ length: 6, width: 4, height: 3 });
    expect(extent(only(h.drawing), WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, -1.5, 1.5));
  });

  describe("on a UCS moved, tilted and turned in its plane: the World answers, carried", () => {
    const CASES: { name: string; answers: string[]; volume: number }[] = [
      { name: "Center", answers: ["Center", "5,5", "8,7", "4"], volume: 96 },
      { name: "Cube", answers: ["1,2", "Cube", "3"], volume: 27 },
      { name: "Center Cube", answers: ["Center", "5,5", "Cube", "4"], volume: 64 },
      { name: "Length", answers: ["1,2", "Length", "6", "4", "5"], volume: 120 },
      { name: "Center Length, negative", answers: ["Center", "5,5", "Length", "-6", "4", "3"], volume: 72 },
    ];
    for (const { name: frame, u } of FRAMES) {
      for (const c of CASES) {
        it(`${c.name}, on ${frame}`, async () => {
          const flat = await inFrame(WORLD_UCS, (h) => drive(h, boxCommand, c.answers));
          const got = await inFrame(u, (h) => drive(h, boxCommand, c.answers));
          const body = only(got.drawing);
          expect(mappedDefect(only(flat.drawing), body, carry(u), { reflection: false, curved: false })).toBeNull();
          expect(signedVolume(solidFacesOf(body))).toBeCloseTo(c.volume, 9);
        });
      }
    }

    it("⚠ Length's sides run along the UCS's OWN X and Y, stated by hand: 6 along X on a plan UCS turned 30°", async () => {
      // The oracle above runs the same code on both sides, so a mutant that laid
      // the sides along the PLANE's axes would agree with itself. This one says
      // where the far corner is without asking the command.
      const got = await inFrame(PLAN30, (h) => drive(h, boxCommand, ["0,0", "Length", "6", "4", "1"]));
      const xs = solidFacesOf(only(got.drawing)).flat();
      const toUcs = (q: Point3) => {
        const f = ucsFrame(PLAN30);
        const d = { x: q.x - PLAN30.origin.x, y: q.y - PLAN30.origin.y, z: q.z - PLAN30.origin.z };
        return { x: d.x * f.x.x + d.y * f.x.y + d.z * f.x.z, y: d.x * f.y.x + d.y * f.y.y + d.z * f.y.z };
      };
      const local = xs.map(toUcs);
      expect(Math.min(...local.map((q) => q.x))).toBeCloseTo(0, 9);
      expect(Math.max(...local.map((q) => q.x))).toBeCloseTo(6, 9);
      expect(Math.min(...local.map((q) => q.y))).toBeCloseTo(0, 9);
      expect(Math.max(...local.map((q) => q.y))).toBeCloseTo(4, 9);
    });

    for (const { name: frame, u } of FRAMES) {
      it(`⚠ Center's middle IS the picked point on ${frame}, at ELEV 1 — stated by hand in the UCS`, async () => {
        // The carried oracle runs the centring on both sides, so a mutant that
        // left the box standing on the plane, or lowered it along the WORLD Z
        // rather than the plane's normal, could agree with itself; this says
        // where the box is without asking the command. ELEV 1 on a UCS whose
        // origin is lifted off its plane: the middle is the CONSTRUCTION
        // plane's, not the UCS XY plane's.
        const got = await inFrame(u, async (h) => {
          h.drawing.currentElevation = 1;
          await drive(h, boxCommand, ["Center", "5,5", "8,7", "4"]);
        });
        expect(extent(only(got.drawing), u)).toEqual(EXTENT(2, 8, 3, 7, -1, 3));
      });
    }
  });

  describe("refusals", () => {
    it("a zero Cube length is refused with a reason and re-asked", async () => {
      const h = harness();
      const running = h.session.run(boxCommand);
      for (const l of ["1,2", "Cube", "0"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      expect(h.echoes).toContain(t("box.validate.lengthNonZero"));
      expect(solids(h.drawing)).toEqual([]);
      expect(h.session.pendingKind).toBe("distance");
      h.session.submitText("2");
      await running;
      expect(box(only(h.drawing))).toMatchObject({ length: 2, width: 2, height: 2 });
    });

    it("a zero Length length, and a zero width, are each refused with a reason", async () => {
      const h = harness();
      await drive(h, boxCommand, ["1,2", "Length", "0", "6", "0", "4", "5"]);
      expect(h.echoes).toContain(t("box.validate.lengthNonZero"));
      expect(h.echoes).toContain(t("box.validate.widthNonZero"));
      expect(box(only(h.drawing))).toMatchObject({ length: 6, width: 4, height: 5 });
    });

    it("Center with a corner sharing the centre's X is refused, and nothing is made", async () => {
      const h = harness();
      await drive(h, boxCommand, ["Center", "5,5", "5,9", "4"]);
      expect(h.echoes).toContain(t("box.refuse.cornersAlike"));
      expect(solids(h.drawing)).toEqual([]);
    });
  });

  describe("live preview", () => {
    it("Center previews the base rectangle centred on the centre, through the cursor", async () => {
      const h = harness();
      const running = h.session.run(boxCommand);
      for (const l of ["Center", "5,5"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove({ x: 8, y: 7 });
      const [ring] = h.session.ghost.paths(0.01).lines.filter((l) => l.length === 5);
      const xs = ring!.map((q) => q.x);
      const ys = ring!.map((q) => q.y);
      expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([2, 8, 3, 7]);
      h.session.cancel();
      await running;
    });

    it("Center's height is the WHOLE height, picked through the shared prompt, and the commit is the preview", async () => {
      const h = harness();
      const running = h.session.run(boxCommand);
      for (const l of ["Center", "5,5", "8,7"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove3d({ point: { x: 5, y: 5 }, z: 6 });
      const [preview] = h.session.ghost.bodyEntities;
      expect(extent(preview!, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, -3, 3));
      h.session.pointerPick3d({ point: { x: 5, y: 5 }, z: 6 }, null);
      await running;
      expect(box(only(h.drawing))).toMatchObject({ height: 6 });
      expect(paths(only(h.drawing))).toEqual(paths(preview!));
    });

    it("Center's preview on the ROOF is the body it commits, lowered along the roof's normal", async () => {
      const h = harness();
      h.drawing.setUcs(ROOF);
      const running = h.session.run(boxCommand);
      for (const l of ["Center", "5,5", "8,7"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove({ x: 11, y: 5 });
      const [preview] = h.session.ghost.bodyEntities;
      h.session.pointerPick({ x: 11, y: 5 }, null);
      await running;
      const made = only(h.drawing);
      const { x, y, z } = extent(made, ROOF);
      expect({ x, y }).toEqual({ x: [2, 8], y: [3, 7] });
      expect(box(made).height).toBeGreaterThan(0);
      expect(z).toEqual([-box(made).height / 2, box(made).height / 2].map((v) => Math.round(v * 1e9) / 1e9 + 0));
      expect(paths(made)).toEqual(paths(preview!));
    });

    it("Cube previews the CUBE at the length under the cursor, and the commit is that preview", async () => {
      const h = harness();
      const running = h.session.run(boxCommand);
      for (const l of ["1,2", "Cube"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove({ x: 5, y: 2 });
      const [preview] = h.session.ghost.bodyEntities;
      expect(preview).toBeDefined();
      h.session.pointerPick({ x: 5, y: 2 }, null);
      await running;
      const made = only(h.drawing);
      expect(box(made)).toMatchObject({ length: 4, width: 4, height: 4 });
      expect(paths(made)).toEqual(paths(preview!));
    });

    it("Length's height is previewed and picked through the shared height prompt", async () => {
      const h = harness();
      const running = h.session.run(boxCommand);
      for (const l of ["1,2", "Length", "6", "4"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      expect(h.session.pendingHeight).toEqual({ base: { x: 4, y: 4 }, baseZ: 0 });
      h.session.pointerMove3d({ point: { x: 4, y: 4 }, z: 7 });
      const [preview] = h.session.ghost.bodyEntities;
      h.session.pointerPick3d({ point: { x: 4, y: 4 }, z: 7 }, null);
      await running;
      expect(box(only(h.drawing))).toMatchObject({ length: 6, width: 4, height: 7 });
      expect(paths(only(h.drawing))).toEqual(paths(preview!));
    });
  });
});

// ── WEDGE ────────────────────────────────────────────────────────────────

const wedge = (e: SolidEntity) => e.primitive as { kind: "wedge"; length: number; width: number; height: number };

/**
 * WEDGE is "As BOX" (§16.10), and since 2026-10-19 it is BOX's flow — owner:
 * "same as BOX". Everything above is asked again of WEDGE, and one thing more:
 * where its HIGH end is, which no box can show (`ridgeX`).
 */
describe("WEDGE Center, Cube and Length (§16.10: As BOX)", () => {
  it("offers Center at the first prompt, and Cube and Length at the second", async () => {
    const h = harness();
    const running = h.session.run(wedgeCommand);
    await settle();
    expect(h.session.keywords).toEqual(["Center"]);
    h.session.submitText("1,2");
    await settle();
    expect(h.session.keywords).toEqual(["Cube", "Length"]);
    h.session.cancel();
    await running;
  });

  it("the default still slopes down from the first corner", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["1,2", "5,4", "3"]);
    expect(ridgeX(only(h.drawing), WORLD_UCS)).toEqual([1]);
    expect(extent(only(h.drawing), WORLD_UCS)).toEqual(EXTENT(1, 5, 2, 4, 0, 3));
  });

  it("Center: the point is the wedge's MIDDLE in 3D, and it slopes down TOWARDS the corner given", async () => {
    const h = harness();
    h.drawing.currentElevation = 3;
    await drive(h, wedgeCommand, ["Center", "5,5", "8,7", "4"]);
    const w = only(h.drawing);
    expect(w.primitive.kind).toBe("wedge");
    near(w.at, { x: 5, y: 5 });
    expect(wedge(w)).toMatchObject({ length: 6, width: 4, height: 4 });
    expect(w.elevation).toBe(1);
    expect(extent(w, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, 1, 5));
    // The corner given is the LOW end; its mirror through the centre is high.
    expect(ridgeX(w, WORLD_UCS)).toEqual([2]);
    expect(signedVolume(solidFacesOf(w))).toBeCloseTo(48, 9);
  });

  it("Center: a corner on the far side of the centre makes the same footprint, sloping the other way", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["Center", "5,5", "2,3", "4"]);
    const w = only(h.drawing);
    expect(extent(w, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, -2, 2));
    expect(ridgeX(w, WORLD_UCS)).toEqual([8]);
  });

  it("Center: a typed NEGATIVE height makes the same centred wedge, stored positive", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["Center", "5,5", "8,7", "-4"]);
    const w = only(h.drawing);
    expect(wedge(w).height).toBe(4);
    expect(extent(w, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, -2, 2));
    expect(ridgeX(w, WORLD_UCS)).toEqual([2]);
  });

  it("Cube from a corner: one length, every side, no height prompt, high at the corner", async () => {
    const h = harness();
    const running = h.session.run(wedgeCommand);
    for (const l of ["1,2", "Cube", "3"]) {
      await settle();
      h.session.submitText(l);
    }
    await running;
    const w = only(h.drawing);
    near(w.at, { x: 2.5, y: 3.5 });
    expect(wedge(w)).toMatchObject({ length: 3, width: 3, height: 3 });
    expect(ridgeX(w, WORLD_UCS)).toEqual([1]);
    expect(signedVolume(solidFacesOf(w))).toBeCloseTo(13.5, 9);
  });

  it("Cube: a TYPED negative runs back along X and Y, still stands up, and is still high at the corner", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["1,2", "Cube", "-3"]);
    const w = only(h.drawing);
    near(w.at, { x: -0.5, y: 0.5 });
    expect(wedge(w)).toMatchObject({ length: 3, width: 3, height: 3 });
    expect(extent(w, WORLD_UCS)).toEqual(EXTENT(-2, 1, -1, 2, 0, 3));
    expect(ridgeX(w, WORLD_UCS)).toEqual([1]);
  });

  it("Cube about a centre: centred in all three directions, sloping down along +X", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["Center", "5,5", "Cube", "4"]);
    const w = only(h.drawing);
    expect(extent(w, WORLD_UCS)).toEqual(EXTENT(3, 7, 3, 7, -2, 2));
    expect(ridgeX(w, WORLD_UCS)).toEqual([3]);
  });

  it("Length: length along X, width along Y, then the height", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["1,2", "Length", "6", "4", "5"]);
    const w = only(h.drawing);
    near(w.at, { x: 4, y: 4 });
    expect(wedge(w)).toMatchObject({ length: 6, width: 4, height: 5 });
    expect(ridgeX(w, WORLD_UCS)).toEqual([1]);
    expect(signedVolume(solidFacesOf(w))).toBeCloseTo(60, 9);
  });

  it("Length: a typed negative length runs back along X, and the wedge slopes down that way", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["1,2", "Length", "-6", "4", "5"]);
    const w = only(h.drawing);
    near(w.at, { x: -2, y: 4 });
    expect(extent(w, WORLD_UCS)).toEqual(EXTENT(-5, 1, 2, 6, 0, 5));
    expect(ridgeX(w, WORLD_UCS)).toEqual([1]);
  });

  it("Length about a centre: the sides AND the height are centred on it", async () => {
    const h = harness();
    await drive(h, wedgeCommand, ["Center", "5,5", "Length", "6", "4", "3"]);
    const w = only(h.drawing);
    expect(extent(w, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, -1.5, 1.5));
    expect(ridgeX(w, WORLD_UCS)).toEqual([2]);
  });

  describe("on a UCS moved, tilted and turned in its plane: the World answers, carried", () => {
    const CASES: { name: string; answers: string[]; volume: number; ridge: number }[] = [
      { name: "Center", answers: ["Center", "5,5", "8,7", "4"], volume: 48, ridge: 2 },
      { name: "Cube", answers: ["1,2", "Cube", "3"], volume: 13.5, ridge: 1 },
      { name: "Center Cube", answers: ["Center", "5,5", "Cube", "4"], volume: 32, ridge: 3 },
      { name: "Length", answers: ["1,2", "Length", "6", "4", "5"], volume: 60, ridge: 1 },
      { name: "Center Length, negative", answers: ["Center", "5,5", "Length", "-6", "4", "3"], volume: 36, ridge: 8 },
    ];
    for (const { name: frame, u } of FRAMES) {
      for (const c of CASES) {
        it(`${c.name}, on ${frame}`, async () => {
          const flat = await inFrame(WORLD_UCS, (h) => drive(h, wedgeCommand, c.answers));
          const got = await inFrame(u, (h) => drive(h, wedgeCommand, c.answers));
          const body = only(got.drawing);
          expect(mappedDefect(only(flat.drawing), body, carry(u), { reflection: false, curved: false })).toBeNull();
          expect(signedVolume(solidFacesOf(body))).toBeCloseTo(c.volume, 9);
          // ⚠ Stated by hand in the UCS's own X: the oracle runs the same code
          // on both sides, so a mutant that lost the half-turn agrees with itself.
          expect(ridgeX(body, u)).toEqual([c.ridge]);
        });
      }

      it(`⚠ Center's middle IS the picked point on ${frame}, at ELEV 1 — stated by hand in the UCS`, async () => {
        const got = await inFrame(u, async (h) => {
          h.drawing.currentElevation = 1;
          await drive(h, wedgeCommand, ["Center", "5,5", "8,7", "4"]);
        });
        expect(extent(only(got.drawing), u)).toEqual(EXTENT(2, 8, 3, 7, -1, 3));
        expect(ridgeX(only(got.drawing), u)).toEqual([2]);
      });
    }

    it("⚠ Length's sides run along the UCS's OWN X and Y, stated by hand: 6 along X on a plan UCS turned 30°", async () => {
      const got = await inFrame(PLAN30, (h) => drive(h, wedgeCommand, ["0,0", "Length", "6", "4", "1"]));
      expect(extent(only(got.drawing), PLAN30)).toEqual(EXTENT(0, 6, 0, 4, 0, 1));
      expect(ridgeX(only(got.drawing), PLAN30)).toEqual([0]);
    });
  });

  describe("refusals", () => {
    it("a zero Cube length is refused with a reason and re-asked", async () => {
      const h = harness();
      const running = h.session.run(wedgeCommand);
      for (const l of ["1,2", "Cube", "0"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      expect(h.echoes).toContain(t("box.validate.lengthNonZero"));
      expect(solids(h.drawing)).toEqual([]);
      expect(h.session.pendingKind).toBe("distance");
      h.session.submitText("2");
      await running;
      expect(wedge(only(h.drawing))).toMatchObject({ kind: "wedge", length: 2, width: 2, height: 2 });
    });

    it("a zero Length length, and a zero width, are each refused with a reason", async () => {
      const h = harness();
      await drive(h, wedgeCommand, ["1,2", "Length", "0", "6", "0", "4", "5"]);
      expect(h.echoes).toContain(t("box.validate.lengthNonZero"));
      expect(h.echoes).toContain(t("box.validate.widthNonZero"));
      expect(wedge(only(h.drawing))).toMatchObject({ kind: "wedge", length: 6, width: 4, height: 5 });
    });

    it("Center with a corner sharing the centre's X is refused in WEDGE's words, and nothing is made", async () => {
      const h = harness();
      await drive(h, wedgeCommand, ["Center", "5,5", "5,9", "4"]);
      expect(h.echoes).toContain(t("wedge.refuse.cornersAlike"));
      expect(h.echoes).not.toContain(t("box.refuse.cornersAlike"));
      expect(solids(h.drawing)).toEqual([]);
    });

    it("the default's two corners sharing a Y are still refused", async () => {
      const h = harness();
      await drive(h, wedgeCommand, ["1,2", "5,2", "3"]);
      expect(h.echoes).toContain(t("wedge.refuse.cornersAlike"));
      expect(solids(h.drawing)).toEqual([]);
    });
  });

  describe("live preview", () => {
    it("Center previews the footprint centred on the centre, and the RIDGE on the far side from the cursor", async () => {
      const h = harness();
      const running = h.session.run(wedgeCommand);
      for (const l of ["Center", "5,5"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove({ x: 8, y: 7 });
      const lines = h.session.ghost.paths(0.01).lines;
      const ring = lines.find((l) => l.length === 5)!;
      const xs = ring.map((q) => q.x);
      const ys = ring.map((q) => q.y);
      expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([2, 8, 3, 7]);
      // The ridge: a two-point line at the high end, x = 2, across the width.
      const ridge = lines.find((l) => l.length === 2 && l.every((q) => q.x === 2));
      expect(ridge?.map((q) => q.y).sort()).toEqual([3, 7]);
      h.session.cancel();
      await running;
    });

    it("Cube previews the WEDGE at the length under the cursor, and the commit is that preview", async () => {
      const h = harness();
      const running = h.session.run(wedgeCommand);
      for (const l of ["1,2", "Cube"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove({ x: 5, y: 2 });
      const [preview] = h.session.ghost.bodyEntities;
      expect((preview as SolidEntity | undefined)?.primitive.kind).toBe("wedge");
      h.session.pointerPick({ x: 5, y: 2 }, null);
      await running;
      const made = only(h.drawing);
      expect(wedge(made)).toMatchObject({ length: 4, width: 4, height: 4 });
      expect(paths(made)).toEqual(paths(preview!));
    });

    it("Length's width previews the footprint and its ridge; the height is previewed and picked through the shared prompt", async () => {
      const h = harness();
      const running = h.session.run(wedgeCommand);
      for (const l of ["1,2", "Length", "6"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove({ x: 1, y: 6 });
      const ridge = h.session.ghost.paths(0.01).lines.find((l) => l.length === 2 && l.every((q) => q.x === 1));
      expect(ridge?.map((q) => q.y).sort()).toEqual([2, 6]);
      h.session.submitText("4");
      await settle();
      expect(h.session.pendingHeight).toEqual({ base: { x: 4, y: 4 }, baseZ: 0 });
      h.session.pointerMove3d({ point: { x: 4, y: 4 }, z: 7 });
      const [preview] = h.session.ghost.bodyEntities;
      h.session.pointerPick3d({ point: { x: 4, y: 4 }, z: 7 }, null);
      await running;
      expect(wedge(only(h.drawing))).toMatchObject({ length: 6, width: 4, height: 7 });
      expect(paths(only(h.drawing))).toEqual(paths(preview!));
    });

    it("Center's height is the WHOLE height, and the commit is the preview", async () => {
      const h = harness();
      const running = h.session.run(wedgeCommand);
      for (const l of ["Center", "5,5", "8,7"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove3d({ point: { x: 5, y: 5 }, z: 6 });
      const [preview] = h.session.ghost.bodyEntities;
      expect(extent(preview!, WORLD_UCS)).toEqual(EXTENT(2, 8, 3, 7, -3, 3));
      h.session.pointerPick3d({ point: { x: 5, y: 5 }, z: 6 }, null);
      await running;
      expect(paths(only(h.drawing))).toEqual(paths(preview!));
    });
  });
});

// ── CYLINDER and CONE ────────────────────────────────────────────────────

/** Two lines meeting square at the origin, along +X and +Y. */
const CORNER = async (h: H) => {
  await drive(h, lineCommand, ["0,0", "20,0", ""]);
  await drive(h, lineCommand, ["0,0", "0,20", ""]);
};

const ROUND: { name: string; cmd: CommandDef; kind: string; tail: string[] }[] = [
  { name: "CYLINDER", cmd: cylinderCommand, kind: "cylinder", tail: ["10"] },
  { name: "CONE", cmd: coneCommand, kind: "cone", tail: ["10"] },
];

describe("CYLINDER and CONE base circles by 3P, 2P and Ttr (§16.10, §5.3)", () => {
  for (const r of ROUND) {
    describe(r.name, () => {
      it("offers 3P, 2P and Ttr at the base-centre prompt", async () => {
        const h = harness();
        const running = h.session.run(r.cmd);
        await settle();
        expect(h.session.keywords).toEqual(["3P", "2P", "Ttr"]);
        h.session.cancel();
        await running;
      });

      it("3P: the circle through three points", async () => {
        const h = harness();
        await drive(h, r.cmd, ["3P", "6,2", "1,7", "-4,2", ...r.tail]);
        const s = only(h.drawing);
        expect(s.primitive.kind).toBe(r.kind);
        near(s.at, { x: 1, y: 2 });
        expect(round(s).radius).toBeCloseTo(5, 9);
        expect(round(s).height).toBe(10);
      });

      it("2P: the two ends of a diameter", async () => {
        const h = harness();
        await drive(h, r.cmd, ["2P", "1,2", "7,2", ...r.tail]);
        const s = only(h.drawing);
        near(s.at, { x: 4, y: 2 });
        expect(round(s).radius).toBeCloseTo(3, 12);
      });

      it("Ttr: tangent to two lines at a radius, in the corner the picks name", async () => {
        const h = harness();
        await CORNER(h);
        await drive(h, r.cmd, ["Ttr", "5,0", "0,5", "3", ...r.tail]);
        const s = only(h.drawing);
        near(s.at, { x: 3, y: 3 });
        expect(round(s).radius).toBe(3);
      });

      it("Ttr: the SECOND pick chooses as much as the first — two crossing lines, four corners", async () => {
        // ⚠ Added after a mutant that scored both candidates against the FIRST
        // pick alone survived every test above: in a square corner with picks
        // on both arms, the two circles the first pick cannot tell apart tie,
        // and the tie happened to fall on the right one.
        const h = harness();
        await drive(h, lineCommand, ["-20,0", "20,0", ""]);
        await drive(h, lineCommand, ["0,-20", "0,20", ""]);
        await drive(h, r.cmd, ["Ttr", "5,0", "0,-5", "3", ...r.tail]);
        await drive(h, r.cmd, ["Ttr", "-5,0", "0,-5", "3", ...r.tail]);
        const [a, b] = solids(h.drawing);
        near(a!.at, { x: 3, y: -3 });
        near(b!.at, { x: -3, y: -3 });
      });

      it("Ttr: tangent to a line and a CIRCLE, nearest the picks", async () => {
        const h = harness();
        await drive(h, lineCommand, ["-20,0", "20,0", ""]);
        await drive(h, circleCommand, ["0,4", "1"]);
        await drive(h, r.cmd, ["Ttr", "2,0", "1,4", "2", ...r.tail]);
        // On y = 2, and 1 + 2 from (0, 4): x = +√5, the side both picks are on.
        near(only(h.drawing).at, { x: Math.sqrt(5), y: 2 });
        expect(round(only(h.drawing)).radius).toBe(2);
      });
    });
  }

  it("CONE keeps its Top radius after a 3P base", async () => {
    const h = harness();
    await drive(h, coneCommand, ["3P", "6,2", "1,7", "-4,2", "Top radius", "2", "10"]);
    expect(round(only(h.drawing))).toMatchObject({ kind: "cone", topRadius: 2, height: 10 });
    expect(round(only(h.drawing)).radius).toBeCloseTo(5, 9);
  });

  describe("on a UCS moved, tilted and turned in its plane: the World answers, carried", () => {
    for (const { name: frame, u } of FRAMES) {
      for (const r of ROUND) {
        for (const c of [
          { mode: "3P", answers: ["3P", "6,2", "1,7", "-4,2"], radius: 5, setup: async (_h: H) => {} },
          { mode: "2P", answers: ["2P", "1,2", "7,2"], radius: 3, setup: async (_h: H) => {} },
          { mode: "Ttr", answers: ["Ttr", "5,0", "0,5", "3"], radius: 3, setup: CORNER },
        ]) {
          it(`${r.name} ${c.mode}, on ${frame}`, async () => {
            const make = (h: H) => c.setup(h).then(() => drive(h, r.cmd, [...c.answers, ...r.tail]));
            const flat = await inFrame(WORLD_UCS, make);
            const got = await inFrame(u, make);
            const body = only(got.drawing);
            expect(mappedDefect(only(flat.drawing), body, carry(u), { reflection: false, curved: true })).toBeNull();
            const v = r.kind === "cone" ? (Math.PI * c.radius ** 2 * 10) / 3 : Math.PI * c.radius ** 2 * 10;
            expect(signedVolume(solidFacesOf(body, 0.001))).toBeCloseTo(v, 0);
          });
        }
      }
    }

    it("⚠ Ttr on the roof stands where the default flow's centre-and-radius cylinder does, stated by hand", async () => {
      // The carried oracle runs Ttr on both sides; this compares Ttr with the
      // DEFAULT flow on the same tilted plane, which shares none of its code.
      const ttr = await inFrame(ROOF, async (h) => {
        await CORNER(h);
        await drive(h, cylinderCommand, ["Ttr", "5,0", "0,5", "3", "10"]);
      });
      const plain = await inFrame(ROOF, (h) => drive(h, cylinderCommand, ["3,3", "3", "10"]));
      const a = only(ttr.drawing);
      const b = only(plain.drawing);
      near(a.at, b.at);
      expect(a.elevation ?? 0).toBeCloseTo(b.elevation ?? 0, 12);
      expect(a.normal).toEqual(b.normal);
      expect(round(a)).toEqual(round(b));
    });
  });

  describe("refusals", () => {
    it("3P through three collinear points is refused, and nothing is made", async () => {
      const h = harness();
      await drive(h, cylinderCommand, ["3P", "0,0", "5,0", "10,0", "10"]);
      expect(h.echoes).toContain(t("circle.refuse.collinearCircle"));
      expect(solids(h.drawing)).toEqual([]);
    });

    it("2P with both ends the same point is refused", async () => {
      const h = harness();
      await drive(h, coneCommand, ["2P", "3,3", "3,3", "10"]);
      expect(h.echoes).toContain(t("circle.refuse.coincident"));
      expect(solids(h.drawing)).toEqual([]);
    });

    it("Ttr with no tangent circle at that radius is refused, naming the radius", async () => {
      const h = harness();
      // Two parallel lines 10 apart: a radius-2 circle cannot touch both.
      await drive(h, lineCommand, ["0,0", "20,0", ""]);
      await drive(h, lineCommand, ["0,10", "20,10", ""]);
      await drive(h, cylinderCommand, ["Ttr", "5,0", "5,10", "2", "10"]);
      expect(h.echoes).toContain(t("circle.refuse.noTangentCircle", { radius: fmtLen(2) }));
      expect(solids(h.drawing)).toEqual([]);
    });

    it("Ttr's zero radius is refused with a reason and re-asked", async () => {
      const h = harness();
      await CORNER(h);
      await drive(h, cylinderCommand, ["Ttr", "5,0", "0,5", "0", "3", "10"]);
      expect(h.echoes).toContain(t("circle.validate.radius"));
      near(only(h.drawing).at, { x: 3, y: 3 });
    });

    it("Ttr on empty space, and on something that is not a line, arc or circle, is refused", async () => {
      const h = harness();
      await CORNER(h);
      await drive(h, cylinderCommand, ["Ttr", "50,50"]);
      expect(h.echoes).toContain(t("echo.nothingThere"));
      await drive(h, rectangleCommand, ["30,30", "40,40"]);
      await drive(h, cylinderCommand, ["Ttr", "35,30"]);
      expect(h.echoes).toContain(t("circle.refuse.notTangentable"));
      expect(solids(h.drawing)).toEqual([]);
    });
  });

  describe("live preview", () => {
    it("3P previews the circle through the cursor; the height then previews the body it commits", async () => {
      const h = harness();
      const running = h.session.run(cylinderCommand);
      for (const l of ["3P", "6,2", "1,7"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      h.session.pointerMove({ x: -4, y: 2 });
      const lines = h.session.ghost.paths(0.01).lines;
      const ring = lines[lines.length - 1]!;
      for (const q of ring) expect(Math.hypot(q.x - 1, q.y - 2)).toBeCloseTo(5, 6);
      h.session.submitText("-4,2");
      await settle();
      h.session.pointerMove3d({ point: { x: 1, y: 2 }, z: 6 });
      const [preview] = h.session.ghost.bodyEntities;
      h.session.pointerPick3d({ point: { x: 1, y: 2 }, z: 6 }, null);
      await running;
      expect(paths(only(h.drawing))).toEqual(paths(preview!));
    });

    it("Ttr previews the tangent circle at the radius under the cursor", async () => {
      const h = harness();
      await CORNER(h);
      const running = h.session.run(coneCommand);
      for (const l of ["Ttr", "5,0", "0,5"]) {
        await settle();
        h.session.submitText(l);
      }
      await settle();
      // The radius is measured from the second pick, (0, 5): 2 away.
      h.session.pointerMove({ x: 2, y: 5 });
      const lines = h.session.ghost.paths(0.01).lines;
      const ring = lines[lines.length - 1]!;
      for (const q of ring) expect(Math.hypot(q.x - 2, q.y - 2)).toBeCloseTo(2, 6);
      h.session.cancel();
      await running;
    });
  });
});
