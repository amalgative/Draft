/**
 * Minimal ACIS binary models (SAB), built from the tag table `acisSab.ts`
 * documents and the field layouts `acisBrep.ts` documents — the synthetic
 * witnesses for the DWG solid reader. The library model IS committed now
 * (`fixtures/dwg/library-final-model-*.dwg` and `library-sketch-solids-AC1032.dwg`)
 * and `dwgSolids.test.ts` reads it; these stay because each one isolates a
 * single construct, which a whole drawing of solids cannot.
 *
 * ⚠⚠ **What this CAN and CANNOT prove.** It writes what the two headers SAY, so
 * a test built on it proves the reader and this writer agree with those
 * documents — not that the documents are right about ACIS. The facts that were
 * MEASURED on real output of the reference application (the TRUE/FALSE sense of
 * a face, the row-vector transform, the extra pointer) are held to the real
 * file by `dwgSolids.test.ts`'s witness block; here they are held by an ORACLE
 * that does not come from this writer — a box's volume is its dimensions
 * multiplied, a cylinder's πr²h — and by a construction that makes the wrong
 * reading produce a different shape rather than the same one (see `box`).
 */

type V3 = readonly [number, number, number];

export type Field =
  | { t: "ptr"; v: number }
  | { t: "int"; v: number }
  | { t: "dbl"; v: number }
  | { t: "str"; v: string }
  | { t: "bool"; v: boolean }
  | { t: "pos"; v: V3 }
  | { t: "vec"; v: V3 }
  | { t: "int64"; v: number };

export interface Rec {
  /** The save identifier, `plane-surface`, split on `-` into its tagged parts. */
  type: string;
  fields: Field[];
}

export const ptr = (v: number): Field => ({ t: "ptr", v });
export const int = (v: number): Field => ({ t: "int", v });
export const dbl = (v: number): Field => ({ t: "dbl", v });
export const bool = (v: boolean): Field => ({ t: "bool", v });
export const pos = (v: V3): Field => ({ t: "pos", v });
export const vec = (v: V3): Field => ({ t: "vec", v });
export const str = (v: string): Field => ({ t: "str", v });
/** An infinite interval end, `I` — FALSE. */
const INF = bool(false);
/** ENTITY's attribute, id, and the extra pointer every record but a transform carries. */
const head = (): Field[] => [ptr(-1), int(-1), ptr(-1)];

/** A SAB file: the header, `asmheader` as record 0, the given records, the end marker. */
export function sab(records: readonly Rec[], options?: { magic?: string; end?: boolean }): Uint8Array {
  const out: number[] = [];
  const bytes = (b: ArrayLike<number>) => {
    for (let i = 0; i < b.length; i++) out.push(b[i]!);
  };
  const i32 = (v: number) => {
    const d = new DataView(new ArrayBuffer(4));
    d.setInt32(0, v, true);
    bytes(new Uint8Array(d.buffer));
  };
  const f64 = (v: number) => {
    const d = new DataView(new ArrayBuffer(8));
    d.setFloat64(0, v, true);
    bytes(new Uint8Array(d.buffer));
  };
  const text = (tag: number, s: string) => {
    out.push(tag, s.length);
    for (const c of s) out.push(c.charCodeAt(0));
  };
  const field = (f: Field) => {
    switch (f.t) {
      case "ptr": out.push(0x0c); i32(f.v); break;
      case "int": out.push(0x04); i32(f.v); break;
      case "int64": {
        out.push(0x17);
        const d = new DataView(new ArrayBuffer(8));
        d.setBigInt64(0, BigInt(f.v), true);
        bytes(new Uint8Array(d.buffer));
        break;
      }
      case "dbl": out.push(0x06); f64(f.v); break;
      case "str": text(0x07, f.v); break;
      case "bool": out.push(f.v ? 0x0a : 0x0b); break;
      case "pos": out.push(0x13); f.v.forEach(f64); break;
      case "vec": out.push(0x14); f.v.forEach(f64); break;
    }
  };
  const ident = (type: string) => {
    const parts = type.split("-");
    parts.forEach((p, i) => text(i === parts.length - 1 ? 0x0d : 0x0e, p));
  };

  for (const c of options?.magic ?? "ASM BinaryFile4") out.push(c.charCodeAt(0));
  i32(22300);
  i32(0);
  i32(1);
  i32(4);
  text(0x07, "Test writer");
  text(0x07, "ASM 232.0.1.65535 NT");
  text(0x07, "Thu Sep 24 05:05:32 2026");
  field(dbl(25.4));
  field(dbl(1e-6));
  field(dbl(1e-10));
  const all: Rec[] = [{ type: "asmheader", fields: [ptr(-1), int(-1), str("232.0.1.65535")] }, ...records];
  for (const r of all) {
    ident(r.type);
    r.fields.forEach(field);
    out.push(0x11);
  }
  if (options?.end !== false) {
    text(0x0e, "End");
    text(0x0e, "of");
    text(0x0e, "ASM");
    text(0x0d, "data");
  }
  return new Uint8Array(out);
}

/**
 * Builds a model record by record, handing back each record's index — which is
 * what a pointer is, counting `asmheader` as 0.
 */
class Model {
  readonly recs: Rec[] = [];
  /** Reserve a slot, to be filled once the records it points at exist. */
  slot(): number {
    this.recs.push({ type: "?", fields: [] });
    return this.recs.length; // +1 for asmheader, which `sab` puts first
  }
  set(at: number, r: Rec): void {
    this.recs[at - 1] = r;
  }
  add(r: Rec): number {
    this.recs.push(r);
    return this.recs.length;
  }
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const n = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];

export interface Polyhedron {
  vertices: V3[];
  /** Each face's vertex indices, counter-clockwise seen from OUTSIDE. */
  faces: number[][];
  /**
   * Which faces store their plane's normal pointing INTO the solid, and say so
   * with a `reversed` sense — the reference application writes both kinds
   * (the library model: 972 faces reversed, 3,397 forward). ⚠ Mixing the two is what
   * gives this fixture teeth: read the sense logical the wrong way round and
   * half the faces point in and half out, so the body is not the box.
   */
  reversedFaces?: ReadonlySet<number>;
  /** A body transform: rows, translation. Row-vector convention (measured). */
  transform?: { rows: [V3, V3, V3]; t: V3; reflect?: boolean };
  /** Faces written double-sided — a SHEET, which has no inside. */
  doubleSided?: boolean;
  /** Override one surface record's type, to exercise a refusal. */
  surfaceType?: string;
  /** Override one curve record's type, to exercise a refusal. */
  curveType?: string;
  /**
   * Store every edge running AGAINST its line — end vertex first, sense
   * `reversed` — as the reference application may. The coedges follow, so the
   * same box results.
   */
  reverseEdges?: boolean;
  /**
   * Move face 0's PLANE this far along its normal, off its own edges — a
   * damaged model whose face the kernel cannot place on its surface.
   */
  displacePlane?: number;
}

/** A planar polyhedron as a one-lump, one-shell ACIS body. */
export function polyhedron(p: Polyhedron): Uint8Array {
  const m = new Model();
  const body = m.slot();
  const lump = m.slot();
  const shell = m.slot();
  const transform = p.transform
    ? m.add({
        type: "transform",
        fields: [
          ptr(-1), int(-1),
          vec(p.transform.rows[0]), vec(p.transform.rows[1]), vec(p.transform.rows[2]),
          vec(p.transform.t), dbl(1), bool(true), bool(!!p.transform.reflect), bool(false),
        ],
      })
    : -1;
  m.set(body, { type: "body", fields: [...head(), ptr(lump), ptr(-1), ptr(transform)] });

  const points = p.vertices.map((v) => m.add({ type: "point", fields: [...head(), pos(v)] }));
  const vertexSlots = p.vertices.map(() => m.slot());
  /** Undirected edge `a<b` → its record and its two coedges. */
  const edges = new Map<string, { edge: number; coedges: number[]; a: number; b: number }>();
  let curveOverridden = false;
  for (const f of p.faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i]!;
      const b = f[(i + 1) % f.length]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (edges.has(key)) continue;
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const dir = norm(sub(p.vertices[hi]!, p.vertices[lo]!));
      const type = !curveOverridden && p.curveType ? p.curveType : "straight-curve";
      curveOverridden = true;
      const curve = m.add({ type, fields: [...head(), pos(p.vertices[lo]!), vec(dir), INF, INF] });
      edges.set(key, { edge: m.slot(), coedges: [], a: lo, b: hi });
      const e = edges.get(key)!;
      e.a = lo;
      e.b = hi;
      (e as { curve?: number }).curve = curve;
    }
  }

  const faceSlots = p.faces.map(() => m.slot());
  const coedgeOf: { rec: number; key: string; reversed: boolean; loop: number }[] = [];
  p.faces.forEach((f, fi) => {
    const loop = m.slot();
    const cos: number[] = f.map(() => m.slot());
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      edges.get(key)!.coedges.push(cos[i]!);
      coedgeOf.push({ rec: cos[i]!, key, reversed: p.reverseEdges ? a < b : a > b, loop });
    });
    const v = p.vertices;
    const outward = norm(cross(sub(v[f[1]!]!, v[f[0]!]!), sub(v[f[2]!]!, v[f[0]!]!)));
    const reversed = p.reversedFaces?.has(fi) ?? false;
    const normal = reversed ? neg(outward) : outward;
    const u = norm(sub(v[f[1]!]!, v[f[0]!]!));
    const surfaceType = fi === 0 && p.surfaceType ? p.surfaceType : "plane-surface";
    const d = fi === 0 ? (p.displacePlane ?? 0) : 0;
    const root: V3 = [v[f[0]!]![0] + normal[0] * d, v[f[0]!]![1] + normal[1] * d, v[f[0]!]![2] + normal[2] * d];
    const surface = m.add({
      type: surfaceType,
      fields: [...head(), pos(root), vec(normal), vec(u), bool(false), INF, INF, INF, INF],
    });
    m.set(loop, { type: "loop", fields: [...head(), ptr(-1), ptr(cos[0]!), ptr(faceSlots[fi]!)] });
    m.set(faceSlots[fi]!, {
      type: "face",
      fields: [
        ...head(),
        ptr(fi + 1 < p.faces.length ? faceSlots[fi + 1]! : -1),
        ptr(loop), ptr(shell), ptr(-1), ptr(surface),
        bool(reversed), bool(!!p.doubleSided),
      ],
    });
    cos.forEach((c, i) => {
      const info = coedgeOf.find((x) => x.rec === c)!;
      (info as { next?: number; prev?: number }).next = cos[(i + 1) % cos.length];
      (info as { next?: number; prev?: number }).prev = cos[(i + cos.length - 1) % cos.length];
    });
  });

  for (const c of coedgeOf) {
    const e = edges.get(c.key)!;
    const partner = e.coedges.find((x) => x !== c.rec) ?? c.rec;
    const { next, prev } = c as unknown as { next: number; prev: number };
    m.set(c.rec, {
      type: "coedge",
      fields: [...head(), ptr(next), ptr(prev), ptr(partner), ptr(e.edge), bool(c.reversed), ptr(c.loop), int(0), ptr(-1)],
    });
  }
  for (const e of edges.values()) {
    const len = Math.hypot(...sub(p.vertices[e.b]!, p.vertices[e.a]!));
    m.set(e.edge, {
      type: "edge",
      fields: [
        ...head(),
        ...(p.reverseEdges
          ? [ptr(vertexSlots[e.b]!), dbl(len), ptr(vertexSlots[e.a]!), dbl(0)]
          : [ptr(vertexSlots[e.a]!), dbl(0), ptr(vertexSlots[e.b]!), dbl(len)]),
        ptr(e.coedges[0]!), ptr((e as { curve?: number }).curve!), bool(!!p.reverseEdges), str("unknown"),
      ],
    });
  }
  p.vertices.forEach((_, i) => {
    const anyEdge = [...edges.values()].find((e) => e.a === i || e.b === i)!;
    m.set(vertexSlots[i]!, { type: "vertex", fields: [...head(), ptr(anyEdge.edge), int(0), ptr(points[i]!)] });
  });
  m.set(lump, { type: "lump", fields: [...head(), ptr(-1), ptr(shell), ptr(body)] });
  m.set(shell, { type: "shell", fields: [...head(), ptr(-1), ptr(-1), ptr(faceSlots[0]!), ptr(-1), ptr(lump)] });
  return sab(m.recs);
}

/** An axis-aligned box from `lo` to `hi`, faces counter-clockwise from outside. */
export function box(lo: V3, hi: V3, extra?: Omit<Polyhedron, "vertices" | "faces">): Uint8Array {
  const [x0, y0, z0] = lo;
  const [x1, y1, z1] = hi;
  const vertices: V3[] = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ];
  const faces = [
    [0, 3, 2, 1], // bottom, -z
    [4, 5, 6, 7], // top, +z
    [0, 1, 5, 4], // -y
    [1, 2, 6, 5], // +x
    [2, 3, 7, 6], // +y
    [3, 0, 4, 7], // -x
  ];
  return polyhedron({ vertices, faces, reversedFaces: new Set([0, 3, 4]), ...extra });
}

/**
 * A closed cylinder about +z: two planar caps and a `cone-surface` with sine 0
 * — the reference application's cylinder, as 300 of the library model's columns are —
 * bounded by two circles with one vertex each and no seam.
 */
export function cylinder(
  centre: V3,
  radius: number,
  height: number,
  opts?: { sin?: number; finiteBase?: boolean },
): Uint8Array {
  const m = new Model();
  const [cx, cy, cz] = centre;
  const top: V3 = [cx, cy, cz + height];
  const body = m.slot();
  const lump = m.slot();
  const shell = m.slot();
  m.set(body, { type: "body", fields: [...head(), ptr(lump), ptr(-1), ptr(-1)] });
  const circle = (c: V3) =>
    m.add({ type: "ellipse-curve", fields: [...head(), pos(c), vec([0, 0, 1]), vec([radius, 0, 0]), dbl(1), INF, INF] });
  const pb = m.add({ type: "point", fields: [...head(), pos([cx + radius, cy, cz])] });
  const pt = m.add({ type: "point", fields: [...head(), pos([cx + radius, cy, cz + height])] });
  const cb = circle(centre);
  const ct = circle(top);
  const [vb, vt, eb, et] = [m.slot(), m.slot(), m.slot(), m.slot()];
  const [fBottom, fTop, fSide] = [m.slot(), m.slot(), m.slot()];
  const [lBottom, lTop, lSideB, lSideT] = [m.slot(), m.slot(), m.slot(), m.slot()];
  const [kBottom, kTop, kSideB, kSideT] = [m.slot(), m.slot(), m.slot(), m.slot()];
  m.set(vb, { type: "vertex", fields: [...head(), ptr(eb), int(0), ptr(pb)] });
  m.set(vt, { type: "vertex", fields: [...head(), ptr(et), int(0), ptr(pt)] });
  const edge = (v: number, coedge: number, curve: number): Rec => ({
    type: "edge",
    fields: [...head(), ptr(v), dbl(0), ptr(v), dbl(2 * Math.PI), ptr(coedge), ptr(curve), bool(false), str("unknown")],
  });
  m.set(eb, edge(vb, kBottom, cb));
  m.set(et, edge(vt, kTop, ct));
  const coedge = (self: number, partner: number, e: number, reversed: boolean, loop: number): Rec => ({
    type: "coedge",
    fields: [...head(), ptr(self), ptr(self), ptr(partner), ptr(e), bool(reversed), ptr(loop), int(0), ptr(-1)],
  });
  // The bottom cap faces -z, so it walks its circle clockwise about +z: reversed.
  m.set(kBottom, coedge(kBottom, kSideB, eb, true, lBottom));
  m.set(kTop, coedge(kTop, kSideT, et, false, lTop));
  m.set(kSideB, coedge(kSideB, kBottom, eb, false, lSideB));
  m.set(kSideT, coedge(kSideT, kTop, et, true, lSideT));
  const loop = (next: number, co: number, face: number): Rec => ({
    type: "loop",
    fields: [...head(), ptr(next), ptr(co), ptr(face)],
  });
  m.set(lBottom, loop(-1, kBottom, fBottom));
  m.set(lTop, loop(-1, kTop, fTop));
  m.set(lSideB, loop(lSideT, kSideB, fSide));
  m.set(lSideT, loop(-1, kSideT, fSide));
  const plane = (c: V3, n: V3) =>
    m.add({ type: "plane-surface", fields: [...head(), pos(c), vec(n), vec([1, 0, 0]), bool(false), INF, INF, INF, INF] });
  const sin = opts?.sin ?? 0;
  const cone = m.add({
    type: "cone-surface",
    fields: [
      ...head(), pos(centre), vec([0, 0, 1]), vec([radius, 0, 0]), dbl(1),
      // ⚠ A FINITE end is TRUE and then its value — measured on the 14 finite
      // ellipse ends in the library model; an infinite one is FALSE alone.
      ...(opts?.finiteBase ? [bool(true), dbl(0), bool(true), dbl(2 * Math.PI)] : [INF, INF]),
      dbl(sin), dbl(Math.sqrt(1 - sin * sin)), dbl(radius), bool(false), INF, INF, INF, INF,
    ],
  });
  const face = (next: number, lp: number, surface: number): Rec => ({
    type: "face",
    fields: [...head(), ptr(next), ptr(lp), ptr(shell), ptr(-1), ptr(surface), bool(false), bool(false)],
  });
  m.set(fBottom, face(fTop, lBottom, plane(centre, [0, 0, -1])));
  m.set(fTop, face(fSide, lTop, plane(top, [0, 0, 1])));
  m.set(fSide, face(-1, lSideB, cone));
  m.set(lump, { type: "lump", fields: [...head(), ptr(-1), ptr(shell), ptr(body)] });
  m.set(shell, { type: "shell", fields: [...head(), ptr(-1), ptr(-1), ptr(fBottom), ptr(-1), ptr(lump)] });
  return sab(m.recs);
}

/** A whole sphere: one face, no loop — 44 of the library model's bodies are exactly this. */
export function sphere(centre: V3, radius: number): Uint8Array {
  const m = new Model();
  const body = m.slot();
  const lump = m.slot();
  const shell = m.slot();
  const face = m.slot();
  m.set(body, { type: "body", fields: [...head(), ptr(lump), ptr(-1), ptr(-1)] });
  const surface = m.add({
    type: "sphere-surface",
    fields: [...head(), pos(centre), dbl(radius), vec([1, 0, 0]), vec([0, 0, 1]), bool(false), INF, INF, INF, INF],
  });
  m.set(face, { type: "face", fields: [...head(), ptr(-1), ptr(-1), ptr(shell), ptr(-1), ptr(surface), bool(false), bool(false)] });
  m.set(lump, { type: "lump", fields: [...head(), ptr(-1), ptr(shell), ptr(body)] });
  m.set(shell, { type: "shell", fields: [...head(), ptr(-1), ptr(-1), ptr(face), ptr(-1), ptr(lump)] });
  return sab(m.recs);
}

/**
 * An `AcDb:AcDsPrototype_1b` section holding the given records, laid out as
 * `dwgAcDs.ts` documents. `blob` sends a record through a `blob01` segment,
 * and a STALE record (in a `_data_` segment, absent from `datidx`) is always
 * written — the library model's file has one.
 */
export function acdsSection(records: readonly { handle: number; schema: number; data: Uint8Array; blob?: boolean }[]): Uint8Array {
  const u8: number[] = [];
  const at = () => u8.length;
  const pad = (to: number) => {
    while (u8.length < to) u8.push(0);
  };
  const w32 = (pos: number, v: number) => {
    u8[pos] = v & 0xff;
    u8[pos + 1] = (v >>> 8) & 0xff;
    u8[pos + 2] = (v >>> 16) & 0xff;
    u8[pos + 3] = (v >>> 24) & 0xff;
  };
  const p32 = (v: number) => {
    const p = at();
    u8.push(0, 0, 0, 0);
    w32(p, v);
  };
  const p64 = (v: number) => {
    p32(v);
    p32(0);
  };
  const segHeader = (name: string, index: number) => {
    const p = at();
    u8.push(0xac, 0xd5);
    for (const c of name) u8.push(c.charCodeAt(0));
    p32(index);
    pad(p + 0x28);
    for (let i = 0; i < 8; i++) u8.push(0x55);
    return p;
  };

  // Segment indices: 1 segidx, 2 datidx, 3 _data_, 4.. blob01 pages.
  const blobs = records.filter((r) => r.blob);
  const segCount = 4 + blobs.length;
  pad(0x80);
  w32(0, 0x6472616a); // "jard"
  w32(0x18, 0x80);
  w32(0x20, segCount);
  w32(0x28, 2);
  const offsets: number[] = new Array(segCount).fill(0);
  const sizes: number[] = new Array(segCount).fill(0);

  // segidx at 0x80: header, then segCount {u64, u32}, patched at the end.
  offsets[1] = segHeader("segidx", 1);
  const segidxRows = at();
  for (let i = 0; i < segCount; i++) {
    p64(0);
    p32(0);
  }
  pad(Math.ceil(at() / 16) * 16);

  // datidx
  offsets[2] = segHeader("datidx", 2);
  p32(records.length);
  p32(0);
  for (let i = 0; i < records.length; i++) {
    p32(3);
    p32(20 * (i + 1)); // entry 0 is the stale one
    p32(records[i]!.schema);
  }
  pad(Math.ceil(at() / 16) * 16);

  // _data_: a stale entry first, then one per record; items after, 16-aligned.
  offsets[3] = segHeader("_data_", 3);
  const dataSeg = offsets[3]!;
  const entries = at();
  for (let i = 0; i <= records.length; i++) {
    p32(20);
    p32(1);
    p64(0);
    p32(0);
  }
  pad(Math.ceil(at() / 16) * 16);
  const dataStart = at() - dataSeg;
  w32(dataSeg + 0x24, dataStart / 16);
  // The stale item: a thumbnail's worth of bytes under handle 0x22.
  w32(entries + 8, 0x22);
  w32(entries + 16, 0);
  p32(4);
  u8.push(0x89, 0x50, 0x4e, 0x47);
  let blobSeg = 4;
  const blobPages: { seg: number; data: Uint8Array }[] = [];
  records.forEach((r, i) => {
    const e = entries + 20 * (i + 1);
    w32(e + 8, r.handle);
    w32(e + 16, at() - (dataSeg + dataStart));
    if (r.blob) {
      p32(0xbb106bb1);
      p64(r.data.length);
      p32(1);
      p32(40);
      const rec = at();
      for (let k = 0; k < 40; k++) u8.push(0);
      w32(rec + 16, blobSeg);
      blobPages.push({ seg: blobSeg, data: r.data });
      blobSeg++;
    } else {
      p32(r.data.length);
      for (const b of r.data) u8.push(b);
    }
  });
  pad(Math.ceil(at() / 16) * 16);
  sizes[3] = at() - dataSeg;

  for (const page of blobPages) {
    offsets[page.seg] = segHeader("blob01", page.seg);
    const p = offsets[page.seg]!;
    p64(page.data.length);
    p64(0);
    p32(0);
    p32(1);
    pad(p + 0x48);
    p64(page.data.length);
    for (const b of page.data) u8.push(b);
    pad(Math.ceil(at() / 16) * 16);
    sizes[page.seg] = at() - p;
  }
  for (let i = 0; i < segCount; i++) {
    w32(segidxRows + 12 * i, offsets[i]!);
    w32(segidxRows + 12 * i + 8, sizes[i]!);
  }
  return new Uint8Array(u8);
}

/**
 * A HALF cylinder — a D-shaped prism about +z on the y ≥ 0 side: a curved face
 * bounded by two half-circle ARCS and two lines, a flat face through the axis,
 * and two half-disc caps.
 *
 * ⚠⚠ **The fixture that makes loop and edge DIRECTION matter.** A whole column
 * is two full circles, and the kernel meshes a band between them whichever way
 * they run; a box's planar loops it orients by area. An ARC is different: run
 * the other way it is the other half of the circle. The library model has two bodies
 * like this, and they were the only ones a flipped coedge sense lost.
 */
export function halfCylinder(radius: number, height: number): Uint8Array {
  const m = new Model();
  const r = radius;
  const h = height;
  const body = m.slot();
  const lump = m.slot();
  const shell = m.slot();
  m.set(body, { type: "body", fields: [...head(), ptr(lump), ptr(-1), ptr(-1)] });
  const P: V3[] = [[r, 0, 0], [-r, 0, 0], [r, 0, h], [-r, 0, h]]; // A B C D
  const points = P.map((p) => m.add({ type: "point", fields: [...head(), pos(p)] }));
  const [vA, vB, vC, vD] = P.map(() => m.slot()) as [number, number, number, number];
  const arc = (z: number) =>
    m.add({ type: "ellipse-curve", fields: [...head(), pos([0, 0, z]), vec([0, 0, 1]), vec([r, 0, 0]), dbl(1), INF, INF] });
  const line = (root: V3, dir: V3) => m.add({ type: "straight-curve", fields: [...head(), pos(root), vec(dir), INF, INF] });
  const curves = [arc(0), arc(h), line(P[0]!, [0, 0, 1]), line(P[1]!, [0, 0, 1]), line(P[0]!, [-1, 0, 0]), line(P[2]!, [-1, 0, 0])];
  // e0 A→B bottom arc, e1 C→D top arc, e2 A→C, e3 B→D, e4 A→B diameter, e5 C→D diameter
  const ends: [number, number, number][] = [
    [vA, vB, Math.PI], [vC, vD, Math.PI], [vA, vC, h], [vB, vD, h], [vA, vB, 2 * r], [vC, vD, 2 * r],
  ];
  const edges = ends.map(() => m.slot());
  /** Each face's coedges as [edge, reversed], counter-clockwise from outside. */
  const loops: [number, boolean][][] = [
    [[0, false], [3, false], [1, true], [2, true]], // curved: A→B→D→C
    [[2, false], [5, false], [3, true], [4, true]], // flat, y = 0: A→C→D→B
    [[4, false], [0, true]], // bottom cap: A→B across, B→A round
    [[1, false], [5, true]], // top cap: C→D round, D→C across
  ];
  const faces = loops.map(() => m.slot());
  const loopRecs = loops.map(() => m.slot());
  const coedges = loops.map((l) => l.map(() => m.slot()));
  const uses = new Map<number, number[]>();
  loops.forEach((l, fi) => l.forEach(([e], k) => uses.set(e, [...(uses.get(e) ?? []), coedges[fi]![k]!])));
  loops.forEach((l, fi) => {
    const cs = coedges[fi]!;
    l.forEach(([e, reversed], k) => {
      const partner = uses.get(e)!.find((c) => c !== cs[k])!;
      m.set(cs[k]!, {
        type: "coedge",
        fields: [
          ...head(), ptr(cs[(k + 1) % cs.length]!), ptr(cs[(k + cs.length - 1) % cs.length]!),
          ptr(partner), ptr(edges[e]!), bool(reversed), ptr(loopRecs[fi]!), int(0), ptr(-1),
        ],
      });
    });
    m.set(loopRecs[fi]!, { type: "loop", fields: [...head(), ptr(-1), ptr(cs[0]!), ptr(faces[fi]!)] });
  });
  ends.forEach(([a, b, t1], e) => {
    m.set(edges[e]!, {
      type: "edge",
      fields: [...head(), ptr(a), dbl(0), ptr(b), dbl(t1), ptr(uses.get(e)![0]!), ptr(curves[e]!), bool(false), str("unknown")],
    });
  });
  [vA, vB, vC, vD].forEach((v, i) => {
    const e = ends.findIndex(([a, b]) => a === v || b === v);
    m.set(v, { type: "vertex", fields: [...head(), ptr(edges[e]!), int(0), ptr(points[i]!)] });
  });
  const plane = (c: V3, n: V3) =>
    m.add({ type: "plane-surface", fields: [...head(), pos(c), vec(n), vec([1, 0, 0]), bool(false), INF, INF, INF, INF] });
  const cone = m.add({
    type: "cone-surface",
    fields: [
      ...head(), pos([0, 0, 0]), vec([0, 0, 1]), vec([r, 0, 0]), dbl(1), INF, INF,
      dbl(0), dbl(1), dbl(r), bool(false), INF, INF, INF, INF,
    ],
  });
  const surfaces = [cone, plane([0, 0, 0], [0, -1, 0]), plane([0, 0, 0], [0, 0, -1]), plane([0, 0, h], [0, 0, 1])];
  faces.forEach((f, i) => {
    m.set(f, {
      type: "face",
      fields: [...head(), ptr(faces[i + 1] ?? -1), ptr(loopRecs[i]!), ptr(shell), ptr(-1), ptr(surfaces[i]!), bool(false), bool(false)],
    });
  });
  m.set(lump, { type: "lump", fields: [...head(), ptr(-1), ptr(shell), ptr(body)] });
  m.set(shell, { type: "shell", fields: [...head(), ptr(-1), ptr(-1), ptr(faces[0]!), ptr(-1), ptr(lump)] });
  return sab(m.recs);
}

/**
 * A body whose every edge is a CLOSED curve with one vertex — a circle or an
 * ellipse, as the reference application writes a column's rims — so each loop
 * is one coedge. Every curve is used by exactly two faces; a face with no loops
 * is a whole surface (a torus).
 *
 * ⚠⚠ What this can and cannot prove is `polyhedron`'s caveat again: it writes
 * the field layouts `acisBrep.ts` reads. The torus layout in particular is
 * NOT witnessed by any file. The oracles in the tests that use it are the
 * SHAPES — a frustum's volume, a torus's, a point's distance from the
 * analytic surface — never this writer's output.
 */
export interface RingSolid {
  readonly curves: readonly { centre: V3; normal: V3; major: V3; ratio: number; vertex: V3 }[];
  readonly faces: readonly {
    /** The surface record: its type and the fields after the three-field head. */
    readonly surface: { type: string; fields: Field[] };
    /** Each loop: the curve it runs along, and whether its coedge runs against it. */
    readonly loops: readonly (readonly [number, boolean])[];
    readonly reversed?: boolean;
  }[];
}

export function ringSolid(spec: RingSolid): Uint8Array {
  const m = new Model();
  const body = m.slot();
  const lump = m.slot();
  const shell = m.slot();
  m.set(body, { type: "body", fields: [...head(), ptr(lump), ptr(-1), ptr(-1)] });
  const curves = spec.curves.map((c) =>
    m.add({ type: "ellipse-curve", fields: [...head(), pos(c.centre), vec(c.normal), vec(c.major), dbl(c.ratio), INF, INF] }),
  );
  const points = spec.curves.map((c) => m.add({ type: "point", fields: [...head(), pos(c.vertex)] }));
  const vertices = spec.curves.map(() => m.slot());
  const edges = spec.curves.map(() => m.slot());
  const faces = spec.faces.map(() => m.slot());
  const loops = spec.faces.map((f) => f.loops.map(() => m.slot()));
  const coedges = spec.faces.map((f) => f.loops.map(() => m.slot()));
  const uses = new Map<number, number[]>();
  spec.faces.forEach((f, fi) => f.loops.forEach(([c], li) => uses.set(c, [...(uses.get(c) ?? []), coedges[fi]![li]!])));
  spec.faces.forEach((f, fi) => {
    f.loops.forEach(([c, reversed], li) => {
      const self = coedges[fi]![li]!;
      const partner = uses.get(c)!.find((x) => x !== self) ?? self;
      m.set(self, {
        type: "coedge",
        fields: [...head(), ptr(self), ptr(self), ptr(partner), ptr(edges[c]!), bool(reversed), ptr(loops[fi]![li]!), int(0), ptr(-1)],
      });
      m.set(loops[fi]![li]!, {
        type: "loop",
        fields: [...head(), ptr(loops[fi]![li + 1] ?? -1), ptr(self), ptr(faces[fi]!)],
      });
    });
    const surface = m.add({ type: f.surface.type, fields: [...head(), ...f.surface.fields] });
    m.set(faces[fi]!, {
      type: "face",
      fields: [
        ...head(), ptr(faces[fi + 1] ?? -1), ptr(loops[fi]![0] ?? -1), ptr(shell), ptr(-1), ptr(surface),
        bool(!!f.reversed), bool(false),
      ],
    });
  });
  spec.curves.forEach((_, c) => {
    m.set(vertices[c]!, { type: "vertex", fields: [...head(), ptr(edges[c]!), int(0), ptr(points[c]!)] });
    m.set(edges[c]!, {
      type: "edge",
      fields: [
        ...head(), ptr(vertices[c]!), dbl(0), ptr(vertices[c]!), dbl(2 * Math.PI),
        ptr(uses.get(c)?.[0] ?? -1), ptr(curves[c]!), bool(false), str("unknown"),
      ],
    });
  });
  m.set(lump, { type: "lump", fields: [...head(), ptr(-1), ptr(shell), ptr(body)] });
  m.set(shell, { type: "shell", fields: [...head(), ptr(-1), ptr(-1), ptr(faces[0]!), ptr(-1), ptr(lump)] });
  return sab(m.recs);
}

/** A plane record's fields: root, normal, u-direction, reverse_v, four infinite ends. */
export const planeFields = (root: V3, normal: V3, u: V3): Field[] => [pos(root), vec(normal), vec(u), bool(false), INF, INF, INF, INF];

/** A cone record's fields: base circle, then sine and cosine — a cylinder when the sine is 0. */
export const coneFields = (centre: V3, normal: V3, major: V3, sin: number, cos: number): Field[] => [
  pos(centre), vec(normal), vec(major), dbl(1), INF, INF,
  dbl(sin), dbl(cos), dbl(Math.hypot(major[0], major[1], major[2])), bool(false), INF, INF, INF, INF,
];

/**
 * A torus record's fields in the order `acisBrep.ts` reads — centre, axis,
 * major, minor, the direction `u` starts from, reverse_v, four infinite ends.
 * ⚠ The order is NOT witnessed; see `acisBrep.ts`.
 */
export const torusFields = (centre: V3, axis: V3, major: number, minor: number, u: V3): Field[] => [
  pos(centre), vec(axis), dbl(major), dbl(minor), vec(u), bool(false), INF, INF, INF, INF,
];

/**
 * A frustum about +z: base radius `r0` at z = 0, top radius `r1` at z = `h`,
 * two caps. `base` says which circle the cone record is stated from and which
 * way its normal points; `sinSign` the sign written on its sine — the reader
 * must find the same shape for every combination, because the face's own
 * vertices decide which way the cone opens.
 */
export function frustum(
  r0: number,
  r1: number,
  h: number,
  opts?: { base?: "bottom-up" | "top-down"; sinSign?: 1 | -1 },
): Uint8Array {
  const up: V3 = [0, 0, 1];
  const slant = Math.hypot(r1 - r0, h);
  const sin = (opts?.sinSign ?? 1) * (Math.abs(r1 - r0) / slant);
  const cos = h / slant;
  const fromTop = opts?.base === "top-down";
  return ringSolid({
    curves: [
      { centre: [0, 0, 0], normal: up, major: [r0, 0, 0], ratio: 1, vertex: [r0, 0, 0] },
      { centre: [0, 0, h], normal: up, major: [r1, 0, 0], ratio: 1, vertex: [r1, 0, h] },
    ],
    faces: [
      { surface: { type: "plane-surface", fields: planeFields([0, 0, 0], [0, 0, -1], [1, 0, 0]) }, loops: [[0, true]] },
      { surface: { type: "plane-surface", fields: planeFields([0, 0, h], up, [1, 0, 0]) }, loops: [[1, false]] },
      {
        surface: {
          type: "cone-surface",
          fields: fromTop
            ? coneFields([0, 0, h], [0, 0, -1], [r1, 0, 0], sin, cos)
            : coneFields([0, 0, 0], up, [r0, 0, 0], sin, cos),
        },
        loops: [[0, false], [1, true]],
      },
    ],
  });
}

/**
 * A pointed cone about +z: base radius `r` at z = 0, apex at z = `h`. Its
 * curved face has ONE loop, the base circle — every vertex it has is on the
 * base, so which way it opens is not in the face.
 */
export function pointedCone(r: number, h: number): Uint8Array {
  const slant = Math.hypot(r, h);
  return ringSolid({
    curves: [{ centre: [0, 0, 0], normal: [0, 0, 1], major: [r, 0, 0], ratio: 1, vertex: [r, 0, 0] }],
    faces: [
      { surface: { type: "plane-surface", fields: planeFields([0, 0, 0], [0, 0, -1], [1, 0, 0]) }, loops: [[0, true]] },
      { surface: { type: "cone-surface", fields: coneFields([0, 0, 0], [0, 0, 1], [r, 0, 0], -r / slant, h / slant) }, loops: [[0, false]] },
    ],
  });
}

/**
 * A tube about +z: outer radius `R`, inner `r`, height `h` — the shape of the
 * two walls in the library model whose inner cylinder has a NEGATIVE
 * cosine (its normal points at the axis), both faces `forward`.
 */
export function tube(R: number, r: number, h: number): Uint8Array {
  const up: V3 = [0, 0, 1];
  return ringSolid({
    curves: [
      { centre: [0, 0, 0], normal: up, major: [R, 0, 0], ratio: 1, vertex: [R, 0, 0] },
      { centre: [0, 0, h], normal: up, major: [R, 0, 0], ratio: 1, vertex: [R, 0, h] },
      { centre: [0, 0, 0], normal: up, major: [r, 0, 0], ratio: 1, vertex: [r, 0, 0] },
      { centre: [0, 0, h], normal: up, major: [r, 0, 0], ratio: 1, vertex: [r, 0, h] },
    ],
    faces: [
      { surface: { type: "plane-surface", fields: planeFields([0, 0, 0], [0, 0, -1], [1, 0, 0]) }, loops: [[0, true], [2, false]] },
      { surface: { type: "plane-surface", fields: planeFields([0, 0, h], up, [1, 0, 0]) }, loops: [[1, false], [3, true]] },
      { surface: { type: "cone-surface", fields: coneFields([0, 0, 0], up, [R, 0, 0], 0, 1) }, loops: [[0, false], [1, true]] },
      { surface: { type: "cone-surface", fields: coneFields([0, 0, 0], up, [r, 0, 0], 0, -1) }, loops: [[2, true], [3, false]] },
    ],
  });
}

/**
 * A whole torus about +z through `centre`: one face, no loop. With `inward`,
 * the minor radius is stored NEGATIVE and the face `reversed` — the same
 * solid, stated the other way round.
 */
export function wholeTorus(centre: V3, R: number, r: number, opts?: { inward?: boolean }): Uint8Array {
  return ringSolid({
    curves: [],
    faces: [
      {
        surface: { type: "torus-surface", fields: torusFields(centre, [0, 0, 1], R, opts?.inward ? -r : r, [1, 0, 0]) },
        loops: [],
        reversed: !!opts?.inward,
      },
    ],
  });
}

/**
 * A column of radius `r` about +z, cut flat at z = 0 and at a SLANT on top: the
 * top plane rises at angle `theta` along +x through (0, 0, h), so its rim is an
 * ELLIPSE — semi-axes r / cos θ along the slope and r across it.
 */
export function slantedColumn(r: number, h: number, theta: number): Uint8Array {
  const up: V3 = [0, 0, 1];
  const n: V3 = [-Math.sin(theta), 0, Math.cos(theta)];
  const a = r / Math.cos(theta);
  return ringSolid({
    curves: [
      { centre: [0, 0, 0], normal: up, major: [r, 0, 0], ratio: 1, vertex: [r, 0, 0] },
      {
        centre: [0, 0, h],
        normal: n,
        major: [a * Math.cos(theta), 0, a * Math.sin(theta)],
        ratio: Math.cos(theta),
        vertex: [r, 0, h + r * Math.tan(theta)],
      },
    ],
    faces: [
      { surface: { type: "plane-surface", fields: planeFields([0, 0, 0], [0, 0, -1], [1, 0, 0]) }, loops: [[0, true]] },
      {
        surface: { type: "plane-surface", fields: planeFields([0, 0, h], n, [Math.cos(theta), 0, Math.sin(theta)]) },
        loops: [[1, false]],
      },
      { surface: { type: "cone-surface", fields: coneFields([0, 0, 0], up, [r, 0, 0], 0, 1) }, loops: [[0, false], [1, true]] },
    ],
  });
}
