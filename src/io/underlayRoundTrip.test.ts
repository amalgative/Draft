import { describe, expect, it } from "vitest";
import { serialize, deserialize } from "./amdr";
import { createDrawing } from "../engine/scene/drawing";
import { underlayPaint, setUnderlayPainter, type PagePaint } from "../engine/render/underlayRaster";
import type { UnderlayEntity } from "../engine/scene/entity";

/**
 * §7.5b's underlay has to SURVIVE A SAVE, and nothing else in the build says so.
 *
 * ⚠⚠ **WRITTEN BEFORE THE FEATURE, like `underlayRender.test.ts`, and for the
 * same reason.** `amdr.ts` is the second of the two files the compiler will not
 * name when `underlay` joins the `Entity` union — `EntityRow` holds
 * `type: z.string()` and `data: JSON.stringify(e)`, so it accepts any entity and
 * complains about none.
 *
 * ⚠⚠ **And that generosity is the danger, not the safety.** Because the writer
 * stringifies the WHOLE entity, any field holding page paint is written into the
 * drawing file: an `ImageBitmap` goes in as `{}` and comes back broken, and an
 * `ImageData` goes in as its `Uint8ClampedArray` expanded to **one JSON key per
 * byte** — a 1000x1000 page becoming four million numbered keys in a file whose
 * whole purpose is to hold a pointer instead of the paint. Neither would fail a
 * single existing test. **This is why the raster cache lives in a `WeakMap` in
 * `underlayRaster.ts` and not on the entity**, and this is the guard that says
 * so out loud.
 */

const underlay: UnderlayEntity = {
  id: "u",
  layerId: "0",
  color: "#ffffff",
  lineweight: 0.25,
  linetype: "Continuous",
  type: "underlay",
  source: { path: "/plans/A-101.pdf", page: 3 },
  at: { x: 5, y: 7 },
  rotation: Math.PI / 6,
  scale: 2.5,
  size: { width: 40, height: 20 },
  fade: 0.35,
  clip: {
    loop: [
      { x: 1, y: 1 },
      { x: 20, y: 1 },
      { x: 20, y: 12 },
    ],
    enabled: true,
  },
};

function roundTrip(e: UnderlayEntity): { back: UnderlayEntity | undefined; skipped: number } {
  const d = createDrawing();
  d.add(e as never);
  const { drawing, skipped } = deserialize(serialize(d), "d2");
  const back = [...drawing.modelSpace().ordered()].find(
    (x): x is UnderlayEntity => x.type === "underlay",
  );
  return { back, skipped };
}

describe("§7.5b an underlay round-trips", () => {
  it("⚠⚠ survives at all, and is not counted as skipped", () => {
    // `deserialize` DROPS a row it cannot parse and reports it in `skipped`
    // rather than throwing, so an underlay that failed to load would vanish
    // quietly from a reopened drawing. Both halves are asserted because the
    // count is the only channel that distinguishes "absent" from "refused".
    const { back, skipped } = roundTrip(underlay);
    expect(skipped).toBe(0);
    expect(back).toBeDefined();
  });

  it("⚠⚠ carries every field, compared as a WHOLE OBJECT", () => {
    // Field-by-field assertions are how a new field gets forgotten: the test
    // keeps passing because it never mentions it. Comparing the object means
    // adding a field to `UnderlayEntityFields` is checked here for free.
    const { back } = roundTrip(underlay);
    expect(back).toEqual(underlay);
  });

  it("⚠ keeps the SOURCE whole — path, page and status", () => {
    // The page number is the field with no xref analogue, and losing it turns a
    // 40-sheet set into its cover page silently.
    const { back } = roundTrip(underlay);
    expect(back?.source).toEqual({ path: "/plans/A-101.pdf", page: 3 });
  });

  it("⚠⚠ a file written BEFORE `status` was removed still opens", () => {
    // `UnderlaySource` used to carry `status` and `problem`, and files exist
    // with them. `EntityRow.data` is a `z.string()` blob parsed with a cast, so
    // unknown fields are kept rather than rejected — which is why removing two
    // fields needed no `SCHEMA_VERSION` bump.
    //
    // ⚠ MEASURED before the removal, not assumed: `skipped=0` and the source
    // came back intact. This is that measurement kept as a test, because the
    // next person to tighten `EntityRow` would otherwise break every drawing
    // saved today and find out from a drafter.
    const legacy = {
      ...underlay,
      source: { ...underlay.source, status: "loaded", problem: "was here" },
    } as unknown as UnderlayEntity;
    const { back, skipped } = roundTrip(legacy);
    expect(skipped).toBe(0);
    expect(back).toBeDefined();
    expect(back!.source.path).toBe(underlay.source.path);
    expect(back!.source.page).toBe(underlay.source.page);
  });

  it("⚠⚠ writes NO PAINT into the file, however much has been rasterised", () => {
    // The whole point. A raster held on the entity would be serialised by
    // `JSON.stringify(e)` without one line of code asking for it.
    const d = createDrawing();
    d.add(underlay as never);
    const live = [...d.modelSpace().ordered()].find(
      (x): x is UnderlayEntity => x.type === "underlay",
    )!;
    // A page of paint big enough that its bytes could not hide in a rounding
    // error, rasterised through the real cache so that whatever the renderer
    // does on a draw has already happened.
    const paint = {
      width: 1000,
      height: 1000,
      data: new Uint8ClampedArray(4 * 1000 * 1000),
    } as unknown as PagePaint;
    setUnderlayPainter(() => paint);
    try {
      expect(underlayPaint(live, 10)).toBe(paint);
      const row = serialize(d).entities.find((r) => r?.type === "underlay");
      expect(row).toBeDefined();
      // ⚠ Asserted on the SIZE as well as the shape: a raster that arrived as
      // `{}` would satisfy a key check and still prove the field had been
      // written. An underlay's row is a pointer, a placement and a clip.
      expect(row!.data.length).toBeLessThan(1000);
      expect(JSON.parse(row!.data)).toEqual(underlay);
    } finally {
      setUnderlayPainter(null);
    }
  });

  it("⚠⚠ survives the OPEN path, not just deserialize", () => {
    // ⚠ `deserialize` builds a NEW `Drawing`; OPEN then hands that to
    // `adoptFrom` on the live one. **That seam is where load defects hide** —
    // §18.2's author tag was lost on every OPEN with the whole suite green,
    // because `adoptFrom` keeps a hand-maintained list of what to carry and
    // nothing but a test holds it against `serialize`'s.
    //
    // Entities are copied wholesale rather than per type, so an underlay cannot
    // be singled out today; this is here so that a per-type filter added to that
    // path tomorrow fails now rather than shipping an underlay that opens as
    // nothing.
    const from = createDrawing();
    from.add(underlay as never);
    const loaded = deserialize(serialize(from), "d2").drawing;
    const live = createDrawing();
    live.adoptFrom(loaded);
    const back = [...live.modelSpace().ordered()].find(
      (x): x is UnderlayEntity => x.type === "underlay",
    );
    expect(back, "the underlay did not survive adoptFrom").toBeDefined();
    expect(back).toEqual(underlay);
  });

  it("⚠ a drawing with no underlay says nothing about underlays", () => {
    // Nothing about an ordinary drawing's file may change because underlays
    // exist — the same promise every sparse field on `EntityBase` makes. This
    // would catch an `underlays: []` table appearing in the document, or a
    // per-entity flag defaulting to written rather than absent.
    //
    // ⚠ It is NOT "two empty drawings serialise identically", which was the
    // first form of this test and was simply wrong: `createDrawing` mints a
    // fresh name and a random author tag, so no two are ever byte-identical and
    // the test failed for a reason that had nothing to do with underlays.
    const d = createDrawing();
    d.add({
      id: "l",
      layerId: "0",
      color: "#ffffff",
      lineweight: 0.25,
      linetype: "Continuous",
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 1, y: 1 },
    } as never);
    expect(JSON.stringify(serialize(d))).not.toContain("underlay");
  });
});
