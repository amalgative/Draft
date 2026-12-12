import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see net/versionDrift.test.ts
import { readFileSync } from "node:fs";
import { importDxf } from "../../io/dxfImport";
import { drawnBlockParts } from "./blockGeometry";
import { resolveAppearance, resolveOwners } from "./appearance";
import { effectiveTextStyle, defaultTextStyles } from "./textStyle";
import { polylineSegments, type BlockRefEntity, type Entity } from "./entity";
import type { BlockDefinition } from "./block";
import type { Layer } from "./layer";

/**
 * A stretched, nested block reference, read by Draft and by `ezdxf` (spec.md
 * §7.4, §13.2's independent oracle).
 *
 * ⚠⚠ **The expected values are NOT Draft's.** `tools/ezdxfBlockOracle.py`
 * builds the DXF with ezdxf, then asks ezdxf what it DRAWS — each entity's own
 * `transform()` under the composed INSERT matrices for the geometry, the
 * drawing add-on's `RenderContext` for layer 0 and ByBlock — and commits both.
 * Draft reads the same bytes through its own importer and its own block walk.
 * Where the two agree, it is two implementations agreeing, not one agreeing with
 * itself.
 *
 * ⚠ What each side MEASURED, so the agreement is not over-read: ezdxf's circle
 * and arc become ELLIPSEs by its own `Ellipse.from_arc(...).transform`, its
 * bulged LWPOLYLINE becomes LINEs and ELLIPSEs, its TEXT gets a width factor and
 * an oblique by `Text.transform` — the per-type maths is independent of
 * `affineParts`. Its layer and colour come from `RenderContext.resolve_layer` /
 * `resolve_color`, independent of `flattenBlockRef` and `resolveOwners`. ⚠ The
 * MATRIX COMPOSITION is the one thing both sides do the same way on purpose:
 * ezdxf's own `Insert.virtual_entities()` re-expresses a sheared nested INSERT
 * as a TRS one and gets it wrong (the script's header has the measurement), so
 * the oracle composes `matrix44()`s instead — which is what an INSERT means.
 *
 * ⛔ **This test found an IMPORTER defect on its first run**: both readers
 * dropped ByBlock colour (DXF 62 = 0, DWG index 0) and lineweight, leaving the
 * field absent — ByLayer — so the ByBlock line drew in its own layer's blue
 * where ezdxf, and the reference application, draw the placing reference's
 * magenta.
 */

type Leaf = Record<string, unknown> & { type: string };
const oracle = JSON.parse(
  readFileSync(new URL("../../../fixtures/ezdxf-nonuniform-block.json", import.meta.url), "utf8") as string,
) as { references: Record<string, Leaf[]> };

const text = readFileSync(new URL("../../../fixtures/ezdxf-nonuniform-block.dxf", import.meta.url), "utf8") as string;
let n = 0;
const read = importDxf(text, () => `e${n++}` as never) as unknown as {
  entities: Entity[];
  blocks: BlockDefinition[];
  layers: Layer[];
};
const blockOf = (id: string) => read.blocks.find((b) => b.id === id);
const layerOf = (id: string) => read.layers.find((l) => l.id === id);
const nameOf = (id: string) => layerOf(id)?.name ?? id;
const refNamed = (name: string) =>
  read.entities.find(
    (e): e is BlockRefEntity => e.type === "blockref" && blockOf(e.definitionId)?.name === name,
  )!;

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const sameDegrees = (a: number, b: number) => close((((a - b) % 360) + 540) % 360 - 180, 0);
const samePoint = (p: { x: number; y: number }, q: unknown) => {
  const [x, y] = q as [number, number];
  return close(p.x, x) && close(p.y, y);
};

/** Draft's parts, in ezdxf's vocabulary — a straight polyline run is its LINEs. */
function asLeaves(parts: readonly Entity[]): { leaf: Leaf; part: Entity }[] {
  const out: { leaf: Leaf; part: Entity }[] = [];
  for (const part of parts) {
    if (part.type === "polyline") {
      for (const s of polylineSegments(part)) out.push({ part, leaf: { type: "LINE", a: [s.a.x, s.a.y], b: [s.b.x, s.b.y] } });
    } else if (part.type === "line") {
      out.push({ part, leaf: { type: "LINE", a: [part.a.x, part.a.y], b: [part.b.x, part.b.y] } });
    } else out.push({ part, leaf: { type: part.type.toUpperCase() } });
  }
  return out;
}

/** Does Draft's part draw what ezdxf's leaf draws? */
function agrees(part: Entity, want: Leaf, leaf: Leaf): boolean {
  if (want.type !== leaf.type) return false;
  switch (want.type) {
    case "LINE": {
      const [ax, ay] = leaf.a as number[];
      const [bx, by] = leaf.b as number[];
      return samePoint({ x: ax, y: ay }, want.a) && samePoint({ x: bx, y: by }, want.b);
    }
    case "ELLIPSE": {
      if (part.type !== "ellipse") return false;
      const [mx, my] = want.major as number[];
      // A major axis is a DIAMETER: ezdxf and Draft may name either end.
      const parallel = close(part.major.x * my - part.major.y * mx, 0);
      const sameLength = close(Math.hypot(part.major.x, part.major.y), Math.hypot(mx, my));
      if (!samePoint(part.center, want.center) || !parallel || !sameLength) return false;
      if (!close(part.ratio, want.ratio as number)) return false;
      if (want.start === undefined) return part.startParam === undefined || part.endParam === undefined;
      const minor = { x: -part.major.y * part.ratio, y: part.major.x * part.ratio };
      const at = (t: number) => ({
        x: part.center.x + part.major.x * Math.cos(t) + minor.x * Math.sin(t),
        y: part.center.y + part.major.y * Math.cos(t) + minor.y * Math.sin(t),
      });
      return samePoint(at(part.startParam!), want.start) && samePoint(at(part.endParam!), want.end);
    }
    case "TEXT": {
      if (part.type !== "text") return false;
      const drawn = effectiveTextStyle(defaultTextStyles()[0], part);
      return (
        samePoint(part.at, want.at) &&
        close(part.height, want.height as number) &&
        sameDegrees((part.rotation * 180) / Math.PI, want.rotation as number) &&
        close(drawn.widthFactor, want.width as number) &&
        // ⚠ ezdxf's oblique is the GEOMETRIC slant of an up-stroke; Draft's
        // `lean` is its tangent, in text heights — compared as that.
        // ⚠ ezdxf writes it in [0, 360): -33° arrives as 327°.
        sameDegrees((Math.atan(part.lean ?? 0) * 180) / Math.PI, want.oblique as number)
      );
    }
    default:
      return false;
  }
}

function match(name: string) {
  const parts = drawnBlockParts(refNamed(name), blockOf);
  const mine = asLeaves(parts.map((p) => p.part));
  const want = oracle.references[name === "OUTER" ? "OUTER" : "OUTER2"];
  const unmatched: Leaf[] = [];
  const used = new Set<number>();
  const pairs: { want: Leaf; part: Entity }[] = [];
  for (const w of want) {
    const i = mine.findIndex((m, k) => !used.has(k) && agrees(m.part, w, m.leaf));
    if (i < 0) unmatched.push(w);
    else {
      used.add(i);
      pairs.push({ want: w, part: mine[i].part });
    }
  }
  return { unmatched, extra: mine.length - used.size, pairs, parts };
}

describe("⚠⚠ ezdxf and Draft draw the same stretched, nested block", () => {
  it("the fixture is what the header says: two references, both 2 by 1", () => {
    // Non-vacuity: a fixture whose references were uniform would agree with the
    // old, wrong walk too.
    expect(refNamed("OUTER").scale).toEqual({ x: 2, y: 1 });
    expect(refNamed("OUTER2").scale).toEqual({ x: 2, y: 1 });
    expect(oracle.references.OUTER.length).toBeGreaterThan(8);
  });

  it("⚠⚠ STRETCH — rotated, holding a 30°-turned reference (a SHEAR): every leaf agrees", () => {
    const { unmatched, extra } = match("OUTER");
    expect(unmatched, "ezdxf leaves Draft did not draw").toEqual([]);
    expect(extra, "Draft leaves ezdxf did not draw").toBe(0);
  });

  it("⚠⚠ COLOUR — unrotated, over an unrotated reference: every leaf agrees", () => {
    const { unmatched, extra } = match("OUTER2");
    expect(unmatched).toEqual([]);
    expect(extra).toBe(0);
  });

  for (const name of ["OUTER", "OUTER2"]) {
    it(`⚠⚠ ${name} — every leaf's LAYER and COLOUR agree with ezdxf's RenderContext`, () => {
      // Layer 0 → the reference's layer (RED), through a layer-0 inner reference;
      // ByBlock → the INNER reference's own magenta, not the outer's red.
      const { pairs, parts } = match(name);
      expect(pairs.length, "every leaf was paired above").toBe(oracle.references[name].length);
      const defaults = { color: "#ffffff", lineweight: 0.25 };
      const got = pairs.map(({ want, part }) => {
        const owners = parts.find((p) => p.part === part)!.owners;
        const from = resolveOwners(owners, layerOf, defaults);
        const look = resolveAppearance(part, layerOf(part.layerId), defaults, from);
        return { want: [want.resolvedLayer, want.resolvedColor], got: [nameOf(part.layerId), look.color.toLowerCase()] };
      });
      for (const g of got) expect(g.got).toEqual(g.want);
      // Non-vacuity: the three rules are all exercised.
      const colours = new Set(got.map((g) => g.want[1]));
      expect([...colours].sort()).toEqual(["#0000ff", "#ff0000", "#ff00ff"]);
    });
  }
});
