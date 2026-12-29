import type { ImportedParams, MeshCache } from "../engine/scene/solid";
import { meshFaces } from "../engine/scene/solid";
import { planOfBody } from "../engine/scene/boolean";
import type { Point3 } from "../engine/geometry/plane";
import { DEFAULT_APPEARANCE, type SolidEntity } from "../engine/scene/entity";
import type { Material } from "../engine/scene/material";
import { Reader } from "./convert/reader";

/**
 * STL and OBJ import (spec.md §13.2, §16.16).
 *
 * ⚠⚠ **Draft has WRITTEN both of these since `engine/export/mesh.ts` shipped and
 * has never read one.** `sniff.ts` names all three formats — `stl`, `stl-binary`
 * and `obj` — and `importExtensionFor` answered `null` for every one of them, so
 * a drafter handed the file their own copy of Draft had just written was told
 * Draft could not read it. This is the other half.
 *
 * ## ⚠⚠ THE ORACLE, AND WHAT IT IS NOT
 *
 * The brief for this module said there was *"not a single `.stl` or `.obj` file
 * on this machine"* and that a round trip through Draft's own writer was
 * therefore the only test available. **That was measured with `find / -xdev`,
 * and `/var` is a different device from `/`** — so the sweep stopped at the
 * mount and never reached `/var/home`. There are eleven real STL meshes and 336
 * real Wavefront OBJ files on this disk. A curated set of them lives in
 * `~/Dev/Test files/Mesh/` with its provenance, and `meshRealFiles.test.ts`
 * reads them.
 *
 * ⚠ That matters because a round trip is the weakest test there is: the reader
 * and the writer can be wrong in the same direction and agree perfectly, and a
 * field the WRITER drops vanishes from both sides. Three things this module gets
 * right were invisible to the round trip and came from the real files — an
 * unnamed `solid`, a binary header that is a Windows path rather than the word
 * `solid`, and clockwise quads whose signed volume is negative.
 *
 * ## ⚠⚠ THE WINDING DECIDES, AND THE STORED NORMAL IS ONLY REPORTED
 *
 * An STL facet says which way it faces TWICE — once as a stored normal and once
 * as the order of its three vertices — and a real file can contradict itself.
 * Draft keeps the **winding**, for three reasons and not one:
 *
 * 1. `MeshCache` has nowhere to put a per-facet normal, so a normal that
 *    disagreed could not be honoured even if it were believed. The choice is
 *    between using the winding and rewriting the winding to match the normal.
 * 2. Rewriting is the dangerous half. Flipping the facets that disagree would
 *    leave a mesh wound inconsistently — neighbouring triangles facing opposite
 *    ways, which is worse than either interpretation and is what a slicer
 *    rejects. Flipping ALL of them when all disagree would trust the field that
 *    exporters get wrong far more often than they get the winding wrong: a zero
 *    normal is so common it is nearly a convention.
 * 3. Draft's own writer derives the normal from the winding, so on a file Draft
 *    produced the two can never disagree — which is exactly why a round trip is
 *    blind to this and why the decision is recorded rather than inferred.
 *
 * ⚠ **It is REPORTED.** A file whose facets contradict themselves has told Draft
 * two things and had one of them dropped, and §13.2 says a loss is named where
 * it is observable. A zero-length normal is NOT counted as a disagreement: it is
 * the file declining to state one, and nothing is lost by deriving it.
 *
 * ## ⚠ NOTHING IS WELDED HERE
 *
 * STL is soup — every triangle carries its own three vertices, so a cube arrives
 * as 36 vertices for 8 corners. **`stepImport.ts`'s rule applies unchanged:**
 * *"the weld belongs at the BOUNDARY, not here … What Draft STORES is what the
 * file said."* `planOfBody` welds on exact coordinates on its way into the
 * kernel, and `bodyFor` does the same for booleans, so the manifold graph is
 * built where it is needed rather than imposed on the stored body.
 */

/** A body read out of a mesh file, before it becomes an entity. */
export interface MeshBodyRead {
  /**
   * Does this body CLOSE — every edge shared by exactly two triangles?
   *
   * ⚠⚠ **DERIVED, and `stepImport.ts` carries it rather than deriving it.** That
   * looks like a contradiction and is not: `ImportedParams.closed` is documented
   * as *"the FILE's claim, carried rather than derived"* because **STEP makes
   * one** — `CLOSED_SHELL` against `OPEN_SHELL` — and a derivation there would
   * be a second opinion that could disagree with the file.
   *
   * ⚠ **Neither STL nor OBJ says anything at all**, so there is no claim to
   * carry and no opinion to disagree with. Refusing to derive would make every
   * imported STL a surface with no volume — wrong about a watertight printable
   * part, and a worse answer than the arithmetic, which is exactly what
   * "watertight" MEANS for a format with no other way to say it.
   */
  closed: boolean;
  /** The file's own name for it — STL's `solid <name>`, OBJ's `o`/`g` label. */
  name: string;
  mesh: MeshCache;
  /** Triangles in this body. `mesh.tris.length / 3`, stated so nothing derives it twice. */
  triangles: number;
  /** Optional Draft material id attached to this body (e.g. from glTF/USD/FBX). */
  materialId?: string;
}

/**
 * §13.2's loss channels, plus the counts a caller needs to phrase them.
 *
 * ⚠ **No sentences in here, and no `t()`.** This module is a parser, on
 * `io/svgImport.ts`'s rule: it emits identifiers and counts, and
 * `commands/file/importFormats.ts` turns them into the drafter's language. A
 * translator imported into a parser is how a catalogue key ends up describing
 * something the parser stopped doing.
 */
export interface MeshImportReport {
  /** Triangles that became geometry, across every body. */
  triangles: number;
  /** Vertex records stored, across every body. Unwelded — see the header. */
  vertices: number;
  /**
   * How many vertices would remain after an exact weld.
   *
   * ⚠ Reported rather than applied. It is the one number that says whether a
   * file is soup or a surface, and a drafter who is about to run a boolean on an
   * imported STL is the person who needs to know.
   */
  distinctPositions: number;
  /**
   * Facets whose stored normal points the OTHER WAY from their own winding.
   *
   * ⚠ A dot product below zero, not an inequality of components: a normal that
   * is merely imprecise is not a contradiction, and counting those would make
   * this fire on every file that stores single-precision normals.
   */
  normalsDisagreeing: number;
  /** Facets storing a zero-length normal — the file declining to say. Not a loss. */
  normalsZero: number;
  /**
   * Undirected edges NOT shared by exactly two triangles, after an exact weld.
   *
   * ⚠⚠ **The number that decides whether the body is a solid**, and spec.md
   * §16.16 makes it the condition on shipping mesh import at all: *"an imported
   * mesh has no history and often is not manifold, so it is a second-class
   * object that cannot take part in booleans, and is worth shipping only
   * alongside a clear account of that."* Zero here is that account's good case.
   */
  openEdges: number;
  /** The triangle count a binary STL's header declares, or null for a text file. */
  declaredTriangles: number | null;
  /** §13.2's channel for a record that was MALFORMED, keyed by record name. */
  skipped: Map<string, number>;
  /** §13.2's channel for a record Draft cannot REPRESENT, keyed by record name. */
  unsupported: Map<string, number>;
  /** Once-per-file notes, as identifiers the caller maps to sentences. */
  lost: MeshLoss[];
}

/**
 * A once-per-file loss, carrying the numbers its sentence needs.
 *
 * ⚠ A discriminated union rather than bare keys, because two of these are only
 * worth saying with a figure attached — *"the header declares 26,966 triangles
 * and the file holds 12"* is actionable and *"the count disagrees"* is not.
 * `STEP_LOSS`'s flat key list is the right shape for a producer whose sentences
 * take no arguments; this one's do.
 */
export type MeshLoss =
  /** Both formats are triangles. Whatever made the shape did not come with it. */
  | { readonly kind: "parametric" }
  /** Neither format records a unit, so the numbers are bare drawing units. */
  | { readonly kind: "noUnits" }
  /** Facets that contradict themselves — see the header for what Draft did. */
  | { readonly kind: "normalsDisagree"; readonly count: number }
  /**
   * The mesh does not close, so the body has no inside.
   *
   * ⚠ CONDITIONAL, unlike `parametric` and `noUnits`. It describes THIS file
   * rather than the format, and every real mesh in the corpus reports zero — so
   * it is a finding when it fires rather than a line to learn to skip.
   */
  | { readonly kind: "openEdges"; readonly count: number }
  /** A binary STL that stops before the facets its header promised. */
  | { readonly kind: "stlTruncated"; readonly declared: number; readonly found: number }
  /** A binary STL with bytes left over after the facets its header promised. */
  | { readonly kind: "stlTrailing"; readonly bytes: number };

export interface MeshBodies {
  readonly bodies: readonly MeshBodyRead[];
  readonly report: MeshImportReport;
  readonly materials?: readonly Material[];
}

/**
 * Why a file could not be read at all, as an identifier.
 *
 * ⚠ Distinguished from a file that read cleanly and held no triangles, which is
 * NOT a refusal — §6.3's rule that unbuilt is not the same as refused. An empty
 * OBJ is a real thing a drafter can be handed and the honest answer names the
 * census, which the caller has.
 */
export type MeshRefusal =
  /** The bytes are not an STL in either encoding. */
  | { readonly kind: "notStl" }
  /** The bytes are not a Wavefront OBJ. */
  | { readonly kind: "notObj" }
  /**
   * A binary STL that does not contain the facets its header declares.
   *
   * ⚠⚠ **This was a partial READ until the decoy proved it could not be.** See
   * `readStl` for the file that changed it and for why the line is drawn at
   * "are all the declared facets present" rather than at a ratio.
   */
  | { readonly kind: "stlShortOfCount"; readonly declared: number; readonly holds: number };

export type MeshOutcome =
  | { readonly ok: true; readonly value: MeshBodies }
  | { readonly ok: false; readonly refusal: MeshRefusal };

/** A counter map, so no caller writes the get-or-zero dance twice. */
function bump(into: Map<string, number>, what: string, by = 1): void {
  into.set(what, (into.get(what) ?? 0) + by);
}

/** An empty report, so every exit from this module carries the same shape. */
export function emptyMeshReport(): {
  triangles: number;
  vertices: number;
  distinctPositions: number;
  normalsDisagreeing: number;
  normalsZero: number;
  openEdges: number;
  declaredTriangles: number | null;
  skipped: Map<string, number>;
  unsupported: Map<string, number>;
  lost: MeshLoss[];
} {
  return {
    triangles: 0,
    vertices: 0,
    distinctPositions: 0,
    normalsDisagreeing: 0,
    normalsZero: 0,
    openEdges: 0,
    declaredTriangles: null,
    skipped: new Map(),
    unsupported: new Map(),
    lost: [],
  };
}

const emptyReport = emptyMeshReport;
function windingNormal(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): [number, number, number] {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}

/**
 * Decode bytes as Latin-1.
 *
 * ⚠ **Latin-1 rather than UTF-8, and deliberately.** Every token either format
 * defines is ASCII; what is not ASCII is a `solid` name or an `o` label, and a
 * lenient UTF-8 decode turns a stray high byte into U+FFFD, which then reads as
 * a legitimate character in a name. One byte in, one code point out, is
 * reversible — which is what lets the binary-STL sniff below look at the same
 * string without being lied to. `convert/reader.ts`'s `ascii()` gives the same
 * reasoning for the same choice.
 */
function latin1(bytes: Uint8Array): string {
  let out = "";
  // Chunked: `String.fromCharCode(...bytes)` on a multi-megabyte mesh overflows
  // the argument list, which is a crash rather than a wrong answer and so would
  // only ever be found by a file big enough — which every real STL is.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return out;
}

/** Bytes for text that is known to be Latin-1 — the inverse of `latin1`. */
export function latin1Bytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

/**
 * Does this look like an ASCII STL?
 *
 * ⚠⚠ **`solid` ALONE IS NOT ENOUGH, and `solid` is not required either.** Both
 * halves are real files on this disk. A binary STL is eighty bytes of anything
 * followed by a count, and writers put a filename there — `C:\TR12J_OCC.stl` —
 * so a header beginning `solid` is a documented trap. Going the other way,
 * the reference kernel writes `solid` with **no name at all**, so the test cannot look
 * for a name either. What settles it is the facet grammar.
 */
function looksAsciiStl(head: string): boolean {
  return /^\s*solid\b/.test(head) && /\bfacet\s+normal\b/i.test(head);
}

/**
 * Read an STL, in either encoding.
 *
 * `file` is carried only so a caller can name it; nothing here reads it.
 */
export function readStl(bytes: Uint8Array): MeshOutcome {
  const reader = new Reader(bytes);
  const declared = reader.u32(80);

  /**
   * ⚠⚠ **THE ARITHMETIC IS TRIED FIRST, ahead of the word `solid`.** A binary
   * STL has no magic number, so the only thing that identifies one is that its
   * length is exactly `84 + 50n` for the `n` its header states — and that test
   * is specific enough to beat a header that happens to spell `solid`, which is
   * the documented way to write an unreadable STL. `sniff.ts` runs the same
   * arithmetic and runs it LAST, for a different reason: there it is competing
   * against every other format, where here it is competing only against ASCII.
   */
  if (declared !== null && bytes.length === 84 + declared * 50) {
    return readBinaryStl(reader, declared, 0);
  }

  const head = latin1(bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (looksAsciiStl(head)) return readAsciiStl(latin1(bytes));

  /**
   * ## ⛔⛔ NEITHER SHAPE FITS, AND THE LINE IS *ARE ALL THE DECLARED FACETS THERE*
   *
   * This started out as a rescue: read whatever facets the file holds, report the
   * shortfall, and let the drafter keep the geometry rather than lose it to a
   * damaged tail. **A real file off this disk shows why that cannot stand.**
   *
   * `authroot.stl` is a **Microsoft Certificate Trust List** — DER-encoded
   * PKCS#7, vendored in a Rust crate's test data, and `.stl` is its extension as
   * much as it is a mesh's. Its bytes 80..84 read as **171,409,921 facets** and
   * the file holds 3,303 of them. The rescue read it: **3,191 triangles, 1,540 of
   * them with normals contradicting their winding, 68 degenerate, 44 with
   * coordinates that were not numbers** — a body, drawable, entirely imaginary.
   * ⚠ `trimesh` does not refuse it either; it returns an empty mesh. **Nothing
   * about the output says it is nonsense, which is the failure mode that matters.**
   *
   * ⚠⚠ **The line drawn here needs no ratio and no tolerance.** A file LONGER
   * than its header promises still contains every facet it declares — that is
   * padding, and the geometry is all there, so it is read and the spare bytes are
   * reported. A file SHORTER than its header promises does not contain what it
   * says it does, and Draft cannot tell a truncated mesh from a file that was
   * never one. **It is refused, naming both numbers**, so the drafter is told
   * their file is damaged instead of being handed a fraction of it.
   *
   * ⚠ Guarded on the count being non-zero: `84 + 50 × 0` is the empty binary STL,
   * which the exact arithmetic above already answered.
   */
  if (declared !== null && declared > 0 && bytes.length > 84) {
    const holds = Math.floor((bytes.length - 84) / 50);
    if (holds < declared) {
      return { ok: false, refusal: { kind: "stlShortOfCount", declared, holds } };
    }
    return readBinaryStl(reader, declared, holds);
  }

  return { ok: false, refusal: { kind: "notStl" } };
}

/**
 * Binary STL: 80 bytes of header, a `uint32` count, then 50 bytes per facet —
 * twelve `float32` (a normal and three vertices) and a `uint16`.
 *
 * `available` is 0 when the length arithmetic agreed exactly, and otherwise the
 * facet count the file can hold — which `readStl` has already established is at
 * least the declared one. **A file that holds fewer never reaches here.**
 */
function readBinaryStl(reader: Reader, declared: number, available: number): MeshOutcome {
  const report = emptyReport();
  report.declaredTriangles = declared;

  if (available !== 0) {
    /**
     * ⚠⚠ **SUBTRACTION, not a comparison of facet counts.** This first read
     * `available > declared`, and `available` is a FLOOR — so seventeen spare
     * bytes, which is less than one facet, made the two counts equal and the
     * padding went unreported. The question is how many bytes are left over, and
     * the only honest way to ask it is to ask it.
     */
    const over = reader.length - (84 + declared * 50);
    if (over > 0) report.lost.push({ kind: "stlTrailing", bytes: over });
  }
  const count = declared;

  const verts: number[] = [];
  const tris: number[] = [];
  /**
   * ⚠ The attribute `uint16` is a COLOR in the two conventions that use it
   * (VisCAM sets bit 15, Materialise clears it) and zero everywhere else. Draft
   * has nowhere to put a per-facet color, so a non-zero one is a loss — and
   * counting only the non-zero ones keeps the channel quiet on the ordinary file.
   */
  let colored = 0;

  for (let i = 0; i < count; i++) {
    const at = 84 + i * 50;
    const f: number[] = [];
    let short = false;
    for (let k = 0; k < 12; k++) {
      const v = reader.f32(at + k * 4);
      if (v === null) {
        short = true;
        break;
      }
      f.push(v);
    }
    if (short) {
      /**
       * ⚠⚠ **UNREACHABLE BY ANY FILE, and kept anyway.** `readStl` refuses a file
       * that cannot hold every declared facet, so the loop cannot run off the end
       * — this is the guard against `readBinaryStl` being called wrongly from
       * somewhere else later, not against a file. It reports rather than throwing
       * so that the facets already read survive the mistake.
       */
      report.lost.push({ kind: "stlTruncated", declared, found: i });
      break;
    }
    if (!f.every(Number.isFinite)) {
      // NaN or Infinity in a coordinate. `Number.isFinite` rather than a range
      // test: an infinite vertex makes every bound in the drawing infinite.
      bump(report.skipped, "facet");
      continue;
    }
    if ((reader.u16(at + 48) ?? 0) !== 0) colored++;
    appendFacet(f.slice(0, 3), f.slice(3), verts, tris, report);
  }

  if (colored > 0) bump(report.unsupported, "facet color", colored);
  return finish([{ name: "", mesh: { verts, tris }, triangles: tris.length / 3, closed: false }], report);
}

/**
 * ASCII STL.
 *
 * ⚠ Parsed by TOKEN rather than by line, and that is what makes the awkward
 * files work. The reference kernel writes `facet normal` followed by two spaces,
 * indents every record, and ends its lines with whatever the writing platform used
 * — none of which a line-shaped grammar survives without a rule per writer.
 */
function readAsciiStl(text: string): MeshOutcome {
  const report = emptyReport();
  const bodies: MeshBodyRead[] = [];

  let verts: number[] = [];
  let tris: number[] = [];
  let name = "";
  let open = false;

  const close = (): void => {
    if (!open) return;
    bodies.push({ name, mesh: { verts, tris }, triangles: tris.length / 3, closed: false });
    verts = [];
    tris = [];
    name = "";
    open = false;
  };

  // ⚠ `\r` is in the separator class, so a CRLF file needs no normalising pass —
  // and neither does the lone-CR file an old Mac tool still writes.
  const lines = text.split(/\r\n|\n|\r/);
  let normal: number[] | null = null;
  let loop: number[] = [];
  let inLoop = false;

  for (const raw of lines) {
    const tokens = raw.trim().split(/\s+/);
    const word = tokens[0].toLowerCase();
    if (word === "") continue;

    if (word === "solid") {
      close();
      // Everything after the keyword, verbatim — a name may hold spaces, and
      // the reference kernel writes the keyword with nothing after it at all.
      name = tokens.slice(1).join(" ");
      open = true;
    } else if (word === "endsolid") {
      close();
    } else if (word === "facet") {
      // `facet normal nx ny nz`. A facet with no normal at all is legal enough
      // to read: the winding is what Draft keeps anyway.
      const n = tokens.slice(2).map(Number);
      normal = n.length === 3 && n.every(Number.isFinite) ? n : null;
    } else if (word === "outer") {
      inLoop = true;
      loop = [];
    } else if (word === "vertex" && inLoop) {
      const v = tokens.slice(1, 4).map(Number);
      if (v.length === 3 && v.every(Number.isFinite)) loop.push(...v);
      else loop.push(NaN, NaN, NaN);
    } else if (word === "endloop") {
      inLoop = false;
      if (loop.length < 9 || loop.some((n) => !Number.isFinite(n))) {
        bump(report.skipped, "facet");
      } else {
        if (!open) {
          // A facet before any `solid`. Kept rather than dropped: the geometry
          // is there and a header is not what makes it real.
          open = true;
        }
        /**
         * ⚠ A loop with more than three vertices is not legal STL and exists
         * anyway. Fanned, which is exact for a planar polygon and the same
         * triangulation `exportObj`'s reader-side twin uses — and counted, since
         * a non-planar loop is not recovered exactly and the drafter should know
         * the file was not the format it claimed.
         */
        const corners = loop.length / 3;
        if (corners > 3) bump(report.unsupported, "facet with more than three vertices");
        for (let i = 1; i + 1 < corners; i++) {
          appendFacet(
            normal,
            [...loop.slice(0, 3), ...loop.slice(i * 3, i * 3 + 3), ...loop.slice((i + 1) * 3, (i + 1) * 3 + 3)],
            verts,
            tris,
            report,
          );
        }
      }
      normal = null;
      loop = [];
    }
  }
  close();

  return finish(bodies, report);
}

/**
 * Is this triangle real, and does its stored normal agree with its winding?
 *
 * ⚠⚠ **Shared by both formats on purpose, and it is the whole of this module's
 * judgement.** Two copies of it is how an ASCII STL, a binary STL and an OBJ
 * come to be read three slightly different ways.
 *
 * ⚠ It does NOT store anything, which is the split that matters: STL carries its
 * own three vertices per triangle and OBJ indexes into a shared list, so where
 * the coordinates GO is the one thing the two formats genuinely disagree about.
 */
export function facetIsReal(
  normal: number[] | null,
  tri: readonly number[],
  report: { normalsDisagreeing: number; normalsZero: number; skipped: Map<string, number> },
): boolean {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = tri;
  const [wx, wy, wz] = windingNormal(ax, ay, az, bx, by, bz, cx, cy, cz);

  if (wx === 0 && wy === 0 && wz === 0) {
    // Three collinear or coincident points. It is not a triangle, it has no
    // area, and a slicer rejects the mesh that contains it.
    bump(report.skipped, "degenerate facet");
    return false;
  }

  if (normal) {
    const len = Math.hypot(normal[0], normal[1], normal[2]);
    if (len === 0) report.normalsZero++;
    else if (normal[0] * wx + normal[1] * wy + normal[2] * wz < 0) report.normalsDisagreeing++;
  }
  return true;
}

/**
 * One STL facet into the arrays — three fresh vertices, because that is what the
 * file holds.
 *
 * ⚠ STL is soup by construction: nothing in the format says two triangles meet,
 * so there is no shared vertex to preserve and inventing one would be a weld this
 * module has already argued belongs at the boundary.
 */
function appendFacet(
  normal: number[] | null,
  tri: number[],
  verts: number[],
  tris: number[],
  report: { normalsDisagreeing: number; normalsZero: number; skipped: Map<string, number> },
): void {
  if (!facetIsReal(normal, tri, report)) return;
  const base = verts.length / 3;
  verts.push(...tri);
  tris.push(base, base + 1, base + 2);
}

/**
 * Edges of a body not shared by exactly two triangles, after an EXACT weld.
 *
 * ⚠⚠ **The weld is by written coordinate, not by index**, and it has to be: STL
 * is soup, so every triangle carries its own corners and NO edge is shared by
 * index in any STL ever written. Keying on the position is what makes the
 * question answerable at all — and it is the same exact-coordinate weld
 * `boolean.ts`'s `toMesh` performs on the way into the kernel, so this number
 * predicts what the kernel will say rather than offering a rival opinion.
 *
 * ⚠ Undirected: an edge used once each way by two triangles is closed, and an
 * edge used the SAME way twice is a winding fault rather than a hole. Both are
 * counted here as "shared by two", because this is a question about holes and
 * `normalsDisagreeing` is where the winding is reported.
 *
 * ⚠ Exported for `threeDmImport.ts`, whose `Mesh` objects are the third format
 * that arrives as a mesh with no claim to carry: one weld, one answer.
 */
export function openEdgesOf(mesh: MeshCache): number {
  const key = (a: number, b: number): string => {
    const at = (v: number): string =>
      `${mesh.verts[v * 3]},${mesh.verts[v * 3 + 1]},${mesh.verts[v * 3 + 2]}`;
    const [x, y] = [at(a), at(b)].sort();
    return `${x}|${y}`;
  };
  const uses = new Map<string, number>();
  for (let i = 0; i + 2 < mesh.tris.length; i += 3) {
    const t = [mesh.tris[i], mesh.tris[i + 1], mesh.tris[i + 2]];
    for (let e = 0; e < 3; e++) {
      const k = key(t[e], t[(e + 1) % 3]);
      uses.set(k, (uses.get(k) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const n of uses.values()) if (n !== 2) open++;
  return open;
}

/** Total the per-body figures and drop the bodies that hold nothing. */
export function finalizeMeshBodies(
  bodies: MeshBodyRead[],
  report: ReturnType<typeof emptyMeshReport>,
  materials?: readonly Material[],
): MeshOutcome {
  /**
   * ⚠⚠ **A BODY WITH NO TRIANGLES IS NOT A BODY** — `stepImport.ts`'s rule, and
   * it is load-bearing here for a reason that file did not have: a `.obj` with
   * eight `o` records each followed by `g Default` would otherwise produce eight
   * empty bodies beside the eight real ones, and every one of them would draw
   * nothing.
   */
  const kept = bodies.filter((b) => b.triangles > 0);
  const positions = new Set<string>();
  for (const b of kept) {
    report.triangles += b.triangles;
    report.vertices += b.mesh.verts.length / 3;
    for (let i = 0; i + 2 < b.mesh.verts.length; i += 3) {
      positions.add(`${b.mesh.verts[i]},${b.mesh.verts[i + 1]},${b.mesh.verts[i + 2]}`);
    }
    const open = openEdgesOf(b.mesh);
    b.closed = open === 0;
    report.openEdges += open;
  }
  report.distinctPositions = positions.size;
  if (report.normalsDisagreeing > 0) {
    report.lost.push({ kind: "normalsDisagree", count: report.normalsDisagreeing });
  }
  if (report.openEdges > 0) report.lost.push({ kind: "openEdges", count: report.openEdges });
  if (report.triangles > 0) {
    report.lost.push({ kind: "parametric" }, { kind: "noUnits" });
  }
  return {
    ok: true,
    value: {
      bodies: kept,
      report,
      ...(materials && materials.length > 0 ? { materials } : {}),
    },
  };
}

const finish = finalizeMeshBodies;

/**
 * Wavefront OBJ.
 *
 * ⚠⚠ **`o` starts a body; `g` starts one ONLY when the file has no `o` at all.**
 * Decided by a scan of the file before the parse, and every alternative is wrong
 * on a real file from this disk:
 *
 * - **Splitting on `o` alone** loses the structure of every SteamVR render model,
 *   which groups with `g default` and never writes an `o`.
 * - **Splitting on both** turns `pico_4_controller_left.obj` — eight `o` records,
 *   each immediately followed by `g Default` — into sixteen bodies, eight of them
 *   empty.
 * - **Splitting on neither** is one body per file, which is what STL does and is
 *   the reason OBJ is worth having beside it.
 *
 * ⚠ The scan is the cost of getting this right, and it is one pass over lines
 * that are already in memory.
 */
export function readObj(text: string): MeshOutcome {
  const report = emptyReport();
  const lines = joinContinuations(text).split(/\r\n|\n|\r/);

  // The pre-scan. `^o\s` rather than a trim-and-split, because this runs over
  // every line of a million-byte file and only needs to know whether one exists.
  const hasObjects = lines.some((l) => /^\s*o\s/.test(l));

  /** Every `v` in the file, in one list — OBJ's indices are FILE-wide. */
  const px: number[] = [];
  const py: number[] = [];
  const pz: number[] = [];

  const bodies: MeshBodyRead[] = [];
  let verts: number[] = [];
  let tris: number[] = [];
  let name = "";
  /**
   * ⛔⛔ **THE FILE'S SHARED VERTEX LIST IS KEPT, and the first version of this
   * function threw it away.** Every face pushed three fresh vertices, so a cube
   * that arrived as 8 vertices and 6 quads was stored as 36 vertices and 12
   * triangles — **the one thing OBJ has that STL does not, discarded on the way
   * in, by a reader whose header argues at length that nothing should be welded.**
   *
   * ⚠ It read as correct everywhere it was looked at: `distinctPositions` counts
   * POSITIONS and still said 8, the volume was right, and every independent
   * fixture passed. **The round trip is what caught it** — the writer welds, and
   * comparing the two halves is the only place the loss was a visible number.
   *
   * ⚠ Per BODY rather than per file, because each body is its own `MeshCache`
   * with its own local indices. A vertex used by two `o` records appears in both,
   * which is the format being flattened and not a weld being undone.
   */
  let local = new Map<number, number>();

  const close = (): void => {
    bodies.push({ name, mesh: { verts, tris }, triangles: tris.length / 3, closed: false });
    verts = [];
    tris = [];
    local = new Map();
  };

  /** This body's index for a file vertex, appending it the first time. */
  const vertexAt = (at: number): number => {
    const found = local.get(at);
    if (found !== undefined) return found;
    const id = verts.length / 3;
    verts.push(px[at], py[at], pz[at]);
    local.set(at, id);
    return id;
  };

  for (const raw of lines) {
    const hash = raw.indexOf("#");
    const body = (hash >= 0 ? raw.slice(0, hash) : raw).trim();
    if (body === "") continue;
    const tokens = body.split(/\s+/);
    const word = tokens[0];

    if (word === "v") {
      const n = tokens.slice(1, 4).map(Number);
      if (n.length === 3 && n.every(Number.isFinite)) {
        px.push(n[0]);
        py.push(n[1]);
        pz.push(n[2]);
      } else {
        /**
         * ⚠⚠ **A BROKEN `v` STILL TAKES ITS INDEX.** Dropping it would shift
         * every face index after it by one and silently redraw the whole file —
         * the exact failure `exportObj`'s note about one-based indices describes,
         * arriving from the other direction. It is pushed as a hole that no face
         * may use.
         */
        px.push(NaN);
        py.push(NaN);
        pz.push(NaN);
        bump(report.skipped, "v");
      }
      continue;
    }

    if (word === "o" || (word === "g" && !hasObjects)) {
      close();
      name = tokens.slice(1).join(" ");
      continue;
    }

    if (word === "f") {
      const idx: number[] = [];
      let broken = false;
      for (const ref of tokens.slice(1)) {
        // `v`, `v/vt`, `v//vn` and `v/vt/vn` all put the vertex first, which is
        // the only one of the three Draft keeps.
        const first = Number(ref.split("/")[0]);
        if (!Number.isInteger(first) || first === 0) {
          broken = true;
          break;
        }
        /**
         * ⚠ **A NEGATIVE INDEX IS RELATIVE TO THE END**, counted at the point the
         * face appears — `-1` is the most recent `v`. Resolved here rather than
         * afterwards, because "the most recent" changes as the file is read and a
         * second pass would resolve every one of them against the final count.
         *
         * ⚠ Nothing on this disk uses one. It is in the format and it is a
         * hand-written fixture only, which the corpus note records.
         */
        const at = first > 0 ? first - 1 : px.length + first;
        if (at < 0 || at >= px.length || !Number.isFinite(px[at])) {
          broken = true;
          break;
        }
        idx.push(at);
      }
      if (broken || idx.length < 3) {
        bump(report.skipped, "f");
        continue;
      }
      // Fanned from the first corner, exactly as `exportObj` writes quads and
      // `toMesh` reads them back — one triangulation, so the two cannot disagree.
      for (let i = 1; i + 1 < idx.length; i++) {
        const corners = [idx[0], idx[i], idx[i + 1]];
        // ⚠ Checked on the COORDINATES and stored as INDICES. A degenerate
        // triangle in an OBJ is three indices naming points that are collinear,
        // which the shared list makes easy to write by accident.
        if (!facetIsReal(null, corners.flatMap((a) => [px[a], py[a], pz[a]]), report)) continue;
        tris.push(...corners.map(vertexAt));
      }
      continue;
    }

    /**
     * ⚠⚠ **EVERYTHING ELSE IS REPORTED BY ITS OWN KEYWORD, untranslated.**
     * `vn`, `vt`, `usemtl`, `mtllib`, `l` and `p` are the words in the drafter's
     * file, and `svgImport.ts` settled the rule for exactly this: identity stays
     * in `io/` and display is the caller's. A normal or a texture coordinate is
     * a real loss — the file holds it and Draft does not — and `l` and `p` are
     * geometry this MESH reader is not the right door for.
     */
    if (word === "s" || word === "g") {
      // ⚠ Not reported. `s` is a smoothing group and `g` here is a grouping the
      // body split already accounted for; neither is geometry that went missing,
      // and a channel that fires on every file is one a drafter stops reading.
      continue;
    }
    bump(report.unsupported, word);
  }
  close();

  /**
   * ⚠⚠ **NO `v` AT ALL IS A REFUSAL, and this is the line that stops the decoy.**
   * `.obj` is also the extension of a COFF compiled object file, and 28 of the
   * 366 `.obj` files on this disk are exactly that. Decoded as text they produce
   * a stream of tokens that the census channel would happily report as
   * unsupported records — *"Not imported: ÿþ (3)"* — which is a successful import
   * of nothing. A file with no vertex list is not a Wavefront OBJ.
   *
   * ⚠ Vertices WITHOUT faces are NOT refused: that is a point cloud, which is a
   * real file a drafter can be handed, and the honest answer is the empty census
   * the caller already prints rather than a claim the file is the wrong format.
   */
  if (px.length === 0) return { ok: false, refusal: { kind: "notObj" } };
  return finish(bodies, report);
}

/**
 * OBJ's line continuation: a trailing backslash joins the next line.
 *
 * ⚠ Real, and rare enough that no file in the corpus has one — which is why it
 * is here rather than discovered later by the file that does.
 */
function joinContinuations(text: string): string {
  return text.includes("\\") ? text.replace(/\\[ \t]*(\r\n|\n|\r)/g, " ") : text;
}

/**
 * The bodies as entities a drawing can hold — `stepImport.ts`'s `entitiesFor`,
 * for the other two formats that arrive as a mesh.
 *
 * ⚠ **At the FILE's own coordinates**, for the reason that function gives: a
 * part exported at (300, 40) in its own model lands there.
 *
 * ⚠⚠ **`closed` is DERIVED from the mesh**, which is the opposite of what
 * `stepImport.ts` does and is right for the opposite reason: STEP states which
 * it has and these two formats state nothing. See `MeshBodyRead.closed`.
 *
 * ⛔ **This paragraph said `closed` is FALSE, always, and argued for it** —
 * *"deriving it here would be Draft's opinion wearing the file's clothes"*. The
 * argument is sound about a file that SPOKE and empty about a file that did not:
 * it made every watertight printable STL a surface with no volume, and spec.md
 * §16.16 makes a clear account of exactly that the condition on shipping mesh
 * import at all.
 */
export function meshEntitiesFor(
  bodies: readonly MeshBodyRead[],
  file: string,
  nextId: () => string,
  layerId: string,
): SolidEntity[] {
  const origin: Point3 = { x: 0, y: 0, z: 0 };
  return bodies.map((b) => {
    const primitive: ImportedParams = {
      kind: "imported",
      mesh: b.mesh,
      // ⚠ The plan is projected from the body as STORED, at the identity
      // placement, which is the frame `plan` is defined in. `planOfBody` welds on
      // its way into the kernel, so an STL soup projects without being welded here.
      plan: planOfBody(meshFaces(b.mesh, { x: 0, y: 0 }, 0, 0), origin) ?? [],
      file,
      name: b.name,
      // ⚠ Derived — see `MeshBodyRead.closed` for why that is right HERE and
      // wrong in `stepImport.ts`, which has a file claim to carry instead.
      closed: b.closed,
    };
    return {
      id: nextId(),
      type: "solid",
      layerId,
      ...DEFAULT_APPEARANCE,
      ...(b.materialId ? { material: b.materialId } : {}),
      at: { x: 0, y: 0 },
      rotation: 0,
      primitive,
    } as SolidEntity;
  });
}
