import { describe, expect, it } from "vitest";
import { componentRecords } from "./componentRecords";
import { exportDxf } from "./dxf";
import { Drawing } from "../scene/drawing";
import { makeBlockRefFields, type BlockDefinition } from "../scene/block";
import { DEFAULT_APPEARANCE, makeLine, type BlockRefEntity, type Entity } from "../scene/entity";
import { componentContents } from "../scene/component";
import { pt } from "../geometry/vec";
import type { NodeGraph } from "../graph/nodeGraph";

/**
 * §17.6 through DXF.
 *
 * ⚠⚠ **The defect this exists for is a WRONG NUMBER, not a lost feature.** DXF
 * writes an `INSERT` naming a block record, and a component's record holds the
 * geometry its graph made at the DEFAULT parameters — so an instance retuned to
 * a larger radius exported at the default one, silently, in a file somebody
 * builds from. §13.2's rule is exploded or reported, and a wrong dimension is
 * neither.
 */

const graph = (): NodeGraph => ({
  nodes: [
    { id: "n1", type: "number", params: { value: 5 } },
    { id: "n2", type: "number", params: { value: 0 } },
    { id: "n3", type: "point", params: {} },
    { id: "n4", type: "circle", params: {} },
    // §17.3's sink: geometry is computed on the wire and COMMITTED here.
    { id: "draw_n4", type: "draw", params: {} },
  ],
  wires: [
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "x" } },
    { from: { node: "n2", socket: "value" }, to: { node: "n3", socket: "y" } },
    { from: { node: "n3", socket: "point" }, to: { node: "n4", socket: "centre" } },
    { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "radius" } },
    { from: { node: "n4", socket: "curve" }, to: { node: "draw_n4", socket: "curve" } },
  ],
});

const ring = (): BlockDefinition => ({
  id: "Ring",
  name: "Ring",
  basePoint: pt(0, 0),
  /**
   * ⚠⚠ **The geometry the graph makes at its DEFAULTS**, which is what
   * `NODEPROMOTE` actually stores — and this fixture held an unrelated LINE
   * until a mutant showed what that cost. With no circle of radius 5 anywhere in
   * the file, "the default must not be written" was vacuously true, and
   * reverting the INSERT to name the definition instead of the variant PASSED.
   * A fixture that cannot produce the wrong answer cannot detect it.
   */
  entities: componentContents({
    id: "Ring",
    name: "Ring",
    basePoint: pt(0, 0),
    entities: [],
    graph: graph(),
    params: { "n1.value": 5 },
  }, {}) as Entity[],
  graph: graph(),
  params: { "n1.value": 5 },
});

function drawingWith(...params: (Record<string, number> | undefined)[]): Drawing {
  const d = new Drawing("d1", "Drawing1");
  d.setBlock(ring());
  params.forEach((p, i) => {
    const ref: BlockRefEntity = {
      id: `ref${i}`,
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Ring", pt(i * 50, 0), p ? { params: p } : {}),
    };
    d.add(ref);
  });
  return d;
}

describe("which block record an INSERT names", () => {
  it("the DEFINITION'S own, when the instance sits at its defaults", () => {
    const recs = componentRecords(drawingWith(undefined));
    expect(recs.extra).toEqual([]);
    expect(recs.hasVariants).toBe(false);
    const d = drawingWith(undefined);
    const ref = d.get("ref0") as BlockRefEntity;
    expect(recs.nameFor(ref)).toBe("Ring");
  });

  it("⚠ and when it sets a parameter to the value it already had", () => {
    // Sparse storage means this should not happen, but a file from elsewhere can
    // carry it, and a record for a set that draws identically is waste.
    const recs = componentRecords(drawingWith({ "n1.value": 5 }));
    expect(recs.extra).toEqual([]);
  });

  it("a VARIANT record when it was retuned", () => {
    const d = drawingWith({ "n1.value": 18 });
    const recs = componentRecords(d);
    expect(recs.extra).toHaveLength(1);
    expect(recs.nameFor(d.get("ref0") as BlockRefEntity)).toBe("Ring$0");
    expect((recs.extra[0].entities[0] as unknown as { radius: number }).radius).toBe(18);
  });

  it("⚠⚠ ONE record per parameter SET, not per reference", () => {
    // Four hundred doors at three widths write three records. A record each
    // would undo the compression the drawing was using blocks for.
    const d = drawingWith({ "n1.value": 18 }, { "n1.value": 18 }, { "n1.value": 9 }, undefined);
    const recs = componentRecords(d);
    expect(recs.extra).toHaveLength(2);
    const named = ["ref0", "ref1", "ref2", "ref3"].map((id) =>
      recs.nameFor(d.get(id) as BlockRefEntity),
    );
    expect(named).toEqual(["Ring$0", "Ring$0", "Ring$1", "Ring"]);
  });

  it("an ordinary block is never given a variant", () => {
    const d = new Drawing("d1", "Drawing1");
    d.setBlock({ id: "Door", name: "Door", basePoint: pt(0, 0), entities: [] });
    const ref: BlockRefEntity = {
      id: "ref0",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Door", pt(0, 0)),
    };
    d.add(ref);
    const recs = componentRecords(d);
    expect(recs.extra).toEqual([]);
    expect(recs.nameFor(ref)).toBe("Door");
  });

  it("⚠ finds a component NESTED inside another definition", () => {
    // It is written from that definition's entities and reaches the same INSERT
    // path, so a variant it needs must be allocated too.
    const d = drawingWith();
    d.setBlock({
      id: "Panel",
      name: "Panel",
      basePoint: pt(0, 0),
      entities: [
        {
          id: "inner",
          layerId: "0",
          ...DEFAULT_APPEARANCE,
          ...makeBlockRefFields("Ring", pt(0, 0), { params: { "n1.value": 30 } }),
        },
      ],
    });
    const recs = componentRecords(d);
    expect(recs.extra).toHaveLength(1);
    expect((recs.extra[0].entities[0] as unknown as { radius: number }).radius).toBe(30);
  });
});

/** Every value carried by one DXF group code, in file order. */
function groupValues(text: string, code: number): number[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: number[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i] === String(code)) out.push(Number(lines[i + 1]));
  }
  return out;
}

/**
 * The lines between `BLOCK` named `name` and its `ENDBLK`.
 *
 * ⚠ Group 2 identifies the block, and a BLOCK carries group 2 AND group 3 with
 * the same name — so this matches on the first and stops at ENDBLK rather than
 * at the next occurrence of the name.
 */
function blockBody(text: string, name: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i] !== "0" || lines[i + 1] !== "BLOCK") continue;
    let named = "";
    let j = i + 2;
    for (; j + 1 < lines.length; j += 2) {
      if (lines[j] === "2") {
        named = lines[j + 1];
        break;
      }
    }
    if (named !== name) continue;
    const end = lines.indexOf("ENDBLK", j);
    return lines.slice(j, end === -1 ? undefined : end).join("\n");
  }
  throw new Error(`no BLOCK named ${name} in the file`);
}

/** The block each INSERT names, in file order — its group 2. */
function insertNames(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: string[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (lines[i] !== "0" || lines[i + 1] !== "INSERT") continue;
    for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
      if (lines[j] === "2") {
        out.push(lines[j + 1]);
        break;
      }
    }
  }
  return out;
}

describe("⚠⚠ the exported file carries the size the instance IS", () => {
  it("writes the retuned radius INSIDE the record the instance names", () => {
    const { text } = exportDxf(drawingWith({ "n1.value": 18 }));
    // ⚠ Scoped to the block, not searched across the file. The DEFINITION's own
    // record is written whether or not anything references it, so radius 5 is
    // legitimately present somewhere; what matters is which record holds which.
    expect(groupValues(blockBody(text, "Ring$0"), 40)).toContain(18);
    expect(groupValues(blockBody(text, "Ring"), 40)).toContain(5);
    expect(groupValues(blockBody(text, "Ring$0"), 40)).not.toContain(5);
  });

  it("⚠⚠ and the INSERT NAMES the variant, not the definition", () => {
    // Read from the INSERT record itself rather than by searching the whole
    // file: the variant's BLOCK and BLOCK_RECORD are written either way, so
    // "the text contains Ring$0" was true even with the INSERT still naming
    // "Ring" — which is the entire defect, passing.
    const { text } = exportDxf(drawingWith({ "n1.value": 18 }, undefined));
    expect(insertNames(text)).toEqual(["Ring$0", "Ring"]);
  });

  it("⚠⚠ REPORTS the loss, which a promoted graph would otherwise have silenced", () => {
    // A promoted graph LEAVES the drawing, so a drawing full of components has
    // an empty graph and the existing node-graph note does not fire. The whole
    // feature could have exported with no report at all — move semantics broke a
    // condition written when a graph could only live in one place.
    const d = drawingWith({ "n1.value": 18 });
    expect(d.nodeGraph().nodes).toEqual([]);
    const { report } = exportDxf(d);
    expect(report.degraded.join(" ")).toMatch(/component/i);
  });

  it("says nothing about components when a drawing has none", () => {
    const d = new Drawing("d1", "Drawing1");
    d.add(makeLine("m1", pt(0, 0), pt(10, 0), "0"));
    const { report } = exportDxf(d);
    expect(report.degraded.join(" ")).not.toMatch(/component/i);
  });
});
