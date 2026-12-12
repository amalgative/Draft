import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { importDxf } from "./dxfImport";
import { decodeSatCipher } from "./acisSat";
import { loadKernel } from "../engine/scene/boolean";
import { signedVolume } from "./threeDmBrep";
import { closesOutward } from "./dwgSolids";
import type { Entity } from "../engine/scene/entity";
import type { ImportedParams } from "../engine/scene/solid";

/**
 * ⛔⛔ DXF 3D SOLIDS — six real ones from the library model, both ways a DXF holds
 * them (always runs; the whole model is `dxfSolidsLibrary.test.ts`, which skips
 * where the private files are absent).
 *
 * `tools/ezdxfLibrarySubset.py` writes the SAME six records twice with ezdxf:
 * R2010, the SAT text the reference application wrote, in group 1 lines; R2018,
 * the SAB it wrote, in `ACDSDATA`. They are a rotated box (30D58), a box whose
 * transform line runs past 255 characters (312BC), a curved wall whose inner
 * cylinder has a NEGATIVE cosine — its normal points at its axis (30C98;
 * refused as a "true cone" until 2026-10-02, placed since), a column (312CC), a
 * sphere (31394) and an extruded surface (30CB0).
 *
 * ⚠⚠ **The two files share no reader.** The R2010 bodies come through the group
 * 1 lines, the caret escape, `decodeSatCipher` and `readSat`; the R2018 ones
 * through `readAcdsData`, hex, and `readSab`. Only `acisBrep` onwards is common
 * — so equal bodies mean both container paths read the reference application's
 * model the same.
 */

const at = (name: string) => new URL(`../../fixtures/dxf-3d/${name}`, import.meta.url);
let r2010: ReturnType<typeof importDxf>;
let r2018: ReturnType<typeof importDxf>;
beforeAll(async () => {
  await loadKernel();
  let n = 0;
  r2010 = importDxf(readFileSync(at("library-subset-R2010.dxf"), "utf8") as string, () => `a${n++}`);
  r2018 = importDxf(readFileSync(at("library-subset-R2018.dxf"), "utf8") as string, () => `b${n++}`);
}, 120_000);

const bodies = (es: readonly Entity[]) => es.filter((e) => e.type === "solid" || e.type === "surface");
function meshesOf(e: unknown): { verts: number[]; tris: number[] }[] {
  const out: { verts: number[]; tris: number[] }[] = [];
  const walk = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.verts) && Array.isArray(o.tris)) out.push(o as { verts: number[]; tris: number[] });
    else for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(e);
  return out;
}
/** Type, triangles and box — what a body IS, whichever reader produced it. */
function signature(e: Entity): string {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let tris = 0;
  for (const m of meshesOf(e)) {
    tris += m.tris.length / 3;
    for (let i = 0; i < m.verts.length; i += 3)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, m.verts[i + k]!);
        hi[k] = Math.max(hi[k]!, m.verts[i + k]!);
      }
  }
  return `${e.type} ${tris} ${[...lo, ...hi].map((x) => x.toFixed(6)).join(",")}`;
}

describe("⛔⛔ six real solids, SAT and SAB, one set of bodies", () => {
  it("both files place all six — the wall with the inward cylinder too — and nothing in `unsupported`", () => {
    for (const r of [r2010, r2018]) {
      expect([r === r2010, r.solids.placed, [...r.solids.refused]]).toEqual([r === r2010, 6, []]);
      expect([...r.unsupported]).toEqual([]);
      expect(bodies(r.entities).map((e) => e.type)).toEqual(["solid", "solid", "solid", "solid", "solid", "surface"]);
    }
  });

  it("⛔⛔ the SAT file's bodies ARE the SAB file's, body for body", () => {
    expect(bodies(r2010.entities).map(signature)).toEqual(bodies(r2018.entities).map(signature));
  });

  it("⛔ every solid has an inside and a plan — the kernel was loaded and nothing is inside out", () => {
    for (const e of bodies(r2010.entities).filter((b) => b.type === "solid")) {
      const p = (e as unknown as { primitive: ImportedParams }).primitive;
      expect(signedVolume(p.mesh)).toBeGreaterThan(0);
      // ⚠ And every face turned the same way out: no directed edge twice.
      expect(closesOutward(p.mesh)).toBe(true);
      expect(p.plan.length).toBeGreaterThan(0);
    }
  });

  it("each body is on its source layer, and the layer carries the source's colour", () => {
    const layers = new Map(r2010.layers.map((l) => [l.id, l]));
    for (const e of bodies(r2010.entities)) {
      expect(e.layerId).not.toBe("0");
      expect(layers.get(e.layerId)?.color).toBeDefined();
    }
    expect(bodies(r2010.entities).map((e) => e.layerId)).toEqual(bodies(r2018.entities).map((e) => e.layerId));
  });
});

/**
 * ⚠⚠ **The reference application's long SAT line: a group 3 first, then the
 * group 1 that ends it.** The fixture above never writes a group 3 (the script
 * says why), so the layout is held here with 312BC's own model, laid out
 * exactly as the reference application laid it out in
 * `2010_Library_final_model.dxf`: 255 characters in group 3, the rest in 1.
 */
describe("⛔ a SAT line longer than 255 characters", () => {
  /** 312BC's decoded SAT, one record per line, from the committed R2010 subset. */
  function sat312BC(): string {
    const text = readFileSync(at("library-subset-R2010.dxf"), "utf8") as string;
    const lines = text.split(/\r?\n/);
    const solids: string[][] = [];
    let geo = false;
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const code = lines[i]!.trim();
      const value = lines[i + 1]!;
      if (code === "0") {
        geo = false;
        if (value === "3DSOLID") solids.push([]);
      } else if (code === "100") geo = value === "AcDbModelerGeometry";
      else if (code === "1" && geo) solids[solids.length - 1]!.push(decodeSatCipher(value.split("^ ").join("^")));
    }
    // One record per line, as the reference application writes them.
    return solids[1]!.join(" ").split("#").map((s) => s.trim()).filter(Boolean).map((s) => s + " #").join("\n")
      // …except the header, whose three lines carry no `#`.
      .replace(/^(\S+ \S+ \S+ \S+) +/, "$1\n");
  }
  /** SAT text as a 3DSOLID record, long lines split `first` then `rest`. */
  function record(sat: string, split: (line: string) => [number, string][], ink: string[] = []): string {
    const enc = (s: string) => decodeSatCipher(s).split("^").join("^ ");
    const pairs: string[] = ["0", "3DSOLID", "8", "0", "100", "AcDbEntity", ...ink, "100", "AcDbModelerGeometry", "70", "1"];
    for (const line of sat.split("\n")) for (const [code, part] of split(line)) pairs.push(String(code), enc(part));
    return ["0", "SECTION", "2", "ENTITIES", ...pairs, "0", "ENDSEC", "0", "EOF"].join("\n") + "\n";
  }
  const refapp = (l: string): [number, string][] => (l.length > 255 ? [[3, l.slice(0, 255)], [1, l.slice(255)]] : [[1, l]]);
  const tailInThree = (l: string): [number, string][] => (l.length > 255 ? [[1, l.slice(0, 255)], [3, l.slice(255)]] : [[1, l]]);

  it("⛔ laid out the reference application's way, it is the same body the SAB gives", () => {
    const sat = sat312BC();
    expect(sat.split("\n").some((l) => l.length > 255), "no line needed a group 3").toBe(true);
    let n = 0;
    const r = importDxf(record(sat, refapp), () => `c${n++}`);
    expect(r.solids.placed).toBe(1);
    expect(signature(bodies(r.entities)[0]!)).toBe(signature(bodies(r2018.entities)[1]!));
  });

  it("⛔ a solid with its OWN colour keeps it — shaded as the DWG door shades one", () => {
    let n = 0;
    const own = importDxf(record(sat312BC(), refapp, ["62", "3"]), () => `g${n++}`);
    expect(bodies(own.entities)[0]!.color).toBe("#00ff00");
    // ⚠ The control: without group 62 it follows its layer.
    const byLayer = importDxf(record(sat312BC(), refapp), () => `h${n++}`);
    expect(bodies(byLayer.entities)[0]!.color).not.toBe("#00ff00");
  });

  /**
   * ⚠ PINNED, the known limit: a writer that puts the TAIL in group 3 (ezdxf
   * 1.4.4 does) has its line broken in the wrong place. It is REFUSED by reason,
   * never placed wrong — and if this starts passing, that writer is being read.
   */
  it("⚠ laid out with the tail in group 3, it is refused as a structure Draft does not read", () => {
    let n = 0;
    const r = importDxf(record(sat312BC(), tailInThree), () => `d${n++}`);
    expect(r.solids.placed).toBe(0);
    expect([...r.solids.refused]).toEqual([["structure", 1]]);
  });
});

describe("⛔ a solid with no model where the reader looks", () => {
  it("an R2013+ 3DSOLID whose ACDSDATA record is missing is `notStored`", () => {
    let n = 0;
    const r = importDxf(
      ["0", "SECTION", "2", "ENTITIES", "0", "3DSOLID", "5", "ABC", "8", "0", "100", "AcDbModelerGeometry", "290", "0",
        "0", "ENDSEC", "0", "EOF"].join("\n"),
      () => `e${n++}`,
    );
    expect([...r.solids.refused]).toEqual([["notStored", 1]]);
    expect([...r.unsupported]).toEqual([]);
  });

  it("⛔ an ACDSDATA model whose bytes do not add up to its size is damage — `structure`", () => {
    const sab = readFileSync(at("library-subset-R2018.dxf"), "utf8") as string;
    // The first model's size, one byte larger than its 310s hold.
    const damaged = sab.replace(/(ASM_Data\r?\n280\r?\n\s*15\r?\n 94\r?\n\s*)(\d+)/, (_m, a: string, size: string) => a + String(Number(size) + 1));
    expect(damaged).not.toBe(sab);
    let n = 0;
    const r = importDxf(damaged, () => `f${n++}`);
    expect(r.solids.refused.get("structure")).toBe(1);
    expect(r.solids.placed).toBe(5);
  });
});
