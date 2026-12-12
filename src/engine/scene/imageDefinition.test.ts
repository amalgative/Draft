import { describe, expect, it } from "vitest";
import { Drawing } from "./drawing";
import { serialize, deserialize } from "../../io/amdr";
import { DEFAULT_APPEARANCE, type Entity, type EntityId } from "./entity";
import type { ImageDefinition } from "./image";

/**
 * §7.5c's IMAGE DEFINITION TABLE — one file, however many placements name it.
 *
 * ⚠⚠ **THE TRAP THIS EXISTS FOR: the definition is SHARED.** Two `IMAGE`s of one
 * file are one `IMAGEDEF` and two placements. Reading them as two definitions
 * **would work perfectly** — every picture would draw, every path would resolve —
 * and would silently double the memory and the reloads, with nothing anywhere to
 * report it. It is a defect with no symptom, which is why it is asserted rather
 * than assumed.
 *
 * ⚠ **A separate table from `blockTable`, and the alternative was real.** An
 * xref is already a definition carrying a path — `isXref` is literally
 * `d.source !== undefined` — so the shape is proven. But a `BlockDefinition`
 * holds ENTITIES and this holds a pixel count, and putting one in the other is a
 * field collecting what it was never about.
 */

let n = 0;
const nextId = () => `d${++n}` as EntityId;

const def = (id: string, path: string): ImageDefinition => ({
  id,
  path,
  size: { width: 800, height: 600 },
  loaded: true,
});

const placement = (defId: string, x: number): Entity =>
  ({
    id: nextId(),
    type: "image",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    definitionId: defId,
    at: { x, y: 0 },
    u: { x: 40, y: 0 },
    v: { x: 0, y: 30 },
    brightness: 50,
    contrast: 50,
    fade: 0,
    shown: true,
  }) as unknown as Entity;

describe("⚠⚠ one file, one definition, however many placements", () => {
  it("⚠⚠ TWO placements of one file share ONE definition", () => {
    const d = new Drawing("i", "I");
    d.setImageDef(def("img1", "/site/photo.jpg"));
    d.addMany([placement("img1", 0), placement("img1", 100)]);
    // ⚠ The assertion the trap needs: two pictures on screen, ONE record.
    expect(d.imageDefs()).toHaveLength(1);
    expect([...d.modelSpace().all()]).toHaveLength(2);
    expect(d.imageDef("img1")?.path).toBe("/site/photo.jpg");
  });

  it("⚠ setting the same id again REPLACES rather than adding", () => {
    // The other half of sharing: a RELOAD that re-registers must not leave two.
    const d = new Drawing("i", "I");
    d.setImageDef(def("img1", "/site/photo.jpg"));
    d.setImageDef({ ...def("img1", "/site/photo.jpg"), size: { width: 1600, height: 1200 } });
    expect(d.imageDefs()).toHaveLength(1);
    expect(d.imageDef("img1")?.size).toEqual({ width: 1600, height: 1200 });
  });

  it("⚠ the stored size is COPIED, so a caller's object is not shared into the table", () => {
    const d = new Drawing("i", "I");
    const source = def("img1", "/site/photo.jpg");
    d.setImageDef(source);
    source.size.width = 1;
    expect(d.imageDef("img1")?.size.width).toBe(800);
  });
});

describe("⚠⚠ the definition SURVIVES a save, or an image loses its path", () => {
  /**
   * ⚠ A definition that is not persisted is an image that draws its placeholder
   * forever after a reload — **and the drafter cannot tell that from a missing
   * file**, which is the one distinction the placeholder exists to make.
   */
  const roundTrip = (d: Drawing) => deserialize(JSON.parse(JSON.stringify(serialize(d))), "i2");

  it("⚠⚠ path and pixel size come back", () => {
    const d = new Drawing("i", "I");
    d.setImageDef(def("img1", "/site/photo.jpg"));
    d.addMany([placement("img1", 0)]);
    const back = roundTrip(d).drawing;
    expect(back.imageDefs()).toHaveLength(1);
    expect(back.imageDef("img1")?.path).toBe("/site/photo.jpg");
    expect(back.imageDef("img1")?.size).toEqual({ width: 800, height: 600 });
  });

  it("⚠⚠ and the PLACEMENT still names it, which is what makes the pair usable", () => {
    // ⚠ Either half alone is useless: a definition nothing points at, or a
    // placement pointing at nothing. The link is the thing being asserted.
    const d = new Drawing("i", "I");
    d.setImageDef(def("img1", "/site/photo.jpg"));
    d.addMany([placement("img1", 0), placement("img1", 100)]);
    const back = roundTrip(d).drawing;
    const images = [...back.modelSpace().all()].filter((e) => e.type === "image");
    expect(images).toHaveLength(2);
    for (const e of images) {
      const id = (e as unknown as { definitionId: string }).definitionId;
      expect(back.imageDef(id), "a placement came back naming no definition").toBeDefined();
    }
  });

  it("⚠⚠ `loaded` is NOT saved — it is a fact about a machine, not about a drawing", () => {
    /**
     * ⚠ A saved `true` would claim the picture is present on whatever machine
     * opens the file next. It comes back FALSE and is recomputed on attach —
     * the same reason `underlay` removed its `status` field rather than writing
     * one nothing maintained.
     */
    const d = new Drawing("i", "I");
    d.setImageDef(def("img1", "/site/photo.jpg"));
    const back = roundTrip(d).drawing;
    expect(back.imageDef("img1")?.loaded).toBe(false);
  });

  it("⚠ a drawing with no images writes no table, so existing files are unchanged", () => {
    // Optional for every other table's reason. A drawing that has never seen an
    // image must serialise exactly as it did before this existed.
    const d = new Drawing("i", "I");
    const dto = JSON.parse(JSON.stringify(serialize(d))) as { imageDefs?: unknown[] };
    expect(dto.imageDefs ?? []).toEqual([]);
  });
});
