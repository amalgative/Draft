import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { importSvg } from "./svgImport";
import type { Entity, EntityId } from "../engine/scene/entity";
import { privatePath, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔ **SVG WAS THE LAST READER IN `src/io/` THAT HAD NEVER READ A FILE DRAFT DID
 * NOT AUTHOR.** `svgImport.test.ts` has zero `readFileSync`; every fixture is a
 * hand-written string.
 *
 * ## ⚠⚠ WHAT THESE SPECIMENS ARE, EXACTLY
 *
 * **Inkscape 1.4.4 authored the MARKUP. Draft PM authored the GEOMETRY.** The
 * seed was written here and re-serialised by Inkscape headlessly, so the
 * namespaces, attribute order, `sodipodi:namedview`, path formatting and
 * `style=` consolidation are Inkscape's. **That is the half where the PDF and
 * `.3dm` defects lived** — `typeof null === "object"` on a payload no test would
 * construct, and weighted control points every fixture set to `w = 1`.
 *
 * ## ⛔⛔ AND WHAT THEY DO NOT ESTABLISH
 *
 * **Two files from one application on one day is a FLOOR, not a corpus.** They
 * show Inkscape's serialisation is readable. They say **nothing** about
 * the AI authoring application, a vector design tool, a web design tool or a plotter's SVG, each of which
 * writes differently and any of which may still be the one that breaks this reader.
 * ⚠ And a drawing somebody actually *made* in Inkscape — with its own layers,
 * groups and live shapes — would be stronger than one round-tripped through it.
 */
const CORPUS = privatePath("SVG/");
const FILES = ["_source.svg", "inkscape-plan.svg", "inkscape-plan-paths.svg", "PROVENANCE.md"] as const;
const read = (f: string): string => readFileSync(CORPUS + f, "utf8") as string;
const load = (f: string) => {
  let n = 0;
  const r = importSvg(read(f), () => `e${++n}` as EntityId);
  if (!r) throw new Error(`importSvg returned null for ${f}`);
  return r;
};
const over = (r: { overdrawn: Map<string, number> }) => [...r.overdrawn];

/** Geometry only — ids and layer names differ between the two authorings. */
const shape = (e: Entity): string => {
  const o = e as unknown as Record<string, unknown>;
  const v = (o.vertices ?? o.points) as { x: number; y: number }[] | undefined;
  const at = (p: { x: number; y: number }) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
  if (v) return `${String(o.type)}[${v.map(at).join(" ")}]`;
  const c = (o.centre ?? o.center) as { x: number; y: number } | undefined;
  if (c) return `${String(o.type)}@${at(c)}`;
  const a = o.a as { x: number; y: number } | undefined;
  const b = o.b as { x: number; y: number } | undefined;
  if (a && b) return `${String(o.type)}[${at(a)} ${at(b)}]`;
  return String(o.type);
};

it("⚠⚠ the specimen set is all four or none — a partial directory is a rename", () => {
  if (!existsSync(CORPUS)) return;
  const missing = FILES.filter((f) => !existsSync(CORPUS + f));
  expect(missing, `${CORPUS} exists but is missing ${missing.join(", ")}`).toEqual([]);
});

withPrivate([CORPUS]).describe("⛔ SVG Inkscape wrote", () => {
  /**
   * ⚠⚠ **THE INSTRUMENT CHECK, and it is a genuine one rather than a formality.**
   *
   * `_source.svg` and `inkscape-plan.svg` are **the same drawing in two
   * authorings** — Inkscape re-serialised the seed entirely. So Draft must read
   * them to the same geometry, and any difference is Inkscape's markup finding a
   * gap in this reader. **If this fails, nothing else in the file is worth
   * reading.**
   *
   * ⚠ Compared on GEOMETRY, not on ids or layer names: Inkscape assigns its own
   * (`g3`, `use3`), which is a difference in the file rather than in the drawing.
   */
  it("⚠⚠ INSTRUMENT — Inkscape's re-serialisation reads to the same drawing", () => {
    const seed = load("_source.svg");
    const ink = load("inkscape-plan.svg");
    expect(ink.entities.map(shape)).toEqual(seed.entities.map(shape));
    expect([...ink.unsupported]).toEqual([...seed.unsupported]);
    expect(seed.entities.length, "an empty read would satisfy the line above").toBe(8);
  });

  /**
   * ⛔⛔ **THE DEFECT THIS SPECIMEN WAS BUILT TO FIND — it was real, and it is
   * now FIXED rather than merely reported.**
   *
   * The `<clipPath>` is a frame with `clip-rule="evenodd"`, so the middle is a
   * hole. This reader built its region as the UNION of every loop, which filled
   * the hole in and let geometry cross it. Both winding rules are applied now,
   * so a real Inkscape export raises nothing.
   *
   * ⚠⚠ **BE CLEAR WHAT THIS CASE IS WORTH NOW.** The clipped group holds a
   * FILL-ONLY rect, and this reader imports no fills — so nothing here was ever
   * clipped, and applying the rule changes no geometry in this file. **The teeth
   * are in `svgClip.test.ts`**, which drives the same frame from a string and
   * separates nonzero from even-odd. What this case guards is the other
   * direction: that a real exporter's ordinary markup does not start crying wolf.
   */
  it("⛔ a real even-odd clip is applied, and reports nothing", () => {
    for (const f of ["inkscape-plan.svg", "inkscape-plan-paths.svg"] as const) {
      expect(over(load(f)), f).toEqual([]);
    }
  });

  /**
   * ⚠ `inkscape-plan-paths.svg` is the same drawing with `object-to-path`
   * applied — a real and common export choice. **Text becomes outlines**, so it
   * stops being an unsupported `<text>` and starts being geometry, and `<use>`
   * is expanded rather than refused. That is a §13.2 question in its own right:
   * the drawing gains linework and loses the text as text.
   */
  it("⚠ converting to paths trades unsupported text for geometry", () => {
    const shapes = load("inkscape-plan.svg");
    const paths = load("inkscape-plan-paths.svg");

    expect([...shapes.unsupported].map(([k]) => k).sort()).toEqual(["image", "text", "use"]);
    // ⛔ Outlined text is no longer refused, and neither is the `<use>`.
    expect([...paths.unsupported].map(([k]) => k)).toEqual(["image"]);
    expect(paths.entities.length).toBeGreaterThan(shapes.entities.length * 10);

    // ⚠ The raster `<image>` survives BOTH as unsupported — `object-to-path`
    // cannot outline a bitmap, so this is the one loss the choice does not fix.
    expect(shapes.unsupported.get("image")).toBe(1);
    expect(paths.unsupported.get("image")).toBe(1);
  });

  /**
   * ⚠ CONTROL — nothing is `skipped`. That channel is for a record this reader
   * could not READ, and Inkscape's markup gave it none: the losses here are all
   * "cannot represent" and "drew too much", not "could not parse". A reader that
   * quietly failed to parse would show up here rather than in the counts above.
   */
  it("⚠ CONTROL — Inkscape's markup parses without a single skipped record", () => {
    for (const f of ["_source.svg", "inkscape-plan.svg", "inkscape-plan-paths.svg"] as const) {
      expect([...load(f).skipped], f).toEqual([]);
    }
  });
});
