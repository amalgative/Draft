import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { join } from "node:path";

/**
 * ⚠ `readTextFile` is the door the OBJ row goes through; `readFileBytes` is the
 * STL row's. **Since W1 the STL row reads BYTES in both builds** — the browser
 * used to read text and refuse the binary half — so there is one door to stand
 * in for, and `hasTauri` no longer selects a different path for it. The flips
 * below are kept where they were: they now assert that the desktop and the
 * browser say the SAME sentences, which is what one path means.
 *
 * ⚠⚠ `readFileBytes` itself is proved to reach a CHOSEN file's bytes in
 * `ipc/browserReadPath.test.ts`; this file is about what the importer says.
 */
vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    hasTauri: vi.fn(() => false),
    readTextFile: vi.fn(async (p: string) => readFileSync(p, "latin1") as string),
    readFileBytes: vi.fn(async (p: string) => new Uint8Array(readFileSync(p) as ArrayLike<number>)),
  };
});

import { hasTauri } from "../../ipc/commands";
import { importFormatFor } from "./importFormats";
import { Drawing } from "../../engine/scene/drawing";
import { History } from "../../engine/commands/history";
import type { CommandDef } from "../types";

/**
 * **What a drafter is TOLD when Draft reads an STL or an OBJ (spec.md §13.2).**
 *
 * ⚠⚠ **`meshImport.test.ts` proves the reader is right about the geometry and
 * says nothing about whether any of it reaches a screen.** That gap is this
 * repository's most-recorded defect shape — a reader that knows exactly what it
 * refused and says so only when it also succeeded — and four import paths in
 * `importFormats.ts` had it at once. These are the sentences.
 *
 * ⚠ The fixtures are written here rather than kept on disk: every one of them
 * exists to reach one branch, and a directory of deliberately broken files is
 * harder to read than the bytes that make them. The files Draft did NOT write
 * are in `io/meshRealFiles.test.ts`, which is a different question.
 */

let DIR = "";
const at = (name: string): string => join(DIR, name);

/** Twelve outward triangles of a unit cube, as corner indices. */
const CORNERS = [
  [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
  [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1],
];
const FACES = [
  [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
  [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
];

function normalOf(f: number[]): number[] {
  const [a, b, c] = f.map((i) => CORNERS[i]);
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  return n.map((x) => x / len);
}

function asciiStl(flipNormals = false): string {
  const out = ["solid cube"];
  for (const f of FACES) {
    const n = normalOf(f).map((x) => (flipNormals ? -x : x));
    out.push(` facet normal ${n.join(" ")}`, "  outer loop");
    for (const c of f) out.push(`   vertex ${CORNERS[c].join(" ")}`);
    out.push("  endloop", " endfacet");
  }
  out.push("endsolid cube", "");
  return out.join("\n");
}

function binaryStl(opts: { declared?: number; trailing?: number; faces?: number[][] } = {}): Uint8Array {
  const FACETS = opts.faces ?? FACES;
  const bytes = new Uint8Array(84 + FACETS.length * 50 + (opts.trailing ?? 0));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, opts.declared ?? FACETS.length, true);
  FACETS.forEach((f, i) => {
    const o = 84 + i * 50;
    normalOf(f).forEach((x, k) => view.setFloat32(o + k * 4, x, true));
    f.forEach((corner, j) =>
      CORNERS[corner].forEach((x, k) => view.setFloat32(o + 12 + j * 12 + k * 4, x, true)),
    );
  });
  return bytes;
}

beforeAll(() => {
  DIR = mkdtempSync(join(tmpdir(), "amdr-mesh-"));
  writeFileSync(at("cube.stl"), asciiStl());
  writeFileSync(at("inside-out.stl"), asciiStl(true));
  writeFileSync(at("binary.stl"), binaryStl());
  writeFileSync(at("padded.stl"), binaryStl({ trailing: 17 }));
  // ⚠ A header claiming a hundred facets over a file holding twelve — the shape
  // of the certificate trust list that made this a refusal rather than a read.
  writeFileSync(at("overclaims.stl"), binaryStl({ declared: 100 }));
  // ⚠ A cube missing one of its twelve triangles — three open edges, and a
  // signed volume still very close to right, which is why the hole needs its
  // own sentence rather than being implied by any measurement of size.
  writeFileSync(at("holed.stl"), binaryStl({ faces: FACES.slice(1) }));
  writeFileSync(at("notes.txt"), "just some words, not a mesh at all\n");
  writeFileSync(
    at("cube.obj"),
    [
      "mtllib cube.mtl",
      "o cube",
      ...CORNERS.map((c) => `v ${c.join(" ")}`),
      "vn 0 0 1",
      "usemtl shiny",
      ...FACES.map((f) => `f ${f.map((i) => i + 1).join(" ")}`),
      "l 1 2",
      "f 1 2 999",
      "",
    ].join("\n"),
  );
  writeFileSync(at("lines-only.obj"), "v 0 0 0\nv 1 0 0\nl 1 2\n");
});

afterAll(() => {
  if (DIR && existsSync(DIR)) rmSync(DIR, { recursive: true, force: true });
});

beforeEach(() => {
  vi.mocked(hasTauri).mockReturnValue(false);
});

type Said = { text: string; severity?: string };

async function importing(format: "stl" | "obj", file: string): Promise<{ said: Said[]; placed: number }> {
  const said: Said[] = [];
  const drawing = new Drawing("d", "D");
  let n = 0;
  const ctx = {
    drawing,
    history: new History(),
    nextId: () => `m${++n}`,
    echo: (text: string, severity?: string) => said.push({ text, severity }),
  } as unknown as Parameters<CommandDef["run"]>[0];
  await importFormatFor(format)!.importFrom(ctx, at(file));
  return { said, placed: [...drawing.all()].length };
}

const joined = (said: Said[]): string => said.map((s) => s.text).join(" | ");

describe("what an STL import says", () => {
  it("places the body and names what a mesh cannot carry", async () => {
    const { said, placed } = await importing("stl", "cube.stl");
    expect(placed).toBe(1);
    expect(joined(said)).toMatch(/Imported 1 body/);
    expect(joined(said)).toMatch(/12 triangles/);
    /**
     * ⚠⚠ **The two receipts, and they are `info` rather than `error`.**
     * `fileImport.echo.stepUnit`'s reasoning: a fact stated on every import is
     * not a warning worn out, it is a receipt — and shouting it is how a drafter
     * learns to skip the lines underneath it that DO describe their file.
     */
    const notes = said.filter((s) => s.severity === "info");
    expect(notes).toHaveLength(2);
    expect(joined(notes)).toMatch(/parametric definition/);
    expect(joined(notes)).toMatch(/units/);
    // ⚠ Nothing else was said. Half of what this asserts is the absence.
    expect(said).toHaveLength(3);
  });

  it("⛔⛔ REPORTS a facet whose normal contradicts its own winding", async () => {
    /**
     * The one real judgement this import makes, and the one a round trip through
     * Draft's own writer can never reach — Draft derives the normal from the
     * winding, so a file Draft made cannot contain the contradiction.
     *
     * ⚠ An ERROR, unlike the two receipts: it is a statement about THIS file,
     * and the drafter is the only one who can tell whether their exporter or
     * their model is at fault.
     */
    const { said, placed } = await importing("stl", "inside-out.stl");
    expect(placed).toBe(1);
    const shouted = said.filter((s) => s.severity === "error");
    expect(shouted).toHaveLength(1);
    expect(shouted[0].text).toMatch(/12 facets/);
    expect(shouted[0].text).toMatch(/opposite way/);
    // ⚠ And Draft KEPT the winding, which is what the sentence promises.
    expect(shouted[0].text).toMatch(/used the vertex order/);
  });

  it("⛔⛔ a mesh that does NOT CLOSE is named as a surface, with the edge count", async () => {
    /**
     * spec.md §16.16 conditions shipping mesh import on *"a clear account"* that
     * an imported mesh *"cannot take part in booleans"*. This is that account,
     * and it is CONDITIONAL — every CAD mesh in `meshRealFiles.test.ts` reports
     * zero, so it is a finding when it fires rather than a line a drafter learns
     * to skip. A drafter who is not told discovers it at the boolean.
     */
    vi.mocked(hasTauri).mockReturnValue(true);
    const { said, placed } = await importing("stl", "holed.stl");
    expect(placed).toBe(1);
    const shouted = said.filter((s) => s.severity === "error");
    expect(shouted).toHaveLength(1);
    expect(shouted[0].text).toMatch(/3 edges/);
    expect(shouted[0].text).toMatch(/no volume/);
    expect(shouted[0].text).toMatch(/cannot be cut or combined/);
  });

  it("⚠ and a mesh that DOES close says nothing about it", async () => {
    // The other direction, and it is what makes the sentence above worth having.
    const { said } = await importing("stl", "cube.stl");
    expect(said.some((s) => /do not close/.test(s.text))).toBe(false);
  });

  it("⚠ a BINARY STL reaches the same reporting, through the desktop door", async () => {
    vi.mocked(hasTauri).mockReturnValue(true);
    const { said, placed } = await importing("stl", "binary.stl");
    expect(placed).toBe(1);
    expect(joined(said)).toMatch(/Imported 1 body/);
    expect(said.filter((s) => s.severity === "error")).toHaveLength(0);
  });

  it("⚠ bytes after the last declared triangle are named, with the count", async () => {
    vi.mocked(hasTauri).mockReturnValue(true);
    const { said, placed } = await importing("stl", "padded.stl");
    expect(placed).toBe(1);
    const shouted = said.filter((s) => s.severity === "error");
    expect(shouted).toHaveLength(1);
    expect(shouted[0].text).toMatch(/17 bytes/);
  });

  it("⛔ a file claiming more triangles than it holds is REFUSED, with BOTH numbers", async () => {
    vi.mocked(hasTauri).mockReturnValue(true);
    const { said, placed } = await importing("stl", "overclaims.stl");
    expect(placed).toBe(0);
    expect(said).toHaveLength(1);
    expect(said[0].severity).toBe("error");
    // ⚠⚠ Both figures, because that pair is what tells a drafter at a glance
    // whether they are holding a damaged mesh or something that is not one.
    expect(said[0].text).toMatch(/100/);
    expect(said[0].text).toMatch(/12/);
  });

  /**
   * ⛔ W1 — **the pin that flipped.** This case asserted the browser said *"a
   * binary STL needs the desktop app"*, because the browser read TEXT. It now
   * reads the bytes the drafter chose, so a binary STL imports in the browser
   * exactly as on the desktop, and a file that is not an STL is not one in both.
   */
  it("⛔ in the BROWSER a binary STL imports — the desktop refusal is gone", async () => {
    const { said, placed } = await importing("stl", "binary.stl");
    expect(placed).toBe(1);
    expect(joined(said)).toMatch(/Imported 1 body/);
    expect(joined(said)).not.toMatch(/desktop/);
  });

  it("⚠ in EITHER build a file that is not an STL is simply not an STL", async () => {
    for (const desktop of [false, true]) {
      vi.mocked(hasTauri).mockReturnValue(desktop);
      const { said } = await importing("stl", "notes.txt");
      expect(said, `desktop=${desktop}`).toHaveLength(1);
      expect(said[0].text).toMatch(/is not an STL/);
      expect(said[0].text).not.toMatch(/desktop/);
    }
  });
});

describe("what an OBJ import says", () => {
  it("places the body and names every record it could not carry", async () => {
    const { said, placed } = await importing("obj", "cube.obj");
    expect(placed).toBe(1);
    const text = joined(said);
    expect(text).toMatch(/Imported 1 body/);
    expect(text).toMatch(/12 triangles/);
    /**
     * ⚠⚠ **The file's OWN keywords**, not Draft's words for them —
     * `io/svgImport.ts` settled that rule and this reader follows it. `vn` is
     * what the drafter has in front of them in their modeller.
     */
    expect(text).toMatch(/Not imported: vn \(1\)/);
    expect(text).toMatch(/Not imported: l \(1\)/);
    expect(text).toMatch(/Not imported: mtllib \(1\)/);
    expect(text).toMatch(/Not imported: usemtl \(1\)/);
    // ⚠ And the MALFORMED face is a different channel from the unsupported ones:
    // Draft draws faces perfectly well, and this file's face was broken.
    expect(text).toMatch(/Not read: f \(1\)/);
  });

  it("⚠ a file of vertices and lines reports its census rather than saying nothing", async () => {
    /**
     * ⛔⛔ **THE SHAPE FOUR IMPORT PATHS IN THIS FILE HAD AT ONCE**: a reader that
     * knows exactly what it refused, and says so only when it also succeeded. A
     * `.obj` with no faces would otherwise announce *"contained no triangles"*
     * while holding the name and count of every record it skipped.
     */
    const { said, placed } = await importing("obj", "lines-only.obj");
    expect(placed).toBe(0);
    expect(said).toHaveLength(2);
    expect(said[0].text).toMatch(/contained no triangles/);
    expect(said[1].text).toMatch(/Not imported: l \(1\)/);
    // ⚠ And NOT the two receipts: nothing was degraded, because nothing arrived.
    expect(said.some((s) => /parametric/.test(s.text))).toBe(false);
  });

  it("⛔ a file with no vertex list is refused by name", async () => {
    const { said, placed } = await importing("obj", "notes.txt");
    expect(placed).toBe(0);
    expect(said).toHaveLength(1);
    expect(said[0].text).toMatch(/is not a Wavefront OBJ/);
  });
});
