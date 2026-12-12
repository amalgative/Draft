import type { DrawingPattern, PatternLine } from "../engine/hatch/pattern";

/** One DXF group, in stream order. */
export interface DxfPair {
  readonly code: number;
  readonly value: string;
}

const RAD = Math.PI / 180;

/**
 * A HATCH's OWN pattern definition, read from the file instead of matched by
 * name (spec.md §13.2).
 *
 * ⚠⚠⚠ **A DXF pattern definition is an INSTANCE, not a library entry**, and
 * that one sentence is the whole of this module. The reference application
 * writes the definition already resolved by the hatch's own angle and scale:
 *
 * ```
 * Draft's library ANSI37    45°, 135°        spacing 3.175
 * basement_v1.dxf ANSI37   180°,  90°        group 52 = −45°
 *   45 + (−45) = 0 ≡ 180 ✓      135 + (−45) = 90 ✓
 * ```
 *
 * Draft applies `patternAngle` and `patternScale` at DRAW time, so a definition
 * stored as-is would have the instance transform applied **twice**. This
 * un-rotates and un-scales back to library form. ⛔ `amalgative-draft-bb` found
 * exactly that defect already shipped in `CMU_SOLIDER_STACKED_C`: Draft drew
 * an imported real wall ON END where the reference application draws it FLAT,
 * and showed a flat course in the picker under a name that says soldier. This
 * is the other door into the same table.
 *
 * ## ⚠⚠ The offsets are in WORLD axes, not the line's own frame
 *
 * Groups 45/46 are the offset VECTOR in world x/y. Draft's `deltaX` is a shift
 * ALONG the line and `deltaY` the PERPENDICULAR spacing, so the vector has to be
 * rotated into the family's frame. **Reading group 46 as `deltaY` is wrong and
 * fails loudly at 90°**, where the perpendicular direction IS x:
 *
 * ```
 * ANSI37 family 2   53=90   45=4.0   46=1.6e-15     ← deltaY would be ~zero
 * ```
 *
 * ⚠ Confirmed against a pattern whose library value is known: ANSI31 arrives
 * with `46 = 0.0883883476483185`, which is `0.125/√2` — the y-component of a
 * `0.125` perpendicular offset at 45°.
 *
 * ## ⚠ Units are the FILE's, deliberately
 *
 * Nothing here multiplies by 25.4. That factor appears when COMPARING one of
 * these to Draft's millimetre library, and it is a property of that comparison
 * rather than of the conversion — a drawing in inches must keep its inches, and
 * the hatch's own `patternScale` is reapplied on top in the drawing's units.
 */
export function patternLinesFromDxf(
  pairs: readonly DxfPair[],
  patternAngleDeg: number,
  patternScale: number,
): PatternLine[] | null {
  /**
   * ⛔ **This guard is this front end's alone.** A `.pat` file has no scale
   * field, so it cannot live in the shared validator — named here so neither
   * door assumes the other has it. A non-positive or non-finite scale would
   * divide every spacing into an infinity or a sign flip.
   */
  if (!Number.isFinite(patternScale) || patternScale <= 0) return null;
  if (!Number.isFinite(patternAngleDeg)) return null;

  interface Fam {
    a: number;
    bx: number;
    by: number;
    dx: number;
    dy: number;
    dashes: number[];
  }
  const fams: Fam[] = [];
  let cur: Fam | null = null;
  for (const { code, value } of pairs) {
    const n = Number(value);
    switch (code) {
      case 53:
        cur = { a: n, bx: 0, by: 0, dx: 0, dy: 0, dashes: [] };
        fams.push(cur);
        break;
      case 43: if (cur) cur.bx = n; break;
      case 44: if (cur) cur.by = n; break;
      case 45: if (cur) cur.dx = n; break;
      case 46: if (cur) cur.dy = n; break;
      // ⚠ 79 is the dash COUNT and is not read: the 49s that follow are counted
      // by arriving. A declared count disagreeing with the run of values is a
      // second source of truth for one fact, and the values are the fact.
      case 49: if (cur) cur.dashes.push(n); break;
      default: break;
    }
  }
  if (!fams.length) return null;
  if (fams.some((f) => ![f.a, f.bx, f.by, f.dx, f.dy, ...f.dashes].every(Number.isFinite))) {
    return null;
  }

  /**
   * ⚠ Origins are taken RELATIVE TO THE FIRST FAMILY. A DXF base point can be
   * absolute — `ANSI37` arrives at `(184.13, −162.97)`, the hatch's own place in
   * the drawing — while `STEEL` arrives at `(0, 0)` and `(0, 0.125)`. What a
   * library definition means is the offset BETWEEN families, which is the
   * stagger; where the pattern is pinned in the world is the hatch's business
   * and Draft holds it separately. Subtracting the first family keeps the
   * stagger exactly and discards a placement that is not the pattern's.
   */
  const ox = fams[0].bx;
  const oy = fams[0].by;

  return fams.map((f): PatternLine => {
    const a = f.a * RAD;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // the offset vector, rotated OUT of world axes into the line's own frame
    const along = f.dx * cos + f.dy * sin;
    const perp = -f.dx * sin + f.dy * cos;
    const bx = f.bx - ox;
    const by = f.by - oy;
    return {
      angle: f.a - patternAngleDeg,
      origin: { x: (bx * cos + by * sin) / patternScale, y: (-bx * sin + by * cos) / patternScale },
      deltaX: along / patternScale,
      deltaY: perp / patternScale,
      dashes: f.dashes.map((d) => d / patternScale),
    };
  });
}

/**
 * The check both doors share — run on LIBRARY FORM, never on raw input.
 *
 * ⛔⛔ **A "non-zero `deltaY`" guard on raw DXF groups would refuse the real
 * drawings.** At 90° the perpendicular direction is x, so the spacing sits in
 * group 45 and group 46 is ~1e-15. Both this session and `amalgative-draft-bb`
 * reached that independently, and it is why the seam is here rather than at
 * each front end's input: a `.pat` grammar and a DXF mapping produce the same
 * shape by different routes, and only the shape can be judged.
 *
 * ⚠ A file-supplied definition is unvalidated input from either door.
 */
export function patternLinesAreDrawable(lines: readonly PatternLine[]): boolean {
  if (!lines.length) return false;
  return lines.every(
    (l) =>
      Number.isFinite(l.angle) &&
      Number.isFinite(l.deltaX) &&
      Number.isFinite(l.deltaY) &&
      // ⚠ The one that matters: a zero perpendicular spacing puts every line of
      // the family on top of the last, which is an infinite loop in any
      // generator that steps by it.
      Math.abs(l.deltaY) > 1e-9 &&
      Number.isFinite(l.origin.x) &&
      Number.isFinite(l.origin.y) &&
      l.dashes.every(Number.isFinite),
  );
}

/**
 * The same conversion the other way — Draft's library form OUT to a DXF that
 * the reference application reads correctly.
 *
 * ⛔⛔ **`src/engine/export/dxf.ts` wrote `53 = l.angle` and `45/46 =
 * l.deltaX/deltaY` raw**, which is the library form in the line's own frame.
 * The reference application expects the RESOLVED instance in world axes —
 * measured on the real drawings, three patterns, and confirmed against a
 * library value:
 * ```
 *   ANSI31 @ 45°, spacing 0.125
 *     the reference application writes  46 = 0.0883883…  = 0.125/√2
 *     Draft wrote                        46 = 0.125
 * ```
 *
 * So a Draft-exported hatch opened in the reference application drew at the
 * wrong angle and, for every 45° pattern, at **√2 too fine a spacing**. ⚠ **No
 * test caught it because no test ever read the groups back** — Draft's importer
 * matched patterns by name and never looked, so a Draft→DXF→Draft round trip
 * agreed with itself while both halves disagreed with the format.
 *
 * ⚠ This is the exact inverse of `patternLinesFromDxf`, and they are written
 * beside each other on purpose: two functions in two files would be two chances
 * for the frame to be got wrong once more.
 */
export function patternLinesToDxf(
  lines: readonly PatternLine[],
  patternAngleDeg: number,
  patternScale: number,
): DxfPair[] {
  const out: DxfPair[] = [];
  const num = (code: number, v: number): void => {
    out.push({ code, value: String(v) });
  };
  for (const l of lines) {
    // The angle the reference application stores is the one the hatch is
    // actually drawn at.
    const resolved = l.angle + patternAngleDeg;
    const a = resolved * RAD;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    // out of the line's own frame, back into world axes
    const dx = (l.deltaX * cos - l.deltaY * sin) * patternScale;
    const dy = (l.deltaX * sin + l.deltaY * cos) * patternScale;
    const bx = (l.origin.x * cos - l.origin.y * sin) * patternScale;
    const by = (l.origin.x * sin + l.origin.y * cos) * patternScale;
    num(53, resolved);
    num(43, bx);
    num(44, by);
    num(45, dx);
    num(46, dy);
    num(79, l.dashes.length);
    for (const d of l.dashes) num(49, d * patternScale);
  }
  return out;
}

/**
 * §20.4.75's pattern definition, as `readDwgHatch` returns it, rewritten as the
 * DXF groups that say the same thing — so **both doors reach library form through
 * one normalisation** rather than two that have to be kept agreeing.
 *
 * ⛔ **DWG angles are RADIANS, DXF group 53 is DEGREES.** The hatch's own angle
 * already travels that way — `dwgImport` assigns `patternAngle: hatch.angle`
 * straight into a scene field the DXF writer multiplies by `180/π` — so the
 * definition's angles are radians too, and the conversion belongs here.
 *
 * ⚠ The values go through `String`, which round-trips a double exactly, because
 * `patternLinesFromDxf` takes the pairs a DXF file holds rather than a parsed
 * form. That is the price of having one converter instead of two.
 */
export function dxfPairsFromDwgDefinition(
  definition: readonly {
    angle: number;
    origin: readonly [number, number];
    offset: readonly [number, number];
    dashes: readonly number[];
  }[],
): DxfPair[] {
  const out: DxfPair[] = [];
  for (const f of definition) {
    out.push({ code: 53, value: String(f.angle / RAD) });
    out.push({ code: 43, value: String(f.origin[0]) });
    out.push({ code: 44, value: String(f.origin[1]) });
    out.push({ code: 45, value: String(f.offset[0]) });
    out.push({ code: 46, value: String(f.offset[1]) });
    for (const d of f.dashes) out.push({ code: 49, value: String(d) });
  }
  return out;
}

/** One imported hatch, however its door spells a definition. */
export interface ImportedHatchPattern {
  name: string;
  pairs: readonly DxfPair[];
  patternAngleDeg: number;
  patternScale: number;
}

const NEAR = 1e-6;
const sameLines = (a: readonly PatternLine[], b: readonly PatternLine[]): boolean =>
  a.length === b.length &&
  a.every((f, i) => {
    const g = b[i];
    return (
      Math.abs(f.angle - g.angle) < NEAR &&
      Math.abs(f.origin.x - g.origin.x) < NEAR &&
      Math.abs(f.origin.y - g.origin.y) < NEAR &&
      Math.abs(f.deltaX - g.deltaX) < NEAR &&
      Math.abs(f.deltaY - g.deltaY) < NEAR &&
      f.dashes.length === g.dashes.length &&
      f.dashes.every((d, j) => Math.abs(d - g.dashes[j]) < NEAR)
    );
  });

/**
 * The patterns a drawing's hatches DEFINE, as the drawing's own store holds them
 * — FIRST WINS, and a genuine disagreement is REPORTED rather than merged.
 *
 * ⚠ **`DrawingPattern`, not a shape of this module's own.** The seam is the
 * STORE, not the file: `amdr.ts` serialises `drawing.patternDefinitions()` into
 * its own flat `PatternRow`, so a row-shaped type here would be a second
 * representation of one thing, kept agreeing by hand. An earlier draft of this
 * function had exactly that and it was redundant the moment the store landed.
 *
 * ⚠ `description` is always empty from here. A DXF or DWG hatch carries a
 * pattern NAME and no prose; `.pat` is the only door that supplies one.
 *
 * ⛔⛔ **The dedup is only meaningful because normalisation happens first.** A
 * DXF definition is an INSTANCE, so one pattern placed twice arrives as two
 * different sets of numbers — `basement_v1.dxf` spells one ANSI37 crosshatch as
 * `[225°, 135°]` with a negative spacing and as `[45°, 135°]` with a positive
 * one, six hatches against two. Without canonicalising, a name-keyed store sees
 * a pattern disagreeing with itself on essentially every real drawing.
 *
 * ⚠ So a collision surviving this is INFORMATION: two hatches naming one pattern
 * and meaning different geometry. The first is kept and the difference reported,
 * never averaged.
 *
 * ⚠ An undrawable definition costs that pattern and not the drawing, on §13.1's
 * rule: the hatch still draws, as the solid fill it drew before any of this.
 */
export function collectImportedPatterns(hatches: readonly ImportedHatchPattern[]): {
  patterns: DrawingPattern[];
  collisions: string[];
} {
  const byName = new Map<string, DrawingPattern>();
  const collisions: string[] = [];
  for (const h of hatches) {
    const lines = patternLinesFromDxf(h.pairs, h.patternAngleDeg, h.patternScale);
    if (!lines || !patternLinesAreDrawable(lines)) continue;

    // ⚠ The ORIGIN needs nothing here — `patternLinesFromDxf` already subtracts
    // the first family's base in world space, before the rotation, so what
    // arrives is relative and the placement is long gone. I did not believe that
    // and added a second re-basing on top; it was dead code, and only mutating it
    // showed that. If a collision ever looks like placement again, read that
    // function before writing this one.
    for (const f of lines) {
      f.angle = ((f.angle % 360) + 360) % 360;
      // ⛔ An UNDASHED family is a set of infinite lines: the offset index runs
      // over all integers, so the SIGN of deltaY names no line the other sign
      // does not, and turning the family 180° reverses a direction nothing reads.
      //
      // ⚠ I wrote "nothing in the corpus forces this" one revision ago, in a
      // comment, beside a test pinning it as a deliberate limit. The two hatches
      // that force it were in the file while I was typing the claim.
      //
      // ⛔ NOT done when dashes are present: reversing a dashed family reverses
      // its dash cycle and re-phases it, a transform nothing here validates and
      // no drawing to hand exercises. Those still collide, loudly.
      if (f.dashes.length === 0) {
        if (f.angle >= 180) {
          f.angle -= 180;
          // The frame turned with it, so the relative origin turns too.
          f.origin = { x: -f.origin.x, y: -f.origin.y };
        }
        f.deltaX = Math.abs(f.deltaX);
        f.deltaY = Math.abs(f.deltaY);
      }
      // ⚠ **Negative zero is not canonical.** Turning an origin by 180° negates
      // it, and negating 0 gives -0 — which `JSON.stringify` writes as `0`. So a
      // row read back from an `.amdr` and the same row computed fresh would carry
      // values that are numerically identical and NOT deep-equal, which is the
      // kind of difference that costs an afternoon. Adding zero collapses -0 to 0
      // and changes nothing else.
      f.angle += 0;
      f.deltaX += 0;
      f.deltaY += 0;
      f.origin = { x: f.origin.x + 0, y: f.origin.y + 0 };
    }

    const pattern: DrawingPattern = { name: h.name, description: "", lines };
    // ⚠ Case-insensitive, and the store keys the same way — a file naming
    // `Steel` and `STEEL` means one pattern.
    const key = h.name.trim().toLowerCase();
    const had = byName.get(key);
    if (!had) {
      byName.set(key, pattern);
      continue;
    }
    if (!sameLines(had.lines, lines) && !collisions.includes(had.name)) collisions.push(had.name);
  }
  return { patterns: [...byName.values()], collisions };
}
