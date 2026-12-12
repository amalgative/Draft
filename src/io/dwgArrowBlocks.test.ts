import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { exportDwg } from "./dwgExport";
import { importDwg, importDwgWithEveryBlock } from "./dwgImport";
import { readDwgBlockHeader, readDwgDimStyle, readDwgLwPolyline } from "./convert/dwg";
import { readDwgHeaderSection } from "./convert/dwgHeaderSection";
import { DwgBits } from "./convert/dwgBits";
import { dwgCommonVerbatim, dwgRawRefs, openDwgObjects, type DwgOpened } from "./__fixtures__/dwgObjects";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { defaultDimStyles, type DimOverrides } from "../engine/scene/dimStyle";
import { makeDimensionFields } from "../engine/scene/dimension";
import { measureDimension } from "../engine/dimension/geometry";
import { DEFAULT_APPEARANCE, type Entity } from "../engine/scene/entity";
import { corpusPath, runUnless, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **THE DWG WRITER WRITES THE ARROWHEAD BLOCKS** (fix/092) — `_OPEN`,
 * `_DOT`, `_NONE` and `_ARCHTICK`, which a DIMSTYLE's `DIMBLK`/`DIMLDRBLK` and
 * a dimension's `DSTYLE` name by handle. Until then it wrote none: every style
 * said closed filled, a dotted, open or ticked style was counted
 * `dimStyleArrow`, and an arrowhead override `dimensionOverrides`.
 *
 * ## The oracles, and what each can see
 *
 * 1. **The reference application's own `_ARCHTICK`, field by field** — the
 *    public library drawing's `_ArchTick`
 *    (`fixtures/dwg/library-final-model-AC1032.dwg`, always run) and
 *    `basement.dwg`'s `_ARCHTICK` (private): the header's fields, and the
 *    LWPOLYLINE's common data, geometry and references. Two DIFFERENCES between
 *    the witnesses are pinned, and the library's taken.
 * 2. **ezdxf 1.4.4's own arrowheads** (`ARROWS.create_block`, through
 *    `tools/ezdxfDimStyleRead.py`) against the blocks as Draft's DWG READER
 *    reads them back — entity by entity, colour, linetype, points, bulges and
 *    width. ⚠ ezdxf reads no DWG: the comparison runs through Draft's reader,
 *    which the twins hold to the reference application's files.
 * 3. **Draft's DWG reader**: every style's arrowheads and every override come
 *    back as their kinds (`dimStyleWrite.test.ts`), which needs each block's
 *    NAME to be what the handle points at.
 *
 * ⛔ **No independent DWG reader is available here**: LibreCAD hangs headless
 * on a DWG and ezdxf does not read the format, so nothing outside Draft has
 * opened these files. The reference application's checklist is the open step.
 */

const WHEN = new Date(Date.UTC(2026, 9, 21));
const LIBRARY = "fixtures/dwg/library-final-model-AC1032.dwg";
const BASEMENT = corpusPath("basement.dwg");
const EZDXF = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

function drawing(extra?: (d: ReturnType<typeof createDrawing>) => void) {
  const d = createDrawing();
  const [std] = defaultDimStyles();
  d.setDimStyles([
    ...d.dimStyles(),
    { ...std!, id: "ticks", name: "Ticks", arrow: "tick" },
    { ...std!, id: "dots", name: "Dots", arrow: "dot" },
    { ...std!, id: "open", name: "Open", arrow: "open", subStyles: { leader: { arrow: "none" } } },
  ]);
  extra?.(d);
  return d;
}

function addDimension(d: ReturnType<typeof createDrawing>, id: string, styleId: string, overrides?: DimOverrides) {
  const f = makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 }, { styleId });
  d.add({ id, layerId: "0", ...DEFAULT_APPEARANCE, ...f, ...(overrides ? { overrides } : {}), measurement: measureDimension(f) } as Entity);
}

/** Every BLOCK_HEADER by name, with its raw references — `[owner, xref, BLOCK, ...owned, ENDBLK, ...inserts, layout]`. */
function headers(o: DwgOpened): Map<string, { handle: number; bytes: Uint8Array; refs: { code: number; value: number }[] }> {
  const out = new Map<string, { handle: number; bytes: Uint8Array; refs: { code: number; value: number }[] }>();
  for (const [handle, raw] of o.objects) {
    if (raw.type !== 0x31) continue;
    const r = readDwgBlockHeader(raw.bytes, o.fmt, o.r2013);
    if (r) out.set(r.header.name, { handle, bytes: raw.bytes, refs: dwgRawRefs(raw.bytes, o.fmt) });
  }
  return out;
}

/** §20.4.52's data fields after the name, read verbatim — what `readDwgBlockHeader` does not return. */
function headerFields(bytes: Uint8Array, r2013: boolean) {
  const b = new DwgBits(bytes);
  b.ms();
  b.mc();
  b.bb();
  b.rc();
  b.handle();
  for (let len = b.bs(); len !== 0; len = b.bs()) {
    b.handle();
    for (let k = 0; k < len; k++) b.rc();
  }
  const reactors = b.bl();
  const xdicMissing = b.b();
  const r2013Bit = r2013 ? b.b() : 0;
  const xrefIndexRaw = b.bs();
  const flags = [b.b(), b.b(), b.b(), b.b(), b.b()];
  const ownedCount = b.bl();
  const basePoint = b.bd3();
  let inserts = 0;
  while (b.rc() !== 0) inserts++;
  const preview = b.bl();
  for (let k = 0; k < preview; k++) b.rc();
  return { reactors, xdicMissing, r2013Bit, xrefIndexRaw, flags, ownedCount, basePoint, inserts, preview, insertUnits: b.bs(), explodable: b.b(), blockScaling: b.rc() };
}

/** An entity's common data without what is the file's own — its size, its handle. */
function common(o: DwgOpened, handle: number) {
  const { preamble: _p, handle: _h, ...rest } = dwgCommonVerbatim(new DwgBits(o.objects.get(handle)!.bytes), o.r2013);
  return rest;
}

/** One arrowhead block as its parts: the header's fields, BLOCK, contents and ENDBLK, each read verbatim. */
function arrowBlock(o: DwgOpened, name: string) {
  const h = headers(o).get(name)!;
  const fields = headerFields(h.bytes, o.r2013);
  const block = h.refs[2]!.value;
  const owned = h.refs.slice(3, 3 + fields.ownedCount).map((r) => r.value);
  const endBlock = h.refs[3 + fields.ownedCount]!.value;
  const contents = owned.map((handle) => {
    const raw = o.objects.get(handle)!;
    return {
      common: common(o, handle),
      // ⚠ Relative to the entity: the owner spelled by `dwgHandleRefTo`'s rule, then the layer.
      refs: dwgRawRefs(raw.bytes, o.fmt),
      polyline: raw.type === 0x4d ? readDwgLwPolyline(raw.bytes, o.fmt, o.r2013)!.polyline : null,
      type: raw.type,
    };
  });
  return {
    header: fields,
    layout: h.refs[h.refs.length - 1],
    block: common(o, block),
    endBlock: common(o, endBlock),
    contents,
  };
}

// ⚠ In inches: an ordinary definition's `insertUnits` would then be 1, where both witnesses' arrowheads say 0.
const written = openDwgObjects(exportDwg(drawing(), { now: WHEN, unit: "inches" }).bytes!);

describe("⛔⛔ `_ARCHTICK` is the reference application's own, field by field", () => {
  const ours = arrowBlock(written, "_ARCHTICK");

  it("⛔ against the public library drawing's `_ArchTick` — header, BLOCK, LWPOLYLINE and ENDBLK", () => {
    const library = arrowBlock(openDwgObjects(LIBRARY), "_ArchTick");
    expect(ours.header).toEqual(library.header);
    expect(ours.layout).toEqual(library.layout);
    expect(ours.block).toEqual(library.block);
    expect(ours.endBlock).toEqual(library.endBlock);
    expect(ours.contents).toEqual(library.contents);
    // ⚠ The fields that matter, said out loud — so a change to both sides cannot pass unseen.
    const [tick] = ours.contents;
    expect([tick!.type, tick!.common.color.index, tick!.common.ltypeFlags, tick!.common.lineweight]).toEqual([0x4d, 0, 1, 29]);
    expect(tick!.polyline).toEqual({
      flag: 4,
      constWidth: 0.15,
      elevation: 0,
      thickness: 0,
      extrusion: [0, 0, 1],
      points: [[-0.5, -0.5], [0.5, 0.5]],
      bulges: [],
      widths: [],
    });
    expect([ours.header.insertUnits, ours.header.explodable, ours.header.inserts]).toEqual([0, 1, 0]);
  });

  withPrivate([BASEMENT]).it("⛔ against `basement.dwg`'s `_ARCHTICK` — the same, but for two fields pinned as the witnesses' disagreement", () => {
    const basement = arrowBlock(openDwgObjects(BASEMENT), "_ARCHTICK");
    // ⚠ Its 168 INSERTs are the `*D` blocks' arrowheads, which Draft draws as SOLIDs and LINEs.
    expect(ours.header).toEqual({ ...basement.header, inserts: 0 });
    // ⚠ Pinned: `basement.dwg`'s brackets carry lineweight 28 — the library's, and this writer's, 29.
    expect([basement.block.lineweight, basement.endBlock.lineweight]).toEqual([28, 28]);
    expect(ours.block).toEqual({ ...basement.block, lineweight: 29 });
    expect(ours.endBlock).toEqual({ ...basement.endBlock, lineweight: 29 });
    // ⚠ Pinned: its polyline's shadow flags are 2 — the library's, and this writer's, 0.
    const [theirs] = basement.contents;
    expect(theirs!.common.shadowFlags).toBe(2);
    expect(ours.contents).toEqual([{ ...theirs!, common: { ...theirs!.common, shadowFlags: 0 } }]);
  });
});

describe("⛔⛔ every arrowhead block, read back by Draft's DWG reader, is the one ezdxf draws", () => {
  const d = drawing();

  runUnless(EZDXF ? null : "ezdxf is not installed (pip install ezdxf==1.4.4)").it(
    "⛔ `_OPEN`, `_DOT`, `_NONE` and `_ARCHTICK` — entity by entity, colour, linetype, points, bulges and width",
    () => {
      const path = `${tmpdir()}/draft-arrow-blocks-${Date.now()}.dxf`;
      writeFileSync(path, exportDxf(d, "R2000").text);
      let reference: Record<string, unknown[]>;
      try {
        const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
        expect(r.status, r.stderr).toBe(0);
        reference = (JSON.parse(r.stdout) as { reference: Record<string, unknown[]> }).reference;
      } finally {
        unlinkSync(path);
      }
      let n = 0;
      const back = importDwgWithEveryBlock(exportDwg(d, { now: WHEN }).bytes!, () => `b${++n}`)!;
      const round = (v: number) => Math.round(v * 1e9) / 1e9;
      // ⚠ ezdxf's shape (`tools/ezdxfDimStyleRead.py`'s `entities`): ACI 0 and `BYBLOCK` are ByBlock.
      const asEzdxf = (e: Entity): unknown => {
        const ink = { color: e.color === "ByBlock" ? 0 : e.color, linetype: String(e.linetype).toUpperCase() };
        if (e.type === "line") return { type: "LINE", ...ink, start: [round(e.a.x), round(e.a.y)], end: [round(e.b.x), round(e.b.y)] };
        if (e.type === "polyline") {
          return {
            type: "LWPOLYLINE",
            ...ink,
            closed: e.closed,
            width: e.width ?? 0,
            points: e.vertices.map((v) => [round(v.x), round(v.y), round(v.bulge ?? 0)]),
          };
        }
        return { type: e.type };
      };
      const blocks = Object.fromEntries(
        back.blocks.filter((b) => b.name.startsWith("_")).map((b) => [b.name, b.entities.map(asEzdxf)]),
      );
      expect(Object.keys(blocks).sort()).toEqual(["_ARCHTICK", "_DOT", "_NONE", "_OPEN"]);
      expect(blocks).toEqual(reference);
    },
  );
});

describe("⛔ a DIMSTYLE names its arrowheads' blocks, and a drafter's block of the same name moves", () => {
  it("⛔ `DIMBLK` and `DIMLDRBLK` point at the blocks of their names — a tick's `DIMBLK` null, as its `DIMTSZ` says it", () => {
    const names = new Map([...headers(written)].map(([name, h]) => [h.handle, name]));
    const refs = Object.fromEntries(
      [...written.objects.values()]
        .filter((o) => o.type === 0x45)
        .map((o) => readDwgDimStyle(o.bytes, written.fmt, written.r2013)!.dimStyle)
        .map((s) => [s.name, [names.get(s.refs.DIMBLK.value) ?? "", names.get(s.refs.DIMLDRBLK.value) ?? ""]]),
    );
    expect(refs).toEqual({
      Standard: ["", ""],
      Ticks: ["", "_ARCHTICK"],
      Dots: ["_DOT", "_DOT"],
      Open: ["_OPEN", "_NONE"],
    });
  });

  it("⛔ each block is in the BLOCK CONTROL, and the header's `DIMBLK`/`DIMLDRBLK` are the CURRENT style's", () => {
    const d = drawing();
    d.currentDimStyle = { ...d.currentDimStyle, styleId: "open" };
    const o = openDwgObjects(exportDwg(d, { now: WHEN }).bytes!);
    const byName = headers(o);
    // ⚠ The control's entries are soft owners (code 2) after its own owner.
    const control = dwgRawRefs(o.objects.get(1)!.bytes, o.fmt).filter((r) => r.code === 2).map((r) => r.value);
    for (const name of ["_ARCHTICK", "_DOT", "_NONE", "_OPEN"]) expect(control, name).toContain(byName.get(name)!.handle);
    const vars = readDwgHeaderSection(o.section("AcDb:Header")!, o.version).section.handles;
    expect([vars.DIMBLK!.value, vars.DIMLDRBLK!.value]).toEqual([byName.get("_OPEN")!.handle, byName.get("_NONE")!.handle]);
  });

  it("⛔ a drafter's own `_DOT` is renamed and counted, and the arrowhead keeps the name its style means", () => {
    const d = drawing((x) => {
      x.setBlock({ id: "mine", name: "_DOT", basePoint: { x: 0, y: 0 }, entities: [
        { id: "c", type: "circle", layerId: "0", ...DEFAULT_APPEARANCE, center: { x: 0, y: 0 }, radius: 7 } as Entity,
      ] });
    });
    const out = exportDwg(d, { now: WHEN });
    expect(out.approximated.get("blockRenamed")).toBe(1);
    const all = [...headers(openDwgObjects(out.bytes!)).keys()];
    expect(all.filter((n) => n.toUpperCase().startsWith("_DOT"))).toEqual(["_DOT_2", "_DOT"]);
    let n = 0;
    const back = importDwg(out.bytes!, () => `r${++n}`)!;
    expect(back.dimStyles.find((s) => s.name === "Dots")!.arrow).toBe("dot");
  });

  it("⚠ and with no dotted style the drafter's `_DOT` keeps its name — only the arrowheads a style or a dimension names are written", () => {
    const d = createDrawing();
    d.setBlock({ id: "mine", name: "_DOT", basePoint: { x: 0, y: 0 }, entities: [] });
    addDimension(d, "plain", "Standard");
    const out = exportDwg(d, { now: WHEN });
    expect(out.approximated.has("blockRenamed")).toBe(false);
    expect([...headers(openDwgObjects(out.bytes!)).keys()].filter((n) => n.startsWith("_"))).toEqual(["_DOT"]);
  });

  it("⛔ a dimension's own arrowhead names its block in its `DSTYLE` — the block written for it alone", () => {
    const d = createDrawing();
    addDimension(d, "own", "Standard", { arrow: "open" });
    const out = exportDwg(d, { now: WHEN });
    expect([...headers(openDwgObjects(out.bytes!)).keys()].filter((n) => n.startsWith("_"))).toEqual(["_OPEN"]);
    expect(out.approximated.has("dimensionOverrides")).toBe(false);
    let n = 0;
    const back = importDwg(out.bytes!, () => `o${++n}`)!;
    expect(back.entities.filter((e) => e.type === "dimension").map((e) => (e as { overrides?: DimOverrides }).overrides)).toEqual([
      { arrow: "open" },
    ]);
  });
});
