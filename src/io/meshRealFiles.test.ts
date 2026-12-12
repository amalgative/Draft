import { expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see dwgLayerInk.test.ts
import { existsSync, readFileSync } from "node:fs";
import { readObj, readStl, type MeshBodies, type MeshOutcome } from "./meshImport";
import { sniff } from "./convert/sniff";
import { privatePath, withPrivate } from "../testing/privateFixtures";

/**
 * STL and OBJ read from files Draft did not write (spec.md §13.2, §16.16).
 *
 * ## ⛔⛔ THE BRIEF SAID THERE WERE NONE, AND THAT WAS ITS OWN BROKEN PROBE
 *
 * *"There is not a single `.stl` or `.obj` file on this machine. I checked
 * before creating this task."* The check was `find / -xdev`, and on this host
 * **`/var` is device 37 while `/` is device 39** — so `-xdev` stopped at the
 * mount and never entered `/var/home`, where every user file lives. Re-run
 * without the device restriction there are **eleven real STL meshes and 336 real
 * Wavefront OBJ files**, plus two decoy families that wear those extensions and
 * are not meshes at all.
 *
 * ⚠ The consequence was not academic. The brief's reasoning — *"your only ready
 * oracle is a round trip through Draft's own writer"* — is correct about round
 * trips and wrong about the premise, and **three of this reader's decisions were
 * settled by files in this list and could not have been settled without them.**
 *
 * ## ⚠ WHAT THESE ESTABLISH, AND WHAT THEY DO NOT
 *
 * `~/Dev/Test files/Mesh/PROVENANCE.md` names every file and who wrote it. Four
 * STL writers and three OBJ writers, none of them a mechanical CAD program
 * (Fusion included), Blender, Meshlab, Cura or a scanner. **No file here uses a
 * negative `f` index**, which is in the format and is covered only by a
 * hand-written fixture in `meshImport.test.ts`.
 *
 * ## ⚠⚠ THE NUMBERS BELOW WERE CHECKED AGAINST `trimesh`, WHICH IS INDEPENDENT
 *
 * `trimesh` 5.1.0 in a throwaway venv, loaded with `process=False` so it does
 * not silently weld or repair. It agrees with this reader on the triangle count
 * of every one of the seven meshes and on the vertex count of five of them —
 * the two it differs on are explained where they are asserted.
 *
 * ⛔ **And one comparison had to be corrected before it could be believed.**
 * `Trimesh.volume` disagreed with this reader by 0.3% on `steamvr-pico4-left.obj`
 * — which is an OPEN assembly of eight shells. `.volume` is not the divergence
 * integral: it is computed about the mesh centroid, and for a mesh that is not
 * closed the two are different quantities that coincide on closed ones. Summing
 * the divergence integral over **trimesh's own vertices and faces** reproduces
 * this reader's figure to the last digit. *An adjacent quantity is not the
 * quantity*, and it very nearly read as a defect in the reader.
 */

/**
 * ⚠⚠ **Once a literal, and its spelling was not cosmetic.** On this host
 * `/home` is a symlink to `var/home`, so both spellings open the same
 * directory — but `src/fixtureRegistry.test.ts` found fixture roots by scanning
 * test sources for a literal beginning `/home/<login>/Dev`, **so the `/var/home`
 * form this file was first written with was invisible to it**: the corpus went
 * unregistered, and `tools/release.mjs` would have cut a release on a machine
 * without it and reported green. It is a `privatePath` call now, which the scan
 * reads as a declaration, and the scan reads both spellings of home besides.
 */
const CORPUS = privatePath("Mesh/");

/**
 * ⚠⚠ **A visible skip (`withPrivate`), so the absence is VISIBLE.** `if (!exists) return;`
 * inside each test makes a machine without the corpus report these as PASSING,
 * and `src/siblingRepoNames.test.ts` detects a skip-shaped gate by looking for
 * `describeIf` or `describe.skip` — so the early-return form is invisible to it
 * too. Two guards missed this file for two different reasons; this is the half
 * that can be fixed here.
 */
const describeIf = withPrivate([CORPUS]).describe;

/** Present as a whole, or absent as a whole — a partial directory is a rename. */
const FILES = [
  "PROVENANCE.md",
  "openscad-cube-binary.stl",
  "occt-tr12j-binary.stl",
  "occt-shape-ascii.stl",
  "occt-sh1-ascii.stl",
  "decoy-authroot-certificate-trust-list.stl",
  "inkscape-poly3d-cube.obj",
  "inkscape-poly3d-methane.obj",
  "steamvr-vive-body.obj",
  "steamvr-pico4-left.obj",
  "decoy-coff-object-file.obj",
] as const;

const bytesOf = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(CORPUS + name) as ArrayLike<number>);

/**
 * ⚠ Latin-1, not UTF-8. These files are somebody else's bytes and a lenient
 * UTF-8 decode turns a stray high byte into U+FFFD — which is how the COFF decoy
 * below would stop being distinguishable from a file with an accented name.
 */
const textOf = (name: string): string => readFileSync(CORPUS + name, "latin1") as string;

const ok = (r: MeshOutcome): MeshBodies => {
  if (!r.ok) throw new Error(`refused: ${JSON.stringify(r.refusal)}`);
  return r.value;
};

/** The divergence integral over every body — the oracle's quantity, not `.volume`. */
function volumeOf(v: MeshBodies): number {
  let total = 0;
  for (const b of v.bodies) {
    const at = (i: number): [number, number, number] => [
      b.mesh.verts[i * 3],
      b.mesh.verts[i * 3 + 1],
      b.mesh.verts[i * 3 + 2],
    ];
    for (let i = 0; i + 2 < b.mesh.tris.length; i += 3) {
      const a = at(b.mesh.tris[i]);
      const c = at(b.mesh.tris[i + 1]);
      const d = at(b.mesh.tris[i + 2]);
      total +=
        (a[0] * (c[1] * d[2] - c[2] * d[1]) -
          a[1] * (c[0] * d[2] - c[2] * d[0]) +
          a[2] * (c[0] * d[1] - c[1] * d[0])) /
        6;
    }
  }
  return total;
}

describeIf("the corpus itself", () => {
 it("⚠⚠ all of it or none — a partial directory is a rename", () => {
  const missing = FILES.filter((f) => !existsSync(CORPUS + f));
  expect(missing, `${CORPUS} exists but is missing ${missing.join(", ")}`).toEqual([]);
 });
});

describeIf("STL files four different programs wrote", () => {
  /**
   * ⚠ `triangles` and `vertices` are `trimesh`'s figures for the same file.
   * `volume` is the divergence integral over trimesh's own vertices and faces —
   * see the header for why `Trimesh.volume` is not that number.
   */
  const CASES = [
    {
      file: "openscad-cube-binary.stl",
      binary: true,
      triangles: 12,
      vertices: 36,
      distinct: 8,
      volume: 1000,
      openEdges: 0,
      /** ⚠⚠ Its 80-byte header is `MESH-MESH-MESH-…` — it does NOT say `solid`. */
      note: "OpenSCAD",
    },
    {
      file: "occt-tr12j-binary.stl",
      binary: true,
      triangles: 26966,
      vertices: 80898,
      distinct: 13441,
      volume: 8714532.245747918,
      openEdges: 0,
      /** ⚠⚠ Its header is a WINDOWS PATH — `C:\TR12J_OCC.stl` — then NULs. */
      note: "the reference kernel, binary",
    },
    {
      file: "occt-shape-ascii.stl",
      binary: false,
      triangles: 494,
      vertices: 1482,
      distinct: 249,
      volume: 328752.58786129876,
      openEdges: 0,
      /** ⚠⚠ `solid` with NO NAME, MSVC three-digit exponents, two spaces after `normal`. */
      note: "the reference kernel, ASCII",
    },
    {
      file: "occt-sh1-ascii.stl",
      binary: false,
      triangles: 3290,
      vertices: 9870,
      distinct: 1643,
      volume: 165636.94488217562,
      openEdges: 0,
      note: "the reference kernel, ASCII",
    },
  ] as const;

  it.each(CASES)("$file — $note", (c) => {
    const v = ok(readStl(bytesOf(c.file)));
    expect(v.report.triangles).toBe(c.triangles);
    // ⚠ STL is soup, so this is three per triangle in every real file. It is
    // asserted rather than derived because it is what says Draft did NOT weld.
    expect(v.report.vertices).toBe(c.vertices);
    expect(v.report.distinctPositions).toBe(c.distinct);
    // ⚠⚠ Positive: every one of these four is wound OUTWARD, which is the
    // property a round trip through Draft's own writer cannot check.
    expect(volumeOf(v)).toBeCloseTo(c.volume, 6);
    expect(volumeOf(v) / c.volume).toBeCloseTo(1, 12);
    /**
     * ⚠⚠ **ALL FOUR CLOSE, and `trimesh` says `is_watertight: false` for every
     * one of them.** Both are right and the difference is the whole argument for
     * welding at the boundary rather than on the way in: loaded with
     * `process=False`, trimesh sees the soup the FILE holds — 80,898 vertices
     * for 13,441 positions, no edge shared by index. Draft stores that soup too,
     * and asks the question on the exact-welded positions, which is what
     * `boolean.ts` will do with it. **The mesh closes; the vertex list does not
     * say so, and no STL ever written does.**
     */
    expect(v.report.openEdges).toBe(c.openEdges);
    expect(v.bodies.map((b) => b.closed)).toEqual([true]);
    // The encoding, from the header count being present or absent.
    expect(v.report.declaredTriangles === null).toBe(!c.binary);
    if (c.binary) expect(v.report.declaredTriangles).toBe(c.triangles);
  });

  it("⚠ every one of them is CLEAN — nothing skipped, nothing unsupported", () => {
    for (const c of CASES) {
      const v = ok(readStl(bytesOf(c.file)));
      expect([...v.report.skipped], c.file).toEqual([]);
      expect([...v.report.unsupported], c.file).toEqual([]);
      // ⚠⚠ And no facet in any of them contradicts its own winding. The
      // disagreement path is real and rare, which is why it is a hand-written
      // fixture and this is the measurement that says so.
      expect(v.report.normalsDisagreeing, c.file).toBe(0);
      expect(v.report.normalsZero, c.file).toBe(0);
      expect(v.report.lost.map((l) => l.kind), c.file).toEqual(["parametric", "noUnits"]);
    }
  });

  it("⚠ an unnamed `solid` stays unnamed, and every body keeps the file's own name", () => {
    // ⚠⚠ All four write ONE anonymous body. The reference kernel writes the
    // keyword with nothing after it; both binary writers have no name field at
    // all. A reader that invented a name here would put it on the entity and in
    // the drawing.
    for (const c of CASES) {
      expect(ok(readStl(bytesOf(c.file))).bodies.map((b) => b.name), c.file).toEqual([""]);
    }
  });

  it("⛔⛔ a CERTIFICATE TRUST LIST named `.stl` is REFUSED", () => {
    /**
     * ⛔ **The file that changed this reader's design.** `.stl` is the extension
     * of a Microsoft Certificate Trust List as much as it is a mesh's, and this
     * one is vendored in a Rust crate's test data. Its bytes 80..84 read as
     * **171,409,921 facets**; the file holds 3,303.
     *
     * ⚠⚠ An earlier version of `readStl` rescued a short file by reading what was
     * there. On this one that produced **3,191 triangles, 1,540 of them with
     * normals contradicting their winding, 68 degenerate, and 44 whose
     * coordinates were not numbers** — a body a drafter could see, place and
     * print, made entirely of DER-encoded PKCS#7. **Nothing in the output said
     * so.** `trimesh` does not refuse it either; it returns an empty mesh.
     */
    const r = readStl(bytesOf("decoy-authroot-certificate-trust-list.stl"));
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.refusal).toEqual({
      kind: "stlShortOfCount",
      declared: 171409921,
      holds: 3303,
    });
  });
});

describeIf("OBJ files three different programs wrote", () => {
  it("inkscape-poly3d-cube.obj — quads, no normals, no trailing newline", () => {
    /**
     * ⚠ Its own comment says `#Direction:Clockwise`, and the measurement says the
     * body is wound OUTWARD anyway — `trimesh` gives +1.0 for the same file. The
     * comment describes how the generator enumerated its corners, not the sense
     * of the faces, and **a reader that had flipped the winding to "fix" it would
     * have inverted a correct file on the strength of a comment.**
     */
    const v = ok(readObj(textOf("inkscape-poly3d-cube.obj")));
    expect(v.report.triangles).toBe(12);
    // ⚠⚠ EIGHT, not 36. This is the assertion that says OBJ's shared vertex list
    // survives the read — the thing OBJ has that STL does not, and the thing an
    // earlier version of this reader silently threw away.
    expect(v.report.vertices).toBe(8);
    expect(volumeOf(v)).toBeCloseTo(1, 12);
    expect([...v.report.unsupported]).toEqual([]);
    expect(v.report.openEdges).toBe(0);
    expect(v.bodies[0].closed).toBe(true);
  });

  it("⚠ inkscape-poly3d-methane.obj — vertices and `l` records, and NO faces", () => {
    /**
     * ⚠⚠ Not a refusal, and this is the real file behind that decision. It is
     * five vertices and four `l` edges — a molecule drawn as lines. §6.3: unbuilt
     * is not the same as refused. The honest answer is the census, and a reader
     * that called this "not an OBJ" would be wrong about a perfectly good file.
     */
    const v = ok(readObj(textOf("inkscape-poly3d-methane.obj")));
    expect(v.bodies).toEqual([]);
    expect(v.report.triangles).toBe(0);
    expect([...v.report.unsupported]).toEqual([["l", 4]]);
    // ⚠ Nothing was DEGRADED — there was no mesh to degrade.
    expect(v.report.lost).toEqual([]);
  });

  it("steamvr-vive-body.obj — `v/vt/vn` triples, `mtllib`, `usemtl`, `s`, `g`", () => {
    const v = ok(readObj(textOf("steamvr-vive-body.obj")));
    expect(v.report.triangles).toBe(13966);
    expect(v.report.vertices).toBe(6984);
    expect(volumeOf(v)).toBeCloseTo(0.0002490162224359545, 15);
    /**
     * ⚠⚠ **`trimesh` says 10,289 vertices for the same file and both are right.**
     * It splits a vertex per distinct `v/vt/vn` combination, because a renderer
     * needs one normal per vertex. Draft keeps neither normals nor texture
     * coordinates, so it keeps the file's 6,984 `v` records — and a reader that
     * matched trimesh's figure would be duplicating geometry to carry data it
     * then discards.
     */
    expect([...v.report.unsupported].sort()).toEqual([
      ["mtllib", 1],
      ["usemtl", 1],
      ["vn", 10066],
      ["vt", 7796],
    ]);
    // ⚠ `s` is a smoothing group and is deliberately NOT in that list.
    expect(v.report.unsupported.has("s")).toBe(false);
    // ⚠ One body: the file groups with `g` and writes no `o`.
    expect(v.bodies.map((b) => b.name)).toEqual(["body group1"]);
    /**
     * ⚠⚠ **ONE open edge in 13,966 triangles, and that is the finding.** Every
     * CAD mesh in this corpus closes exactly; this render model has a single
     * crack and the Pico one below has 516. A renderer never notices — nothing
     * in a game asset needs an inside — and Draft does, because §16.16 conditions
     * mesh import on saying whether a body can be cut or combined. **A check
     * that fired on everything would be worth nothing; this one separates four
     * CAD writers from two game pipelines.**
     */
    expect(v.report.openEdges).toBe(1);
    expect(v.bodies[0].closed).toBe(false);
  });

  it("⚠⚠ steamvr-pico4-left.obj — EIGHT bodies, because `o` is present", () => {
    /**
     * ⛔ **The file that decided how a body is delimited.** It writes eight `o`
     * records, EACH IMMEDIATELY FOLLOWED BY `g Default`. Splitting on both
     * keywords gives sixteen bodies, eight of them empty; splitting on `o` alone
     * loses `steamvr-vive-body.obj` above, which has no `o` at all. So `g`
     * divides a file only when the file has no `o`, and this is the specimen
     * that makes the rule falsifiable.
     */
    const v = ok(readObj(textOf("steamvr-pico4-left.obj")));
    expect(v.bodies).toHaveLength(8);
    expect(v.bodies.every((b) => b.triangles > 0)).toBe(true);
    expect(v.bodies.map((b) => b.name)).toEqual([
      "pico_4_controller_left_button_x",
      "pico_4_controller_left_body",
      "pico_4_controller_left_button_y",
      "pico_4_controller_left_thumbstick",
      "pico_4_controller_left_button_system",
      "pico_4_controller_left_grip",
      "pico_4_controller_left_trigger",
      "pico_4_controller_left_button_menu",
    ]);
    expect(v.report.triangles).toBe(10218);
    expect(v.report.vertices).toBe(5371);
    // ⚠ The one file where `Trimesh.volume` and the divergence integral differ —
    // it is eight OPEN shells. See the header.
    expect(volumeOf(v)).toBeCloseTo(0.0001796428272365239, 15);
    // ⚠ 516 open edges over eight shells — and that is why `volumeOf` above is
    // a DIVERGENCE INTEGRAL and not a volume: none of these bodies has one.
    expect(v.report.openEdges).toBe(516);
    expect(v.bodies.some((b) => b.closed)).toBe(false);
  });

  it("⛔⛔ a COFF COMPILED OBJECT named `.obj` is REFUSED", () => {
    /**
     * ⚠ **28 of the 366 `.obj` files on this disk are these**, so the decoy is
     * the commoner case here rather than the exotic one. Decoded as text a COFF
     * object is a stream of tokens, and a reader that reported them through the
     * unsupported channel would announce a successful import of nothing —
     * *"Not imported: L (1)."* — over a file with no geometry in it at all.
     *
     * ⚠ What refuses it is the absence of a vertex list, which is a statement
     * about the format rather than a guess about the bytes.
     */
    const r = readObj(textOf("decoy-coff-object-file.obj"));
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.refusal).toEqual({ kind: "notObj" });
  });
});

/**
 * ⚠⚠ **`sniff` NEEDED NO CHANGE, and that is a measurement rather than an
 * assumption.** The brief for this work listed `io/convert/sniff.ts` as
 * something to wire up. It already names `stl`, `stl-binary` and `obj`, and it
 * gets **all ten files in this corpus right, decoys included** — the certificate
 * trust list and the COFF object both come back `unknown`, so IMPORT reaches
 * IDENTIFY for them rather than a reader.
 *
 * ⚠ What was missing was one layer up: `importExtensionFor` answered `null` for
 * all three formats, so nothing routed.
 */
describeIf("what the byte sniffer already knew", () => {
  it.each([
    ["openscad-cube-binary.stl", "stl-binary"],
    ["occt-tr12j-binary.stl", "stl-binary"],
    ["occt-shape-ascii.stl", "stl"],
    ["occt-sh1-ascii.stl", "stl"],
    ["inkscape-poly3d-cube.obj", "obj"],
    ["inkscape-poly3d-methane.obj", "obj"],
    ["steamvr-vive-body.obj", "obj"],
    ["steamvr-pico4-left.obj", "obj"],
    // ⚠⚠ Both decoys are `unknown`, which is the answer that sends a drafter to
    // IDENTIFY instead of to a reader that would make something of them.
    ["decoy-authroot-certificate-trust-list.stl", "unknown"],
    ["decoy-coff-object-file.obj", "unknown"],
  ])("%s is %s", (file, format) => {
    expect(sniff(bytesOf(file), `/x/${file}`).format).toBe(format);
  });
});
