import { describe, expect, it } from "vitest";
import { rotateEntityInWorld, scaleEntityInWorld, translateEntityInWorld } from "./transform";
import { pt } from "./vec";
import { type SolidEntity } from "../scene/entity";
import { type Point3 } from "../scene/solid";
import { CURVED, KINDS, PLACEMENTS, mappedDefect, solid } from "./__fixtures__/solidOracle";
import { Drawing } from "../scene/drawing";
import { constructionElevation, fromUcs, rotatedAboutX, rotatedAboutY, worldPoint, WORLD_UCS } from "../scene/ucs";
import { CommandSession } from "../../commands/session";
import { moveCommand, rotateCommand, scaleCommand } from "../../commands/modify/transformCommands";

/**
 * ROTATE on every solid kind, measured (fix/066-tilted-ucs-solids).
 *
 * ⚠⚠ The oracle is the one MIRROR's tests use (`__fixtures__/solidOracle.ts`):
 * the SOURCE's world faces, turned about the axis, against the result's own —
 * vertices as a set, the surface both ways with its facing, and the signed
 * volume. A rotation keeps handedness, so no face is reversed.
 *
 * ⚠ Before this branch a solid turned about a NON-vertical axis — ROTATE on a
 * tilted UCS — went through the planar re-framing: 54 of 54 kind × placement
 * fixtures came back wrong, each carrying a `normal`. And a solid carrying a
 * stray normal (which `stampForCommit` gave every solid committed on a tilted
 * UCS) was moved, scaled and turned in that plane's frame even in plan.
 */

const unit = (v: Point3): Point3 => {
  const l = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

/** The world rotation by `angle` about the axis through `o` along unit `k` (Rodrigues). */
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

const ANGLE = 0.7;
const ROOF = rotatedAboutX(WORLD_UCS, Math.PI / 3);
const AXES: { name: string; o: Point3; k: Point3 }[] = [
  { name: "a vertical axis (plan)", o: { x: 3, y: -4, z: 0 }, k: { x: 0, y: 0, z: 1 } },
  { name: "an oblique axis", o: { x: 3, y: -4, z: 2 }, k: unit({ x: 0.35, y: -0.25, z: 1 }) },
  { name: "a roof's normal (UCS turned 60° about X)", o: { x: 0, y: 0, z: 0 }, k: ROOF.normal },
  // Straight down: a turn the plan path would take the wrong way round.
  { name: "a vertical axis pointing DOWN", o: { x: 3, y: -4, z: 1 }, k: { x: 0, y: 0, z: -1 } },
];

const defect = (src: SolidEntity, got: SolidEntity, m: (q: Point3) => Point3) =>
  mappedDefect(src, got, m, { reflection: false, curved: CURVED.has(src.primitive.kind) });

for (const ax of AXES) {
  describe(`⛔⛔ ROTATE about ${ax.name} gives the true image of every solid kind`, () => {
    for (const { name, p } of KINDS) {
      for (const { name: where, extra } of PLACEMENTS) {
        it(`${name}, ${where}`, () => {
          const source = solid(p(), extra);
          const turned = rotateEntityInWorld(source, ax.o, ax.k, ANGLE) as SolidEntity;
          // A solid places itself by its own frame; a plane normal on one is a
          // field nothing that draws a solid reads.
          expect(turned.normal).toBeUndefined();
          expect(defect(source, turned, turnAbout(ax.o, ax.k, ANGLE))).toBeNull();
        });
      }
    }
  });
}

describe("ROTATE stores what a plan ROTATE would, where the body ends up upright", () => {
  it("an upright body turned about a vertical axis gets a bearing and no tilt", () => {
    const source = solid(KINDS[0].p(), PLACEMENTS[1].extra);
    const turned = rotateEntityInWorld(source, { x: 3, y: -4, z: 0 }, { x: 0, y: 0, z: -1 }, ANGLE) as SolidEntity;
    expect(turned.tilt).toBeUndefined();
    expect(turned.rotation).toBeCloseTo(source.rotation - ANGLE, 12);
    expect(turned.elevation).toBe(source.elevation);
  });

  it("a body tipped and tipped back stands upright again, with no tilt written", () => {
    const source = solid(KINDS[0].p(), PLACEMENTS[1].extra);
    const k = unit({ x: 1, y: 2, z: 0.5 });
    const there = rotateEntityInWorld(source, { x: 0, y: 0, z: 0 }, k, ANGLE) as SolidEntity;
    expect(there.tilt).toBeDefined();
    const back = rotateEntityInWorld(there, { x: 0, y: 0, z: 0 }, k, -ANGLE) as SolidEntity;
    expect(back.tilt).toBeUndefined();
    expect(back.at.x).toBeCloseTo(source.at.x, 9);
    expect(back.at.y).toBeCloseTo(source.at.y, 9);
    expect(back.elevation).toBeCloseTo(source.elevation!, 9);
    expect(back.rotation).toBeCloseTo(source.rotation, 9);
  });
});

describe("⛔⛔ a solid carrying a STRAY normal is moved, scaled and turned in the world", () => {
  // What files saved by earlier builds hold: every solid committed while the UCS
  // was tilted carries that plane's normal. Nothing draws it, so every
  // transform must ignore it too.
  const delta = { x: 5, y: 7, z: -3 };
  const o = { x: 3, y: -4, z: 2 };
  for (const { name, p } of KINDS) {
    for (const { name: where, extra } of PLACEMENTS) {
      it(`${name}, ${where}`, () => {
        const source = solid(p(), { ...extra, normal: ROOF.normal });
        const moved = translateEntityInWorld(source, delta) as SolidEntity;
        expect(defect(source, moved, (q) => ({ x: q.x + delta.x, y: q.y + delta.y, z: q.z + delta.z }))).toBeNull();
        const scaled = scaleEntityInWorld(source, o, 1.5) as SolidEntity;
        expect(
          defect(source, scaled, (q) => ({ x: o.x + (q.x - o.x) * 1.5, y: o.y + (q.y - o.y) * 1.5, z: o.z + (q.z - o.z) * 1.5 })),
        ).toBeNull();
        // In PLAN, about a vertical axis: the fast path, which the stray field
        // used to divert — a 90° turn left the body where it was.
        const turned = rotateEntityInWorld(source, o, { x: 0, y: 0, z: 1 }, Math.PI / 2) as SolidEntity;
        expect(defect(source, turned, turnAbout(o, { x: 0, y: 0, z: 1 }, Math.PI / 2))).toBeNull();
      });
    }
  }

  it("it keeps its grips in plan", () => {
    const drawing = new Drawing("d", "D");
    const stray = { ...solid(KINDS[0].p(), PLACEMENTS[1].extra), id: drawing.nextId(), normal: ROOF.normal } as SolidEntity;
    const clean = { ...solid(KINDS[0].p(), PLACEMENTS[1].extra), id: drawing.nextId() } as SolidEntity;
    drawing.add(stray);
    drawing.add(clean);
    expect(drawing.grippable(clean)).toBe(true);
    expect(drawing.grippable(stray)).toBe(true);
    // And on the plane the stray normal NAMES, it is offered nothing a clean
    // solid is not: the field is not a plane the body is on.
    drawing.setUcs(ROOF);
    expect(drawing.grippable(stray)).toBe(drawing.grippable(clean));
  });

  it("turned about a non-vertical axis, it comes back without the field", () => {
    // As MIRROR drops it: an orientation re-derived is the moment to stop
    // carrying a plane the body never had.
    const source = solid(KINDS[0].p(), { ...PLACEMENTS[1].extra, normal: ROOF.normal });
    const turned = rotateEntityInWorld(source, { x: 0, y: 0, z: 0 }, unit({ x: 1, y: 2, z: 0.5 }), ANGLE) as SolidEntity;
    expect(turned.normal).toBeUndefined();
  });
});

// ------------------------------------------------------- through the commands

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  return { drawing, session };
}

async function drive(session: CommandSession, cmd: Parameters<CommandSession["run"]>[0], lines: readonly string[]) {
  const running = session.run(cmd);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  await settle();
  await running;
}

const json = <T,>(e: T): T => JSON.parse(JSON.stringify(e)) as T;

describe("⛔⛔ ROTATE through the command on a TILTED UCS, every kind, in place and Copy", () => {
  // The axis is the construction plane's normal through the picked base point.
  // A UCS turned about X and then Y, lifted, with ELEV set: nothing about it is
  // the plan's, so nothing can pass by accident.
  //
  // ⚠ Its in-plane `angle` is 17°, and the turn is still 37°. It was held at 0
  // while a TYPED angle was read "in the UCS" (`session.ts`): ROTATE 37 on a UCS
  // at an angle of 17° turned 54°. It was ruled (2026-10-06) that a typed turn is
  // exactly what is typed, and fix/066-ucs-commands made it so.
  const ucs = {
    ...rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4),
    angle: (17 * Math.PI) / 180,
    origin: { x: 2, y: 3, z: 4 },
  };
  const ELEV = 1.5;
  for (const { name, p } of KINDS) {
    for (const copy of [false, true]) {
      it(`${name}, ${copy ? "Copy" : "in place"}`, async () => {
        const { drawing, session } = harness();
        const original = { ...solid(p(), PLACEMENTS[2].extra), id: drawing.nextId(), layerId: drawing.activeLayer } as SolidEntity;
        drawing.add(original);
        const before = json(original);
        drawing.setUcs(ucs);
        drawing.currentElevation = ELEV;
        drawing.setSelection([original.id]);
        await drive(session, rotateCommand, copy ? ["7,-2", "C", "37"] : ["7,-2", "37"]);

        const all = [...drawing.all()] as SolidEntity[];
        expect(all.length).toBe(copy ? 2 : 1);
        const got = copy ? all.find((e) => e.id !== original.id)! : all[0];
        if (copy) expect(json(drawing.get(original.id))).toEqual(before);
        // ⚠ The typed base point is in the UCS's own axes, and the axis runs
        // through it on the construction plane — read back through the UCS
        // rather than restated.
        const o = worldPoint(ucs, fromUcs(ucs, pt(7, -2)), constructionElevation(ucs, ELEV));
        expect(got.normal).toBeUndefined();
        expect(defect(original, got, turnAbout(o, unit(ucs.normal), (37 * Math.PI) / 180))).toBeNull();
      });
    }
  }
});

describe("⛔⛔ a solid carrying a stray normal, through MOVE, SCALE and ROTATE in plan", () => {
  const cases = [
    { cmd: moveCommand, lines: ["0,0", "5,7"], m: (q: Point3) => ({ x: q.x + 5, y: q.y + 7, z: q.z }) },
    { cmd: scaleCommand, lines: ["3,-4", "2"], m: (q: Point3) => ({ x: 3 + (q.x - 3) * 2, y: -4 + (q.y + 4) * 2, z: q.z * 2 }) },
    { cmd: rotateCommand, lines: ["3,-4", "90"], m: turnAbout({ x: 3, y: -4, z: 0 }, { x: 0, y: 0, z: 1 }, Math.PI / 2) },
  ];
  for (const { cmd, lines, m } of cases) {
    it(cmd.id, async () => {
      const { drawing, session } = harness();
      const original = { ...solid(KINDS[6].p(), PLACEMENTS[1].extra), id: drawing.nextId(), normal: ROOF.normal } as SolidEntity;
      drawing.add(original);
      drawing.setSelection([original.id]);
      await drive(session, cmd, lines);
      expect(defect(original, drawing.get(original.id) as SolidEntity, m)).toBeNull();
    });
  }
});
