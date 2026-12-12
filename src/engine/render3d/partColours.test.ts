import { describe, expect, it } from "vitest";
import { buildFaces } from "./faces";
import { buildWireframe } from "./wireframe";
import { blockPartColours } from "./partColours";
import { Drawing } from "../scene/drawing";
import { resolveAppearance } from "../scene/appearance";
import { makeLayer } from "../scene/layer";
import { DEFAULT_APPEARANCE, BY_BLOCK, type Entity } from "../scene/entity";
import { makeBlockRefFields, type BlockDefinitionId } from "../scene/block";
import { pt } from "../geometry/vec";

/**
 * ⛔⛔ A block reference's parts shade in THEIR OWN colours in the 3D pane —
 * the rule `entityRenderer.ts` and the plot already follow (§7.4).
 *
 * Found on the library model: all 1,536 solid parts of its 18 references
 * shaded one flat `#d8dce3` (the reference's layer-0 default) instead of their
 * layers' steel and channel glass. Measured by pixel in a WebGL render of the
 * same meshes, 2026-09-24: 7,014 of 7,014 covered pixels `#d8dce3` before;
 * 5,898 `#999999`, 1,066 `#00ffff` and 50 others after.
 *
 * ⚠ The oracle for every colour below is the LAYER TABLE and the reference's
 * own colour, written into the fixture — never what the renderer returned.
 */
const box = (id: string, layerId: string, color: string, x: number): Entity =>
  ({
    id,
    type: "solid",
    layerId,
    ...DEFAULT_APPEARANCE,
    color,
    at: pt(x, 0),
    rotation: 0,
    primitive: { kind: "box", length: 1, width: 1, height: 1 },
  }) as unknown as Entity;

function harness(refColor = "#0000ff") {
  const d = new Drawing("p", "P");
  d.addLayer({ ...makeLayer("steel"), color: "#999999" });
  d.addLayer({ ...makeLayer("glass"), color: "#00ffff" });
  d.setBlock({
    id: "B" as BlockDefinitionId,
    name: "B",
    basePoint: { x: 0, y: 0 },
    entities: [
      box("a", "steel", "ByLayer", 0), // its layer's colour
      box("b", "glass", "ByLayer", 2), // its layer's colour
      box("c", "steel", BY_BLOCK, 4), // the reference's colour
      box("d", "steel", "#ff0000", 6), // its own colour
    ],
  } as never);
  const ref = {
    id: "r",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    color: refColor,
    ...makeBlockRefFields("B" as BlockDefinitionId, { x: 0, y: 0 }, {}),
  } as unknown as Entity;
  d.addMany([ref]);
  return { d, ref };
}

const defaults = { color: "#d8dce3", lineweight: 0.25 };
const hex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");

/** The distinct colours in a vertex-colour array, in order of first appearance. */
function distinct(colors: Float32Array): string[] {
  const seen: string[] = [];
  for (let i = 0; i < colors.length; i += 3) {
    const h = hex(colors[i]!, colors[i + 1]!, colors[i + 2]!);
    if (!seen.includes(h)) seen.push(h);
  }
  return seen;
}

describe("⛔⛔ block parts in their own colours, in the 3D pane", () => {
  it("resolves each part: ByLayer through its layer, ByBlock through the reference, a literal as itself", () => {
    const { d, ref } = harness();
    const parts = blockPartColours(ref, (id) => d.block(id), (id) => d.layer(id), defaults)!;
    expect(parts.map((p) => p.color)).toEqual(["#999999", "#00ffff", "#0000ff", "#ff0000"]);
  });

  it("⚠⚠ the SHADED faces carry those colours — and without it, the reference's alone", () => {
    const { d, ref } = harness();
    const colorOf = (e: Entity) => resolveAppearance(e, d.layer(e.layerId), defaults).color;
    const parts = (e: Entity) => d.parts3d(e);
    const before = buildFaces([ref], { tolerance: 0.01, colorOf, parts });
    // The control: the path this replaced paints every part the reference's blue.
    expect(distinct(before.solids.colors)).toEqual(["#0000ff"]);
    const after = buildFaces([ref], {
      tolerance: 0.01,
      colorOf,
      parts,
      colouredParts: (e) => blockPartColours(e, (id) => d.block(id), (id) => d.layer(id), defaults),
    });
    expect(distinct(after.solids.colors)).toEqual(["#999999", "#00ffff", "#0000ff", "#ff0000"]);
    expect(after.solids.triangleCount).toBe(before.solids.triangleCount);
  });

  it("⚠ the EDGES match the faces, so a part is not outlined in another colour", () => {
    const { d, ref } = harness();
    const wire = buildWireframe([ref], {
      tolerance: 0.01,
      colorOf: () => "#0000ff",
      parts: (e) => d.parts3d(e),
      colouredParts: (e) => blockPartColours(e, (id) => d.block(id), (id) => d.layer(id), defaults),
    });
    expect(distinct(wire.colors)).toEqual(["#999999", "#00ffff", "#0000ff", "#ff0000"]);
  });

  it("⚠ a ByBlock part follows the REFERENCE — a second reference in red draws it red", () => {
    const { d, ref } = harness("#ff00ff");
    const parts = blockPartColours(ref, (id) => d.block(id), (id) => d.layer(id), defaults)!;
    expect(parts[2]!.color).toBe("#ff00ff");
    expect(parts[0]!.color).toBe("#999999");
  });

  it("anything that is not a block reference is not expanded here", () => {
    const { d } = harness();
    expect(blockPartColours(box("x", "steel", "ByLayer", 0), (id) => d.block(id), (id) => d.layer(id), defaults)).toBeNull();
  });
});

/**
 * ⚠ **A SOURCE SWEEP, because what can go wrong is WIRING** — `colorSpace.test.ts`'s
 * pattern. The pane builds its faces and its edges in two calls; one forgetting
 * `colouredParts` would shade a block one way and outline it another, and no
 * behavioural test reaches `View3D.tsx`. Comments are stripped first, so a
 * mention in prose cannot satisfy it.
 */
const SOURCES: Record<string, string> = import.meta.glob("../../ui/View3D.tsx", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("⚠ the 3D pane hands part colours to BOTH builders", () => {
  it("buildFaces and buildWireframe each receive `colouredParts`", () => {
    const src = Object.values(SOURCES)[0];
    expect(src, "View3D.tsx moved — this sweep needs to find it").toBeDefined();
    const code = src!.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    for (const call of ["buildWireframe(", "buildFaces("]) {
      const at = code.indexOf(call);
      expect(at, `${call} is no longer called in View3D.tsx`).toBeGreaterThan(-1);
      const args = code.slice(at, code.indexOf("});", at));
      expect(args, `${call} is not given colouredParts`).toMatch(/\bcolouredParts\b/);
    }
    expect(code).toMatch(/blockPartColours\(/);
  });
});
