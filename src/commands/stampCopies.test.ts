import { afterEach, describe, expect, it, vi } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "./session";
import type { CommandDef } from "./types";
import {
  copyCommand,
  mirrorCommand,
  moveCommand,
  rotateCommand,
  scaleCommand,
} from "./modify/transformCommands";
import { copyClipCommand, pasteClipCommand } from "./edit/clipboardCommands";
import { offsetCommand } from "./modify/trimCommands";
import { boxCommand } from "./draw3d/boxCommand";
import { wedgeCommand } from "./draw3d/wedgeCommand";
import { cylinderCommand } from "./draw3d/cylinderCommand";
import { coneCommand } from "./draw3d/coneCommand";
import { pyramidCommand } from "./draw3d/pyramidCommand";
import { sphereCommand } from "./draw3d/sphereCommand";
import { torusCommand } from "./draw3d/torusCommand";
import { sectionCommand } from "./draw3d/cutCommands";
import { interfereCommand } from "./draw3d/interfereCommand";
import { unionCommand } from "./draw3d/booleanCommands";
import { regionCommand } from "./draw/regionCommand";
import { solidGripCommand } from "./draw3d/solidGripCommand";
import { stampForCommit } from "./stamp";
import {
  BY_LAYER,
  DEFAULT_APPEARANCE,
  makeCircle,
  makeLine,
  solidFacesOf,
  type Entity,
  type LineEntity,
  type SolidEntity,
} from "../engine/scene/entity";
import { pt } from "../engine/geometry/vec";
import type { Point3 } from "../engine/geometry/plane";
import { translateEntityInWorld } from "../engine/geometry/transform";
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
import { CURVED, mappedDefect, solid, TILT } from "../engine/geometry/__fixtures__/solidOracle";

/**
 * What `ctx.commit` stamps, and onto what (fix/066-tilted-ucs-solids).
 *
 * ⚠⚠ **Every commit used to be stamped as NEW geometry**, so a COPY took the
 * current elevation, plane and appearance as if it had just been drawn —
 * measured before the fix: with ELEV at 10, a COPY, PASTE or ROTATE Copy of
 * anything at Z 0 landed at Z 10; with the UCS tilted, a copy of a plan line was
 * given the tilted plane's normal and moved onto it; SECTION's outlines and
 * INTERFERE's bodies did the same. And a NEW solid on a tilted UCS was left
 * upright in plan at its construction-plane coordinates, carrying a `normal`
 * nothing that draws a solid reads.
 *
 * ⚠ The oracle for a copy is the SAME COMMAND applied in place — MOVE for COPY,
 * MIRROR erasing its source, ROTATE and SCALE without Copy — which commits
 * through `ctx.modify` and so was never stamped. A copy must be that result,
 * field for field, under a new id — with NO exception. There was one: a ByLayer
 * copy took the current colour, until it was ruled (2026-10-06) that a copy keeps
 * ByLayer, as the conventional COPY does (fix/066-ucs-commands). OFFSET is a copy
 * too, and was stamped as new geometry outright: it is measured below.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("d", "D");
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  return { drawing, session };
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
  await running;
}

/**
 * A tilted UCS, lifted off the origin, turned in its plane. The turn was held at
 * 0 while a typed ROTATE angle was offset by it; fix/066-ucs-commands made a
 * typed turn frame-free, so it no longer needs holding back.
 */
const TILTED: Ucs = { ...rotatedAboutY(rotatedAboutX(WORLD_UCS, 0.9), 0.4), angle: 0.5, origin: { x: 2, y: 3, z: 4 } };
const TILTED_TURNED = TILTED;

/** The ambient states a commit can stamp from. Every one is set to something. */
const STATES: { name: string; set: (d: Drawing) => void }[] = [
  { name: "ELEV 10", set: (d) => (d.currentElevation = 10) },
  { name: "a tilted UCS", set: (d) => d.setUcs(TILTED) },
  {
    name: "a tilted UCS, ELEV 1.5, THICKNESS 2 and a current colour, linetype and lineweight",
    set: (d) => {
      d.setUcs(TILTED);
      d.currentElevation = 1.5;
      d.currentThickness = 2;
      d.currentColor = "#ff0000";
      d.currentLinetype = "DASHED";
      d.currentLineweight = 0.5;
    },
  },
];

/**
 * The operands: a plan line at Z 0, a circle on a plane of its own, and a
 * leaning solid — the three things a stamp could get wrong differently.
 */
function operands(d: Drawing): Entity[] {
  const es: Entity[] = [
    makeLine(d.nextId(), pt(1, 0), pt(5, 2), d.activeLayer),
    { ...makeCircle(d.nextId(), pt(3, 1), 2, d.activeLayer), normal: rotatedAboutX(WORLD_UCS, 0.5).normal, elevation: 3 },
    { ...solid({ kind: "box", length: 4, width: 2, height: 1 } as SolidEntity["primitive"], { at: pt(10, 5), rotation: 0.3, tilt: TILT }), id: d.nextId(), layerId: d.activeLayer },
  ];
  for (const e of es) d.add(e);
  return es;
}

const json = <T,>(e: T): T => JSON.parse(JSON.stringify(e)) as T;

/** Where two JSON values differ — numbers by more than 1e-9, anything else at all. */
function differences(a: unknown, b: unknown, path = "$"): string[] {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-9 ? [] : [`${path}: ${a} vs ${b}`];
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b ? [] : [`${path}: ${String(a)} vs ${String(b)}`];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].flatMap((k) => differences((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`));
}
const withoutId = (e: Entity) => {
  const { id: _id, ...rest } = json(e);
  return rest;
};

/** Each copy command and its in-place twin, with the same answers. */
const PAIRS: { name: string; copy: [CommandDef, string[]]; inPlace: [CommandDef, string[]] }[] = [
  { name: "COPY", copy: [copyCommand, ["0,0", "6,-3", ""]], inPlace: [moveCommand, ["0,0", "6,-3"]] },
  { name: "MIRROR keeping the source", copy: [mirrorCommand, ["0,0", "3,7", "No"]], inPlace: [mirrorCommand, ["0,0", "3,7", "Yes"]] },
  { name: "ROTATE Copy", copy: [rotateCommand, ["2,1", "C", "37"]], inPlace: [rotateCommand, ["2,1", "37"]] },
  { name: "SCALE Copy", copy: [scaleCommand, ["2,1", "C", "1.5"]], inPlace: [scaleCommand, ["2,1", "1.5"]] },
];

describe("⛔⛔ a COPY is the transform's result, not moved by the current state", () => {
  for (const { name, copy, inPlace } of PAIRS) {
    for (const state of STATES) {
      it(`${name}, under ${state.name}`, async () => {
        const a = harness();
        const sources = operands(a.drawing);
        const before = json(sources);
        state.set(a.drawing);
        a.drawing.setSelection(sources.map((e) => e.id));
        await drive(a.session, copy[0], copy[1]);
        const made = [...a.drawing.all()].filter((e) => !sources.some((s) => s.id === e.id));
        // The sources are untouched…
        expect(json(sources.map((s) => a.drawing.get(s.id)))).toEqual(before);

        const b = harness();
        const twins = operands(b.drawing);
        state.set(b.drawing);
        b.drawing.setSelection(twins.map((e) => e.id));
        await drive(b.session, inPlace[0], inPlace[1]);
        // …and the copies are what the in-place command made of them, field for
        // field: a ByLayer source gives a ByLayer copy whatever is current
        // (decided 2026-10-06; it used to take the current colour).
        const expected = twins.map((t) => withoutId(b.drawing.get(t.id)!));
        expect(made.map(withoutId)).toEqual(expected);
        for (const e of made) {
          expect(e.color).toBe(BY_LAYER);
          expect(e.linetype).toBe(BY_LAYER);
          expect(e.lineweight).toBe(BY_LAYER);
        }
        // A solid is never given a plane.
        for (const e of made) if (e.type === "solid") expect(e.normal).toBeUndefined();
      });
    }
  }
});

describe("⛔⛔ PASTE puts a copy at the insertion point IN THE WORLD, not moved by the current state", () => {
  let held = "";
  afterEach(() => vi.unstubAllGlobals());
  const stub = () =>
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: (s: string) => ((held = s), Promise.resolve()),
        readText: () => Promise.resolve(held),
      },
    });

  /** Paste the operands at `at`, under `state`, and return what landed. */
  async function paste(state: ((d: Drawing) => void) | null, at: string): Promise<Entity[]> {
    stub();
    const { drawing, session } = harness();
    const sources = operands(drawing);
    drawing.setSelection(sources.map((e) => e.id));
    await drive(session, copyClipCommand, []);
    drawing.clearSelection();
    state?.(drawing);
    await drive(session, pasteClipCommand, [at]);
    return [...drawing.all()].filter((e) => !sources.some((s) => s.id === e.id));
  }

  for (const state of STATES) {
    it(`under ${state.name}`, async () => {
      // The plan paste is the baseline: the content's position relative to the
      // insertion point, which every other state must keep.
      const plan = await paste(null, "20,30");
      const got = await paste(state.set, "20,30");
      const probe = new Drawing("p", "P");
      state.set(probe);
      const u = probe.ucs.current;
      // ⚠ The typed point is a UCS point, on the construction plane at ELEV.
      const w = worldPoint(u, fromUcs(u, pt(20, 30)), constructionElevation(u, probe.currentElevation));
      const shift: Point3 = { x: w.x - 20, y: w.y - 30, z: w.z };
      // ⚠ To 1e-9, and only here: the oracle is TWO translations (to the plan
      // paste, then by the shift) where the paste made ONE, and floating point
      // does not associate — measured, the last digit of a y differed. Every
      // field that is not a number must still match exactly, and a stamped
      // elevation, normal, thickness or colour is a field. A ByLayer source
      // pastes ByLayer whatever is current (decided 2026-10-06).
      const want = plan.map((e) => withoutId(translateEntityInWorld(e, shift)));
      expect(differences(got.map(withoutId), want)).toEqual([]);
    });
  }
});

describe("⛔⛔ an OFFSET is a copy: it keeps its source's plane, elevation and appearance", () => {
  // OFFSET committed as NEW geometry, so an offset of a line at Z 0 rose to
  // ELEV, and a ByLayer source's offset took the current colour, linetype and
  // lineweight. The conventional OFFSET keeps the source's properties.
  const states: { name: string; set: (d: Drawing) => void }[] = [
    { name: "ELEV 10", set: (d) => (d.currentElevation = 10) },
    {
      name: "a current colour, linetype and lineweight",
      set: (d) => {
        d.currentColor = "#ff0000";
        d.currentLinetype = "DASHED";
        d.currentLineweight = 0.5;
      },
    },
  ];
  const sources = (d: Drawing): Entity[] => [
    makeLine(d.nextId(), pt(0, 0), pt(10, 0), d.activeLayer),
    { ...makeLine(d.nextId(), pt(0, 20), pt(10, 20), d.activeLayer), elevation: 4, color: "#00ff00", transparency: 30 } as Entity,
  ];
  for (const state of states) {
    it(`under ${state.name}`, async () => {
      const { drawing, session } = harness();
      const src = sources(drawing);
      for (const e of src) drawing.add(e);
      state.set(drawing);
      // Distance 2; each line, then a side point above it; Enter ends.
      await drive(session, offsetCommand, ["2", "5,0", "5,5", "5,20", "5,25", ""]);
      const made = [...drawing.all()].filter((e) => !src.some((s) => s.id === e.id)) as LineEntity[];
      expect(made.length).toBe(2);
      for (const [i, s] of src.entries()) {
        const want = withoutId({ ...(s as LineEntity), a: pt(0, (s as LineEntity).a.y + 2), b: pt(10, (s as LineEntity).b.y + 2) });
        expect(differences(withoutId(made[i]), want)).toEqual([]);
      }
    });

    it(`Both sides at once, under ${state.name}`, async () => {
      // The `Both` keyword commits its pair through a second call, which the
      // one-sided case above cannot see (a mutant there survived).
      const { drawing, session } = harness();
      const [s] = sources(drawing).slice(1);
      drawing.add(s);
      state.set(drawing);
      await drive(session, offsetCommand, ["2", "5,20", "Both", ""]);
      const made = [...drawing.all()].filter((e) => e.id !== s.id) as LineEntity[];
      expect(made.length).toBe(2);
      const ys = made.map((m) => m.a.y).sort((a, b) => a - b);
      expect(ys).toEqual([18, 22]);
      for (const m of made) {
        const want = withoutId({ ...(s as LineEntity), a: pt(0, m.a.y), b: pt(10, m.a.y) });
        expect(differences(withoutId(m), want)).toEqual([]);
      }
    });
  }
});

// ------------------------------------------------------- new solids, on a plane

/**
 * Each §16.10 primitive with its answers. The same answers on the WORLD UCS
 * build the oracle: that body, carried by the tilted UCS's frame, is where the
 * tilted UCS must put it ("created on the construction plane — the base sits on
 * it, and height runs along UCS Z").
 */
const PRIMITIVES: { name: string; cmd: CommandDef; answers: string[] }[] = [
  { name: "BOX", cmd: boxCommand, answers: ["1,2", "5,4", "3"] },
  { name: "WEDGE", cmd: wedgeCommand, answers: ["1,2", "5,4", "3"] },
  { name: "CYLINDER", cmd: cylinderCommand, answers: ["1,2", "2", "3"] },
  // A typed axis endpoint leans the body in its own frame first, so this is
  // the case that tells the order the two rotations compose in.
  { name: "CYLINDER by axis endpoint", cmd: cylinderCommand, answers: ["1,2", "2", "A", "4,5,6"] },
  { name: "CONE", cmd: coneCommand, answers: ["1,2", "2", "3"] },
  { name: "PYRAMID", cmd: pyramidCommand, answers: ["1,2", "5", "2", "3"] },
  { name: "SPHERE", cmd: sphereCommand, answers: ["1,2", "2"] },
  { name: "TORUS", cmd: torusCommand, answers: ["1,2", "3", "1"] },
];

describe("⛔⛔ a NEW solid on a TILTED UCS is created on the construction plane", () => {
  const ELEV = 1.5;
  // ⚠ With NO in-plane angle, and that is held back on purpose: a primitive's
  // corners on a UCS turned in its plane are docs/internal/RELEASE.md's open "BOX corners on
  // a UCS with an in-plane angle" — with `TILTED`'s 0.5 all eight of these fail
  // against the UCS's own axes (measured, fix/066-ucs-commands), and that is
  // its own card.
  const TILTED = { ...TILTED_TURNED, angle: 0 };
  for (const { name, cmd, answers } of PRIMITIVES) {
    it(name, async () => {
      const flat = harness();
      flat.drawing.currentElevation = ELEV;
      await drive(flat.session, cmd, answers);
      const oracle = [...flat.drawing.all()] as SolidEntity[];
      expect(oracle.length).toBe(1);

      const tilted = harness();
      tilted.drawing.setUcs(TILTED);
      tilted.drawing.currentElevation = ELEV;
      tilted.drawing.currentThickness = 2;
      await drive(tilted.session, cmd, answers);
      const got = [...tilted.drawing.all()] as SolidEntity[];
      expect(got.length).toBe(1);

      // Neither a plane nor a thickness: a solid has a shape of its own.
      expect(got[0].normal).toBeUndefined();
      expect(got[0].thickness).toBeUndefined();
      // The plan body, carried by the UCS: its origin plus its three axes.
      const f = ucsPlane(TILTED);
      const o = TILTED.origin;
      const carry = (q: Point3): Point3 => ({
        x: o.x + f.x.x * q.x + f.y.x * q.y + f.z.x * q.z,
        y: o.y + f.x.y * q.x + f.y.y * q.y + f.z.y * q.z,
        z: o.z + f.x.z * q.x + f.y.z * q.y + f.z.z * q.z,
      });
      expect(mappedDefect(oracle[0], got[0], carry, { reflection: false, curved: CURVED.has(got[0].primitive.kind) })).toBeNull();
    });
  }

  it("a BOX on a WALL whose base lands at world Z 0 is not lifted to ELEV", async () => {
    // ⚠ The one case the stamp's `!onPlane` guard is for: a body put on a
    // tilted plane whose base lands EXACTLY at world Z 0 has no elevation field,
    // and must not then be read as "not decided yet" and given the construction
    // plane's. A wall (normal −Y, exactly) with corners either side of its own
    // y = 0 puts the base centre there with ELEV at 3. Every other fixture here
    // lands off Z 0, which is why this one exists (mutation-checked).
    const wall: Ucs = { name: "wall", origin: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: -1, z: 0 }, angle: 0 };
    const { drawing, session } = harness();
    drawing.setUcs(wall);
    drawing.currentElevation = 3;
    await drive(session, boxCommand, ["1,-2", "5,2", "4"]);
    const [b] = [...drawing.all()] as SolidEntity[];
    expect(b.elevation).toBeUndefined();
    // The base centre is at plane (3, 0), three in front of the wall: world (3, −3, 0).
    expect(b.at).toEqual({ x: 3, y: -3 });
    const ys = solidFacesOf(b).flat().map((q) => q.y);
    // The height runs along the wall's normal, −Y, from the base at y = −3.
    expect([Math.min(...ys), Math.max(...ys)].map((v) => Math.round(v * 1e9) / 1e9)).toEqual([-7, -3]);
  });

  it("the height prompt's preview is the body the commit makes", () => {
    // ⚠ The preview is stamped through the same function the commit is; this is
    // the one place the two could part, so it is asked rather than assumed.
    const d = new Drawing("d", "D");
    d.setUcs(TILTED);
    d.currentElevation = ELEV;
    const body = { ...solid({ kind: "box", length: 4, width: 2, height: 3 } as SolidEntity["primitive"], { at: pt(3, 3) }), id: "b" } as SolidEntity;
    const [a] = stampForCommit(d, [body]) as SolidEntity[];
    const [b] = stampForCommit(d, [body]) as SolidEntity[];
    expect(solidFacesOf(a)).toEqual(solidFacesOf(b));
  });

  it("on a plan UCS a new solid is stamped exactly as before: ELEV, and nothing else", () => {
    const d = new Drawing("d", "D");
    d.currentElevation = 7;
    const body = { ...solid({ kind: "box", length: 4, width: 2, height: 3 } as SolidEntity["primitive"], { at: pt(3, 3) }), id: "b" } as SolidEntity;
    const [a] = stampForCommit(d, [body]) as SolidEntity[];
    expect(a).toEqual({ ...body, elevation: 7 });
  });
});

// ---------------------------------------------- new objects already in the world

describe("⛔⛔ SECTION, INTERFERE and a region UNION are not moved by the current state", () => {
  for (const state of STATES) {
    it(`SECTION at level 0, under ${state.name}`, async () => {
      const { drawing, session } = harness();
      const b = { ...solid({ kind: "box", length: 4, width: 2, height: 1 } as SolidEntity["primitive"], { at: pt(10, 5), elevation: -0.5 }), id: drawing.nextId() } as SolidEntity;
      drawing.add(b);
      state.set(drawing);
      drawing.setSelection([b.id]);
      await drive(session, sectionCommand, ["0"]);
      const drawn = [...drawing.all()].filter((e) => e.id !== b.id);
      expect(drawn.length).toBe(1);
      // On the plane it was cut at — world Z 0 — and on no other.
      expect(drawn[0].elevation ?? 0).toBe(0);
      expect(drawn[0].normal).toBeUndefined();
      expect(drawn[0].thickness).toBeUndefined();
    });

    it(`INTERFERE, under ${state.name}`, async () => {
      const { drawing, session } = harness();
      const box = (at: { x: number; y: number }) =>
        ({ ...solid({ kind: "box", length: 4, width: 2, height: 1 } as SolidEntity["primitive"], { at }), id: drawing.nextId() }) as SolidEntity;
      const [a, b] = [box(pt(10, 5)), box(pt(11, 5.5))];
      drawing.add(a);
      drawing.add(b);
      state.set(drawing);
      drawing.setSelection([a.id, b.id]);
      await drive(session, interfereCommand, ["", "Yes"]);
      const clash = [...drawing.all()].filter((e) => e.id !== a.id && e.id !== b.id) as SolidEntity[];
      expect(clash.length).toBe(1);
      expect(clash[0].normal).toBeUndefined();
      // Where the two overlap: Z 0 to 1, as both bodies are.
      const zs = solidFacesOf(clash[0]).flat().map((q) => q.z);
      expect([Math.min(...zs), Math.max(...zs)]).toEqual([0, 1]);
    });
  }

  it("a region UNION under ELEV 10 stays on its operands' plane", async () => {
    const { drawing, session } = harness();
    const square = (x: number): Entity =>
      ({
        id: drawing.nextId(),
        type: "polyline",
        layerId: drawing.activeLayer,
        ...DEFAULT_APPEARANCE,
        closed: true,
        vertices: [pt(x, 0), pt(x + 4, 0), pt(x + 4, 4), pt(x, 4)].map((p) => ({ ...p, bulge: 0 })),
      }) as Entity;
    drawing.add(square(0));
    drawing.add(square(2));
    drawing.setSelection([...drawing.all()].map((e) => e.id));
    await drive(session, regionCommand, [""]);
    drawing.currentElevation = 10;
    drawing.setSelection([...drawing.all()].filter((e) => e.type === "region").map((e) => e.id));
    await drive(session, unionCommand, [""]);
    const regions = [...drawing.all()].filter((e) => e.type === "region");
    expect(regions.length).toBe(1);
    expect(regions[0].elevation).toBeUndefined();
  });

  for (const state of STATES) {
    it(`a face EXTRUDED off a solid, under ${state.name}, stands on that face`, async () => {
      const { drawing, session } = harness();
      const b = { ...solid({ kind: "box", length: 10, width: 6, height: 4 } as SolidEntity["primitive"], { at: pt(0, 0) }), id: drawing.nextId() } as SolidEntity;
      drawing.add(b);
      state.set(drawing);
      // The +X face's hot grip; Enter cycles Push/Pull to Extrude face.
      await drive(session, solidGripCommand(b.id, "box:+x"), ["", "2"]);
      const made = [...drawing.all()].filter((e) => e.id !== b.id) as SolidEntity[];
      expect(made.length).toBe(1);
      expect(made[0].normal).toBeUndefined();
      // Off the face at x = 5, two units out, over the box's own height.
      const f = solidFacesOf(made[0]).flat();
      const span = (k: "x" | "y" | "z") => [Math.min(...f.map((q) => q[k])), Math.max(...f.map((q) => q[k]))];
      expect(span("x")).toEqual([5, 7]);
      expect(span("z")).toEqual([0, 4]);
    });
  }
});
