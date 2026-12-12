import { afterEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type BlockRefEntity, type Entity } from "../../engine/scene/entity";
import type { BlockDefinition } from "../../engine/scene/block";
import type { NodeGraph } from "../../engine/graph/nodeGraph";
import { pt } from "../../engine/geometry/vec";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { plotSheet, POINTS_PER_INCH, type PlotSink } from "../../engine/export/plotSheet";
import type { PlotPrimitive } from "../../engine/export/plotGeometry";
import { exportDwg } from "../../io/dwgExport";
import { importDwg } from "../../io/dwgImport";
import { deserialize, serialize } from "../../io/amdr";
import { componentContents } from "../../engine/scene/component";
import { flattenBlockRef } from "../../engine/scene/blockGeometry";
import { exportDxf } from "../../engine/export/dxf";
import { blockCloseCommand, blockEditCommand } from "./blockEditCommands";
import { blockEditFor, resetBlockEdits } from "./blockEditSession";
import { explodeCommand, insertCommand } from "./blockCommands";
import { componentNewCommand } from "./stateCommands";
import { nodeTextCommand } from "../graph/nodeCommands";
import { lineCommand } from "../draw/line";
import { runGesture } from "../gesture";
import {
  activeDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../../state/documents";

/**
 * §17.6 — geometry DRAWN BY HAND inside a component's block editor, beside what
 * its graph makes. Driven through the real commands, in the order the 0.6.4
 * drive test used: `COMPNEW DOOR`, a rectangle graph by `NODETEXT`, a `LINE`
 * in the same tab, `BCLOSE`, then `INSERT` twice — once at the defaults and
 * once at Width 1200.
 *
 * ⚠⚠ **The defect (MEASURED before the fix):** neither door showed the line.
 * `componentContents` returned the graph's output INSTEAD of the definition's
 * entities, so anything in the definition the graph did not make was dropped
 * from every instance — on screen, in a DXF variant record, in `EXPLODE`. The
 * definition's own DXF record (which writes the stored entities) held it, so
 * the file and the screen disagreed about the same door.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));
const echoes: string[] = [];
let served: (() => void) | null = null;

function serveShell(): void {
  let n = 0;
  served = serveDocuments((): DraftDocument => {
    const drawing = new Drawing(`tab-${++n}`, `Drawing${n}`);
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text) => echoes.push(text),
    });
    return { drawing, session };
  });
}

afterEach(() => {
  served?.();
  served = null;
  resetDocuments();
  resetBlockEdits();
  echoes.length = 0;
});

function host() {
  const doc = new Drawing("doc", "Doc");
  serveShell();
  const session = new CommandSession(doc, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => echoes.push(text),
  });
  return { doc, session };
}

async function bedit(session: CommandSession, name: string): Promise<DraftDocument> {
  const running = session.run(blockEditCommand);
  await settle();
  session.submitText(name);
  await running;
  await settle();
  const tab = activeDocument();
  if (!tab || !blockEditFor(tab.drawing.id)) throw new Error(`BEDIT ${name} opened no tab`);
  return tab;
}

async function bclose(tab: DraftDocument): Promise<void> {
  await tab.session.run(blockCloseCommand);
  await settle();
}

/** A 900 x 2100 rectangle whose width and height are `n1` and `n2`. */
const RECTANGLE =
  "n0 = number(value: 0); n1 = number(value: 900); n2 = number(value: 2100); " +
  "n3 = point(x: n0.value, y: n0.value); n4 = point(x: n1.value, y: n2.value); " +
  "n5 = rectangle(corner: n3.point, opposite: n4.point); n6 = draw(curve: n5.curve)";

/** The drive test's DOOR: the graph's rectangle and a hand-drawn diagonal. */
async function doorWithALine() {
  const { doc, session } = host();
  await runGesture(session, componentNewCommand, ["DOOR"]);
  const tab = await bedit(session, "DOOR");
  await runGesture(tab.session, nodeTextCommand, [RECTANGLE]);
  await runGesture(tab.session, lineCommand, ["0,0", "900,2100", ""]);
  await bclose(tab);
  return { doc, session };
}

const lines = (es: readonly Entity[]) => es.filter((e) => e.type === "line");
const polys = (es: readonly Entity[]) => es.filter((e) => e.type === "polyline");

const placed = (doc: Drawing): BlockRefEntity[] =>
  [...doc.modelSpace().all()].filter(
    (e): e is BlockRefEntity => e.type === "blockref" && e.definitionId === "DOOR",
  );

const drawn = (doc: Drawing, ref: BlockRefEntity): Entity[] =>
  flattenBlockRef(ref, (id) => doc.block(id));

/** Place the drive test's two doors: one at the defaults, one at Width 1200. */
async function twoDoors(doc: Drawing, session: CommandSession): Promise<[BlockRefEntity, BlockRefEntity]> {
  // INSERT asks name, point, then each shown number in declared order:
  // n0 (the corner's 0), n1 (Width), n2 (Height). Empty keeps the default.
  let out = await runGesture(session, insertCommand, ["DOOR", "0,0", "", "", ""]);
  expect(out.asking).toBe(false);
  out = await runGesture(session, insertCommand, ["DOOR", "3000,0", "", "1200", ""]);
  expect(out.asking).toBe(false);
  const refs = placed(doc);
  expect(refs).toHaveLength(2);
  const wide = refs.find((r) => r.params?.["n1.value"] === 1200)!;
  const plain = refs.find((r) => r !== wide)!;
  return [plain, wide];
}

describe("⚠⚠ D2 — a line drawn by hand in a component is part of EVERY instance", () => {
  it("the definition holds the graph's rectangle AND the line", async () => {
    const { doc } = await doorWithALine();
    const def = doc.block("DOOR")!;
    expect(polys(def.entities)).toHaveLength(1);
    expect(lines(def.entities)).toHaveLength(1);
  });

  it("an instance at the DEFAULTS draws the line, beside the rectangle", async () => {
    const { doc, session } = await doorWithALine();
    const [plain] = await twoDoors(doc, session);
    const parts = drawn(doc, plain);
    expect(polys(parts), "the graph's rectangle").toHaveLength(1);
    expect(lines(parts), "the hand-drawn line was dropped").toHaveLength(1);
  });

  it("an instance at Width 1200 draws the line too, and the rectangle at 1200", async () => {
    const { doc, session } = await doorWithALine();
    const [, wide] = await twoDoors(doc, session);
    const parts = drawn(doc, wide);
    const rect = polys(parts)[0];
    expect(rect.type === "polyline" && Math.max(...rect.vertices.map((v) => v.x))).toBe(3000 + 1200);
    const line = lines(parts)[0];
    expect(line, "the hand-drawn line was dropped at a non-default width").toBeDefined();
    // ⚠ Hand-drawn means NOT parametric: the line stays where it was drawn.
    expect(line.type === "line" && [line.a.x, line.b.x]).toEqual([3000, 3900]);
  });

  it("⚠ the line is drawn ONCE, not twice — the graph's own output is not doubled either", async () => {
    const { doc, session } = await doorWithALine();
    const [plain, wide] = await twoDoors(doc, session);
    for (const ref of [plain, wide]) {
      expect(drawn(doc, ref).map((e) => e.type).sort()).toEqual(["line", "polyline"]);
    }
  });

  it("EXPLODE of the 1200 door gives both objects, and says so", async () => {
    const { doc, session } = await doorWithALine();
    const [, wide] = await twoDoors(doc, session);
    doc.setSelection([wide.id]);
    echoes.length = 0;
    await runGesture(session, explodeCommand, [""]);
    const loose = [...doc.modelSpace().all()].filter((e) => e.type !== "blockref");
    expect(loose.map((e) => e.type).sort()).toEqual(["line", "polyline"]);
    expect(echoes.join("\n")).toContain("1 block exploded into 2 objects.");
  });

  it("DXF: the variant record for the 1200 door holds the line as well as the definition's own", async () => {
    const { doc, session } = await doorWithALine();
    await twoDoors(doc, session);
    const text = exportDxf(doc).text;
    const records = blockRecords(text);
    expect(records.get("DOOR"), "the definition's own record").toEqual(["LWPOLYLINE", "LINE"].sort());
    expect(records.get("DOOR$0"), "the Width 1200 variant").toEqual(["LWPOLYLINE", "LINE"].sort());
  });

  it("⚠ a SECOND BEDIT/BCLOSE changes nothing — neither duplicates the line nor was needed to show it", async () => {
    const { doc, session } = await doorWithALine();
    const [plain] = await twoDoors(doc, session);
    const first = drawn(doc, plain).map((e) => e.type).sort();
    const tab = await bedit(session, "DOOR");
    expect(echoes.join("\n")).toContain("2 objects");
    await bclose(tab);
    expect(drawn(doc, plain).map((e) => e.type).sort()).toEqual(first);
    expect(first).toEqual(["line", "polyline"]);
  });

  it("DWG: both records carry the line, read back by Draft's own DWG reader", async () => {
    const { doc, session } = await doorWithALine();
    await twoDoors(doc, session);
    const out = exportDwg(doc, { now: new Date(Date.UTC(2026, 8, 23, 12, 0, 0)) });
    let n = 0;
    const back = importDwg(out.bytes!, () => `C${n++}`)!;
    const types = Object.fromEntries(
      back.blocks.map((b) => [b.name, b.entities.map((e) => e.type).sort()]),
    );
    expect(types["DOOR"]).toEqual(["line", "polyline"]);
    expect(types["DOOR$0"]).toEqual(["line", "polyline"]);
  });

  it("PDF: each door plots its line — the sheet walks the same contents as the screen", async () => {
    const { doc, session } = await doorWithALine();
    const refs = await twoDoors(doc, session);
    const layout = doc.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size);
    doc.addManyTo(layout.id, refs.map((r) => ({ ...r, id: `${r.id}-sheet` })));
    const strokes: Extract<PlotPrimitive, { kind: "stroke" }>[] = [];
    const sink: PlotSink = {
      draw: (p) => {
        if (p.kind === "stroke") strokes.push(p);
      },
      pushClip: () => {},
      popClip: () => {},
    };
    plotSheet(doc, doc.layout(layout.id)!, sink, { pointsPerPaperUnit: POINTS_PER_INCH });
    // A rectangle strokes as one closed path; the diagonal as two points.
    expect(strokes.filter((s) => s.points.length === 2), "one diagonal per door").toHaveLength(2);
  });

  it("⚠ a save and reopen keeps the line drawn ONCE — the graph's stamp survives the file", async () => {
    const { doc, session } = await doorWithALine();
    const [, wide] = await twoDoors(doc, session);
    const { drawing: back } = deserialize(JSON.parse(JSON.stringify(serialize(doc))), "back");
    const ref = back.get(wide.id) as BlockRefEntity;
    expect(drawn(back, ref).map((e) => e.type).sort()).toEqual(["line", "polyline"]);
  });
});

describe("componentContents — what is the graph's and what is the drafter's", () => {
  const rectGraph = (): NodeGraph => ({
    nodes: [
      { id: "n0", type: "number", params: { value: 0 } },
      { id: "n1", type: "number", params: { value: 10 } },
      { id: "n3", type: "point", params: {} },
      { id: "n4", type: "point", params: {} },
      { id: "n5", type: "rectangle", params: {} },
      { id: "n6", type: "draw", params: {} },
    ],
    wires: [
      { from: { node: "n0", socket: "value" }, to: { node: "n3", socket: "x" } },
      { from: { node: "n0", socket: "value" }, to: { node: "n3", socket: "y" } },
      { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "x" } },
      { from: { node: "n1", socket: "value" }, to: { node: "n4", socket: "y" } },
      { from: { node: "n3", socket: "point" }, to: { node: "n5", socket: "corner" } },
      { from: { node: "n4", socket: "point" }, to: { node: "n5", socket: "opposite" } },
      { from: { node: "n5", socket: "curve" }, to: { node: "n6", socket: "curve" } },
    ],
  });
  const stored = (id: string) => ({ ...makeLine(id, pt(0, 0), pt(10, 0), "0"), generatedBy: "node:n6" }) as Entity;
  const byHand = (id: string) => makeLine(id, pt(0, 0), pt(10, 10), "0");
  const def = (entities: Entity[]): BlockDefinition => ({
    id: "D",
    name: "D",
    basePoint: pt(0, 0),
    entities,
    graph: rectGraph(),
    params: { "n1.value": 10 },
  });
  const shape = (es: readonly Entity[]) => es.map((e) => (e.generatedBy?.startsWith("node:") ? "graph" : e.id));

  it("⚠⚠ the graph's output takes the place its stored copy held — the drafter's draw order survives", () => {
    expect(shape(componentContents(def([byHand("under"), stored("g"), byHand("over")]), {}))).toEqual([
      "under",
      "graph",
      "over",
    ]);
  });

  it("⚠ a stored copy is REPLACED, never kept beside the fresh output — at any size", () => {
    const out = componentContents(def([stored("g1"), stored("g2"), byHand("h")]), { params: { "n1.value": 20 } });
    expect(shape(out)).toEqual(["graph", "h"]);
    expect(out.some((e) => e.id === "g1" || e.id === "g2")).toBe(false);
  });

  it("⚠ none of the graph's output stored yet: it goes LAST, as the edit tab puts it", () => {
    expect(shape(componentContents(def([byHand("h")]), {}))).toEqual(["h", "graph"]);
  });

  it("⚠ nothing drawn by hand is the unchanged case — the graph's output alone", () => {
    expect(shape(componentContents(def([stored("g")]), {}))).toEqual(["graph"]);
  });

  it("⚠ only the `node:` stamp is the graph's: another generator's entity is kept as drawn", () => {
    const other = { ...byHand("x"), generatedBy: "element:7" } as Entity;
    expect(shape(componentContents(def([stored("g"), other]), {}))).toEqual(["graph", "x"]);
  });
});

/** Block name → the sorted entity types in its BLOCK … ENDBLK. */
function blockRecords(dxf: string): Map<string, string[]> {
  const rows = dxf.split(/\r?\n/).map((s) => s.trim());
  const out = new Map<string, string[]>();
  let inBlocks = false;
  let current: string | null = null;
  for (let i = 0; i + 1 < rows.length; i += 2) {
    const code = rows[i];
    const value = rows[i + 1];
    if (code === "2" && value === "BLOCKS") inBlocks = true;
    if (!inBlocks) continue;
    if (code === "0" && value === "ENDSEC") break;
    if (code === "0" && value === "BLOCK") {
      current = null;
      // The name is the next group 2.
      for (let j = i + 2; j + 1 < rows.length; j += 2) {
        if (rows[j] === "2") {
          current = rows[j + 1];
          break;
        }
      }
      if (current) out.set(current, []);
      continue;
    }
    if (code === "0" && value === "ENDBLK") {
      if (current) out.get(current)!.sort();
      current = null;
      continue;
    }
    if (code === "0" && current) out.get(current)!.push(value);
  }
  return out;
}
