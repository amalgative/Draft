import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { polylineCommand } from "../draw/polyline";
import { extrudeCommand } from "./extrudeCommand";
import { revolveCommand } from "./revolveCommand";
import { sweepCommand } from "./sweepCommand";
import { loftCommand } from "./loftCommand";
import { copyCommand, mirrorCommand, moveCommand, rotateCommand, scaleCommand } from "../modify/transformCommands";
import { solidFacesOf, type Entity, type SolidEntity } from "../../engine/scene/entity";
import type { Point3 } from "../../engine/geometry/plane";
import { profileLoop, sectionFrame } from "../../engine/scene/profile";
import type { SweepParams } from "../../engine/scene/solid";
import { rotatedAboutX, rotatedAboutZ, ucsFrame, withOrigin, WORLD_UCS, type Ucs } from "../../engine/scene/ucs";
import { mappedDefect, reflect3, signedVolume } from "../../engine/geometry/__fixtures__/solidOracle";

/**
 * ⛔⛔ **An operation solid transformed WITH its sources is the true image of
 * what it was — and stays so when the sources regenerate it**
 * (fix/066-tilted-followups; spec.md §16.11).
 *
 * The transforms carry a solid's consumed sources with it, and §3.10's
 * regenerate then re-reads the solid from them. Measured before this branch,
 * against the TRUE image of the body (a world map, not the same command run
 * elsewhere):
 *
 * - **REVOLVE** with its profile on the RIGHT of its axis — REVOLVE Y on an
 *   outline right of the Y axis, or two axis points typed top to bottom —
 *   built the body mirrored ALONG the axis: it did not pass through its own
 *   profile (11.7 off for an L). `sectionOf` turned the axis round to bring
 *   the profile to its left, and the solid was built along the axis it had.
 *   And because MIRROR moves the profile to the other side of the reflected
 *   axis, every REVOLVE'd solid MIRRORED with its profile regenerated so.
 * - **SWEEP** ROTATEd or MIRRORed with its profile and path regenerated with
 *   its section rolled by the turn, or the wrong hand round: the section was
 *   read off the profile's own plane axes, which turn with it. It now keeps a
 *   `roll` (`SweepParams.roll`) and is read in the solid's frame.
 * - LOFT and EXTRUDE were right, and are held here too.
 *
 * ⚠ Each transform is applied, then every source is put back as it is, which
 * runs the regenerate: a body right only until its first edit is not right.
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

const ROOF: Ucs = withOrigin(rotatedAboutX(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 4 });
const PLAN30: Ucs = withOrigin(rotatedAboutZ(WORLD_UCS, Math.PI / 6), { x: 2, y: 3, z: 0 });

/** A chiral L, area 60, centroid (4.4, 4.3). */
const L = ["0,1", "12,1", "12,4", "4,4", "4,10", "0,10", "Close"];
const L_POINTS = [[0, 1], [12, 1], [12, 4], [4, 4], [4, 10], [0, 10]] as const;
const drawL = (h: H) => drive(h.session, polylineCommand, L);

/** What each maker returns: ids that must be selected with the solid (a sweep's PATH is not consumed). */
type Maker = { name: string; curved: boolean; make: (h: H) => Promise<string[]> };
const MAKERS: Maker[] = [
  { name: "EXTRUDE", curved: false, make: async (h) => { await drawL(h); selectAll(h); await drive(h.session, extrudeCommand, ["5"]); return []; } },
  { name: "REVOLVE, profile LEFT of the axis", curved: true, make: async (h) => { await drawL(h); selectAll(h); await drive(h.session, revolveCommand, ["-1,-1", "20,0"]); return []; } },
  { name: "REVOLVE Y, profile RIGHT of the axis", curved: true, make: async (h) => { await drawL(h); selectAll(h); await drive(h.session, revolveCommand, ["Y"]); return []; } },
  {
    name: "SWEEP, aligned",
    curved: true,
    make: async (h) => {
      await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
      const profile = [...h.drawing.modelSpace().all()].map((e) => e.id);
      await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"]);
      const path = [...h.drawing.modelSpace().all()].map((e) => e.id).filter((id) => !profile.includes(id));
      h.drawing.setSelection(profile);
      await drive(h.session, sweepCommand, ["30,0"]);
      return path;
    },
  },
  {
    name: "LOFT",
    curved: false,
    make: async (h) => {
      await drawL(h);
      h.drawing.currentElevation = 6;
      await drive(h.session, polylineCommand, ["8,6", "13,6", "13,9", "8,9", "Close"]);
      h.drawing.currentElevation = 0;
      const running = h.session.run(loftCommand);
      await settle();
      h.session.submitText("6,1");
      await settle();
      h.drawing.currentElevation = 6;
      h.session.submitText("13,7");
      await settle();
      h.session.submitText("");
      await settle();
      await settle();
      h.session.cancel();
      await running;
      h.drawing.currentElevation = 0;
      return [];
    },
  },
];

const turn = (o: { x: number; y: number }, a: number) => (q: Point3): Point3 => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return { x: o.x + (q.x - o.x) * c - (q.y - o.y) * s, y: o.y + (q.x - o.x) * s + (q.y - o.y) * c, z: q.z };
};
const OPS: { name: string; cmd: CommandDef; answers: string[]; map: (q: Point3) => Point3; reflection: boolean; copy: boolean }[] = [
  { name: "MOVE", cmd: moveCommand, answers: ["0,0", "6,-3"], map: (q) => ({ x: q.x + 6, y: q.y - 3, z: q.z }), reflection: false, copy: false },
  { name: "ROTATE 37", cmd: rotateCommand, answers: ["2,1", "37"], map: turn({ x: 2, y: 1 }, (37 * Math.PI) / 180), reflection: false, copy: false },
  { name: "MIRROR, erasing", cmd: mirrorCommand, answers: ["0,0", "3,7", "Yes"], map: reflect3({ x: 0, y: 0 }, { x: 3, y: 7 }), reflection: true, copy: false },
  { name: "MIRROR, keeping", cmd: mirrorCommand, answers: ["0,0", "3,7", "No"], map: reflect3({ x: 0, y: 0 }, { x: 3, y: 7 }), reflection: true, copy: true },
  { name: "SCALE 1.5", cmd: scaleCommand, answers: ["2,1", "1.5"], map: (q) => ({ x: 2 + (q.x - 2) * 1.5, y: 1 + (q.y - 1) * 1.5, z: q.z * 1.5 }), reflection: false, copy: false },
  { name: "COPY", cmd: copyCommand, answers: ["0,0", "6,-3", ""], map: (q) => ({ x: q.x + 6, y: q.y - 3, z: q.z }), reflection: false, copy: true },
];

/** Put every source back as it is: §3.10's regenerate re-reads every solid from them. */
const regenerate = (h: H) => {
  for (const e of [...h.drawing.modelSpace().all()]) if (e.type !== "solid") h.drawing.replace({ ...e } as Entity);
};

describe("⛔⛔ transformed WITH its sources, and regenerated: the true image", () => {
  for (const [frame, u] of [["the World UCS", WORLD_UCS], ["the 30° roof", ROOF]] as const) {
    for (const m of MAKERS) {
      for (const op of OPS) {
        it(`${m.name} on ${frame}, ${op.name}`, async () => {
          const h = harness();
          h.drawing.setUcs(u);
          const extra = await m.make(h);
          h.drawing.setUcs(WORLD_UCS);
          const source = only(h.drawing);
          const before = new Set([...h.drawing.modelSpace().all()].map((e) => e.id));
          h.drawing.setSelection([source.id, ...extra]);
          await drive(h.session, op.cmd, op.answers);
          const check = () => {
            const after = live(h.drawing);
            const image = op.copy ? after.find((s) => !before.has(s.id)) : after.find((s) => s.id === source.id);
            expect(image, h.echoes.slice(-1)[0]).toBeDefined();
            expect(mappedDefect(source, image!, op.map, { reflection: op.reflection, curved: m.curved })).toBeNull();
            // A copy leaves the original exactly where it was.
            if (op.copy) {
              const kept = after.find((s) => s.id === source.id)!;
              expect(mappedDefect(source, kept, (q) => q, { reflection: false, curved: m.curved })).toBeNull();
            }
          };
          check();
          regenerate(h);
          check();
        });
      }
    }
  }
});

describe("⛔ a REVOLVE'd body passes through its own profile, whichever side of the axis it is on", () => {
  /** The nearest body vertex to each of the L's corners, which lie on the body's surface. */
  const AXES: { name: string; answers: string[]; around: { o: [number, number]; d: [number, number] } }[] = [
    { name: "left of an axis typed left to right", answers: ["-1,-1", "20,0"], around: { o: [-1, -1], d: [21, 1] } },
    { name: "right of the same axis typed right to left", answers: ["20,0", "-1,-1"], around: { o: [-1, -1], d: [21, 1] } },
    { name: "X", answers: ["X"], around: { o: [0, 0], d: [1, 0] } },
    { name: "Y — the profile on its RIGHT", answers: ["Y"], around: { o: [0, 0], d: [0, 1] } },
    { name: "an axis typed bottom to top, right of the profile", answers: ["-2,0", "-2,5"], around: { o: [-2, 0], d: [0, 1] } },
    { name: "the same axis typed top to bottom", answers: ["-2,5", "-2,0"], around: { o: [-2, 0], d: [0, 1] } },
  ];
  for (const a of AXES) {
    it(`about ${a.name}`, async () => {
      const h = harness();
      await drawL(h);
      selectAll(h);
      await drive(h.session, revolveCommand, a.answers);
      const body = only(h.drawing);
      // Every corner of the L is on the body: within the chord of its facets.
      const faces = solidFacesOf(body, 0.001);
      const verts = faces.flat();
      for (const [x, y] of L_POINTS) {
        const near = Math.min(...verts.map((v) => Math.hypot(v.x - x, v.y - y, v.z)));
        expect(near, `corner ${x},${y}`).toBeLessThan(0.2);
      }
      // Pappus, by hand: the L's area times the path of its centroid (4.4, 4.3).
      const [ox, oy] = a.around.o;
      const [dx, dy] = a.around.d;
      const dist = Math.abs((4.4 - ox) * dy - (4.3 - oy) * dx) / Math.hypot(dx, dy);
      const v = signedVolume(faces);
      expect(Math.abs(v - 2 * Math.PI * 60 * dist) / (2 * Math.PI * 60 * dist)).toBeLessThan(1e-3);
    });
  }
});

describe("SWEEP's roll", () => {
  it("is the UCS's in-plane angle, on a UCS turned 30°, and absent on the World UCS", async () => {
    const run = async (u: Ucs) => {
      const h = harness();
      h.drawing.setUcs(u);
      await MAKERS[3]!.make(h);
      return only(h.drawing).primitive as SweepParams;
    };
    expect((await run(PLAN30)).roll).toBeCloseTo(Math.PI / 6, 12);
    expect("roll" in (await run(WORLD_UCS)) && (await run(WORLD_UCS)).roll !== undefined).toBe(false);
  });

  it("⚠ a sweep with no roll — every one saved before it existed — reads its section to the bit as before", async () => {
    const h = harness();
    await MAKERS[3]!.make(h);
    const s = only(h.drawing);
    const p = s.primitive as SweepParams;
    expect(p.roll).toBeUndefined();
    const profile = [...h.drawing.modelSpace().all()].find((e) => e.consumedBy === s.id)!;
    // `sectionFrame` is what the regenerate read before the roll existed.
    expect(p.section).toEqual(sectionFrame(profileLoop(profile)!, true));
    regenerate(h);
    expect((only(h.drawing).primitive as SweepParams).section).toEqual(sectionFrame(profileLoop(profile)!, true));
  });

  it("the Base point picked on a UCS turned 30° rides the path as the World one does, carried", async () => {
    const run = async (u: Ucs) => {
      const h = harness();
      h.drawing.setUcs(u);
      await drive(h.session, polylineCommand, ["-1,0", "1,0", "1,1", "-0.5,1", "-0.5,3", "-1,3", "Close"]);
      const profile = [...h.drawing.modelSpace().all()].map((e) => e.id);
      await drive(h.session, polylineCommand, ["20,0", "40,0", "50,12"]);
      h.drawing.setSelection(profile);
      // The base point at the L's outer corner (−1, 0).
      await drive(h.session, sweepCommand, ["B", "-1,0", "30,0"]);
      return only(h.drawing);
    };
    const [flat, got] = [await run(WORLD_UCS), await run(PLAN30)];
    // ⚠ Stated by hand, since the comparison runs the same code twice: the
    // profile's bounds are x −1…1, y 0…3, so its base is (0, 1.5) and the corner
    // (−1, 0) is (−1, −1.5) from it — in the section's own frame.
    const bp = (flat.primitive as SweepParams).basePoint!;
    expect(bp.x).toBeCloseTo(-1, 12);
    expect(bp.y).toBeCloseTo(-1.5, 12);
    const f = ucsFrame(PLAN30);
    const carry = (q: Point3): Point3 => ({
      x: PLAN30.origin.x + f.x.x * q.x + f.y.x * q.y,
      y: PLAN30.origin.y + f.x.y * q.x + f.y.y * q.y,
      z: q.z,
    });
    expect(mappedDefect(flat, got, carry, { reflection: false, curved: true })).toBeNull();
  });

  it("MIRROR sets it to π − roll; MIRROR twice gives it back", async () => {
    const h = harness();
    h.drawing.setUcs(PLAN30);
    const path = await MAKERS[3]!.make(h);
    h.drawing.setUcs(WORLD_UCS);
    const s = only(h.drawing);
    h.drawing.setSelection([s.id, ...path]);
    await drive(h.session, mirrorCommand, ["0,0", "3,7", "Yes"]);
    expect((only(h.drawing).primitive as SweepParams).roll).toBeCloseTo(Math.PI - Math.PI / 6, 12);
    h.drawing.setSelection([s.id, ...path]);
    await drive(h.session, mirrorCommand, ["0,0", "3,7", "Yes"]);
    expect((only(h.drawing).primitive as SweepParams).roll).toBeCloseTo(Math.PI / 6, 12);
  });
});
