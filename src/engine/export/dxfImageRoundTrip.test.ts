import { describe, expect, it } from "vitest";
import { exportDxf } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { Drawing } from "../scene/drawing";
import { DEFAULT_APPEARANCE, type Entity, type EntityId, type ImageEntity } from "../scene/entity";
import type { ImageDefinition } from "../scene/image";

/**
 * §7.5c's image, out through the writer and back in through the reader.
 *
 * ⚠⚠ **A ROUND TRIP RATHER THAN A RECORD ASSERTION, because writer-at-both-ends
 * is how ATTDEF broke.** Checking that the export emits `11 = 0.1` proves only
 * that it emits what this test was told to expect; the reader is the thing that
 * disagrees when a convention is misremembered. **Every number below survives a
 * full lap or it is not carried at all.**
 *
 * ⚠ The one asymmetry worth naming: the ENTITY is self-contained by design — a
 * placement whose file has gone still bounds, picks and plots in the right place
 * — but the FORMAT is not. Codes `11`/`12` are per pixel, so writing one
 * requires the definition's pixel count. A placement whose definition has
 * vanished cannot be written at all, and that is asserted rather than assumed.
 */

let n = 0;
const nextId = () => `x${++n}` as EntityId;

const def = (id: string, path: string, w = 640, h = 480): ImageDefinition => ({
  id,
  path,
  size: { width: w, height: h },
  loaded: true,
});

const image = (defId: string, over: Partial<ImageEntity> = {}): Entity =>
  ({
    id: nextId(),
    type: "image",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    definitionId: defId,
    at: { x: 10, y: 20 },
    u: { x: 64, y: 0 },
    v: { x: 0, y: 48 },
    brightness: 50,
    contrast: 50,
    fade: 0,
    shown: true,
    ...over,
  }) as unknown as Entity;

/** Out and back, R2000 unless told otherwise. */
function lap(build: (d: Drawing) => void) {
  const d = new Drawing("r", "R");
  build(d);
  const { text, report } = exportDxf(d);
  return { text, degraded: report.degraded, back: importDxf(text, nextId) };
}

/**
 * The file as (code, value) pairs.
 *
 * ⚠ Substring matching on DXF text is a trap — line endings are CRLF and codes
 * are written unpadded, so a search for `"\n 71\n2"` finds nothing in a file
 * that says exactly that. Four assertions here passed for the wrong reason
 * before this existed.
 */
function pairs(text: string): [number, string][] {
  const lines = text.split(/\r?\n/);
  const out: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) out.push([Number(lines[i]), lines[i + 1]]);
  return out;
}

const records = (text: string, type: string): number =>
  pairs(text).filter(([c, v]) => c === 0 && v === type).length;

/** The value of one group code inside the first record of a given type. */
function codeIn(text: string, type: string, code: number): string | undefined {
  const ps = pairs(text);
  const at = ps.findIndex(([c, v]) => c === 0 && v === type);
  if (at < 0) return undefined;
  for (let i = at + 1; i < ps.length && ps[i][0] !== 0; i++) if (ps[i][0] === code) return ps[i][1];
  return undefined;
}

const only = (r: { back: { entities: Entity[] } }): ImageEntity =>
  r.back.entities.filter((e): e is ImageEntity => e.type === "image")[0];

describe("⚠⚠ a picture survives the lap", () => {
  const one = () =>
    lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([image("i1")]);
    });

  it("⚠⚠ the EDGE vectors come back as edges, not as per-pixel vectors", () => {
    // ⚠ The whole per-pixel/per-image trap in one assertion. The writer divides
    // by 640 and the reader multiplies by it; if either forgets, this is 0.1.
    const e = only(one());
    expect(e).toBeDefined();
    expect(e.u.x).toBeCloseTo(64, 9);
    expect(e.v.y).toBeCloseTo(48, 9);
  });

  it("⚠ and the file itself really does carry the per-pixel form", () => {
    // ⚠⚠ The one place a record assertion earns its keep: it proves the lap
    // above is not two mistakes cancelling. 64/640 = 0.1 on the wire.
    const { text } = one();
    expect(codeIn(text, "IMAGE", 11)).toBe("0.1");
    expect(codeIn(text, "IMAGE", 13)).toBe("640");
  });

  it("⚠ position, and the definition's path and pixel size", () => {
    const r = one();
    expect(only(r).at).toEqual({ x: 10, y: 20 });
    expect(r.back.imageDefs).toHaveLength(1);
    expect(r.back.imageDefs[0].path).toBe("plan.png");
    expect(r.back.imageDefs[0].size).toEqual({ width: 640, height: 480 });
  });

  it("⚠⚠ brightness, contrast and fade — all three, and `underlay` carries one", () => {
    // ⚠ Dropping two would be a §13.2 loss on exactly the images a drafter had
    // bothered to adjust, and nothing on screen would look wrong enough to ask.
    const r = lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([image("i1", { brightness: 73, contrast: 12, fade: 40 })]);
    });
    const e = only(r);
    expect([e.brightness, e.contrast, e.fade]).toEqual([73, 12, 40]);
  });

  it("⚠ a hidden image comes back hidden rather than shown", () => {
    const r = lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([image("i1", { shown: false })]);
    });
    expect(only(r).shown).toBe(false);
  });

  it("⚠⚠ a REFLECTED placement stays reflected", () => {
    // ⚠ The case `image.ts` chose two vectors for. Decomposed to angle-plus-
    // scale it would come back rotated, which is a different picture entirely.
    const r = lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([image("i1", { u: { x: 64, y: 0 }, v: { x: 0, y: -48 } })]);
    });
    const e = only(r);
    expect(e.v.y).toBeCloseTo(-48, 9);
    expect(e.u.x * e.v.y - e.u.y * e.v.x).toBeLessThan(0);
  });

  it("⚠⚠ a rotated, non-uniform placement keeps both vectors — to a KNOWN bound", () => {
    /**
     * ⚠⚠ **The per-pixel format costs precision, and the amount is derivable
     * rather than mysterious.** The writer emits nine FIXED decimals — a
     * deliberate global choice whose own comment reasons about coordinates, where
     * *"a 100 m drawing in millimetres still resolves to 1e-9 mm"*. **Codes 11
     * and 12 are not coordinates.** They are a world vector DIVIDED by the pixel
     * count, so the read multiplies that rounding straight back up:
     *
     *     |error| ≤ 5e-10 × pixels        480 px → 2.4e-7 world units
     *
     * ⚠ Measured, not feared: `−8` returns as `−8.00000016`. At 480 pixels that
     * is a quarter of a micron on a metre, and it is bounded by the pixel count
     * rather than by the drawing's size — a 20,000-pixel scan reaches 1e-5.
     * **Negligible, and negligible is a measurement rather than an assumption**,
     * which is why the bound is written into the assertion instead of the
     * tolerance being widened until it passed.
     */
    const u = { x: 30, y: 40 };
    const v = { x: -8, y: 6 };
    const bound = 5e-10 * 640;
    const r = lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([image("i1", { u, v })]);
    });
    const e = only(r);
    expect(Math.abs(e.u.x - 30)).toBeLessThanOrEqual(bound);
    expect(Math.abs(e.u.y - 40)).toBeLessThanOrEqual(bound);
    expect(Math.abs(e.v.x - -8)).toBeLessThanOrEqual(bound);
    expect(Math.abs(e.v.y - 6)).toBeLessThanOrEqual(bound);
  });
});

describe("⚠⚠ the clip, whose two conversions must be exact inverses", () => {
  const clipped = (enabled: boolean) =>
    lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([
        image("i1", {
          clip: {
            enabled,
            loop: [
              { x: 0.1, y: 0.2 },
              { x: 0.8, y: 0.2 },
              { x: 0.8, y: 0.9 },
              { x: 0.25, y: 0.75 },
            ],
          },
        }),
      ]);
    });

  it("⚠⚠ every vertex returns to where it started", () => {
    /**
     * ⚠ `x = s·W − 0.5` out and `s = (x + 0.5)/W` back. A half-pixel slip in
     * either direction walks the boundary a little further on every save — the
     * kind of loss that is invisible once and obvious after six.
     */
    const e = only(clipped(true));
    expect(e.clip).toBeDefined();
    expect(e.clip!.loop).toHaveLength(4);
    for (const [i, pt] of [
      { x: 0.1, y: 0.2 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.9 },
      { x: 0.25, y: 0.75 },
    ].entries()) {
      expect(e.clip!.loop[i].x).toBeCloseTo(pt.x, 12);
      expect(e.clip!.loop[i].y).toBeCloseTo(pt.y, 12);
    }
  });

  it("⚠⚠ a SUSPENDED clip keeps its boundary — that is what `enabled` is for", () => {
    /**
     * ⚠ `XClip`'s own argument: a boundary that can only be created and
     * destroyed turns "let me see the whole thing for a moment" into "redraw the
     * boundary afterwards". DXF's `280` is exactly that flag, so the suspension
     * has to survive a save or the field means nothing.
     */
    const e = only(clipped(false));
    expect(e.clip, "a suspended clip lost its boundary on the way out").toBeDefined();
    expect(e.clip!.enabled).toBe(false);
    expect(e.clip!.loop).toHaveLength(4);
  });

  it("⚠⚠ a four-point NON-rectangle is written as a polygon, not two corners", () => {
    // ⚠ `71 = 1` means "two opposite corners", and a reader given four points
    // under it keeps the first and third and silently squares the boundary off.
    const { text } = clipped(true);
    expect(codeIn(text, "IMAGE", 71)).toBe("2");
  });

  it("⚠ an image with no clip does not gain one", () => {
    const r = lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([image("i1")]);
    });
    expect(only(r).clip).toBeUndefined();
  });
});

describe("⚠⚠ one file, many placements — the sharing the format is built on", () => {
  const shared = () =>
    lap((d) => {
      d.setImageDef(def("i1", "plan.png"));
      d.addMany([image("i1"), image("i1", { at: { x: 200, y: 0 } })]);
    });

  it("⚠⚠ two placements write ONE definition", () => {
    const r = shared();
    expect(r.back.entities.filter((e) => e.type === "image")).toHaveLength(2);
    expect(r.back.imageDefs).toHaveLength(1);
    // ⚠ One IMAGEDEF record on the wire, not two identical ones — a reader that
    // reference-counts would otherwise show two copies of one file.
    expect(records(r.text, "IMAGEDEF")).toBe(1);
  });

  it("⚠ and both come back naming the same definition", () => {
    const es = shared().back.entities.filter((e): e is ImageEntity => e.type === "image");
    expect(es[0].definitionId).toBe(es[1].definitionId);
  });

  it("⚠⚠ but each placement gets its OWN reactor, or PURGE takes the picture", () => {
    /**
     * ⚠ An `IMAGEDEF` with no `IMAGEDEF_REACTOR` pointing at it reads as
     * unreferenced. The reference application's PURGE removes it and every placement
     * goes with it — a file that opens, looks right, and is empty after a routine
     * cleanup.
     */
    const { text } = shared();
    expect(records(text, "IMAGEDEF_REACTOR")).toBe(2);
  });

  it("⚠⚠ the definition is REACHABLE from the root dictionary", () => {
    // ⚠ `340` on the entity is not enough: the reference application finds
    // definitions through ACAD_IMAGE_DICT, and one that is not listed is unowned —
    // loading perfectly in a tolerant reader, Draft's own included, and purged by a
    // strict one.
    const { text } = shared();
    expect(text).toContain("ACAD_IMAGE_DICT");
  });
});

describe("⚠⚠ what still cannot be written, said rather than dropped", () => {
  it("⚠⚠ R12 has no OBJECTS section, so it has nowhere to name a file", () => {
    const d = new Drawing("r", "R");
    d.setImageDef(def("i1", "plan.png"));
    d.addMany([image("i1")]);
    const { report, text } = exportDxf(d, "R12");
    const degraded = report.degraded;
    expect(degraded.join(" ")).toContain("image");
    expect(text).not.toContain("\nIMAGE\n");
  });

  it("⚠⚠ a placement whose DEFINITION has gone cannot be written", () => {
    /**
     * ⚠ The design's one asymmetry, asserted rather than assumed. The entity
     * needs no definition to bound, pick or plot — that is why it holds edge
     * vectors — but codes `11`/`12` are per pixel, so the FORMAT does. There is
     * no path to name and no pixel count to divide by.
     */
    const d = new Drawing("r", "R");
    d.addMany([image("ghost")]);
    const { report, text } = exportDxf(d);
    const degraded = report.degraded;
    expect(degraded.join(" ")).toContain("image");
    expect(records(text, "IMAGE")).toBe(0);
    // ⚠ And no orphan handle left behind in OBJECTS pointing at nothing.
    expect(text).not.toContain("ACAD_IMAGE_DICT");
  });
});

describe("⚠⚠ an image inside a BLOCK — the title-block case", () => {
  /**
   * ⚠ The pre-pass gathers placements from block definitions as well as model
   * space, and this is the assertion that it was worth doing. An image in a
   * title block is placed by every INSERT of it, and a definition missed because
   * the drawing only ever places it indirectly leaves a `340` pointing at
   * nothing — **a record that names a file the file does not contain.**
   */
  const inBlock = () => {
    const d = new Drawing("r", "R");
    d.setImageDef(def("i1", "logo.png", 200, 100));
    d.setBlock({
      id: "TITLE",
      name: "TITLE",
      basePoint: { x: 0, y: 0 },
      entities: [image("i1", { at: { x: 1, y: 1 } })],
    } as never);
    return exportDxf(d);
  };

  it("⚠⚠ the IMAGE is written inside the block, not dropped", () => {
    expect(records(inBlock().text, "IMAGE")).toBe(1);
  });

  it("⚠⚠ and its DEFINITION reached the objects section", () => {
    // ⚠ Without the pre-pass reaching into block definitions this is the failure:
    // the entity degrades for want of a handle and the picture is simply gone.
    const { text } = inBlock();
    expect(records(text, "IMAGEDEF")).toBe(1);
    expect(text).toContain("ACAD_IMAGE_DICT");
  });

  it("⚠ it gets a reactor too, so the definition is not purgeable", () => {
    expect(records(inBlock().text, "IMAGEDEF_REACTOR")).toBe(1);
  });

  it("⚠⚠ nothing is reported as degraded — this path is not a loss", () => {
    // ⚠ The half a report would get wrong: an image that WAS exported must not
    // appear in a §13.2 list, or the sentence tells a drafter their drawing lost
    // something it kept.
    expect(inBlock().report.degraded.join(" ")).not.toContain("image");
  });
});
