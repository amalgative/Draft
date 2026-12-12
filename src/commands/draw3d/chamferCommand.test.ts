import { afterEach, describe, expect, it } from "vitest";
import { chamferRefusalMessage, chamferSolidCommand } from "./chamferCommand";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { DEFAULT_APPEARANCE, solidFacesOf, type SolidEntity } from "../../engine/scene/entity";
import { meshVolume, ROUND_SECTORS, type ChamferRefusal } from "../../engine/scene/chamfer";
import { solidFootprint, type ChamferParams, type SolidPrimitive } from "../../engine/scene/solid";
import { solidTopology } from "../../engine/render3d/subobject";
import { setSubobjectSelection } from "../../engine/render3d/subobjectSelection";
import { historyFor } from "../../engine/commands/historyFor";
import { serialize, deserialize } from "../../io/amdr";
import { setChamferDistances } from "../modify/filletCommands";
import { pt } from "../../engine/geometry/vec";
import { t } from "../../i18n/t";
import { solidKindName } from "./solidKindName";
import type { SolidKindTerm } from "../../engine/scene/solidKindTerm";
import { runUnless } from "../../testing/privateFixtures";
import { KERNEL_CHAMFERS_ROUND_EDGES, NEEDS_FLAT_ONLY_KERNEL, NEEDS_ROUND_EDGES } from "../../testing/roundEdgeKernel";

/**
 * CHAMFER on a solid, driven through a real session: the prompts in their
 * classic order, Next, Loop, the refusals, the one undo step, and a save and
 * open of the result.
 *
 * ⚠ Edges are picked with TYPED 3D points (`x,y,z`), which is the same answer a
 * snapped click in the 3D pane gives — a point lying on the edge.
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

const BOX = { kind: "box", length: 40, width: 30, height: 20 } as SolidPrimitive;
const CYLINDER = { kind: "cylinder", radius: 5, height: 10 } as SolidPrimitive;

async function drive(session: CommandSession, lines: readonly string[]) {
  const running = session.run(chamferSolidCommand);
  for (const l of lines) {
    await settle();
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
}

const live = (drawing: Drawing): SolidEntity[] =>
  [...drawing.all()].filter((e): e is SolidEntity => e.type === "solid" && !e.consumedBy);

const chamfered = (drawing: Drawing): ChamferParams => {
  const made = live(drawing).find((e) => e.primitive.kind === "chamfer");
  if (!made) throw new Error("no chamfered solid");
  return made.primitive as ChamferParams;
};

const hasCorner = (e: SolidEntity, x: number, y: number, z: number): boolean =>
  solidFacesOf(e).some((f) => f.some((q) => Math.hypot(q.x - x, q.y - y, q.z - z) < 1e-9));

afterEach(() => {
  setSubobjectSelection(null);
  setChamferDistances(0, 0);
});

describe("the prompts, in order", () => {
  it("edge, surface (Next), base distance, other distance, Enter — one edge chamfered", async () => {
    const { drawing, session, echoes } = harness();
    add(drawing, BOX);
    // The +x+z edge, at its midpoint. The kernel offers +x first; Next is +z.
    await drive(session, ["20,0,20", "Next", "", "3", "5", ""]);
    const p = chamfered(drawing);
    expect(p).toMatchObject({ base: "+z", edges: ["+x+z"], dBase: 3, dOther: 5 });
    expect(meshVolume(p.mesh)).toBeCloseTo(24000 - (3 * 5) / 2 * 30, 9);
    const made = live(drawing)[0];
    // dBase (3) across the TOP, dOther (5) down the +x face.
    expect(hasCorner(made, 17, 15, 20)).toBe(true);
    expect(hasCorner(made, 20, 15, 15)).toBe(true);
    expect(echoes[echoes.length - 1]).toBe(t("chamferSolid.echo.done.one", { count: 1, dBase: "3.0000", dOther: "5.0000" }));
  });

  it("⚠⚠ Next SWAPS which face the distances are measured on", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    // No Next: the base is +x, so 3 lies down the +x face and 5 across the top.
    await drive(session, ["20,0,20", "", "3", "5", ""]);
    const p = chamfered(drawing);
    expect(p.base).toBe("+x");
    const made = live(drawing)[0];
    expect(hasCorner(made, 20, 15, 17)).toBe(true);
    expect(hasCorner(made, 15, 15, 20)).toBe(true);
    expect(hasCorner(made, 17, 15, 20)).toBe(false);
  });

  it("Next twice is back where it started", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    await drive(session, ["20,0,20", "Next", "Next", "OK", "3", "5", ""]);
    expect(chamfered(drawing).base).toBe("+x");
  });

  it("⚠ the base surface is OUTLINED while it is asked about, and Next moves the outline", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    const running = session.run(chamferSolidCommand);
    await settle();
    session.submitText("20,0,20");
    await settle();
    // No body is previewed yet, so every world path is the outline and the edge.
    const outline = () => session.ghost.bodies(0.01).flat();
    // +x first: every outline point has x = 20.
    expect(outline().length).toBeGreaterThan(0);
    expect(outline().every((q) => q.x === 20)).toBe(true);
    session.submitText("Next");
    await settle();
    // +z now (the picked edge is drawn too, and it lies on both).
    expect(outline().every((q) => q.z === 20)).toBe(true);
    session.cancel();
    await running;
  });

  it("more edges on the base surface are added; Enter finishes", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    // +z base; then the -y+z edge (y = -15, z = 20) as well.
    await drive(session, ["20,0,20", "Next", "", "2", "2", "0,-15,20", ""]);
    const p = chamfered(drawing);
    expect([...p.edges].sort()).toEqual(["+x+z", "-y+z"]);
  });

  it("an edge NOT on the base surface is refused with Draft's sentence, and the set is kept", async () => {
    const { drawing, session, echoes } = harness();
    add(drawing, BOX);
    // -x-z is the bottom-left edge, nowhere near the top.
    await drive(session, ["20,0,20", "Next", "", "2", "2", "-20,0,0", ""]);
    expect(echoes).toContain(t("chamferSolid.refuse.edgeNotOnBase"));
    expect(chamfered(drawing).edges).toEqual(["+x+z"]);
  });

  it("a corner is not an edge — said, not guessed", async () => {
    const { drawing, session, echoes } = harness();
    add(drawing, BOX);
    await drive(session, ["20,15,20"]);
    expect(echoes).toContain(t("chamferSolid.refuse.corner"));
    expect(live(drawing)[0].primitive.kind).toBe("box");
  });

  it("the remembered distances are offered, and Enter takes them", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    setChamferDistances(2, 4);
    await drive(session, ["20,0,20", "Next", "", "", "", ""]);
    expect(chamfered(drawing)).toMatchObject({ dBase: 2, dOther: 4 });
  });

  it("a distance that would cut a face away is refused AT the prompt", async () => {
    const { drawing, session, echoes } = harness();
    add(drawing, BOX);
    // The top is 40 across: a base distance of 45 cannot fit.
    await drive(session, ["20,0,20", "Next", "", "45", "3", "50", "5", ""]);
    // And at the OTHER prompt, with both: 50 down a 20-tall side cannot fit.
    expect(echoes).toContain(t("chamferSolid.refuse.tooLarge", { dBase: "3.0000", dOther: "50.0000" }));
    // ⚠ Only the number the drafter typed — not the probe's other distance.
    expect(echoes).toContain(t("chamferSolid.refuse.baseTooLarge", { dBase: "45.0000" }));
    expect(chamfered(drawing)).toMatchObject({ dBase: 3, dOther: 5 });
  });
});

describe("Loop", () => {
  it("⚠⚠ takes EVERY edge of the base surface, and the volume says so", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    await drive(session, ["20,0,20", "Next", "", "3", "5", "Loop"]);
    const p = chamfered(drawing);
    expect([...p.edges].sort()).toEqual(["+x+z", "+y+z", "-x+z", "-y+z"]);
    // a·b·(L+W) − 4a²b/3 with a = 3 across the top and b = 5 down the sides.
    expect(meshVolume(p.mesh)).toBeCloseTo(24000 - (3 * 5 * 70 - (4 * 9 * 5) / 3), 9);
  });

  it("is the loop of the BASE surface, not of the other one", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    // Base +x: its four edges, none of them -x+z.
    await drive(session, ["20,0,20", "", "1", "1", "Loop"]);
    expect([...chamfered(drawing).edges].sort()).toEqual(["+x+y", "+x+z", "+x-y", "+x-z"]);
  });
});

describe("every kind it covers, through the command", () => {
  it("wedge: lands where the wedge was, with the hand-computed volume", async () => {
    const { drawing, session } = harness();
    const wedge = { kind: "wedge", length: 40, width: 30, height: 20 } as SolidPrimitive;
    add(drawing, wedge);
    // Edge -x|-y: the upright at the tall end, at x = -20, y = -15 in Draft's frame.
    // Faces of -x|-y come back as [-x, -y]; -x is the base.
    await drive(session, ["-20,-15,10", "", "4", "6", ""]);
    const p = chamfered(drawing);
    expect(p).toMatchObject({ base: "-x", edges: ["-x|-y"] });
    const removed = 20 * ((6 * 4) / 2) * (1 - 6 / (3 * 40));
    expect(meshVolume(p.mesh)).toBeCloseTo(12000 - removed, 9);
  });

  it("pyramid (hexagonal prism): a base edge", async () => {
    const { drawing, session } = harness();
    const p6 = { kind: "pyramid", sides: 6, radius: 10, topRadius: 10, height: 12 } as SolidPrimitive;
    add(drawing, p6);
    // s0 runs from the corner at 90° to the one at 150°: its midpoint, on the base.
    const a = { x: 0, y: 10 };
    const b = { x: 10 * Math.cos((150 * Math.PI) / 180), y: 10 * Math.sin((150 * Math.PI) / 180) };
    const mid = `${(a.x + b.x) / 2},${(a.y + b.y) / 2},0`;
    // facesOfEdge("base|s0") is [base, s0]: no Next.
    await drive(session, [mid, "", "2", "3", ""]);
    const p = chamfered(drawing);
    expect(p).toMatchObject({ base: "base", edges: ["base|s0"] });
    const full = ((3 * Math.sqrt(3)) / 2) * 100 * 12;
    expect(meshVolume(p.mesh)).toBeCloseTo(full - ((3 * 2 * 10) / 2 + (3 * 4) / (3 * Math.sqrt(3))), 9);
  });

  it("convex extrusion: a top edge", async () => {
    const { drawing, session } = harness();
    const ext = {
      kind: "extrusion",
      profileId: "p",
      loop: [pt(0, 0), pt(10, 0), pt(10, 8), pt(0, 8)],
      height: 5,
    } as SolidPrimitive;
    add(drawing, ext);
    await drive(session, ["5,0,5", "Next", "", "1", "2", ""]);
    const p = chamfered(drawing);
    expect(p.edges).toEqual(["+z|s0"]);
    expect(meshVolume(p.mesh)).toBeCloseTo(400 - 10, 9);
  });

  it("⚠ a ROTATED, raised box: picked in the world, bevelled in its own frame, drawn where it was", async () => {
    const { drawing, session } = harness();
    const src = add(drawing, BOX, { at: pt(100, 50), rotation: Math.PI / 2, elevation: 10 });
    // Rotated 90°: local +x points along world +y. The local +x+z edge is at
    // world y = 50 + 20, z = 10 + 20, running along world x.
    await drive(session, ["100,70,30", "Next", "", "3", "5", ""]);
    const made = live(drawing)[0];
    expect(made.primitive).toMatchObject({ kind: "chamfer", base: "+z", edges: ["+x+z"] });
    expect(hasCorner(made, 100 + 15, 70 - 3, 30)).toBe(true);
    expect(hasCorner(made, 100 + 15, 70, 25)).toBe(true);
    // ⚠ And its PLAN outline is where the box's was — not turned a second time.
    const bounds = (loops: { x: number; y: number }[][]) => {
      const pts = loops.flat();
      return [Math.min(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.x)), Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.y))];
    };
    const before = bounds(solidFootprint(src.at, src.rotation, src.primitive));
    const after = bounds(solidFootprint(made.at, made.rotation, made.primitive));
    after.forEach((v, i) => expect(v).toBeCloseTo(before[i], 9));
  });
});

describe("a Ctrl+clicked edge starts the command", () => {
  it("is mapped to the kernel's edge by its tagged segment", async () => {
    const { drawing, session } = harness();
    const s = add(drawing, BOX);
    const topo = solidTopology(s, 0.1);
    const index = topo.edges.findIndex(({ a, b }) => {
      const [p, q] = [topo.points[a], topo.points[b]];
      return p.x === 20 && q.x === 20 && p.z === 20 && q.z === 20;
    });
    expect(index).toBeGreaterThanOrEqual(0);
    setSubobjectSelection({ entity: s.id, kind: "edge", index, tolerance: 0.1 });
    await drive(session, ["Next", "", "3", "5", ""]);
    expect(chamfered(drawing)).toMatchObject({ base: "+z", edges: ["+x+z"] });
  });
});

/**
 * ⚠ The kernel pinned before the switch to the public one (`83a6704`) refuses a cylinder's
 * rims, and the refusal is the KERNEL's, said in Draft's sentence. After the switch this
 * block never runs (`src/testing/roundEdgeKernel.ts`).
 */
runUnless(NEEDS_FLAT_ONLY_KERNEL).describe("on the kernel pinned before the switch, a cylinder is refused", () => {
  it("a selected cylinder is refused with its sentence, and nothing is asked", async () => {
    const { drawing, session, echoes } = harness();
    const s = add(drawing, CYLINDER);
    drawing.setSelection([s.id]);
    const running = session.run(chamferSolidCommand);
    await settle();
    expect(session.pendingPrompt).toBeNull();
    await running;
    expect(echoes).toContain(chamferRefusalMessage({ key: "chamferSolid.refuse.notPrimitive", kind: "cylinder" }));
    // ⚠ And that sentence's list is the one this kernel makes true: no cylinders in it.
    expect(echoes).toContain(t("chamferSolid.refuse.notPrimitiveFlatOnly", { kind: solidKindName("cylinder") }));
    expect(live(drawing)[0].primitive.kind).toBe("cylinder");
  });

  it("a point on a cylinder's rim names the cylinder, not 'nothing there'", async () => {
    const { drawing, session, echoes } = harness();
    add(drawing, CYLINDER);
    await drive(session, ["5,0,10"]);
    expect(echoes).toContain(chamferRefusalMessage({ key: "chamferSolid.refuse.notPrimitive", kind: "cylinder" }));
  });
});

describe("refusals: aloud, in Draft's words, before any prompt that cannot succeed", () => {
  const solids: [string, SolidPrimitive, ChamferRefusal][] = [
    ["sphere", { kind: "sphere", radius: 5 } as SolidPrimitive, { key: "chamferSolid.refuse.hasNoEdge", kind: "sphere" }],
    ["boolean", { kind: "boolean", op: "union", operandIds: ["x"], mesh: { verts: [], tris: [] }, plan: [] } as unknown as SolidPrimitive, { key: "chamferSolid.refuse.isMesh" }],
    ["concave extrusion", { kind: "extrusion", profileId: "p", loop: [pt(0, 0), pt(10, 0), pt(10, 4), pt(4, 4), pt(4, 10), pt(0, 10)], height: 3 } as SolidPrimitive, { key: "chamferSolid.refuse.concave" }],
  ];
  for (const [name, primitive, refusal] of solids) {
    it(`a selected ${name} is refused with its sentence, and nothing is asked`, async () => {
      const { drawing, session, echoes } = harness();
      const s = add(drawing, primitive);
      drawing.setSelection([s.id]);
      const running = session.run(chamferSolidCommand);
      await settle();
      expect(session.pendingPrompt).toBeNull();
      await running;
      expect(echoes).toContain(chamferRefusalMessage(refusal));
      expect(live(drawing)[0].primitive.kind).toBe(primitive.kind);
    });
  }

  it("⚠ every sentence is the catalogue's and none is a kernel key", () => {
    const all: ChamferRefusal[] = [
      { key: "chamferSolid.refuse.isMesh" },
      { key: "chamferSolid.refuse.hasNoEdge", kind: "torus" },
      { key: "chamferSolid.refuse.notPrimitive", kind: "loft" },
      // ⚠ A kind this build has never seen arrives from a file as a bare token.
      { key: "chamferSolid.refuse.unknownKind", kind: "gizmo" as SolidKindTerm },
      { key: "chamferSolid.refuse.concave" },
      { key: "chamferSolid.refuse.concaveRim" },
      { key: "chamferSolid.refuse.edgeNotOnBase" },
      { key: "chamferSolid.refuse.noEdge" },
      { key: "chamferSolid.refuse.tooLarge", dBase: 3, dOther: 5 },
      { key: "chamferSolid.refuse.distanceNotPositive" },
    ];
    const texts = all.map(chamferRefusalMessage);
    for (const s of texts) {
      expect(s).not.toMatch(/geometry\.refuse|chamferSolid\.|\{/);
      expect(s.length).toBeGreaterThan(10);
    }
    // Ten refusals, ten different sentences.
    expect(new Set(texts).size).toBe(all.length);
    expect(chamferRefusalMessage(all[2])).toContain("loft");
    expect(chamferRefusalMessage(all[8])).toContain("3.0000");
  });

  it("⚠⚠ the gap sentence's list of what CAN is the installed kernel's", () => {
    const said = chamferRefusalMessage({ key: "chamferSolid.refuse.notPrimitive", kind: "sweep" });
    expect(said.includes("cylinders")).toBe(KERNEL_CHAMFERS_ROUND_EDGES);
  });
});

/** A point on a circle of radius `r` about the Z axis, at height `z`, `a` radians round. */
const onCircle = (r: number, a: number, z: number) => `${r * Math.cos(a)},${r * Math.sin(a)},${z}`;

/**
 * A faceted body of revolution's volume as a share of the true one: each of its sections is a
 * regular N-gon inscribed in the true circle (`chamfer.test.ts`).
 */
const faceted = (n: number): number => (n * Math.sin((2 * Math.PI) / n)) / (2 * Math.PI);

runUnless(NEEDS_ROUND_EDGES).describe("⚠⚠ round edges, through the command (the public kernel)", () => {
  it("a cylinder's top rim, picked part-way round: Next to the top, two distances, one undo step", async () => {
    const { drawing, session, echoes } = harness();
    const src = add(drawing, CYLINDER);
    // facesOfEdge("+z") is [side, +z]: Next makes the TOP the base.
    await drive(session, [onCircle(5, 2.2, 10), "Next", "", "1", "2", ""]);
    const p = chamfered(drawing);
    expect(p).toMatchObject({ base: "+z", edges: ["+z"], dBase: 1, dOther: 2, sourceFaces: ["+z", "-z", "side"] });
    // Pappus, by hand: 1 across the top, 2 down the side, on a body cut into ROUND_SECTORS.
    expect(meshVolume(p.mesh)).toBeCloseTo(faceted(ROUND_SECTORS) * Math.PI * (250 - (5 - 1 / 3) * 2), 9);
    expect(echoes[echoes.length - 1]).toBe(t("chamferSolid.echo.done.one", { count: 1, dBase: "1.0000", dOther: "2.0000" }));
    historyFor(drawing).undo();
    expect(live(drawing).map((e) => e.primitive)).toEqual([src.primitive]);
  });

  it("⚠⚠ a point on the rim AS THE 3D PANE DRAWS IT — a coarse polygon inside the circle — is the rim", async () => {
    const { drawing, session } = harness();
    const s = add(drawing, CYLINDER);
    // The drawn rim at a far-away zoom: the middle of one of its chords, inside the circle.
    const topo = solidTopology(s, 0.2);
    const chord = topo.edges
      .map(({ a, b }) => [topo.points[a]!, topo.points[b]!] as const)
      .find(([a, b]) => a.z === 10 && b.z === 10 && Math.hypot(a.x, a.y) > 4.9);
    expect(chord).toBeDefined();
    const [a, b] = chord!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // ⚠ Further inside than the command's pick tolerance (0.5% of a 10-unit drawing).
    expect(5 - Math.hypot(mid.x, mid.y)).toBeGreaterThan(0.05);
    await drive(session, [`${mid.x},${mid.y},10`, "", "1", "1", ""]);
    expect(chamfered(drawing)).toMatchObject({ base: "side", edges: ["+z"] });
  });

  it("a selected cylinder is no longer refused: the edge prompt is asked", async () => {
    const { drawing, session, echoes } = harness();
    const s = add(drawing, CYLINDER);
    drawing.setSelection([s.id]);
    const running = session.run(chamferSolidCommand);
    await settle();
    expect(session.pendingPrompt).not.toBeNull();
    expect(echoes).not.toContain(chamferRefusalMessage({ key: "chamferSolid.refuse.notPrimitive", kind: "cylinder" }));
    session.cancel();
    await running;
  });

  it("Loop on the side takes BOTH rims", async () => {
    const { drawing, session } = harness();
    add(drawing, CYLINDER);
    // The TOP rim, whose faces come back [side, +z]: the side is the base with no Next.
    await drive(session, [onCircle(5, 0.4, 10), "", "1", "1", "Loop"]);
    expect([...chamfered(drawing).edges].sort()).toEqual(["+z", "-z"]);
  });

  it("a cone's bottom rim; a distance past the slanted side is refused at its prompt", async () => {
    const { drawing, session, echoes } = harness();
    add(drawing, { kind: "cone", radius: 5, topRadius: 0, height: 10 } as SolidPrimitive);
    // facesOfEdge("-z") is [-z, side]: base -z, no Next. 6 across a base 5 in radius cannot fit.
    await drive(session, [onCircle(5, 1, 0), "", "6", "1", "1", ""]);
    expect(echoes).toContain(t("chamferSolid.refuse.baseTooLarge", { dBase: "6.0000" }));
    expect(chamfered(drawing)).toMatchObject({ base: "-z", edges: ["-z"], dBase: 1, dOther: 1 });
  });

  it("⚠ a revolution's INSIDE rim is refused when it is PICKED, and the edge is asked for again", async () => {
    const { drawing, session, echoes } = harness();
    // An L laid along X: a shaft r 2 for t 0..10 on a collar r 5 for t 0..4.
    add(drawing, {
      kind: "revolution",
      profileId: "p",
      section: [{ t: 0, r: 0 }, { t: 10, r: 0 }, { t: 10, r: 2 }, { t: 4, r: 2 }, { t: 4, r: 5 }, { t: 0, r: 5 }],
    } as unknown as SolidPrimitive);
    const running = session.run(chamferSolidCommand);
    await settle();
    session.submitText(`4,${2 * Math.cos(0.5)},${2 * Math.sin(0.5)}`);
    await settle();
    expect(echoes).toContain(t("chamferSolid.refuse.concaveRim"));
    expect(session.prompt).toContain(t("chamferSolid.prompt.edge"));
    // The collar's outer rim at the shaft end bevels.
    session.submitText(`4,${5 * Math.cos(0.5)},${5 * Math.sin(0.5)}`);
    await settle();
    expect(session.prompt).toContain(t("chamferSolid.prompt.surface"));
    session.cancel();
    await running;
  });
});

describe("one undo step, and a file", () => {
  it("undo restores the original box and removes the bevelled one", async () => {
    const { drawing, session } = harness();
    const s = add(drawing, BOX);
    const before = JSON.stringify(drawing.get(s.id));
    await drive(session, ["20,0,20", "Next", "", "3", "5", "Loop"]);
    expect(live(drawing).map((e) => e.primitive.kind)).toEqual(["chamfer"]);
    historyFor(drawing).undo();
    expect(live(drawing).map((e) => e.primitive.kind)).toEqual(["box"]);
    expect(JSON.stringify(drawing.get(s.id))).toBe(before);
    historyFor(drawing).redo();
    expect(live(drawing).map((e) => e.primitive.kind)).toEqual(["chamfer"]);
  });

  it("Esc part-way leaves the drawing exactly as it was", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    const before = JSON.stringify([...drawing.all()]);
    await drive(session, ["20,0,20", "Next", "", "3", "5"]);
    expect(JSON.stringify([...drawing.all()])).toBe(before);
    expect(session.ghost.isEmpty).toBe(true);
  });

  it("a chamfered solid saves and opens with its body, its source and its parameters", async () => {
    const { drawing, session } = harness();
    add(drawing, BOX);
    await drive(session, ["20,0,20", "Next", "", "3", "5", "Loop"]);
    const made = live(drawing)[0];
    const { drawing: back } = deserialize(JSON.parse(JSON.stringify(serialize(drawing))), "d2");
    const opened = back.get(made.id) as SolidEntity;
    expect(opened.primitive).toEqual(made.primitive);
    expect(solidFacesOf(opened)).toEqual(solidFacesOf(made));
    // The consumed source came too, still marked as consumed by the bevel.
    const source = back.get((made.primitive as ChamferParams).sourceId) as SolidEntity;
    expect(source.primitive.kind).toBe("box");
    expect(source.consumedBy).toBe(made.id);
  });
});
