import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { polylineCommand, rectangleCommand } from "../draw/polyline";
import { revcloudCommand } from "../draw/revcloudCommand";
import { extrudeCommand } from "./extrudeCommand";
import { revolveCommand } from "./revolveCommand";
import { sweepCommand } from "./sweepCommand";
import { loftCommand } from "./loftCommand";
import { pressPullCommand } from "./pressPullCommand";
import { boxCommand } from "./boxCommand";
import { wedgeCommand } from "./wedgeCommand";
import { pyramidCommand } from "./pyramidCommand";
import { copyCommand, mirrorCommand, moveCommand, rotateCommand, scaleCommand } from "../modify/transformCommands";
import { solidFacesOf, type Entity, type PolylineEntity, type SolidEntity } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/geometry/plane";
import { profileBase, profileLoop } from "../../engine/scene/profile";
import {
  rotatedAboutX,
  rotatedAboutY,
  rotatedAboutZ,
  ucsFrame,
  withOrigin,
  WORLD_UCS,
  type Ucs,
} from "../../engine/scene/ucs";
import { mappedDefect, signedVolume } from "../../engine/geometry/__fixtures__/solidOracle";
import { serialize, deserialize } from "../../io/amdr";
import { isOldUprightProfileSolid } from "../../engine/scene/profileSolidRepair";
import { t } from "../../i18n/t";

/**
 * ⛔⛔ **A solid made from a PROFILE stands on the profile's plane**
 * (fix/066-extrude-tilted; spec.md §16.11, §16.10, §16.3).
 *
 * Measured before the fix, through the real commands: on a 30° roof plane
 * lifted to (2, 3, 4), EXTRUDE, REVOLVE, SWEEP, LOFT and PRESSPULL each built an
 * UPRIGHT body standing in plan at the profile's in-plane coordinates — the
 * stamp that puts a new primitive on a tilted UCS (fix/066-tilted-ucs-solids)
 * never sees them, because they commit through `ctx.modify`. SWEEP and LOFT
 * could not even pick their path or second section there: the typed point was
 * looked for in the PLAN. And on a UCS turned within its plane, BOX, WEDGE,
 * PYRAMID, RECTANGLE and REVCLOUD squared themselves to the PLANE's axes, a
 * typed taper gained the UCS's angle, and REVOLVE X turned about an axis the
 * frame does not have.
 *
 * ⚠ **The oracle is the same answers typed on the WORLD UCS, carried by the
 * UCS's own frame** — origin plus X, Y and Z (`carry`). "A UCS is an input
 * convention" (§16.3): typing the same thing in another frame must make the
 * same body in that frame. Compared as world geometry (`mappedDefect`: vertex
 * set, oriented surface, signed volume), and every volume ALSO against a number
 * written by hand, so the oracle's own body is checked by something it does not
 * share.
 *
 * ⚠ Every frame here has its origin OFF its plane through the world origin, and
 * two of the four are turned within their plane — the control that tells
 * `ucsPlane` from `ucsFrame`, which an `angle: 0` frame cannot.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

type H = ReturnType<typeof harness>;
function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: (s) => echoes.push(s) });
  return { drawing, session, echoes };
}

async function drive(session: CommandSession, cmd: CommandDef, lines: readonly string[]) {
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await settle();
  session.cancel();
  await settle();
  await running;
}

const live = (d: Drawing): SolidEntity[] =>
  [...d.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);
const only = (d: Drawing): SolidEntity => {
  const s = live(d);
  if (s.length !== 1) throw new Error(`expected one live solid, found ${s.length}`);
  return s[0]!;
};
const selectAll = (h: H) => h.drawing.setSelection([...h.drawing.modelSpace().all()].map((e) => e.id));

/** The 30° roof of the brief, lifted to (2, 3, 4). Its in-plane angle is 0. */
const ROOF: Ucs = withOrigin(rotatedAboutX(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 4 });
/** A compound tilt, as `stampCopies.test.ts` uses, with its in-plane angle set to 0. */
const TILTED: Ucs = { ...rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), angle: 0, origin: { x: 2, y: 3, z: 4 } };
/** The same tilt turned 0.5 rad within its plane. */
const SKEW: Ucs = { ...rotatedAboutZ(rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), 0.5), origin: { x: 2, y: 3, z: 4 } };
/** A plan UCS turned 30° and moved — no tilt at all. */
const PLAN30: Ucs = withOrigin(rotatedAboutZ(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 0 });
const FRAMES: { name: string; u: Ucs }[] = [
  { name: "the 30° roof", u: ROOF },
  { name: "a compound tilt", u: TILTED },
  { name: "a compound tilt turned in its plane", u: SKEW },
  { name: "a plan UCS turned 30°", u: PLAN30 },
];

/** A UCS point, with a Z along the UCS's normal, in the world: the UCS's own frame applied. */
const carry = (u: Ucs) => (q: Point3): Point3 => {
  const f = ucsFrame(u);
  const o = u.origin;
  return {
    x: o.x + f.x.x * q.x + f.y.x * q.y + f.z.x * q.z,
    y: o.y + f.x.y * q.x + f.y.y * q.y + f.z.y * q.z,
    z: o.z + f.x.z * q.x + f.y.z * q.y + f.z.z * q.z,
  };
};

/** A chiral L, area 60: 12 × 3 along the bottom and 4 × 6 up the left. */
const L = ["0,1", "12,1", "12,4", "4,4", "4,10", "0,10", "Close"];
const drawL = (h: H) => drive(h.session, polylineCommand, L);
/** Its centroid, by hand: (36·(6, 2.5) + 24·(2, 7)) / 60. */
const L_CENTROID = { x: 4.4, y: 4.3 };

async function loftTwoRectangles(h: H) {
  await drive(h.session, rectangleCommand, ["0,0", "10,8"]);
  h.drawing.currentElevation = 6;
  await drive(h.session, rectangleCommand, ["2,1", "7,5"]);
  h.drawing.currentElevation = 0;
  // The second section is picked from ITS level, as a drafter working there
  // has ELEV set: a typed point is on the construction plane.
  const running = h.session.run(loftCommand);
  await settle();
  h.session.submitText("0,4");
  await settle();
  h.drawing.currentElevation = 6;
  h.session.submitText("2,3");
  await settle();
  h.session.submitText("");
  await settle();
  await settle();
  h.session.cancel();
  await running;
  h.drawing.currentElevation = 0;
}

async function sweepL(h: H, keys: string[] = []) {
  await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
  const profile = [...h.drawing.modelSpace().all()].map((e) => e.id);
  await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"]);
  h.drawing.setSelection(profile);
  await drive(h.session, sweepCommand, [...keys, "30,0"]);
}

/**
 * The tapered L by hand: at height t the section is offset in by t·tan(a),
 * of area A − P·s + K·s² (K = Σ cot(θ/2): five right angles and one reflex,
 * 5 − 1), integrated over the height.
 */
const taperedL = (h: number, a: number) => {
  const k = Math.tan(a);
  return 60 * h - 42 * k * (h * h) / 2 + 4 * k * k * (h ** 3) / 3;
};

const SCENARIOS: { name: string; run: (h: H) => Promise<void>; volume: number; curved?: boolean }[] = [
  { name: "EXTRUDE 5", run: async (h) => { await drawL(h); selectAll(h); await drive(h.session, extrudeCommand, ["5"]); }, volume: 300 },
  { name: "EXTRUDE −5", run: async (h) => { await drawL(h); selectAll(h); await drive(h.session, extrudeCommand, ["-5"]); }, volume: 300 },
  {
    name: "EXTRUDE Direction 0,0,0 → 2,1,5",
    run: async (h) => { await drawL(h); selectAll(h); await drive(h.session, extrudeCommand, ["D", "0,0,0", "2,1,5"]); },
    volume: 300,
  },
  {
    // ⚠ The typed 5° must be 5°: without a reference the session adds the
    // UCS's in-plane angle, and on a UCS turned 30° this tapered by 35°.
    name: "EXTRUDE Taper 5°, 5",
    run: async (h) => { await drawL(h); selectAll(h); await drive(h.session, extrudeCommand, ["T", "5", "5"]); },
    volume: taperedL(5, (5 * Math.PI) / 180),
  },
  {
    // Pappus: the L's area times the path of its centroid about the axis.
    name: "REVOLVE about two typed points",
    run: async (h) => { await drawL(h); selectAll(h); await drive(h.session, revolveCommand, ["-1,-1", "20,0"]); },
    volume: 2 * Math.PI * 60 * (Math.abs((L_CENTROID.x + 1) * 1 - (L_CENTROID.y + 1) * 21) / Math.hypot(21, 1)),
    curved: true,
  },
  {
    // The conventional X: the UCS's X axis, through its origin.
    name: "REVOLVE X",
    run: async (h) => { await drawL(h); selectAll(h); await drive(h.session, revolveCommand, ["X"]); },
    volume: 2 * Math.PI * 60 * L_CENTROID.y,
    curved: true,
  },
  {
    name: "REVOLVE Y",
    run: async (h) => { await drawL(h); selectAll(h); await drive(h.session, revolveCommand, ["Y"]); },
    volume: 2 * Math.PI * 60 * L_CENTROID.x,
    curved: true,
  },
  { name: "LOFT a 10 × 8 to a 5 × 4, 6 apart", run: loftTwoRectangles, volume: (6 / 6) * (80 + 4 * 7.5 * 6 + 20) },
  {
    name: "RECTANGLE 1,2 5,4, EXTRUDE 3",
    run: async (h) => { await drive(h.session, rectangleCommand, ["1,2", "5,4"]); selectAll(h); await drive(h.session, extrudeCommand, ["3"]); },
    volume: 24,
  },
  // ⚠ On EVERY frame since fix/066-tilted-followups: on a UCS turned in its
  // plane the section used to come out rolled by the turn (`SweepParams.roll`).
  { name: "SWEEP, aligned", run: (h) => sweepL(h), volume: NaN, curved: true },
  {
    name: "EXTRUDE Path (a sweep)",
    run: async (h) => {
      await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
      const profile = [...h.drawing.modelSpace().all()].map((e) => e.id);
      await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"]);
      h.drawing.setSelection(profile);
      await drive(h.session, extrudeCommand, ["P", "30,0"]);
    },
    volume: NaN,
    curved: true,
  },
];

async function inFrame(u: Ucs, run: (h: H) => Promise<void>): Promise<H> {
  const h = harness();
  h.drawing.setUcs(u);
  await run(h);
  return h;
}

describe("⛔⛔ a solid made from a profile on a tilted plane stands on that plane", () => {
  for (const { name: frame, u } of FRAMES) {
    for (const s of SCENARIOS) {
      it(`${s.name}, on ${frame}`, async () => {
        const flat = await inFrame(WORLD_UCS, s.run);
        const got = await inFrame(u, s.run);
        const oracle = only(flat.drawing);
        const body = only(got.drawing);
        expect(mappedDefect(oracle, body, carry(u), { reflection: false, curved: !!s.curved }), got.echoes.slice(-1)[0]).toBeNull();
        // The hand number, for the oracle's own body and so for this one.
        if (!Number.isNaN(s.volume)) {
          const v = signedVolume(solidFacesOf(body, 0.01));
          expect(Math.abs(v - s.volume) / s.volume).toBeLessThan(s.curved ? 3e-3 : 1e-9);
        }
      });
    }
  }

  it("PRESSPULL on an outline drawn on the roof, picked in plan from the World UCS", async () => {
    // PRESSPULL refuses a PICK while the UCS is tilted (§7.6's search is built in
    // plan), so the drafter returns to World and clicks the outline where it is.
    const run = async (h: H, u: Ucs) => {
      h.drawing.setUcs(u);
      await drawL(h);
      const w = carry(u)({ x: 6, y: 1, z: 0 });
      h.drawing.setUcs(WORLD_UCS);
      await drive(h.session, pressPullCommand, [`${w.x},${w.y}`, "5"]);
    };
    const flat = harness();
    await run(flat, WORLD_UCS);
    const got = harness();
    await run(got, ROOF);
    expect(mappedDefect(only(flat.drawing), only(got.drawing), carry(ROOF), { reflection: false, curved: false })).toBeNull();
    expect(signedVolume(solidFacesOf(only(got.drawing)))).toBeCloseTo(300, 9);
  });

  it("the profile's plane decides, not the UCS's: an L drawn on the roof extrudes along the roof with the UCS back at World", async () => {
    const flat = await inFrame(WORLD_UCS, async (h) => { await drawL(h); selectAll(h); await drive(h.session, extrudeCommand, ["5"]); });
    const h = harness();
    h.drawing.setUcs(ROOF);
    await drawL(h);
    h.drawing.setUcs(WORLD_UCS);
    selectAll(h);
    await drive(h.session, extrudeCommand, ["5"]);
    expect(mappedDefect(only(flat.drawing), only(h.drawing), carry(ROOF), { reflection: false, curved: false })).toBeNull();
  });

  it("SWEEP of a profile and a path on PARALLEL planes at different levels: at the profile's, as in plan", async () => {
    // Plan SWEEP has always put the body at the PROFILE's elevation, a path
    // drawn at another level notwithstanding; on the roof, the same.
    const run = async (h: H) => {
      await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
      const profile = [...h.drawing.modelSpace().all()].map((e) => e.id);
      h.drawing.currentElevation = 3;
      await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"]);
      h.drawing.setSelection(profile);
      await drive(h.session, sweepCommand, ["30,0"]);
      h.drawing.currentElevation = 0;
    };
    const [flat, got] = [await inFrame(WORLD_UCS, run), await inFrame(ROOF, run)];
    // ⚠ Stated, not only compared: the oracle runs the same code, so a mutant
    // putting BOTH at the path's level 3 passed the comparison (measured).
    expect(only(flat.drawing).elevation ?? 0).toBe(0);
    expect(mappedDefect(only(flat.drawing), only(got.drawing), carry(ROOF), { reflection: false, curved: true })).toBeNull();
  });

  it("SWEEP of a PLAN profile along a path on the roof: on the roof, at the PATH's level", async () => {
    // The section is only a shape; the path says where the body is. A profile on
    // another plane has no level along the roof's normal to lend it.
    const run = async (h: H, u: Ucs) => {
      h.drawing.setUcs(WORLD_UCS);
      await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
      const profile = [...h.drawing.modelSpace().all()].map((e) => e.id);
      h.drawing.setUcs(u);
      await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"]);
      h.drawing.setSelection(profile);
      await drive(h.session, sweepCommand, ["30,0"]);
    };
    const [flat, got] = [harness(), harness()];
    await run(flat, WORLD_UCS);
    await run(got, ROOF);
    expect(mappedDefect(only(flat.drawing), only(got.drawing), carry(ROOF), { reflection: false, curved: true })).toBeNull();
  });

  it("⚠ a typed twist is the twist typed, on a UCS turned 30°", async () => {
    const h = await inFrame(PLAN30, (x) => sweepL(x, ["T", "5"]));
    const p = only(h.drawing).primitive;
    expect(p.kind).toBe("sweep");
    if (p.kind === "sweep") expect(p.twist).toBeCloseTo((5 * Math.PI) / 180, 12);
  });

  it("LOFT refuses sections on planes that are not parallel, and says so", async () => {
    const h = harness();
    await drive(h.session, rectangleCommand, ["0,0", "10,8"]);
    h.drawing.setUcs(ROOF);
    h.drawing.currentElevation = 6;
    await drive(h.session, rectangleCommand, ["2,1", "7,5"]);
    const running = h.session.run(loftCommand);
    await settle();
    // The plan rectangle, picked where it is: the plan point (0, 4) is on the
    // roof's construction plane at ELEV 6 wherever that lands — so pick it from
    // the World UCS's plane instead, then the roof's rectangle from the roof.
    h.drawing.setUcs(WORLD_UCS);
    h.drawing.currentElevation = 0;
    h.session.submitText("0,4");
    await settle();
    h.drawing.setUcs(ROOF);
    h.drawing.currentElevation = 6;
    h.session.submitText("2,3");
    await settle();
    h.session.submitText("");
    await settle();
    await settle();
    h.session.cancel();
    await running;
    expect(live(h.drawing)).toEqual([]);
    expect(h.echoes).toContain(t("loft.echo.nothingLofted", { reason: t("loft.refuse.notParallel") }));
  });
});

// ── An angled UCS: the corner-based creation commands ────────────────────────

describe("⛔ corners typed in a UCS turned in its plane make the shape square to THAT UCS", () => {
  const CORNERS: { name: string; cmd: CommandDef; answers: string[]; volume: number }[] = [
    { name: "BOX", cmd: boxCommand, answers: ["1,2", "5,4", "3"], volume: 24 },
    { name: "WEDGE", cmd: wedgeCommand, answers: ["1,2", "5,4", "3"], volume: 12 },
    // A WEDGE whose first corner is the greater-X one slopes the other way.
    { name: "WEDGE, first corner on the right", cmd: wedgeCommand, answers: ["5,4", "1,2", "3"], volume: 12 },
    // A pentagon of circumradius 2: 5/2 · r² · sin 72°, times 3, over 3.
    { name: "PYRAMID", cmd: pyramidCommand, answers: ["1,2", "5", "2", "3"], volume: 2.5 * 4 * Math.sin((72 * Math.PI) / 180) },
  ];
  for (const { name: frame, u } of FRAMES) {
    for (const c of CORNERS) {
      it(`${c.name}, on ${frame}`, async () => {
        const flat = await inFrame(WORLD_UCS, (h) => drive(h.session, c.cmd, c.answers));
        const got = await inFrame(u, (h) => drive(h.session, c.cmd, c.answers));
        const body = only(got.drawing);
        expect(mappedDefect(only(flat.drawing), body, carry(u), { reflection: false, curved: false })).toBeNull();
        expect(signedVolume(solidFacesOf(body))).toBeCloseTo(c.volume, 9);
        // ⚠ A WEDGE's high edge is at its FIRST corner (§16.10), stated by hand
        // in the UCS's own X: the oracle runs the same code, so a mutant that
        // lost the half-turn passed the comparison above (measured).
        if (c.cmd === wedgeCommand) {
          const firstX = Number(c.answers[0]!.split(",")[0]);
          const f = ucsFrame(u);
          const local = solidFacesOf(body).flat().map((q) => {
            const d = { x: q.x - u.origin.x, y: q.y - u.origin.y, z: q.z - u.origin.z };
            return { x: d.x * f.x.x + d.y * f.x.y + d.z * f.x.z, z: d.x * f.z.x + d.y * f.z.y + d.z * f.z.z };
          });
          const top = Math.max(...local.map((q) => q.z));
          for (const q of local.filter((p) => p.z > top - 1e-9)) expect(q.x).toBeCloseTo(firstX, 9);
        }
      });
    }
  }

  const corners2d = (e: Entity): { x: number; y: number }[] => (e as PolylineEntity).vertices.map((v) => ({ x: v.x, y: v.y }));
  for (const { name, cmd, answers } of [
    { name: "RECTANGLE", cmd: rectangleCommand, answers: ["0,0", "4,2"] },
    { name: "REVCLOUD", cmd: revcloudCommand, answers: ["5", "0,0", "40,20"] },
  ]) {
    it(`${name} on a plan UCS turned 30°: every vertex the World one's, carried`, async () => {
      const flat = await inFrame(WORLD_UCS, (h) => drive(h.session, cmd, answers));
      const got = await inFrame(PLAN30, (h) => drive(h.session, cmd, answers));
      const [a] = [...flat.drawing.modelSpace().all()];
      const [b] = [...got.drawing.modelSpace().all()];
      const want = corners2d(a!).map((q) => carry(PLAN30)({ ...q, z: 0 }));
      const have = corners2d(b!);
      expect(have.length).toBe(want.length);
      have.forEach((q, i) => {
        expect(q.x).toBeCloseTo(want[i]!.x, 9);
        expect(q.y).toBeCloseTo(want[i]!.y, 9);
      });
      // The bulges too: a cloud's arcs must bow the same way.
      expect((b as PolylineEntity).vertices.map((v) => v.bulge)).toEqual((a as PolylineEntity).vertices.map((v) => v.bulge));
    });
  }

  it("⚠ a square typed on a UCS turned 45° is a square — not refused as having no width", async () => {
    // `0,0` to `2,2` in a frame turned 45° lie on one line of the PLANE's Y, so
    // reading the sides in the plane's axes called it degenerate and drew nothing.
    const DIAG: Ucs = rotatedAboutZ(WORLD_UCS, Math.PI / 4);
    const rect = await inFrame(DIAG, (h) => drive(h.session, rectangleCommand, ["0,0", "2,2"]));
    const [r] = [...rect.drawing.modelSpace().all()];
    expect(r?.type).toBe("polyline");
    const box = await inFrame(DIAG, (h) => drive(h.session, boxCommand, ["0,0", "2,2", "1"]));
    expect(signedVolume(solidFacesOf(only(box.drawing)))).toBeCloseTo(4, 9);
  });

  it("⚠ on the World UCS the corners are the typed ordinates to the bit — no rotation by zero", async () => {
    const h = await inFrame(WORLD_UCS, (x) => drive(x.session, rectangleCommand, ["0.1,0.7", "4.3,2.9"]));
    expect(corners2d([...h.drawing.modelSpace().all()][0]!)).toEqual([
      { x: 0.1, y: 0.7 },
      { x: 4.3, y: 0.7 },
      { x: 4.3, y: 2.9 },
      { x: 0.1, y: 2.9 },
    ]);
  });
});

// ── A picked height: measured in the UCS, or along the profile ──────────────

describe("⛔ a typed 3D point at EXTRUDE's height prompt is the height it states", () => {
  /**
   * ⚠ A pick's Z is measured from the UCS XY plane; the profile's `elevation`
   * from the plane through the world origin. Measured before the fix: to a
   * typed `6,5,5` on a plan UCS raised to Z 4, EXTRUDE made a body 1 tall; on
   * the roof, 3.04 tall. BOX was right all along — its base is ELEV.
   */
  const RAISED: Ucs = withOrigin(WORLD_UCS, { x: 0, y: 0, z: 4 });
  for (const [name, u] of [["the roof", ROOF], ["a plan UCS raised to Z 4", RAISED], ["World", WORLD_UCS]] as const) {
    for (const elev of [0, 2]) {
      it(`EXTRUDE and PRESSPULL to z ${elev + 5}, at ELEV ${elev}, on ${name}: height 5`, async () => {
        const h = harness();
        h.drawing.setUcs(u);
        h.drawing.currentElevation = elev;
        await drawL(h);
        selectAll(h);
        await drive(h.session, extrudeCommand, [`6,5,${elev + 5}`]);
        const p = only(h.drawing).primitive;
        expect(p.kind === "extrusion" && p.height).toBeCloseTo(5, 12);
      });
    }
  }

  it("PRESSPULL on an outline, on a plan UCS raised to Z 4: height 5", async () => {
    const h = harness();
    h.drawing.setUcs(RAISED);
    await drawL(h);
    await drive(h.session, pressPullCommand, ["6,1", "6,5,5"]);
    const p = only(h.drawing).primitive;
    expect(p.kind === "extrusion" && p.height).toBeCloseTo(5, 12);
  });

  it("PRESSPULL on a solid's top, on a plan UCS raised to Z 4: pressed to the typed level", async () => {
    const h = harness();
    h.drawing.setUcs(RAISED);
    await drive(h.session, boxCommand, ["0,0", "10,10", "3"]);
    // The box's top is UCS z 3; a typed point at z 5 pulls it 2.
    await drive(h.session, pressPullCommand, ["10,5", "5,5,5"]);
    const p = only(h.drawing).primitive;
    expect(p.kind === "box" && p.height).toBeCloseTo(5, 12);
  });

  it("PRESSPULL on the top of a solid standing on the roof, from the World UCS: a world point 2 above the top pulls it 2", async () => {
    const h = harness();
    h.drawing.setUcs(ROOF);
    await drawL(h);
    selectAll(h);
    await drive(h.session, extrudeCommand, ["5"]);
    h.drawing.setUcs(WORLD_UCS);
    // Clicked by its outline in plan, at the L's corner (12, 1) on the roof; the
    // point typed is 7 along the roof's normal — 2 past the top.
    const corner = carry(ROOF)({ x: 12, y: 1, z: 0 });
    const w = carry(ROOF)({ x: 3, y: 2, z: 7 });
    await drive(h.session, pressPullCommand, [`${corner.x},${corner.y}`, `${w.x},${w.y},${w.z}`]);
    const p = only(h.drawing).primitive;
    expect(p.kind === "extrusion" && p.height).toBeCloseTo(7, 9);
  });

  it("a profile on the roof, extruded from the World UCS to a world point: measured ALONG the roof's normal", async () => {
    const h = harness();
    h.drawing.setUcs(ROOF);
    await drawL(h);
    h.drawing.setUcs(WORLD_UCS);
    selectAll(h);
    // A point 5 along the roof's normal from somewhere on the roof — the height.
    const w = carry(ROOF)({ x: 3, y: -2, z: 5 });
    await drive(h.session, extrudeCommand, [`${w.x},${w.y},${w.z}`]);
    const p = only(h.drawing).primitive;
    expect(p.kind === "extrusion" && p.height).toBeCloseTo(5, 9);
  });
});

// ── The solid follows its profile: regenerate and transforms ────────────────

/** The same solid with its sources gone, so nothing regenerates it. */
function detach(h: H) {
  const s = only(h.drawing);
  h.drawing.remove([...h.drawing.modelSpace().all()].filter((e) => e.consumedBy).map((e) => e.id));
  const p = s.primitive as { profileId?: string; sections?: { id: string }[] };
  const prim = { ...s.primitive } as Record<string, unknown>;
  if (p.profileId) prim.profileId = "gone";
  if (p.sections) prim.sections = p.sections.map((x) => ({ ...x, id: `gone${x.id}` }));
  h.drawing.replace({ ...s, primitive: prim } as unknown as SolidEntity);
}

describe("⛔ a tilted solid's profile regenerates it IN the solid's frame", () => {
  /**
   * ⚠⚠ The regenerate read a profile's in-plane coordinates as the solid's
   * plan (`toLocal(e.at, e.rotation, loop)`), true only while both are flat.
   * Every transform carries the consumed profile and then regenerates, so a
   * tilted solid would have been rebuilt from the wrong frame on its first MOVE.
   * The control: the same solid DETACHED, which nothing regenerates — the
   * transforms are oracle-tested on such bodies (`rotateSolids`, `mirrorSolids`).
   */
  const MAKERS: { name: string; make: (h: H) => Promise<void>; curved: boolean }[] = [
    { name: "an extrusion", make: async (h) => { await drawL(h); selectAll(h); await drive(h.session, extrudeCommand, ["5"]); }, curved: false },
    { name: "a revolution", make: async (h) => { await drawL(h); selectAll(h); await drive(h.session, revolveCommand, ["-1,-1", "20,0"]); }, curved: true },
    { name: "a loft", make: loftTwoRectangles, curved: false },
  ];
  const OPS: { name: string; cmd: CommandDef; answers: string[] }[] = [
    { name: "MOVE", cmd: moveCommand, answers: ["0,0", "6,-3"] },
    { name: "ROTATE", cmd: rotateCommand, answers: ["2,1", "37"] },
    { name: "MIRROR", cmd: mirrorCommand, answers: ["0,0", "3,7", "Yes"] },
    { name: "SCALE", cmd: scaleCommand, answers: ["2,1", "1.5"] },
    { name: "COPY", cmd: copyCommand, answers: ["0,0", "6,-3", ""] },
  ];
  for (const m of MAKERS) {
    for (const op of OPS) {
      it(`${m.name} on the roof, ${op.name}: with its profile, exactly as detached`, async () => {
        const [a, b] = [await inFrame(ROOF, m.make), await inFrame(ROOF, m.make)];
        detach(b);
        a.drawing.setSelection([only(a.drawing).id]);
        b.drawing.setSelection([only(b.drawing).id]);
        await drive(a.session, op.cmd, op.answers);
        await drive(b.session, op.cmd, op.answers);
        const byId = (x: SolidEntity, y: SolidEntity) => x.id.localeCompare(y.id);
        const [ga, gb] = [live(a.drawing).sort(byId), live(b.drawing).sort(byId)];
        expect(ga.length).toBe(gb.length);
        ga.forEach((s, i) => expect(mappedDefect(gb[i]!, s, (q) => q, { reflection: false, curved: m.curved })).toBeNull());
      });
    }
  }

  for (const m of [...MAKERS, { name: "a sweep", make: (h: H) => sweepL(h), curved: true }]) {
    it(`${m.name} on the roof is regenerated into ITSELF: its sources re-read, nothing moves`, async () => {
      const h = await inFrame(ROOF, m.make);
      const before = only(h.drawing);
      // Every source put back as it is: the regenerate runs and must change nothing.
      const sources = [...h.drawing.modelSpace().all()].filter((e) => e.consumedBy || e.type === "polyline");
      for (const e of sources) h.drawing.replace({ ...e } as Entity);
      expect(mappedDefect(before, only(h.drawing), (q) => q, { reflection: false, curved: m.curved })).toBeNull();
    });
  }

  it("an L extruded on the roof, its profile edited to a longer L: the body a fresh EXTRUDE of that L makes", async () => {
    const run = (corner: string) => inFrame(ROOF, async (h) => {
      await drive(h.session, rectangleCommand, ["1,2", corner]);
      selectAll(h);
      await drive(h.session, extrudeCommand, ["3"]);
    });
    const [a, b] = [await run("5,4"), await run("7,4")];
    const profileOf = (h: H) => [...h.drawing.modelSpace().all()].find((e) => e.consumedBy) as PolylineEntity;
    a.drawing.replace({ ...profileOf(a), vertices: profileOf(b).vertices.map((v) => ({ ...v })) });
    expect(mappedDefect(only(b.drawing), only(a.drawing), (q) => q, { reflection: false, curved: false })).toBeNull();
  });

});

// ── Files saved by earlier builds ───────────────────────────────────────────

describe("⚠ a file an earlier build saved: OPEN rebuilds the upright body it made (`profileSolidRepair.ts`)", () => {
  /**
   * What an earlier build stored for EXTRUDE of an L on the roof: the body
   * UPRIGHT, `at` the profile's in-plane base point, `elevation` the profile's —
   * built here as that builder built it, from today's correct pair. The full
   * census, both ways, is `io/profileSolidRebuildOnOpen.test.ts`.
   */
  async function oldBuildPair() {
    const h = await inFrame(ROOF, async (x) => { await drawL(x); selectAll(x); await drive(x.session, extrudeCommand, ["5"]); });
    const now = only(h.drawing);
    const profile = [...h.drawing.modelSpace().all()].find((e) => e.consumedBy)!;
    const { tilt: _tilt, ...rest } = now;
    const old: SolidEntity = { ...rest, at: profileBase(profileLoop(profile)!), elevation: profile.elevation };
    h.drawing.replace(old);
    return { h, old, profile, now };
  }

  it("opens as today's body, on the roof — ruling of 2026-10-06", async () => {
    const { h, now } = await oldBuildPair();
    const { drawing, rebuiltProfileSolids } = deserialize(JSON.parse(JSON.stringify(serialize(h.drawing))), "back");
    expect(rebuiltProfileSolids).toBe(1);
    expect(mappedDefect(now, drawing.get(now.id) as SolidEntity, (q) => q, { reflection: false, curved: false })).toBeNull();
  });

  it("before it is saved and reopened, an edit of its profile regenerates it the way that build did", async () => {
    const { h, old, profile } = await oldBuildPair();
    h.drawing.replace({ ...profile } as Entity);
    expect(solidFacesOf(only(h.drawing))).toEqual(solidFacesOf(old));
  });

  it("its signature: upright, with a tilted profile — and today's EXTRUDE does not have it", async () => {
    const { h } = await oldBuildPair();
    expect(isOldUprightProfileSolid(only(h.drawing), (id) => h.drawing.get(id))).toBe(true);
    const today = await inFrame(ROOF, async (x) => { await drawL(x); selectAll(x); await drive(x.session, extrudeCommand, ["5"]); });
    expect(isOldUprightProfileSolid(only(today.drawing), (id) => today.drawing.get(id))).toBe(false);
  });
});
