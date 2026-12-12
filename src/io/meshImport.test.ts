import { describe, expect, it } from "vitest";
import { readObj, readStl, type MeshBodies, type MeshLoss, type MeshOutcome } from "./meshImport";
import { exportObj, exportStl } from "../engine/export/mesh";
import { Drawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";
import type { MeshCache, SolidPrimitive } from "../engine/scene/solid";
import { pt } from "../engine/geometry/vec";

/**
 * STL and OBJ import (spec.md §13.2, §16.16).
 *
 * ## ⚠⚠ WHICH OF THESE ARE ROUND TRIPS AND WHICH ARE NOT
 *
 * **`describe("read back what Draft wrote")` is a ROUND TRIP and is the weakest
 * thing in this file.** The reader and the writer can be wrong in the same
 * direction and agree perfectly; a field the WRITER drops vanishes from both
 * sides and the comparison still passes. It is here because it is the only test
 * that pins the two halves of Draft together, not because it establishes the
 * reader is right.
 *
 * **Everything else is INDEPENDENT.** The fixtures below are assembled from the
 * format definitions — 80 bytes of header, a `uint32`, then 50 bytes per facet;
 * `v`/`f` records with one-based indices — and several of them describe files
 * Draft's writer cannot produce at all: a binary STL, a facet whose stored normal
 * disagrees with its own winding, a negative OBJ index, a `solid` with no name.
 *
 * ⚠ A third kind lives in `meshRealFiles.test.ts`: files off this disk that
 * neither Draft nor this test wrote. **The brief for this work said there were
 * none and that was its own broken probe** — `find / -xdev` stopped at the `/var`
 * mount. There are eleven STL meshes and 336 Wavefront OBJ files here.
 *
 * ## ⚠ THE INVARIANT BORROWED FROM THE WRITER'S SUITE
 *
 * `mesh.test.ts` measures a signed volume — *"positive when every normal points
 * out"* — and **orientation is the single thing a round trip is blindest to**,
 * because reversing it in both directions changes nothing. So the volume here is
 * computed on what was READ, and the fixtures that carry it are hand-written
 * ones whose true volume is known before Draft touches them.
 */

/**
 * Signed volume of a triangle soup — positive when every normal points out.
 *
 * ⚠ The same formula `mesh.test.ts` uses, over a `MeshCache` rather than over
 * parsed text. Copied rather than imported because that one is a local helper in
 * a suite about the writer, and a shared one would make the two files agree by
 * construction on exactly the quantity they are supposed to check each other on.
 */
function volumeOf(mesh: MeshCache): number {
  let v = 0;
  const at = (i: number): [number, number, number] => [
    mesh.verts[i * 3],
    mesh.verts[i * 3 + 1],
    mesh.verts[i * 3 + 2],
  ];
  for (let i = 0; i + 2 < mesh.tris.length; i += 3) {
    const a = at(mesh.tris[i]);
    const b = at(mesh.tris[i + 1]);
    const c = at(mesh.tris[i + 2]);
    v +=
      (a[0] * (b[1] * c[2] - b[2] * c[1]) -
        a[1] * (b[0] * c[2] - b[2] * c[0]) +
        a[2] * (b[0] * c[1] - b[1] * c[0])) /
      6;
  }
  return v;
}

/** The whole file's triangles as one soup, for a volume over every body. */
function allOf(value: MeshBodies): MeshCache {
  const verts: number[] = [];
  const tris: number[] = [];
  for (const b of value.bodies) {
    const base = verts.length / 3;
    verts.push(...b.mesh.verts);
    for (const t of b.mesh.tris) tris.push(base + t);
  }
  return { verts, tris };
}

const ok = (r: MeshOutcome): MeshBodies => {
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.refusal)}`);
  return r.value;
};

const lostKinds = (v: MeshBodies): MeshLoss["kind"][] => v.report.lost.map((l) => l.kind);

/* ────────────────────────────────────────────────────────────────────────────
 * The unit cube, as eight corners and twelve outward-wound triangles.
 *
 * ⚠ Written out here rather than generated, and its volume is 1 by inspection.
 * Both hand-written encodings below describe THIS, so a reader that got the
 * winding backwards in one encoding and not the other has nowhere to hide.
 * ──────────────────────────────────────────────────────────────────────────── */
const CORNERS: [number, number, number][] = [
  [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
  [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
];
/** Triangles as corner indices, every one wound counter-clockwise from OUTSIDE. */
const FACES: [number, number, number][] = [
  [0, 2, 1], [0, 3, 2], // bottom, seen from below
  [4, 5, 6], [4, 6, 7], // top
  [0, 1, 5], [0, 5, 4], // front  (y = 0)
  [1, 2, 6], [1, 6, 5], // right  (x = 1)
  [2, 3, 7], [2, 7, 6], // back   (y = 1)
  [3, 0, 4], [3, 4, 7], // left   (x = 0)
];

/** The normal a facet's winding implies, as the STL `facet normal` field. */
function normalFor(f: [number, number, number]): [number, number, number] {
  const [a, b, c] = f.map((i) => CORNERS[i]);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: [number, number, number] = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const len = Math.hypot(...n) || 1;
  return [n[0] / len, n[1] / len, n[2] / len];
}

/**
 * A binary STL, byte by byte from the published layout.
 *
 * `header` is whatever 80 bytes the caller wants — it is the field a real writer
 * fills with a filename, and the one a careless reader mistakes for ASCII.
 */
function binaryStl(opts: {
  header?: string;
  declared?: number;
  faces?: [number, number, number][];
  normal?: (f: [number, number, number]) => [number, number, number];
  attribute?: number;
  trailing?: number;
}): Uint8Array {
  const faces = opts.faces ?? FACES;
  const bytes = new Uint8Array(84 + faces.length * 50 + (opts.trailing ?? 0));
  const view = new DataView(bytes.buffer);
  const header = opts.header ?? "";
  for (let i = 0; i < Math.min(80, header.length); i++) bytes[i] = header.charCodeAt(i) & 0xff;
  view.setUint32(80, opts.declared ?? faces.length, true);
  faces.forEach((f, i) => {
    const at = 84 + i * 50;
    const n = (opts.normal ?? normalFor)(f);
    for (let k = 0; k < 3; k++) view.setFloat32(at + k * 4, n[k], true);
    f.forEach((corner, j) => {
      for (let k = 0; k < 3; k++) view.setFloat32(at + 12 + j * 12 + k * 4, CORNERS[corner][k], true);
    });
    view.setUint16(at + 48, opts.attribute ?? 0, true);
  });
  return bytes;
}

/** An ASCII STL of the cube, with the line ending and normals the caller wants. */
function asciiStl(opts: {
  name?: string;
  eol?: string;
  normal?: (f: [number, number, number]) => [number, number, number];
} = {}): string {
  const eol = opts.eol ?? "\n";
  const out: string[] = [`solid${opts.name === undefined ? " cube" : opts.name ? ` ${opts.name}` : ""}`];
  for (const f of FACES) {
    const n = (opts.normal ?? normalFor)(f);
    out.push(` facet normal ${n.join(" ")}`, "  outer loop");
    for (const c of f) out.push(`   vertex ${CORNERS[c].join(" ")}`);
    out.push("  endloop", " endfacet");
  }
  out.push("endsolid");
  return out.join(eol) + eol;
}

/** An OBJ of the cube, with one-based indices. */
const OBJ_CUBE = [
  "# a cube",
  ...CORNERS.map((c) => `v ${c.join(" ")}`),
  ...FACES.map((f) => `f ${f.map((i) => i + 1).join(" ")}`),
].join("\n");

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

/* ════════════════════════════════════════════════════════════════════════════
 * INDEPENDENT — assembled from the format definitions, not from Draft's output
 * ════════════════════════════════════════════════════════════════════════════ */

describe("binary STL, built from the published layout", () => {
  it("reads twelve facets and the cube's own volume, wound OUTWARD", () => {
    // ⚠ The one number that says the mesh closed AND that every normal points
    // out. A reader that reversed the winding gives -1 here and nothing else in
    // the file would say so.
    const v = ok(readStl(binaryStl({})));
    expect(v.report.triangles).toBe(12);
    expect(v.report.declaredTriangles).toBe(12);
    expect(volumeOf(allOf(v))).toBeCloseTo(1, 5);
  });

  it("⚠⚠ a binary file whose 80-byte header SPELLS `solid` is still binary", () => {
    /**
     * The documented way to write an STL nobody can read. `occt-tr12j-binary.stl`
     * on this disk puts `C:\TR12J_OCC.stl` there; a writer that put the word
     * `solid` there would defeat every reader that tests the first five bytes.
     * What settles it is the arithmetic: the length is exactly 84 + 50n.
     */
    const v = ok(readStl(binaryStl({ header: "solid exported from somewhere" })));
    expect(v.report.triangles).toBe(12);
    expect(volumeOf(allOf(v))).toBeCloseTo(1, 5);
  });

  it("⛔⛔ a header count LARGER than the file is REFUSED, naming both numbers", () => {
    /**
     * ⚠⚠ **This asserted the opposite until a real file changed it**, and the
     * line is CHANGED rather than deleted so the reversal is visible. It used to
     * read the five facets that were there and report the shortfall, on the
     * reasoning that refusing throws away real geometry to punish a damaged tail.
     *
     * ⛔ `decoy-authroot-certificate-trust-list.stl` is what that reasoning costs.
     * It is a **Microsoft Certificate Trust List** — `.stl` is its extension too
     * — and its header reads as 171,409,921 facets over a 165 KB file. The
     * rescue read **3,191 triangles** out of DER-encoded PKCS#7 and reported them
     * as a body. Nothing in the output said it was nonsense.
     *
     * ⚠ The line needs no ratio: a file LONGER than its header promises still
     * holds every facet it declares, and is read. A file SHORTER does not contain
     * what it claims, and Draft cannot distinguish a truncated mesh from a file
     * that never was one.
     */
    const short = readStl(binaryStl({}).subarray(0, 84 + 5 * 50));
    expect(short.ok).toBe(false);
    expect(short.ok === false && short.refusal).toEqual({
      kind: "stlShortOfCount",
      declared: 12,
      holds: 5,
    });
  });

  it("⚠ bytes AFTER the declared facets are reported, and the count is believed", () => {
    // ⚠⚠ The decision worth pinning: the header's count wins over the length.
    // Some writers append metadata; none of them rewrite the count to match, so
    // length-derived counts read the padding as facets.
    const v = ok(readStl(binaryStl({ trailing: 17 })));
    expect(v.report.triangles).toBe(12);
    expect(v.report.lost).toContainEqual({ kind: "stlTrailing", bytes: 17 });
  });

  it("⚠ a facet COLOR in the attribute word is a loss, and zero is not", () => {
    expect(ok(readStl(binaryStl({}))).report.unsupported.size).toBe(0);
    const colored = ok(readStl(binaryStl({ attribute: 0x8421 })));
    expect(colored.report.unsupported.get("facet color")).toBe(12);
  });

  it("an empty binary STL is a file, not a failure", () => {
    // 84 bytes, count zero. Nothing was lost, so nothing is reported.
    const v = ok(readStl(binaryStl({ faces: [] })));
    expect(v.bodies).toEqual([]);
    expect(v.report.triangles).toBe(0);
    expect(v.report.lost).toEqual([]);
  });

  it("⛔ bytes that are neither encoding are REFUSED, not read as an empty mesh", () => {
    // The vacuity case: a reader that returned `{bodies: []}` for anything would
    // pass every "it read nothing" assertion above while claiming to read a PDF.
    expect(readStl(utf8("%PDF-1.7\nnot a mesh at all\n")).ok).toBe(false);
    expect(readStl(new Uint8Array(0)).ok).toBe(false);
  });
});

describe("ASCII STL, built from the published grammar", () => {
  it("reads the cube, wound outward", () => {
    const v = ok(readStl(utf8(asciiStl())));
    expect(v.report.triangles).toBe(12);
    expect(v.report.declaredTriangles).toBeNull();
    expect(volumeOf(allOf(v))).toBeCloseTo(1, 6);
  });

  it("⚠ CRLF, and a lone CR", () => {
    // Every STL writer on Windows produces the first. The second is rarer and
    // free, because the separator is one class rather than a normalising pass.
    for (const eol of ["\r\n", "\r"]) {
      const v = ok(readStl(utf8(asciiStl({ eol }))));
      expect(v.report.triangles, `eol ${JSON.stringify(eol)}`).toBe(12);
      expect(volumeOf(allOf(v))).toBeCloseTo(1, 6);
    }
  });

  it("⚠ a `solid` with NO NAME — which is what the reference kernel writes", () => {
    // Found in `occt-shape-ascii.stl`: the keyword alone on its own line. A
    // grammar that required a name after it reads the first facet as the name.
    const v = ok(readStl(utf8(asciiStl({ name: "" }))));
    expect(v.bodies).toHaveLength(1);
    expect(v.bodies[0].name).toBe("");
    expect(v.report.triangles).toBe(12);
  });

  it("several `solid` blocks are several BODIES", () => {
    const two = asciiStl({ name: "a" }) + asciiStl({ name: "b" });
    const v = ok(readStl(utf8(two)));
    expect(v.bodies.map((b) => b.name)).toEqual(["a", "b"]);
    expect(v.report.triangles).toBe(24);
  });

  /* ── the normal against the winding ─────────────────────────────────────── */

  it("⚠⚠ a ZERO normal is the file declining to say, and costs nothing", () => {
    // Common enough to be a convention: a great many exporters write 0 0 0 and
    // leave the winding to speak. Counted, and NOT reported as a loss.
    const v = ok(readStl(utf8(asciiStl({ normal: () => [0, 0, 0] }))));
    expect(v.report.normalsZero).toBe(12);
    expect(v.report.normalsDisagreeing).toBe(0);
    expect(lostKinds(v)).not.toContain("normalsDisagree");
    // ⚠ And the geometry is unaffected: the winding was always what was used.
    expect(volumeOf(allOf(v))).toBeCloseTo(1, 6);
  });

  it("⛔⛔ a normal that CONTRADICTS its winding: the winding wins, and it is REPORTED", () => {
    /**
     * The case a round trip cannot reach, because Draft's writer derives the
     * normal from the winding and the two can never disagree in a file Draft
     * made. Here every facet stores the negation of its own winding — two
     * contradictory statements about the same triangle.
     *
     * ⚠ The volume stays POSITIVE. That is the whole assertion: had Draft
     * believed the normals and flipped the winding to match, this would be -1,
     * and the mesh would print hollow and render black with nothing in the file
     * saying so.
     */
    const flipped = ok(readStl(utf8(asciiStl({ normal: (f) => normalFor(f).map((n) => -n) as [number, number, number] }))));
    expect(volumeOf(allOf(flipped))).toBeCloseTo(1, 6);
    expect(flipped.report.normalsDisagreeing).toBe(12);
    expect(flipped.report.lost).toContainEqual({ kind: "normalsDisagree", count: 12 });
  });

  it("⚠ a normal merely IMPRECISE is not a contradiction", () => {
    // Single-precision normals never agree exactly with a double-precision
    // winding. A test on component equality would fire on every real file.
    const v = ok(
      readStl(
        utf8(
          asciiStl({
            normal: (f) => normalFor(f).map((n) => n + 1e-6) as [number, number, number],
          }),
        ),
      ),
    );
    expect(v.report.normalsDisagreeing).toBe(0);
  });

  /* ── malformed records ──────────────────────────────────────────────────── */

  it("⚠ a DEGENERATE facet is skipped, by name", () => {
    // Three collinear points. It has no area, no normal, and a slicer rejects
    // the mesh that holds it — so it is a loss, not a silent drop.
    const bad =
      "solid x\n facet normal 0 0 1\n  outer loop\n" +
      "   vertex 0 0 0\n   vertex 1 1 1\n   vertex 2 2 2\n" +
      "  endloop\n endfacet\nendsolid x\n";
    const v = ok(readStl(utf8(asciiStl() + bad)));
    expect(v.report.triangles).toBe(12);
    expect(v.report.skipped.get("degenerate facet")).toBe(1);
  });

  it("⚠ a facet whose vertex is not a number is skipped, not read as zero", () => {
    const bad =
      "solid x\n facet normal 0 0 1\n  outer loop\n" +
      "   vertex 0 0 0\n   vertex nan-ish 1 0\n   vertex 0 1 0\n" +
      "  endloop\n endfacet\nendsolid x\n";
    const v = ok(readStl(utf8(asciiStl() + bad)));
    expect(v.report.triangles).toBe(12);
    expect(v.report.skipped.get("facet")).toBe(1);
  });

  it("⚠ a loop with FOUR vertices is fanned, and the file is told on", () => {
    // Not legal STL and it exists anyway. Fanning is exact for a planar quad;
    // the report is because a non-planar one is not, and the drafter cannot see
    // which they were handed.
    const quad =
      "solid q\n facet normal 0 0 1\n  outer loop\n" +
      "   vertex 0 0 0\n   vertex 1 0 0\n   vertex 1 1 0\n   vertex 0 1 0\n" +
      "  endloop\n endfacet\nendsolid q\n";
    const v = ok(readStl(utf8(quad)));
    expect(v.report.triangles).toBe(2);
    expect(v.report.unsupported.get("facet with more than three vertices")).toBe(1);
  });
});

describe("Wavefront OBJ, built from the published grammar", () => {
  it("reads the cube, wound outward, and keeps the file's own vertex list", () => {
    const v = ok(readObj(OBJ_CUBE));
    expect(v.report.triangles).toBe(12);
    expect(volumeOf(allOf(v))).toBeCloseTo(1, 6);
    // ⚠ OBJ indexes into a shared list, so the eight corners stay eight.
    expect(v.report.distinctPositions).toBe(8);
  });

  it("⚠⚠ NEGATIVE indices are relative to the end, counted where the face SITS", () => {
    /**
     * In the format, used by real writers, and **no file on this disk has one** —
     * so this is the fixture that covers what the corpus cannot. `-1` is the most
     * recent `v`, which is why it has to be resolved as the file is read: a
     * second pass would resolve every one of them against the final count.
     */
    const relative = [
      ...CORNERS.map((c) => `v ${c.join(" ")}`),
      ...FACES.map((f) => `f ${f.map((i) => i - 8).join(" ")}`),
    ].join("\n");
    const v = ok(readObj(relative));
    expect(v.report.triangles).toBe(12);
    expect(volumeOf(allOf(v))).toBeCloseTo(1, 6);
    // ⚠ Byte-for-byte the same mesh the one-based form gives, which is the claim.
    expect(allOf(v)).toEqual(allOf(ok(readObj(OBJ_CUBE))));
  });

  it("⚠ `v/vt/vn` and `v//vn` triples take the VERTEX and ignore the rest", () => {
    // What every modern writer emits. `steamvr-vive-body.obj` writes all 19,372
    // of its faces this way.
    const triples = [
      ...CORNERS.map((c) => `v ${c.join(" ")}`),
      "vt 0 0",
      "vn 0 0 1",
      ...FACES.map((f, i) =>
        i % 2 === 0
          ? `f ${f.map((n) => `${n + 1}/1/1`).join(" ")}`
          : `f ${f.map((n) => `${n + 1}//1`).join(" ")}`,
      ),
    ].join("\n");
    const v = ok(readObj(triples));
    expect(v.report.triangles).toBe(12);
    expect(volumeOf(allOf(v))).toBeCloseTo(1, 6);
    // The normal and the texture coordinate are in the file and not in Draft.
    expect(v.report.unsupported.get("vn")).toBe(1);
    expect(v.report.unsupported.get("vt")).toBe(1);
  });

  it("a polygon face is fanned", () => {
    const quad = "v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n";
    expect(ok(readObj(quad)).report.triangles).toBe(2);
  });

  it("⚠ an index of ZERO or out of range is skipped — it does not wrap", () => {
    // ⚠⚠ `exportObj`'s note from the other side: *"a zero index addresses the
    // last vertex in readers that wrap negatives"*. A reader that wrapped would
    // not fail here — it would draw a different body.
    const bad = "v 0 0 0\nv 1 0 0\nv 1 1 0\nf 0 1 2\nf 1 2 99\nf 1 2\n";
    const v = ok(readObj(bad));
    expect(v.report.triangles).toBe(0);
    expect(v.report.skipped.get("f")).toBe(3);
  });

  it("⛔⛔ a BROKEN `v` still takes its index", () => {
    /**
     * The defect this fixture exists for: dropping the malformed vertex shifts
     * every index after it by one and silently redraws the whole file. Here
     * vertex 2 is unreadable and the face names 1, 3, 4 — which must still be
     * the three good corners.
     */
    const holed = "v 0 0 0\nv oops 0 0\nv 1 0 0\nv 0 1 0\nf 1 3 4\n";
    const v = ok(readObj(holed));
    expect(v.report.skipped.get("v")).toBe(1);
    expect(v.report.triangles).toBe(1);
    expect(v.bodies[0].mesh.verts).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  });

  it("⚠ a face naming the broken vertex is skipped rather than drawn at the origin", () => {
    const holed = "v 0 0 0\nv oops 0 0\nv 1 0 0\nf 1 2 3\n";
    const v = ok(readObj(holed));
    expect(v.report.triangles).toBe(0);
    expect(v.report.skipped.get("f")).toBe(1);
  });

  /* ── how a file is divided into bodies ──────────────────────────────────── */

  it("`o` divides a file into bodies", () => {
    const two = `o first\n${OBJ_CUBE}\no second\n${OBJ_CUBE.replace(/^f (.*)$/gm, (_, s: string) =>
      `f ${s.split(" ").map((n) => Number(n) + 8).join(" ")}`)}`;
    const v = ok(readObj(two));
    expect(v.bodies.map((b) => b.name)).toEqual(["first", "second"]);
    expect(v.report.triangles).toBe(24);
  });

  it("⚠⚠ `g` divides a file ONLY when it has no `o` at all", () => {
    /**
     * Both halves are real files on this disk. SteamVR's render models group with
     * `g default` and never write an `o`, so splitting on `o` alone loses their
     * structure. `pico_4_controller_left.obj` writes eight `o` records EACH
     * FOLLOWED BY `g Default`, so splitting on both gives sixteen bodies, eight
     * of them empty.
     */
    const onlyG = `g alpha\n${OBJ_CUBE}`;
    expect(ok(readObj(onlyG)).bodies.map((b) => b.name)).toEqual(["alpha"]);

    const both = `o thing\ng Default\n${OBJ_CUBE}`;
    const v = ok(readObj(both));
    expect(v.bodies.map((b) => b.name)).toEqual(["thing"]);
    expect(v.report.triangles).toBe(12);
  });

  /* ── refusals and the census ────────────────────────────────────────────── */

  it("⛔ a file with NO vertex list is refused — which is what stops the decoy", () => {
    // ⚠ `.obj` is also a COFF compiled object, and 28 of the 366 `.obj` files on
    // this disk are exactly that. Decoded as text they are a stream of tokens
    // that the census would otherwise report as unsupported records — a
    // successful import of nothing.
    expect(readObj("\u0000\u0001L\u0001\u0004\u0000garbage\u0000\u0000").ok).toBe(false);
    expect(readObj("").ok).toBe(false);
    expect(readObj("mtllib a.mtl\nusemtl b\n").ok).toBe(false);
  });

  it("⚠ vertices with NO faces are NOT a refusal — that is a point cloud", () => {
    // §6.3: unbuilt is not the same as refused. The honest answer is the empty
    // census, not a claim the file is the wrong format.
    const cloud = ok(readObj("v 0 0 0\nv 1 0 0\np 1\np 2\n"));
    expect(cloud.bodies).toEqual([]);
    expect(cloud.report.unsupported.get("p")).toBe(2);
    expect(cloud.report.lost).toEqual([]);
  });

  it("names every record it cannot carry, by the file's OWN keyword", () => {
    const rich = [
      "mtllib cube.mtl",
      ...CORNERS.map((c) => `v ${c.join(" ")}`),
      "usemtl shiny",
      "s 1",
      "l 1 2 3",
      "curv 0 1 1 2",
      ...FACES.map((f) => `f ${f.map((i) => i + 1).join(" ")}`),
    ].join("\n");
    const v = ok(readObj(rich));
    expect([...v.report.unsupported.entries()].sort()).toEqual([
      ["curv", 1],
      ["l", 1],
      ["mtllib", 1],
      ["usemtl", 1],
    ]);
    // ⚠ `s` is a smoothing group — a shading instruction, not geometry that went
    // missing — and a channel that fires on every file stops being read.
    expect(v.report.unsupported.has("s")).toBe(false);
    expect(v.report.triangles).toBe(12);
  });

  it("⚠ a comment mid-line, and a line continuation", () => {
    const awkward = "v 0 0 0 # origin\nv 1 0 \\\n 0\nv 0 1 0\nf 1 2 3\n";
    const v = ok(readObj(awkward));
    expect(v.report.triangles).toBe(1);
    expect(v.bodies[0].mesh.verts).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  });

  it("⚠ CRLF", () => {
    expect(ok(readObj(OBJ_CUBE.replace(/\n/g, "\r\n"))).report.triangles).toBe(12);
  });

  it("⚠ no trailing newline on the last line — which is how Inkscape writes them", () => {
    // `inkscape-poly3d-cube.obj` on this disk ends mid-record with no newline.
    expect(ok(readObj(OBJ_CUBE.trimEnd())).report.triangles).toBe(12);
  });
});

describe("⚠⚠ does the body CLOSE — the question §16.16 conditions mesh import on", () => {
  /**
   * spec.md §16.16: *"an imported mesh has no history and often is not manifold,
   * so it is a second-class object that cannot take part in booleans, and is
   * worth shipping only alongside a clear account of that."* This is the account.
   *
   * ⚠⚠ **Answered on the EXACT-WELDED positions, not on the index list.** STL is
   * soup: no edge in any STL ever written is shared by index, so an index-based
   * check would report every STL on earth as open and say nothing. The weld here
   * is the same one `boolean.ts`'s `toMesh` performs on the way into the kernel,
   * so this number predicts what the kernel will say rather than being a rival
   * opinion beside it.
   */
  it("a closed cube closes, in both formats and both encodings", () => {
    for (const v of [
      ok(readStl(binaryStl({}))),
      ok(readStl(utf8(asciiStl()))),
      ok(readObj(OBJ_CUBE)),
    ]) {
      expect(v.report.openEdges).toBe(0);
      expect(v.bodies.map((b) => b.closed)).toEqual([true]);
      expect(lostKinds(v)).not.toContain("openEdges");
    }
  });

  it("⛔ a cube MISSING ONE FACE is a surface, and says how many edges are open", () => {
    // ⚠ Removing one of the twelve triangles opens three edges — and the signed
    // volume is STILL about right, which is exactly why the volume test cannot
    // stand in for this one. A mesh with a hole integrates to nearly the right
    // number and is unprintable.
    const holed = ok(readStl(binaryStl({ faces: FACES.slice(1) })));
    expect(holed.report.triangles).toBe(11);
    expect(holed.report.openEdges).toBe(3);
    expect(holed.bodies[0].closed).toBe(false);
    expect(holed.report.lost).toContainEqual({ kind: "openEdges", count: 3 });
  });

  it("⚠ the check is UNDIRECTED — a reversed facet is a winding fault, not a hole", () => {
    // Two different findings, and conflating them would report a hole where
    // there is none. The reversal is `normalsDisagreeing`'s business.
    const reversed = FACES.map((f, i) => (i === 0 ? ([f[0], f[2], f[1]] as [number, number, number]) : f));
    const v = ok(readStl(binaryStl({ faces: reversed })));
    expect(v.report.openEdges).toBe(0);
    expect(v.bodies[0].closed).toBe(true);
  });
});

describe("both formats say what a mesh cannot carry", () => {
  it("names the parametric history and the missing unit, once each", () => {
    for (const v of [ok(readStl(binaryStl({}))), ok(readObj(OBJ_CUBE))]) {
      expect(lostKinds(v)).toContain("parametric");
      expect(lostKinds(v)).toContain("noUnits");
    }
  });

  it("⚠ and says NOTHING was lost when nothing was read", () => {
    // A report that fires on an empty file is one a drafter learns to skip.
    expect(ok(readStl(binaryStl({ faces: [] }))).report.lost).toEqual([]);
  });
});

/* ════════════════════════════════════════════════════════════════════════════
 * ROUND TRIP — through Draft's own writer, and the weakest thing here
 *
 * ⚠⚠ These pin the two halves of Draft together and establish nothing about
 * whether either half is right. Read them as "the reader and the writer agree",
 * which is exactly as much as they say.
 * ════════════════════════════════════════════════════════════════════════════ */

const BOX: SolidPrimitive = { kind: "box", length: 10, width: 6, height: 4 };

function withBox(...more: SolidEntity[]): Drawing {
  const d = new Drawing("d", "test");
  const solid = (id: string, at = pt(0, 0)): SolidEntity => ({
    id,
    type: "solid",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    at,
    rotation: 0,
    primitive: BOX,
  });
  d.addMany([solid("A"), ...more]);
  return d;
}

describe("read back what Draft wrote", () => {
  it("STL: twelve triangles out, twelve in, and the box's own volume", () => {
    const written = exportStl(withBox());
    const v = ok(readStl(utf8(written.text)));
    expect(v.report.triangles).toBe(written.report.triangles);
    expect(volumeOf(allOf(v))).toBeCloseTo(10 * 6 * 4, 5);
    expect(v.bodies.map((b) => b.name)).toEqual(["test"]);
  });

  it("⚠ STL is SOUP: 36 vertices for 8 corners, and Draft does not weld them", () => {
    // `stepImport.ts`'s rule — the weld belongs at the boundary. What is stored
    // is what the file said, and the report is what tells a drafter which it is.
    const v = ok(readStl(utf8(exportStl(withBox()).text)));
    expect(v.report.vertices).toBe(36);
    expect(v.report.distinctPositions).toBe(8);
  });

  it("⚠ nothing Draft writes ever contradicts itself about a normal", () => {
    // ⚠⚠ Which is precisely why the round trip cannot test that path, and why
    // the contradiction fixture above is hand-written.
    const v = ok(readStl(utf8(exportStl(withBox()).text)));
    expect(v.report.normalsDisagreeing).toBe(0);
    expect(v.report.normalsZero).toBe(0);
  });

  it("OBJ: six quads out, twelve triangles in, eight vertices throughout", () => {
    const written = exportObj(withBox());
    const v = ok(readObj(written.text));
    expect(v.report.triangles).toBe(written.report.triangles);
    expect(v.report.vertices).toBe(8);
    expect(volumeOf(allOf(v))).toBeCloseTo(10 * 6 * 4, 5);
  });

  it("OBJ: one body per `o solid-<id>`, named as the writer named it", () => {
    const solid = (id: string): SolidEntity => ({
      id,
      type: "solid",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      at: pt(100, 0),
      rotation: 0,
      primitive: BOX,
    });
    const v = ok(readObj(exportObj(withBox(solid("B"))).text));
    expect(v.bodies.map((b) => b.name)).toEqual(["solid-A", "solid-B"]);
    expect(v.report.triangles).toBe(24);
  });

  it("a curved body survives both formats to the same volume", () => {
    const d = new Drawing("d", "test");
    d.addMany([
      {
        id: "C",
        type: "solid",
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        at: pt(0, 0),
        rotation: 0,
        primitive: { kind: "cylinder", radius: 5, height: 10 },
      } as SolidEntity,
    ]);
    const fromStl = volumeOf(allOf(ok(readStl(utf8(exportStl(d).text)))));
    const fromObj = volumeOf(allOf(ok(readObj(exportObj(d).text))));
    expect(fromStl).toBeCloseTo(fromObj, 6);
    // ⚠ And UNDER the true cylinder, which is §16.9's honest direction.
    expect(fromStl).toBeLessThan(Math.PI * 25 * 10);
    expect(fromStl).toBeGreaterThan(Math.PI * 25 * 10 * 0.99);
  });
});
