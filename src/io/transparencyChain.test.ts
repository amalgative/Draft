import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, readFileSync } from "node:fs";
// ⚠ `…WithEveryBlock` (0.6.7): this measures DECODING, so the blocks a drawing no longer keeps — its dimension pictures, spaces and arrowheads — stay in the sample. `importBlocks.ts`.
import { importDxf, importDxfWithEveryBlock } from "./dxfImport";
import { importDwgWithEveryBlock } from "./dwgImport";
import { deserialize, serialize } from "./amdr";
import { exportDxf } from "../engine/export/dxf";
import { Drawing } from "../engine/scene/drawing";
import { resolveAppearance } from "../engine/scene/appearance";
import { BY_BLOCK, BY_LAYER, makeLine, type Entity, type EntityId } from "../engine/scene/entity";
import { makeLayer, type Layer } from "../engine/scene/layer";
import { pt } from "../engine/geometry/vec";
import { corpusPath, withPrivate } from "../testing/privateFixtures";

/**
 * §7.1's TRANSPARENCY, from the file to the screen and back out again.
 *
 * ⚠⚠ **EVERY LINK, IN ONE FILE, because the defect was never one link.** The
 * value was decoded by `DwgBits.enc()` and dropped by its caller; DXF's group
 * 440 was read nowhere at all; `Entity` and `Layer` had no field; the renderer
 * had no alpha; both exporters wrote nothing. *A producer is not a consumer*,
 * and a guard on any single link here would pass while the drawing still came
 * out opaque — so these follow the value rather than checking a function.
 *
 * ⚠⚠ **The counts are MEASURED, not inherited.** A handoff note said
 * *"decoded and dropped in six subsystems"*; the numbers below come from
 * reading the corpus with this build and with `ezdxf` 1.4.4, and they disagree
 * with the note in the way that matters — every entity-level 440 in the corpus
 * is ByBlock, and the only transparency a drafter can SEE is on one layer.
 */

const CORPUS = corpusPath();
const BASEMENT_DXF = `${CORPUS}basement_v1.dxf`;
const BASEMENT_DWG = `${CORPUS}basement.dwg`;

let n = 0;
const id = () => `e${++n}` as EntityId;

/** ⚠ Model, blocks AND layouts — top-level entities are not the drawing. */
function everywhere(r: {
  entities?: unknown[];
  blocks?: { entities?: unknown[] }[];
  layouts?: { entities?: unknown[] }[];
}): Entity[] {
  return [
    ...(r.entities ?? []),
    ...(r.blocks ?? []).flatMap((b) => b.entities ?? []),
    ...(r.layouts ?? []).flatMap((l) => l.entities ?? []),
  ] as Entity[];
}

/** One DXF record's worth of text, wrapped in the sections a reader needs. */
const dxfWith = (entities: string, layers = ""): string =>
  [
    "0\nSECTION\n2\nTABLES",
    "0\nTABLE\n2\nLAYER",
    "0\nLAYER\n2\n0\n70\n0\n62\n7\n6\nCONTINUOUS",
    layers,
    "0\nENDTAB\n0\nENDSEC",
    "0\nSECTION\n2\nENTITIES",
    entities,
    "0\nENDSEC\n0\nEOF\n",
  ]
    .filter(Boolean)
    .join("\n");

const LINE_BODY = "8\n0\n10\n0\n20\n0\n30\n0\n11\n10\n21\n0\n31\n0";

describe("the DXF reader, which read group 440 nowhere", () => {
  it("⚠⚠ a literal value arrives as a number on the entity", () => {
    const r = importDxf(dxfWith(`0\nLINE\n${LINE_BODY}\n440\n33554559`), id);
    expect(r.entities).toHaveLength(1);
    // 0x0200007f — the one value form the corpus actually contains, on a layer.
    expect(r.entities[0].transparency).toBeCloseTo(0.50196, 5);
  });

  it("⚠⚠ ByBlock arrives as ByBlock, not as a number and not as nothing", () => {
    /**
     * ⚠⚠ **This is 100% of the corpus.** All 1,231 entity-level 440 groups
     * across the three real drawings are `0x01000000`. A reader handling only
     * the value form would be indistinguishable from this one on every file
     * anybody has, and wrong on the first entity somebody overrides.
     */
    const r = importDxf(dxfWith(`0\nLINE\n${LINE_BODY}\n440\n16777216`), id);
    expect(r.entities[0].transparency).toBe(BY_BLOCK);
  });

  it("⚠ no group 440 leaves NO field — absent means ByLayer", () => {
    // Sparse storage, `Entity.hidden`'s rule: a drawing that overrides nothing
    // must not start carrying a property on every object.
    const r = importDxf(dxfWith(`0\nLINE\n${LINE_BODY}`), id);
    expect("transparency" in r.entities[0]).toBe(false);
  });

  it("⚠⚠ a LAYER's transparency comes from XDATA, a different read path", () => {
    const layer = "0\nLAYER\n2\nGLAZING\n70\n0\n62\n7\n6\nCONTINUOUS\n1001\nAcCmTransparency\n1071\n33554559";
    const r = importDxf(dxfWith(`0\nLINE\n${LINE_BODY}`, layer), id);
    const glazing = r.layers.find((l) => l.id === "GLAZING");
    expect(glazing?.transparency).toBeCloseTo(0.50196, 5);
  });

  it("⚠⚠ a 1071 belonging to ANOTHER application is not a transparency", () => {
    /**
     * ⚠⚠ **`codes.get(1071)` alone would have passed the test above and failed
     * this one.** 1001 names an application and the groups after it belong to
     * it; a reader that ignores the pairing reads whatever long some other
     * application happened to store as a transparency.
     */
    const layer =
      "0\nLAYER\n2\nGLAZING\n70\n0\n62\n7\n6\nCONTINUOUS\n1001\nSomeOtherApp\n1071\n33554559";
    const r = importDxf(dxfWith(`0\nLINE\n${LINE_BODY}`, layer), id);
    expect(r.layers.find((l) => l.id === "GLAZING")?.transparency).toBeUndefined();
  });

  it("⚠⚠ a LAYER word without the value flag is NOT zero transparency spelled out", () => {
    // 29 of `basement_v1.dxf`'s 30 transparency-bearing layers are exactly
    // this. Storing a 0 here would make every layer in every drawing carry a
    // field it does not have — and a reader masking the low byte would call
    // them all invisible.
    const layer = "0\nLAYER\n2\nGLAZING\n70\n0\n62\n7\n6\nCONTINUOUS\n1001\nAcCmTransparency\n1071\n0";
    const r = importDxf(dxfWith(`0\nLINE\n${LINE_BODY}`, layer), id);
    expect(r.layers.find((l) => l.id === "GLAZING")?.transparency).toBeUndefined();
  });
});

describe("resolution through ByLayer and ByBlock", () => {
  const defaults = { color: "#000000", lineweight: 0.25 };
  const layer = (over: Partial<Layer> = {}): Layer => ({ ...makeLayer("L"), ...over });
  const line = (over: Partial<Entity> = {}): Entity =>
    ({ ...makeLine("x" as EntityId, pt(0, 0), pt(1, 0), "L"), ...over }) as Entity;

  it("⚠⚠ an entity with NO field takes its layer's — the whole corpus does this", () => {
    const a = resolveAppearance(line(), layer({ transparency: 0.5 }), defaults);
    expect(a.transparency).toBe(0.5);
  });

  it("ByBlock inside a reference takes the REFERENCE's", () => {
    const from = resolveAppearance(line({ transparency: 0.75 }), layer(), defaults);
    const a = resolveAppearance(line({ transparency: BY_BLOCK }), layer({ transparency: 0.5 }), defaults, from);
    expect(a.transparency).toBe(0.75);
  });

  it("⚠ ByBlock with no reference falls back to the LAYER, not to opaque", () => {
    // A loose entity has no block to inherit from. Treating that as an error —
    // or as zero — is how the corpus would have read as fully opaque, since
    // every 440 in it is ByBlock and most sit at top level.
    const a = resolveAppearance(line({ transparency: BY_BLOCK }), layer({ transparency: 0.5 }), defaults);
    expect(a.transparency).toBe(0.5);
  });

  it("⚠ an explicit value beats both, INCLUDING an explicit zero", () => {
    const from = resolveAppearance(line({ transparency: 0.75 }), layer(), defaults);
    const a = resolveAppearance(line({ transparency: 0 }), layer({ transparency: 0.5 }), defaults, from);
    // ⚠ Zero is the case a `||` chain gets wrong: "opaque" is a CHOICE and must
    // beat an inherited 0.5, which is what an override means.
    expect(a.transparency).toBe(0);
  });

  it("a layer with no transparency resolves to opaque", () => {
    expect(resolveAppearance(line(), layer(), defaults).transparency).toBe(0);
  });
});

describe("the DXF writer, which wrote group 440 nowhere", () => {
  const drawingWith = (e: Partial<Entity>, layerOver: Partial<Layer> = {}): Drawing => {
    const d = new Drawing("d1", "D");
    d.addLayer({ ...makeLayer("WALLS"), ...layerOver });
    d.add({ ...makeLine("a" as EntityId, pt(0, 0), pt(1, 0), "WALLS"), ...e } as Entity);
    return d;
  };

  const codes = (text: string, code: number): string[] => {
    const lines = text.split(/\r\n|\n/);
    const out: string[] = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      if (Number(lines[i].trim()) === code) out.push(lines[i + 1]);
    }
    return out;
  };

  it("⚠ writes 440 for a literal value", () => {
    const { text } = exportDxf(drawingWith({ transparency: 0.50196078431 }), "R2000");
    expect(codes(text, 440)).toContain("33554559");
  });

  it("⚠⚠ writes 440 for ByBlock — the case the whole corpus is made of", () => {
    const { text } = exportDxf(drawingWith({ transparency: BY_BLOCK }), "R2000");
    expect(codes(text, 440)).toContain("16777216");
  });

  it("⚠ writes NOTHING for ByLayer, so an ordinary drawing's bytes are unchanged", () => {
    const plain = exportDxf(drawingWith({}), "R2000").text;
    const byLayer = exportDxf(drawingWith({ transparency: BY_LAYER }), "R2000").text;
    expect(codes(plain, 440)).toEqual([]);
    expect(codes(byLayer, 440)).toEqual([]);
  });

  it("⚠⚠ a transparent LAYER gets its xdata AND its APPID", () => {
    /**
     * ⚠⚠ **The APPID is the half that fails silently.** An xdata block naming
     * an application the file never registered is not dropped by the reference
     * application — the whole file is refused, which reads as "Draft writes broken
     * DXF" rather than as a missing transparency.
     */
    const { text } = exportDxf(drawingWith({}, { transparency: 0.50196078431 }), "R2000");
    expect(codes(text, 1001)).toContain("AcCmTransparency");
    expect(codes(text, 1071)).toContain("33554559");
    expect(codes(text, 2)).toContain("AcCmTransparency"); // the APPID record
    expect(text.indexOf("AcDbRegAppTableRecord")).toBeGreaterThan(-1);
  });

  it("⚠ an OPAQUE drawing registers no second APPID", () => {
    // Non-vacuity for the test above: a writer that always emitted the APPID
    // would satisfy it while saying nothing about the conditional.
    const { text } = exportDxf(drawingWith({}), "R2000");
    expect(codes(text, 2)).not.toContain("AcCmTransparency");
  });

  it("⚠⚠ ROUND TRIP: both halves come back as they went out", () => {
    const { text } = exportDxf(
      drawingWith({ transparency: 0.50196078431 }, { transparency: 0.50196078431 }),
      "R2000",
    );
    const back = importDxf(text, id);
    const e = everywhere(back).find((x) => x.layerId === "WALLS");
    expect(e?.transparency).toBeCloseTo(0.50196, 5);
    expect(back.layers.find((l) => l.id === "WALLS")?.transparency).toBeCloseTo(0.50196, 5);
  });

  it("⚠⚠ ROUND TRIP: ByBlock survives as ByBlock", () => {
    const { text } = exportDxf(drawingWith({ transparency: BY_BLOCK }), "R2000");
    const e = everywhere(importDxf(text, id)).find((x) => x.layerId === "WALLS");
    expect(e?.transparency).toBe(BY_BLOCK);
  });
});

describe("the native format", () => {
  it("⚠⚠ a LAYER's transparency survives save and open", () => {
    /**
     * ⚠⚠ **A layer is spelled out column by column in `amdr.ts` while an entity
     * rides through as JSON**, so `Entity.transparency` needed no schema change
     * and this did. Zod strips a key the schema does not name: the field would
     * have been WRITTEN into the file and dropped on the next open — a round
     * trip that loses what it carried, which is the defect this whole change is
     * about, reintroduced one layer down.
     */
    const d = new Drawing("d1", "D");
    d.addLayer({ ...makeLayer("GLAZING"), transparency: 0.5 });
    // ⚠ Through JSON, not through the DTO object: zod strips on PARSE, so a
    // test handing `deserialize` the very object `serialize` returned would
    // keep the field in memory and never exercise the schema.
    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "reopened");
    expect(back.drawing.layers().find((l) => l.id === "GLAZING")?.transparency).toBe(0.5);
  });

  it("⚠ an ENTITY's transparency survives too, and needs no column to do it", () => {
    const d = new Drawing("d1", "D");
    d.add({
      ...makeLine("a" as EntityId, pt(0, 0), pt(1, 0), "0"),
      transparency: BY_BLOCK,
    } as Entity);
    const back = deserialize(JSON.parse(JSON.stringify(serialize(d))), "reopened");
    const e = [...back.drawing.modelSpace().all()][0];
    expect(e?.transparency).toBe(BY_BLOCK);
  });
});

/**
 * ⚠⚠ **A SKIP CONFLATES TWO THINGS AND ONE OF THEM IS A DEFECT** — the seal
 * `dxfXdataLosses.test.ts` carries. "The corpus is not on this machine" is
 * legitimate; "the corpus is here and the file is gone" retires the block below
 * in silence.
 */
it("⚠ the corpus is wholly absent, or it holds the files this reads — never half", () => {
  if (!existsSync(CORPUS)) return;
  expect(existsSync(BASEMENT_DXF), `${CORPUS} exists but basement_v1.dxf does not`).toBe(true);
  expect(existsSync(BASEMENT_DWG), `${CORPUS} exists but basement.dwg does not`).toBe(true);
});

withPrivate([BASEMENT_DXF]).describe("the drawing the claim was made about", () => {
  const read = () => importDxfWithEveryBlock(readFileSync(BASEMENT_DXF, "utf8") as string, id);

  it("⚠ the fixture is the drawing that was measured", () => {
    // A vacuity guard FIRST: if the file changed, every count below is a
    // measurement of something else and would still look like a result.
    expect(read().entities.length).toBe(367);
  });

  it("⚠⚠ 836 objects carry a transparency and EVERY ONE of them is ByBlock", () => {
    /**
     * ⚠⚠ **This is the number the handoff note did not have.** It said the
     * value was decoded and dropped; the count it implied — 30 — is the number
     * of LAYERS carrying `AcCmTransparency` xdata, a different read path
     * entirely. Per-entity transparency is group 440 and there are 836 of them,
     * 435-odd of which are inside block definitions.
     *
     * ⚠ Corroborated by `ezdxf` 1.4.4 reading the same file: 836 ByBlock, 0
     * with a value.
     */
    const all = everywhere(read());
    const carrying = all.filter((e) => e.transparency !== undefined);
    expect(carrying).toHaveLength(836);
    expect(carrying.every((e) => e.transparency === BY_BLOCK)).toBe(true);
  });

  it("⚠⚠ exactly ONE layer of 96 is transparent, and it is the watermark", () => {
    /**
     * ⚠⚠ **The only transparency in this drawing a drafter can SEE.** Every
     * entity-level 440 is ByBlock, so it resolves back to the layer — and this
     * is the layer it resolves to. `NOT FOR CONSTRUCTION` was plotted at full
     * strength over the drawing it is stamped on.
     */
    const r = read();
    const transparent = r.layers.filter((l) => l.transparency !== undefined);
    expect(transparent.map((l) => l.id)).toEqual(["TBLK-TEXT-NOT FOR CONSTRUCTION"]);
    expect(transparent[0].transparency).toBeCloseTo(0.50196, 5);
    // ⚠ Non-vacuity: 96 layers were read, so "one" is a selection rather than
    // the whole table.
    expect(r.layers.length).toBeGreaterThan(90);
  });
});

withPrivate([BASEMENT_DWG]).describe("the DWG binary reader, which decoded it and dropped it", () => {
  it("⚠⚠ 332 LINEs come through with ByBlock, matching the DXF twin", () => {
    /**
     * ⚠⚠ **`DwgBits.enc()` decoded this word and `readDwgCommonEntity`'s return
     * literal had no slot for it** — the value existed for the length of one
     * expression. `dwgEntityWriter.ts` named the field *"`readDwgCommonEntity`
     * throws away"* and that note stood while every DWG Draft opened lost it.
     *
     * ⚠ 332 is the LINE count `basement_v1.dxf` carries as well, so the two
     * readers — sharing only `decodeTransparency` — agree about the same
     * drawing in two formats.
     */
    const all = everywhere(importDwgWithEveryBlock(readFileSync(BASEMENT_DWG) as Uint8Array, id) as never);
    const lines = all.filter((e) => e.type === "line" && e.transparency !== undefined);
    expect(lines).toHaveLength(332);
    expect(lines.every((e) => e.transparency === BY_BLOCK)).toBe(true);
  });
});
