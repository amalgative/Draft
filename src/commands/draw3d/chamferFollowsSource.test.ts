import { afterEach, describe, expect, it } from "vitest";
import { chamferSolidCommand } from "./chamferCommand";
import { sourceCloseCommand, sourceEditCommand } from "./sourceEditCommands";
import { mirrorCommand, moveCommand } from "../modify/transformCommands";
import { CommandSession } from "../session";
import type { CommandDef } from "../types";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import type { ChamferParams, SolidPrimitive } from "../../engine/scene/solid";
import { chamferFaceSet } from "../../engine/scene/chamfer";
import { mirrorEntity } from "../../engine/geometry/transform";
import { ModifyEntitiesCommand } from "../../engine/commands/entityCommands";
import { historyFor } from "../../engine/commands/historyFor";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { setChamferDistances } from "../modify/filletCommands";
import { serialize, deserialize } from "../../io/amdr";
import { pt } from "../../engine/geometry/vec";
import { t } from "../../i18n/t";
import { runUnless } from "../../testing/privateFixtures";
import { NEEDS_ROUND_EDGES } from "../../testing/roundEdgeKernel";

/**
 * ⚠⚠ **A chamfer follows its source** (decided 2026-10-20, §16.13b) — the
 * fillet's rule, with the one thing a fillet does not have: its edges are the
 * kernel's NAMES (`+x+z`, `s0|top`). So MIRROR re-finds them on the mirrored
 * source, and an edit that changes the source's faces — which renumbers them —
 * keeps the last body rather than bevelling whatever edge answers to the name.
 *
 * Driven: CHAMFERSOLID through a session, SOURCE on the result, the edit as the
 * one undo step a palette or grip edit commits, MIRROR, MOVE and SOURCECLOSE.
 */

afterEach(() => {
  setSubobjectSelection(null);
  setChamferDistances(0, 0);
});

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

async function drive(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

function add(drawing: Drawing, primitive: SolidPrimitive): SolidEntity {
  const solid: SolidEntity = {
    id: drawing.nextId(),
    type: "solid",
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    at: pt(0, 0),
    rotation: 0,
    primitive,
  };
  drawing.add(solid);
  return solid;
}

const BOX = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;
const SQUARE = { kind: "extrusion", profileId: "p", loop: [pt(0, 0), pt(10, 0), pt(10, 8), pt(0, 8)], height: 5 } as SolidPrimitive;

const chamfers = (d: Drawing): SolidEntity[] =>
  [...d.all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy && e.primitive.kind === "chamfer");
const chamfered = (d: Drawing): SolidEntity => {
  const c = chamfers(d);
  if (c.length !== 1) throw new Error(`expected one chamfer, found ${c.length}`);
  return c[0]!;
};
const params = (e: SolidEntity) => e.primitive as ChamferParams;

/** The source as it stands, edited by `edit` as ONE undo step. */
function editSource(d: Drawing, id: string, edit: (p: SolidPrimitive) => SolidPrimitive) {
  const before = d.get(id) as SolidEntity;
  const after: SolidEntity = { ...before, primitive: edit(before.primitive) };
  historyFor(d).execute(new ModifyEntitiesCommand(d, [before], [after], "Properties"));
}

const hasCorner = (e: SolidEntity, x: number, y: number, z: number): boolean =>
  solidFacesOf(e).some((f) => f.some((q) => Math.hypot(q.x - x, q.y - y, q.z - z) < 1e-6));

/** The -y+z edge of a 40 × 30 × 20 box, 3 across the top and 5 down the side. */
async function chamferedBox() {
  const h = harness();
  const box = add(h.drawing, BOX);
  await drive(h.session, chamferSolidCommand, ["0,-15,20", "Next", "", "3", "5", ""]);
  expect(params(chamfered(h.drawing))).toMatchObject({ base: "+z", edges: ["-y+z"] });
  return { ...h, sourceId: box.id };
}

describe("⚠⚠ a chamfer follows its source", () => {
  it("records the source's faces when it is made", async () => {
    const { drawing } = await chamferedBox();
    expect(params(chamfered(drawing)).sourceFaces).toEqual(["+x", "+y", "+z", "-x", "-y", "-z"]);
  });

  it("SOURCE opens the box; lengthening it there lengthens the bevelled body", async () => {
    const { drawing, session, echoes, sourceId } = await chamferedBox();
    await drive(session, sourceEditCommand, ["20,0"]);
    expect(drawing.selectable(drawing.get(sourceId)!)).toBe(true);
    editSource(drawing, sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
    const c = chamfered(drawing);
    // The bevel runs the new length: 3 in from the side on top, 5 down it.
    expect(hasCorner(c, 30, -12, 20)).toBe(true);
    expect(hasCorner(c, 30, -15, 15)).toBe(true);
    expect(hasCorner(c, 20, -12, 20)).toBe(false);
    await drive(session, sourceCloseCommand, []);
    // It followed, so closing says nothing more than that it closed.
    expect(echoes[echoes.length - 1]).toBe(t("sourceEdit.echo.closed"));
  });

  it("undo puts the bevelled body back with its source", async () => {
    const { drawing, sourceId } = await chamferedBox();
    const before = params(chamfered(drawing)).mesh;
    editSource(drawing, sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
    historyFor(drawing).undo();
    expect(params(chamfered(drawing)).mesh.verts.length).toBe(before.verts.length);
    expect(hasCorner(chamfered(drawing), 20, -12, 20)).toBe(true);
  });

  it("an edit the distances no longer fit keeps the last body, and SOURCECLOSE says why", async () => {
    const { drawing, session, echoes, sourceId } = await chamferedBox();
    const before = params(chamfered(drawing)).mesh;
    await drive(session, sourceEditCommand, ["20,0"]);
    // 4 high: 5 down the side cuts the whole side away.
    editSource(drawing, sourceId, (p) => ({ ...p, height: 4 }) as SolidPrimitive);
    expect(params(chamfered(drawing)).mesh).toEqual(before);
    await drive(session, sourceCloseCommand, []);
    const last = echoes[echoes.length - 1]!;
    expect(last.startsWith(t("chamferSolid.echo.notRebuilt", { reason: "" }))).toBe(true);
  });
});

describe("⚠⚠ an edit that changes the source's faces keeps the last body — the bevel never moves edge", () => {
  it("a square extrusion made a pentagon: `+z|s0` would name another side; the body is kept, and said", async () => {
    const { drawing, session, echoes } = harness();
    const src = add(drawing, SQUARE);
    await drive(session, chamferSolidCommand, ["5,0,5", "Next", "", "1", "2", ""]);
    expect(params(chamfered(drawing)).edges).toEqual(["+z|s0"]);
    const before = params(chamfered(drawing)).mesh;
    await drive(session, sourceEditCommand, ["10,4"]);
    // A vertex inserted in the chamfered side: it and every side after it renumber.
    editSource(drawing, src.id, (p) => ({ ...p, loop: [pt(0, 0), pt(5, -3), pt(10, 0), pt(10, 8), pt(0, 8)] }) as SolidPrimitive);
    expect(params(chamfered(drawing)).mesh).toEqual(before);
    await drive(session, sourceCloseCommand, []);
    expect(echoes[echoes.length - 1]).toBe(t("chamferSolid.echo.facesChanged"));
  });

  it("CONTROL: an edit that keeps the faces — a corner moved — is followed", async () => {
    const { drawing, session } = harness();
    const src = add(drawing, SQUARE);
    await drive(session, chamferSolidCommand, ["5,0,5", "Next", "", "1", "2", ""]);
    const before = params(chamfered(drawing)).mesh;
    editSource(drawing, src.id, (p) => ({ ...p, loop: [pt(0, 0), pt(14, 0), pt(14, 8), pt(0, 8)] }) as SolidPrimitive);
    expect(params(chamfered(drawing)).mesh).not.toEqual(before);
    // Next took s0 as the base: 1 down it, 2 in across the top — and the bevel
    // still runs the side from (0,0) to (14,0), now to its new end.
    expect(params(chamfered(drawing)).base).toBe("s0");
    expect(hasCorner(chamfered(drawing), 14, 2, 5)).toBe(true);
    expect(hasCorner(chamfered(drawing), 14, 0, 4)).toBe(true);
  });
});

describe("⚠⚠ MIRROR keeps the bevel on the mirrored edges", () => {
  for (const erase of ["Yes", "No"] as const) {
    it(`a box, mirrored in the X axis (erase ${erase}), then its source edited`, async () => {
      const { drawing, session } = await chamferedBox();
      drawing.setSelection([chamfered(drawing).id]);
      await drive(session, mirrorCommand, ["-10,0", "10,0", erase]);
      const mirrored = chamfers(drawing)[chamfers(drawing).length - 1]!;
      // The bevel was on -y; mirrored, it is on +y — and the names say so.
      expect(params(mirrored)).toMatchObject({ base: "+z", edges: ["+y+z"] });
      expect(hasCorner(mirrored, 20, 12, 20)).toBe(true);
      editSource(drawing, params(mirrored).sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
      const after = chamfers(drawing)[chamfers(drawing).length - 1]!;
      expect(hasCorner(after, 30, 12, 20)).toBe(true);
      expect(hasCorner(after, 30, 15, 15)).toBe(true);
      expect(hasCorner(after, 30, -12, 20)).toBe(false);
    });
  }

  it("⚠ a five-sided prism — the kind MIRROR turns half round — keeps its bevel on the mirrored side", async () => {
    const { drawing, session } = harness();
    const p5 = { kind: "pyramid", sides: 5, radius: 10, topRadius: 10, height: 12 } as SolidPrimitive;
    const src = add(drawing, p5);
    // s0 runs from the corner at 90° to the one at 162°: its midpoint, on the base.
    const [a, b] = [90, 162].map((deg) => ({ x: 10 * Math.cos((deg * Math.PI) / 180), y: 10 * Math.sin((deg * Math.PI) / 180) }));
    const mid = { x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 };
    await drive(session, chamferSolidCommand, [`${mid.x},${mid.y},0`, "", "2", "3", ""]);
    expect(params(chamfered(drawing)).edges).toEqual(["base|s0"]);
    drawing.setSelection([chamfered(drawing).id]);
    await drive(session, mirrorCommand, ["-10,0", "10,0", "Yes"]);
    // s0 ran from (0, 10) to (-9.51, 3.09); mirrored in the X axis it runs from
    // (0, -10) to (-9.51, -3.09). A bevel along a whole edge cuts away both of
    // its corners on the base, so the body has neither of those, and keeps the
    // corners of the sides it did not touch.
    const near = (e: SolidEntity, x: number, y: number) =>
      solidFacesOf(e).some((f) => f.some((q) => Math.hypot(q.x - x, q.y - y, q.z) < 1e-3));
    const [cx, cy] = [10 * Math.cos((162 * Math.PI) / 180), 10 * Math.sin((162 * Math.PI) / 180)];
    const check = () => {
      const c = chamfered(drawing);
      expect(near(c, 0, -10)).toBe(false);
      expect(near(c, cx, -cy)).toBe(false);
      expect(near(c, -cx, -cy)).toBe(true);
      // The corner at 234°, mirrored, untouched.
      expect(near(c, 10 * Math.cos((234 * Math.PI) / 180), -10 * Math.sin((234 * Math.PI) / 180))).toBe(true);
    };
    check();
    editSource(drawing, src.id, (p) => ({ ...p, height: 15 }) as SolidPrimitive);
    check();
  });
});

/** Every corner of a body, in polar form about the Z axis — radius and height, rounded. */
const ringsOf = (e: SolidEntity): Set<string> => {
  const r = (x: number) => Math.round(x * 1e6) / 1e6 + 0;
  return new Set(solidFacesOf(e).flatMap((f) => f.map((q) => `${r(Math.hypot(q.x - e.at.x, q.y - e.at.y))}@${r(q.z)}`)));
};

const CYLINDER = { kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive;

/** A cylinder with its top rim chamfered, 1 across the top and 2 down the side. */
async function chamferedCylinder() {
  const h = harness();
  const cyl = add(h.drawing, CYLINDER);
  await drive(h.session, chamferSolidCommand, ["3.2139,3.8302,10", "Next", "", "1", "2", ""]);
  expect(params(chamfered(h.drawing))).toMatchObject({ base: "+z", edges: ["+z"], sourceFaces: ["+z", "-z", "side"] });
  return { ...h, sourceId: cyl.id };
}

runUnless(NEEDS_ROUND_EDGES).describe("⚠⚠ a ROUND chamfer follows its source (the public kernel)", () => {
  it("the cylinder made taller: the bevel rides up with its top", async () => {
    const { drawing, sourceId } = await chamferedCylinder();
    expect(ringsOf(chamfered(drawing))).toContain("4@10");
    editSource(drawing, sourceId, (p) => ({ ...p, height: 25 }) as SolidPrimitive);
    const rings = ringsOf(chamfered(drawing));
    // 1 in from the rim across the new top, 2 down the side from it.
    expect(rings).toContain("4@25");
    expect(rings).toContain("5@23");
    expect(rings).not.toContain("4@10");
  });

  it("the cylinder made wider: the bevel is the same distances on the new rim", async () => {
    const { drawing, sourceId } = await chamferedCylinder();
    editSource(drawing, sourceId, (p) => ({ ...p, radius: 8 }) as SolidPrimitive);
    const rings = ringsOf(chamfered(drawing));
    expect(rings).toContain("7@10");
    expect(rings).toContain("8@8");
  });

  it("a cone turned to a point loses its top: the faces changed, so the body is kept, and said", async () => {
    const { drawing, session, echoes } = harness();
    const src = add(drawing, { kind: "cone", radius: 5, topRadius: 2, height: 10 } as SolidPrimitive);
    await drive(session, chamferSolidCommand, ["5,0,0", "", "1", "1", ""]);
    expect(params(chamfered(drawing))).toMatchObject({ base: "-z", edges: ["-z"] });
    const before = params(chamfered(drawing)).mesh;
    await drive(session, sourceEditCommand, ["5,0"]);
    editSource(drawing, src.id, (p) => ({ ...p, topRadius: 0 }) as SolidPrimitive);
    expect(params(chamfered(drawing)).mesh).toEqual(before);
    await drive(session, sourceCloseCommand, []);
    expect(echoes[echoes.length - 1]).toBe(t("chamferSolid.echo.facesChanged"));
  });

  for (const erase of ["Yes", "No"] as const) {
    it(`⚠⚠ MIRROR (erase ${erase}) keeps the record — the rim is FOUND on the mirrored cylinder — and it still follows`, async () => {
      const { drawing, session } = await chamferedCylinder();
      drawing.setSelection([chamfered(drawing).id]);
      await drive(session, mirrorCommand, ["20,-10", "20,10", erase]);
      const mirrored = chamfers(drawing)[chamfers(drawing).length - 1]!;
      expect(mirrored.at.x).toBeCloseTo(40, 9);
      expect(params(mirrored)).toMatchObject({ base: "+z", edges: ["+z"], sourceFaces: ["+z", "-z", "side"] });
      editSource(drawing, params(mirrored).sourceId, (p) => ({ ...p, height: 25 }) as SolidPrimitive);
      expect(ringsOf(chamfers(drawing)[chamfers(drawing).length - 1]!)).toContain("4@25");
    });
  }

  it("⚠ a revolution — a tube's inner rim — through MIRROR, a save and an OPEN, keeps its record", async () => {
    const { drawing, session } = harness();
    add(drawing, {
      kind: "revolution",
      profileId: "p",
      section: [pt(0, 3), pt(10, 3), pt(10, 5), pt(0, 5), pt(0, 3)].map((q) => ({ t: q.x, r: q.y })),
    } as unknown as SolidPrimitive);
    // The inner rim at the axis origin, r 3 round local X; its faces are [s3, s0]: the bottom ring is the base.
    await drive(session, chamferSolidCommand, [`0,${3 * Math.cos(1)},${3 * Math.sin(1)}`, "", "0.5", "2", ""]);
    expect(params(chamfered(drawing))).toMatchObject({ base: "s3", edges: ["r0"], sourceFaces: ["s0", "s1", "s2", "s3"] });
    drawing.setSelection([chamfered(drawing).id]);
    await drive(session, mirrorCommand, ["-10,7", "10,7", "Yes"]);
    const mirrored = chamfered(drawing);
    expect(params(mirrored)).toMatchObject({ base: "s3", edges: ["r0"], sourceFaces: ["s0", "s1", "s2", "s3"] });
    const back = deserialize(JSON.parse(JSON.stringify(serialize(drawing))), "d2").drawing;
    expect(params(back.get(mirrored.id) as SolidEntity).sourceFaces).toEqual(["s0", "s1", "s2", "s3"]);
  });

  it("⚠ the cylinder's chamfer saves and opens with its record, and the opened one still follows", async () => {
    const { drawing, sourceId } = await chamferedCylinder();
    const made = chamfered(drawing);
    const back = deserialize(JSON.parse(JSON.stringify(serialize(drawing))), "d2").drawing;
    expect(back.get(made.id)).toEqual(made);
    editSource(back, sourceId, (p) => ({ ...p, height: 25 }) as SolidPrimitive);
    expect(ringsOf(back.get(made.id) as SolidEntity)).toContain("4@25");
  });
});

describe("the record, in a file", () => {
  const roundTrip = (d: Drawing) => deserialize(JSON.parse(JSON.stringify(serialize(d))), "d2").drawing;

  it("saves and opens with its record, and the opened chamfer still follows", async () => {
    const { drawing, sourceId } = await chamferedBox();
    const made = chamfered(drawing);
    const back = roundTrip(drawing);
    expect(params(back.get(made.id) as SolidEntity).sourceFaces).toEqual(params(made).sourceFaces);
    expect(back.get(made.id)).toEqual(made);
    editSource(back, sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
    expect(hasCorner(back.get(made.id) as SolidEntity, 30, -12, 20)).toBe(true);
  });

  it("⚠ an OLD file — no record — keeps its body until it is chamfered again, and SOURCE says so", async () => {
    const { drawing, sourceId } = await chamferedBox();
    const made = chamfered(drawing);
    // As a build before 2026-10-20 wrote it: the same chamfer, no record.
    const { sourceFaces: _r, ...old } = params(made);
    drawing.replace({ ...made, primitive: old });
    const back = roundTrip(drawing);
    const echoes: string[] = [];
    const session = new CommandSession(back, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: (s) => echoes.push(s) });
    await drive(session, sourceEditCommand, ["20,0"]);
    expect(echoes).toContain(t("chamferSolid.echo.sourceUnrecorded"));
    editSource(back, sourceId, (p) => ({ ...p, length: 60 }) as SolidPrimitive);
    expect(params(back.get(made.id) as SolidEntity).mesh).toEqual(old.mesh);
  });

  it("⚠⚠ a file an OLDER build MIRRORED — names and record left as they were — is not trusted on OPEN", async () => {
    const { drawing, sourceId } = await chamferedBox();
    const made = chamfered(drawing);
    // An older build's MIRROR: both mirrored, nothing re-named, the record kept.
    // Source first, so this build's own regenerate does not run on the pair.
    const source = drawing.get(sourceId) as SolidEntity;
    drawing.replace(mirrorEntity(source, pt(-10, 0), pt(10, 0)));
    drawing.replace(mirrorEntity(made, pt(-10, 0), pt(10, 0)));
    expect(params(chamfered(drawing))).toMatchObject({ edges: ["-y+z"], sourceFaces: chamferFaceSet(BOX)! });
    const back = roundTrip(drawing);
    const opened = back.get(made.id) as SolidEntity;
    expect(params(opened).sourceFaces).toBeUndefined();
    // A MOVE of the pair replaces the source, and the bevel stays on +y.
    const s2 = new CommandSession(back, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
    back.setSelection([made.id]);
    await drive(s2, moveCommand, ["0,0", "5,0"]);
    const moved = back.get(made.id) as SolidEntity;
    expect(hasCorner(moved, 25, 12, 20)).toBe(true);
    expect(hasCorner(moved, 25, -12, 20)).toBe(false);
  });

  it("CONTROL: a file THIS build mirrored keeps its record through OPEN", async () => {
    const { drawing, session } = await chamferedBox();
    drawing.setSelection([chamfered(drawing).id]);
    await drive(session, mirrorCommand, ["-10,0", "10,0", "Yes"]);
    const back = roundTrip(drawing);
    expect(params(back.get(chamfered(drawing).id) as SolidEntity).sourceFaces).toEqual(chamferFaceSet(BOX));
  });
});
