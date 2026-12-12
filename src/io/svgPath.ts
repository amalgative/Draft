import type { Point } from "../engine/geometry/vec";

/**
 * SVG path data (`d="M 0 0 L 10 10 …"`), for §13.2's import.
 *
 * ⚠ **The whole grammar's difficulty is in its LEXING, not its geometry.** Path
 * data is deliberately terse: numbers may run together (`1-2` is two numbers),
 * a command letter may be omitted to repeat the previous one (`L 1 1 2 2`), and
 * flags in an arc are single digits that may be glued to the next number
 * (`a1 1 0 011 1`). Every one of those is a real thing real editors emit, and a
 * reader that assumes whitespace separates tokens fails on files that are
 * perfectly valid.
 *
 * The output is deliberately NOT Draft entities: it is the path's own segments,
 * so this module is testable against the SVG specification rather than against
 * this project's entity model. `svgImport.ts` is what turns segments into §5.
 */

export type PathSeg =
  | { kind: "line"; to: Point }
  /** Cubic bézier — SVG's C/S, and where Q/T are elevated to. */
  | { kind: "cubic"; c1: Point; c2: Point; to: Point }
  | {
      kind: "arc";
      to: Point;
      rx: number;
      ry: number;
      /** X-axis rotation, in RADIANS (SVG states it in degrees). */
      rotation: number;
      largeArc: boolean;
      sweep: boolean;
    };

export interface SubPath {
  start: Point;
  segs: PathSeg[];
  closed: boolean;
}

/**
 * A POSITIONAL scanner over path data.
 *
 * ⚠ **Positional rather than a pre-tokenised list, and the ARC FLAGS are why.**
 * The specification lets a flag be a bare `0` or `1` glued to what follows, so
 * `a1 1 0 011 1` is rx=1 ry=1 rot=0 largeArc=0 sweep=1 dx=1 dy=1 — seven values
 * in what looks like five. A tokeniser that reads numbers greedily takes `011`
 * as one number and the command is then short of arguments and dropped.
 *
 * Reading with a cursor lets the ARC command ask for a FLAG where a flag is
 * expected and a NUMBER everywhere else, which is exactly what the grammar says.
 * The first version of this file pre-tokenised and silently lost every arc
 * written that way — which is most of them, since it is what optimisers emit.
 */
class Scanner {
  private pos = 0;
  constructor(private readonly src: string) {}

  private at(re: RegExp): string | null {
    re.lastIndex = this.pos;
    const m = re.exec(this.src);
    if (!m || m.index !== this.pos) return null;
    this.pos = re.lastIndex;
    return m[0];
  }

  private skip(): void {
    this.at(/[\s,]+/y);
  }

  command(): string | null {
    this.skip();
    return this.at(/[MmZzLlHhVvCcSsQqTtAa]/y);
  }

  number(): number | null {
    this.skip();
    const t = this.at(/[+-]?(?:\d*\.\d+|\d+\.?)(?:[eE][+-]?\d+)?/y);
    return t === null ? null : Number(t);
  }

  /** A single `0` or `1`, which is what an arc's two flags are. */
  flag(): boolean | null {
    this.skip();
    const t = this.at(/[01]/y);
    return t === null ? null : t === "1";
  }

  /** Is another argument coming — i.e. does the previous command repeat? */
  more(): boolean {
    this.skip();
    return /[+-.\d]/.test(this.src[this.pos] ?? "");
  }

  done(): boolean {
    this.skip();
    return this.pos >= this.src.length;
  }
}

const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });

/**
 * Read path data into subpaths.
 *
 * ⚠ **Returns what it could read rather than failing whole.** A path with one
 * malformed command still has the geometry before it, and an importer that
 * dropped the lot would lose a drawing to a typo in its last subpath.
 */
export function parsePath(
  d: string,
  /**
   * Called when the scanner STOPPED EARLY — a command ran out of arguments, or
   * input remained that is not path data.
   *
   * ⚠⚠ **This exists because "drew nothing" cannot tell you which happened.**
   * `d="M 10 10"` is a legal lone move that draws nothing; `d="M 0 0 L totally
   * bogus Z"` is broken and also draws nothing. Both return ONE subpath with
   * ZERO segments, so no inspection of the result can separate them — and the
   * importer above reported neither, so a broken path imported as a success.
   *
   * ⚠ Only ever called: it reports, it does not change what is returned. The
   * geometry before the bad token is still handed back, which is this parser's
   * standing rule — a path with one malformed command still has the drawing
   * before it.
   */
  onIncomplete?: () => void,
): SubPath[] {
  const out: SubPath[] = [];
  const sc = new Scanner(d);
  /** Set by `bail`, and by input left over at the end. */
  let incomplete = false;
  /**
   * A command that could not get its arguments. Every one of the nine bail-outs
   * below goes through here, so the signal cannot be added to eight of them.
   */
  const bail = (): SubPath[] => {
    incomplete = true;
    onIncomplete?.();
    return out;
  };

  let cursor: Point = { x: 0, y: 0 };
  /** Where the current subpath began — what `Z` returns to. */
  let anchor: Point = { x: 0, y: 0 };
  let current: SubPath | null = null;
  /** The previous curve's second control, reflected for S and T. */
  let lastCubicC2: Point | null = null;
  let lastQuadC: Point | null = null;
  let cmd = "";

  const open = (at: Point): SubPath => {
    const sub: SubPath = { start: { ...at }, segs: [], closed: false };
    out.push(sub);
    return sub;
  };
  /**
   * Add a segment, opening a subpath AT THE PRE-MOVE CURSOR when there is none.
   *
   * ⚠ `from` is passed rather than read from `cursor`, because every caller has
   * already advanced it. The first version read the live cursor and started each
   * new subpath at the segment's END, which put a `Z`-then-`L` subpath one whole
   * segment away from where it belonged.
   */
  const push = (from: Point, seg: PathSeg): void => {
    if (!current) current = open(from);
    current.segs.push(seg);
  };

  for (;;) {
    const next = sc.command();
    if (next) cmd = next;
    else if (!cmd || sc.done() || !sc.more()) break;
    else if (cmd === "M") cmd = "L"; // a repeated M is an implicit L
    else if (cmd === "m") cmd = "l";

    const rel = cmd === cmd.toLowerCase();
    const at = (p: Point): Point => (rel ? add(cursor, p) : p);
    const from = { ...cursor };
    const n = (): number | null => sc.number();

    switch (cmd.toUpperCase()) {
      case "M": {
        const x = n();
        const y = n();
        if (x === null || y === null) return bail();
        cursor = at({ x, y });
        anchor = { ...cursor };
        current = open(cursor);
        lastCubicC2 = lastQuadC = null;
        break;
      }
      case "Z": {
        if (current) {
          current.closed = true;
          cursor = { ...anchor };
        }
        // ⚠ A subpath after `Z` starts a NEW one at the anchor — the `Z` ends
        // this loop of the path, not the path.
        current = null;
        lastCubicC2 = lastQuadC = null;
        break;
      }
      case "L": {
        const x = n();
        const y = n();
        if (x === null || y === null) return bail();
        cursor = at({ x, y });
        push(from, { kind: "line", to: { ...cursor } });
        lastCubicC2 = lastQuadC = null;
        break;
      }
      case "H": {
        const v = n();
        if (v === null) return bail();
        cursor = { x: rel ? cursor.x + v : v, y: cursor.y };
        push(from, { kind: "line", to: { ...cursor } });
        lastCubicC2 = lastQuadC = null;
        break;
      }
      case "V": {
        const v = n();
        if (v === null) return bail();
        cursor = { x: cursor.x, y: rel ? cursor.y + v : v };
        push(from, { kind: "line", to: { ...cursor } });
        lastCubicC2 = lastQuadC = null;
        break;
      }
      case "C": {
        const v = [n(), n(), n(), n(), n(), n()];
        if (v.some((k) => k === null)) return bail();
        const [a1, b1, a2, b2, ax, ay] = v as number[];
        const c1 = at({ x: a1, y: b1 });
        const c2 = at({ x: a2, y: b2 });
        cursor = at({ x: ax, y: ay });
        push(from, { kind: "cubic", c1, c2, to: { ...cursor } });
        lastCubicC2 = c2;
        lastQuadC = null;
        break;
      }
      case "S": {
        const v = [n(), n(), n(), n()];
        if (v.some((k) => k === null)) return bail();
        const [a2, b2, ax, ay] = v as number[];
        // The first control REFLECTS the previous curve's second about the
        // current point — and is the current point itself when the previous
        // command was not a cubic, which is what makes an `S` after an `L` a
        // valid quarter-curve.
        const c1: Point = lastCubicC2
          ? { x: 2 * cursor.x - lastCubicC2.x, y: 2 * cursor.y - lastCubicC2.y }
          : { ...cursor };
        const c2 = at({ x: a2, y: b2 });
        cursor = at({ x: ax, y: ay });
        push(from, { kind: "cubic", c1, c2, to: { ...cursor } });
        lastCubicC2 = c2;
        lastQuadC = null;
        break;
      }
      case "Q": {
        const v = [n(), n(), n(), n()];
        if (v.some((k) => k === null)) return bail();
        const [qx, qy, ax, ay] = v as number[];
        const q = at({ x: qx, y: qy });
        const end = at({ x: ax, y: ay });
        push(from, elevate(from, q, end));
        lastQuadC = q;
        lastCubicC2 = null;
        cursor = end;
        break;
      }
      case "T": {
        const v = [n(), n()];
        if (v.some((k) => k === null)) return bail();
        const [ax, ay] = v as number[];
        const q: Point = lastQuadC
          ? { x: 2 * cursor.x - lastQuadC.x, y: 2 * cursor.y - lastQuadC.y }
          : { ...cursor };
        const end = at({ x: ax, y: ay });
        push(from, elevate(from, q, end));
        lastQuadC = q;
        lastCubicC2 = null;
        cursor = end;
        break;
      }
      case "A": {
        // ⚠ Three numbers, TWO FLAGS, two numbers — asked for in that shape,
        // which is the whole reason this scanner is positional.
        const rx = n();
        const ry = n();
        const rot = n();
        const large = sc.flag();
        const sweep = sc.flag();
        const ax = n();
        const ay = n();
        if (
          rx === null || ry === null || rot === null ||
          large === null || sweep === null || ax === null || ay === null
        ) {
          return bail();
        }
        const end = at({ x: ax, y: ay });
        push(from, {
          kind: "arc",
          rx: Math.abs(rx),
          ry: Math.abs(ry),
          rotation: (rot * Math.PI) / 180,
          largeArc: large,
          sweep,
          to: end,
        });
        cursor = end;
        lastCubicC2 = lastQuadC = null;
        break;
      }
      default:
        break;
    }
    if (sc.done()) break;
  }
  // ⚠ Input left over means the loop stopped on something it could not read.
  // ⚠ Input left over means the loop stopped on something it could not read.
  // `bail` has already reported if it fired, so this only covers the other case.
  if (!incomplete && !sc.done()) onIncomplete?.();
  return out;
}

/**
 * A quadratic bézier as the cubic that draws exactly the same curve.
 *
 * Exact, not an approximation: every quadratic IS a cubic, with the controls at
 * two thirds of the way from each end to the quadratic's single control. Doing
 * it here means the rest of the importer has ONE curve type to carry.
 */
function elevate(from: Point, q: Point, to: Point): PathSeg {
  return {
    kind: "cubic",
    c1: { x: from.x + (2 / 3) * (q.x - from.x), y: from.y + (2 / 3) * (q.y - from.y) },
    c2: { x: to.x + (2 / 3) * (q.x - to.x), y: to.y + (2 / 3) * (q.y - to.y) },
    to: { ...to },
  };
}
