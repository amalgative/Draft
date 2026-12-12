import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { rotate3dCommand } from "./rotate3dCommand";
import { extrudeCommand } from "./extrudeCommand";
import {
  DEFAULT_APPEARANCE,
  makeArc,
  makeLine,
  makePolyline,
  makeText,
  normalOf,
  type Entity,
  type HatchEntity,
  type SolidEntity,
  type ViewportEntity,
} from "../../engine/scene/entity";
import { makeHatchFields } from "../../engine/scene/hatch";
import { makeViewportFields } from "../../engine/scene/layout";
import { canonicalNormal, place, planeFrame, type Point3 } from "../../engine/geometry/plane";
import { pt, type Point } from "../../engine/geometry/vec";
import { worldPathsOf } from "../../engine/render3d/wireframe";
import {
  constructionElevation,
  fromUcs,
  rotatedAboutX,
  rotatedAboutY,
  ucsFrame,
  worldPoint,
  WORLD_UCS,
  type Ucs,
} from "../../engine/scene/ucs";
import { mappedDefect } from "../../engine/geometry/__fixtures__/solidOracle";

/**
 * ROTATE3D on 2D geometry (spec.md §16.13; fix/066-rotate3d-2d).
 *
 * ⛔⛔ **ROTATE3D SKIPPED every 2D object** — "only solids and surfaces hold a 3D
 * orientation — 2D geometry stays in its plane" — long after 2D geometry could
 * be stored on ANY plane (§16.1's `normal` and elevation), and after ROTATE about
 * a tilted UCS and ALIGN (fix/066-small-five) both stored it there. Because the
 * command never carried a solid's consumed sources either, an EXTRUDEd solid
 * turned while its profile stayed put, and the next regenerate rebuilt the body
 * from the profile that had not moved.
 *
 * ⚠⚠ **The oracle is the SOURCE's world geometry, turned by a Rodrigues
 * rotation written here** — never the result's own fields, and never the
 * transform under test. Each kind is read as WORLD points (and, where it has
 * one, world DIRECTIONS: a text's baseline and its up, a hatch's pattern
 * direction), so a result that stored the right numbers in the wrong frame is
 * caught as surely as one that turned the wrong way.
 *
 * ⚠ Every fixture is CHIRAL — an arc's sweep, a bulge, an L-shaped boundary, a
 * baseline with an up — and the turn is 30°, so a reflection or a wrong axis
 * cannot map the fixture onto itself.
 *
 * ⚠ The tilted UCS is `tiltedUcsSolids.test.ts`'s: tilted, LIFTED and turned in
 * its plane, so its X is neither the world's nor the plane frame's derived X.
 */

const TILTED: Ucs = { ...rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), angle: 0.5, origin: { x: 2, y: 3, z: 4 } };
const ELEV = 1.5;
const A30 = Math.PI / 6;

const add = (a: Point3, b: Point3): Point3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a: Point3, b: Point3): Point3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const mul = (a: Point3, k: number): Point3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const unit = (v: Point3): Point3 => mul(v, 1 / Math.hypot(v.x, v.y, v.z));
const ORIGIN: Point3 = { x: 0, y: 0, z: 0 };

/** Rodrigues: `q` turned by `angle` about the axis through `o` along unit `k`. */
const turnAbout = (o: Point3, k: Point3, angle: number) => (q: Point3): Point3 => {
  const v = sub(q, o);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const d = k.x * v.x + k.y * v.y + k.z * v.z;
  const x = { x: k.y * v.z - k.z * v.y, y: k.z * v.x - k.x * v.z, z: k.x * v.y - k.y * v.x };
  return add(o, add(add(mul(v, c), mul(x, s)), mul(k, d * (1 - c))));
};

/** A UCS point typed as `x,y[,z]`, in the world — `z` above the UCS XY plane, ELEV when omitted. */
const typed = (u: Ucs) => (x: number, y: number, z = ELEV) =>
  worldPoint(u, fromUcs(u, pt(x, y)), constructionElevation(u, z));

// ------------------------------------------------------------- the fixtures

/** A plane that is neither the plan nor either UCS's: the operands' own. */
const OWN_NORMAL = canonicalNormal(unit({ x: 0.3, y: -0.5, z: 0.8 }));

const L_BOUNDARY = [pt(0, 0), pt(8, 0), pt(8, 3), pt(3, 3), pt(3, 6), pt(0, 6)];

type Make = (d: Drawing) => Entity;
const KINDS: { name: string; make: Make }[] = [
  { name: "line", make: (d) => makeLine(d.nextId(), pt(1, 2), pt(7, -1), d.activeLayer) },
  {
    name: "arc",
    make: (d) => makeArc(d.nextId(), { center: pt(3, 4), radius: 2.5, startAngle: 0.3, endAngle: 2.2 }, d.activeLayer),
  },
  {
    name: "polyline (with a bulge)",
    make: (d) =>
      makePolyline(
        d.nextId(),
        [
          { x: 0, y: 0, bulge: 0 },
          { x: 6, y: 0, bulge: 0.4 },
          { x: 6, y: 5, bulge: 0 },
          { x: 2, y: 7, bulge: 0 },
        ],
        false,
        d.activeLayer,
      ),
  },
  { name: "text", make: (d) => makeText(d.nextId(), pt(4, 1), "AB", 2.5, d.activeLayer, { rotation: 0.4 }) },
  {
    name: "hatch",
    make: (d) =>
      ({
        id: d.nextId(),
        layerId: d.activeLayer,
        ...DEFAULT_APPEARANCE,
        ...makeHatchFields([], [L_BOUNDARY], { patternAngle: 0.7, patternOrigin: pt(1, 1) }),
      }) as HatchEntity,
  },
];

const PLACEMENTS: { name: string; on: (e: Entity) => Entity }[] = [
  { name: "on the plan, raised", on: (e) => ({ ...e, elevation: 2 }) },
  { name: "on a plane of its own", on: (e) => ({ ...e, normal: OWN_NORMAL, elevation: 5 }) },
];

// ---------------------------------------------------------------- the oracle

/** What an entity IS, in the world: points that move with a turn, and directions that only turn. */
interface Shape {
  points: Point3[];
  directions: Point3[];
  sizes: number[];
}

function shapeOf(e: Entity): Shape {
  const f = planeFrame(normalOf(e));
  const h = e.elevation ?? 0;
  const at = (p: Point) => place(p, f, h);
  const dir = (a: number) => place(pt(Math.cos(a), Math.sin(a)), f, 0);
  switch (e.type) {
    case "line":
    case "arc":
    case "polyline":
      // Their tessellation, which for an arc and a bulge samples the sweep —
      // so the CENTRE side the curve bows to is in the comparison, not only
      // the endpoints a chord would share.
      return { points: worldPathsOf(e, 0.01).flat(), directions: [], sizes: e.type === "arc" ? [e.radius] : [] };
    case "text":
      // The baseline AND the up: a mirrored text has the right baseline and
      // reads backwards, and only the second direction says so.
      return { points: [at(e.at)], directions: [dir(e.rotation), dir(e.rotation + Math.PI / 2)], sizes: [e.height] };
    case "hatch":
      return {
        points: [...e.loops.flat().map(at), at(e.patternOrigin)],
        directions: [dir(e.patternAngle), dir(e.patternAngle + Math.PI / 2)],
        sizes: [e.patternScale],
      };
    default:
      throw new Error(`no oracle for ${e.type}`);
  }
}

function expectTurned(source: Entity, got: Entity, o: Point3, k: Point3, angle: number) {
  const want = shapeOf(source);
  const have = shapeOf(got);
  const move = turnAbout(o, k, angle);
  const spin = turnAbout(ORIGIN, k, angle);
  const near = (label: string, a: Point3[], b: Point3[]) => {
    expect(a.length, `${label}: count`).toBe(b.length);
    a.forEach((q, i) => {
      const miss = Math.hypot(q.x - b[i].x, q.y - b[i].y, q.z - b[i].z);
      expect(miss, `${label} ${i}: ${JSON.stringify(q)} where the turned source is ${JSON.stringify(b[i])}`).toBeLessThan(1e-9);
    });
  };
  near("point", have.points, want.points.map(move));
  near("direction", have.directions, want.directions.map(spin));
  expect(have.sizes).toEqual(want.sizes.map((s) => expect.closeTo(s, 12)));
}

// ---------------------------------------------------------------- the harness

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness(u: Ucs) {
  const drawing = new Drawing("d", "D");
  const echoes: { text: string; kind?: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => echoes.push({ text, kind }),
  });
  drawing.setUcs(u);
  drawing.currentElevation = ELEV;
  const run = async (cmd: CommandDef, lines: readonly string[]) => {
    const running = session.run(cmd);
    for (const l of lines) {
      await settle();
      session.submitText(l);
    }
    await settle();
    await settle();
    session.cancel();
    await running;
  };
  return { drawing, echoes, run };
}

/** The four ways to name an axis, each with the world axis it names on `u`. */
const AXES = (u: Ucs) => {
  const F = ucsFrame(u);
  const W = typed(u);
  return [
    { name: "the UCS's X through a point", lines: ["X", "2,1", "30"], o: W(2, 1), k: F.x },
    { name: "the UCS's Y through a point", lines: ["Y", "2,1", "30"], o: W(2, 1), k: F.y },
    { name: "the UCS's Z through a point", lines: ["Z", "2,1", "30"], o: W(2, 1), k: F.z },
    { name: "two points, the second raised", lines: ["2,1", "5,4,3", "30"], o: W(2, 1), k: unit(sub(W(5, 4, 3), W(2, 1))) },
  ];
};

const UCSES: { name: string; u: Ucs }[] = [
  { name: "World UCS", u: WORLD_UCS },
  { name: "tilted, lifted, turned UCS", u: TILTED },
];

describe("⛔⛔ ROTATE3D turns 2D geometry onto the plane the turn names", () => {
  for (const { name: ucsName, u } of UCSES) {
    describe(ucsName, () => {
      for (const axis of AXES(u)) {
        describe(axis.name, () => {
          for (const { name: placement, on } of PLACEMENTS) {
            it(`a line, an arc, a polyline, a text and a hatch ${placement}`, async () => {
              const h = harness(u);
              const sources = KINDS.map(({ make }) => on(make(h.drawing)));
              for (const s of sources) h.drawing.add(s);
              h.drawing.setSelection(sources.map((s) => s.id));
              await h.run(rotate3dCommand, axis.lines);
              expect(h.echoes.filter((e) => e.kind === "error").map((e) => e.text)).toEqual([]);
              sources.forEach((s, i) => {
                const got = h.drawing.get(s.id)!;
                expect(got.type, KINDS[i].name).toBe(s.type);
                expectTurned(s, got, axis.o, axis.k, A30);
              });
            });
          }
        });
      }
    });
  }
});

describe("⛔⛔ ROTATE3D turns an EXTRUDEd solid and its profile TOGETHER", () => {
  // The profile is consumed — hidden and unselectable — so the drafter cannot
  // pick it. It has to come along anyway (§16.11), and the body a regenerate
  // rebuilds from it has to be the body ROTATE3D left.
  const L_PROFILE = [pt(0, 0), pt(12, 0), pt(12, 3), pt(4, 3), pt(4, 9), pt(0, 9)];
  for (const { name: ucsName, u } of UCSES) {
    for (const axis of AXES(u)) {
      it(`${ucsName}, ${axis.name}`, async () => {
        const h = harness(u);
        const profile = makePolyline(h.drawing.nextId(), L_PROFILE.map((p) => ({ ...p, bulge: 0 })), true, h.drawing.activeLayer);
        // Drawn THROUGH the UCS, the way a drafter draws it: on the
        // construction plane, which on the tilted UCS is not the plan.
        h.drawing.add(
          u === WORLD_UCS
            ? { ...profile, elevation: ELEV }
            : { ...profile, normal: u.normal, elevation: constructionElevation(u, ELEV) },
        );
        h.drawing.setSelection([profile.id]);
        await h.run(extrudeCommand, ["3"]);
        const made = [...h.drawing.modelSpace().all()].find((e): e is SolidEntity => e.type === "solid");
        if (!made) throw new Error("EXTRUDE made no solid");
        const profileBefore = h.drawing.get(profile.id)!;
        expect(profileBefore.consumedBy).toBe(made.id);

        h.drawing.setSelection([made.id]);
        await h.run(rotate3dCommand, axis.lines);
        const move = turnAbout(axis.o, axis.k, A30);
        // ONE object turned: the drafter selected the solid, and the profile
        // that came along is hidden — counting it reports an object nobody sees.
        expect(h.echoes.filter((e) => e.kind !== "error" && /turned about/.test(e.text)).map((e) => e.text)).toEqual([
          expect.stringMatching(/^1 object turned about/),
        ]);

        const turned = h.drawing.get(made.id) as SolidEntity;
        expect(mappedDefect(made, turned, move, { reflection: false, curved: false }), "the solid").toBeNull();
        // REGENERATE: an edit to the profile rebuilds the solid from it. The
        // profile is put back unchanged, so the body must not move at all.
        h.drawing.replace(h.drawing.get(profile.id)!);
        const regenerated = h.drawing.get(made.id) as SolidEntity;
        expect(mappedDefect(made, regenerated, move, { reflection: false, curved: false }), "after a regenerate").toBeNull();
        const profileAfter = h.drawing.get(profile.id)!;
        const [was, now] = [profileBefore, profileAfter].map((e) => worldPathsOf(e, 0.01).flat());
        now.forEach((q, i) => {
          const want = move(was[i]);
          expect(Math.hypot(q.x - want.x, q.y - want.y, q.z - want.z), `profile vertex ${i}`).toBeLessThan(1e-9);
        });

      });
    }
  }
});

describe("⛔ ROTATE3D refuses only what cannot be stored, and says why", () => {
  // A VIEWPORT is a window on the flat sheet (§9): its rectangle is in paper
  // coordinates and has no plane to be turned onto. Turning one off the sheet
  // is refused WHOLE — a selection half-turned is worse than one not turned.
  function viewport(d: Drawing): ViewportEntity {
    const layout = d.addLayout("Sheet", { width: 420, height: 297 });
    expect(d.setActiveSpace(layout.id)).toBe(true);
    const vp = {
      id: d.nextId(),
      layerId: d.activeLayer,
      ...DEFAULT_APPEARANCE,
      ...makeViewportFields(pt(100, 80), 120, 80),
    } as ViewportEntity;
    d.add(vp);
    return vp;
  }

  it("refuses to turn a viewport off the sheet, and moves nothing", async () => {
    const h = harness(WORLD_UCS);
    const vp = viewport(h.drawing);
    const line = makeLine(h.drawing.nextId(), pt(1, 2), pt(7, -1), h.drawing.activeLayer);
    h.drawing.add(line);
    h.drawing.setSelection([vp.id, line.id]);
    await h.run(rotate3dCommand, ["X", "0,0", "30"]);
    expect(h.drawing.get(vp.id)).toEqual(vp);
    expect(h.drawing.get(line.id)).toEqual(line);
    expect(h.echoes.filter((e) => e.kind === "error").map((e) => e.text).join(" ")).toMatch(/viewport/i);
  });

  it("turns a viewport WITHIN the sheet, as ROTATE does", async () => {
    const h = harness(WORLD_UCS);
    const vp = viewport(h.drawing);
    h.drawing.setSelection([vp.id]);
    await h.run(rotate3dCommand, ["Z", "0,0", "90"]);
    const got = h.drawing.get(vp.id) as ViewportEntity;
    expect(got.center.x).toBeCloseTo(-80, 9);
    expect(got.center.y).toBeCloseTo(100, 9);
    expect(got.normal).toBeUndefined();
    expect(h.echoes.filter((e) => e.kind === "error")).toEqual([]);
  });
});
