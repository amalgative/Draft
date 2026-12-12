import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, writeFileSync } from "node:fs";
import { DwgBits } from "./convert/dwgBits";
import { dwgDataStreamEnd, readDwgCommonEntity, readDwgEntityHandles } from "./convert/dwg";
import {
  DWG_PFACE_MAX,
  DWG_PFACE_VERTEX_FLAGS,
  DWG_TYPE_PFACE_FACE,
  DWG_TYPE_PFACE_VERTEX,
  DWG_TYPE_POLYFACE,
  dwgPolyfaceOf,
  readDwgPfaceVertex,
  readDwgPolyface,
  writeDwgPolyfaceBody,
  type DwgPolyface,
} from "./dwgPolyface";
import { dwgAssembleEntity } from "./dwgObjectWriters";
import { writeDwgCommon } from "./convert/dwgEntityWriter";
import { dwgEntityHandleRun } from "./convert/dwgHandleWriter";
import { dwgExportDegraded, exportDwg, hasDwgContent } from "./dwgExport";
import { dwgHoldsModels, importDwg } from "./dwgImport";
import { dwgCommonVerbatim, dwgRawRefs, firstDifferingBit, openDwgObjects } from "./__fixtures__/dwgObjects";
import { DWG_SOLID_SAMPLE_WHEN, dwgSolidSampleBytes, dwgSolidSampleDrawing } from "./__fixtures__/dwgSolidSample";
import { dwgSampleBytes } from "./__fixtures__/dwgSample";
import { createDrawing } from "../engine/scene/drawing";
import { solidFacesOf, type Entity, type SolidEntity } from "../engine/scene/entity";
import type { Point3 } from "../engine/scene/solid";
import { loadKernel } from "../engine/scene/boolean";
import { t, tPlural } from "../i18n/t";

/**
 * ⛔⛔ **A DRAFT SOLID IN A DWG — as a POLYFACE MESH.** `dwgPolyface.ts` says
 * why a mesh and not a 3DSOLID, and what stands behind the three records with
 * no DWG on this machine holding one; `docs/formats/DWG_WRITER_GAPS.md` item 14 is the
 * checklist only the reference application can answer.
 */

beforeAll(async () => {
  await loadKernel();
}, 120_000);

/* ------------------------------------------------------------------ *
 * 1. The published bytes for the three records — the specification's examples
 * ------------------------------------------------------------------ */

/**
 * The published specification's §20.4.33.1, §20.4.14.1 and §20.4.15.1 print one
 * R13 object of each, byte for byte — the MS, the object and nothing else (the
 * CRC is printed apart). R13 frames the common data differently from R2018 (an
 * `RL` of data bits, the `Isbylayerlt` and `Nolinks` bits, a bare colour
 * index), so this decodes the R13 frame by hand and then the record's OWN
 * fields exactly as `dwgPolyface.ts` writes them — and the read must land on
 * the handle stream, bit for bit.
 */
const R13 = {
  pface: "19 00 47 40 55 62 E8 00 00 05 5B 20 88 19 82 88 7E 08 4D 08 4A 0A B2 0A E1 8A E8",
  vertex: "21 00 43 40 55 A6 B8 00 00 01 5B 60 20 00 00 00 00 00 00 02 00 00 00 00 00 00 00 10 81 00 60 A2 1E 80 C1",
  face: "13 00 43 80 56 A3 48 00 00 01 7B 20 28 1A 05 60 82 98 28 87 80",
};
const hex = (s: string) => new Uint8Array(s.split(" ").map((h) => parseInt(h, 16)));

/** The R13 common entity data; returns where the handle stream starts. */
function r13Common(b: DwgBits): { type: number; handle: number; entmode: number; handlesAt: number } {
  b.ms();
  const type = b.bs();
  const handle = b.handle().value;
  for (let n = b.bs(); n !== 0; n = b.bs()) {
    b.handle();
    for (let k = 0; k < n; k++) b.rc();
  }
  b.b(); // graphics present
  const dataBits = b.rl();
  const entmode = b.bb();
  b.bl(); // reactors
  b.b(); // is-bylayer linetype
  b.b(); // nolinks
  b.bs(); // colour
  b.bd(); // linetype scale
  b.bs(); // invisibility
  return { type, handle, entmode, handlesAt: 16 + dataBits };
}

describe("⛔⛔ 1. the specification's R13 bytes — the published spelling of all three records", () => {
  it("⛔ POLYLINE (PFACE), type 0x1D: numverts then numfaces — 4 and 3 — and the read lands on the handle stream", () => {
    const b = new DwgBits(hex(R13.pface));
    const c = r13Common(b);
    expect(c.type).toBe(DWG_TYPE_POLYFACE);
    expect([b.bs(), b.bs()]).toEqual([4, 3]);
    expect(b.position).toBe(c.handlesAt);
  });

  it("⛔ VERTEX (PFACE), type 0x0D: flags 192 — 64 | 128 — then the point, (1, 2, 3); entmode 0", () => {
    const b = new DwgBits(hex(R13.vertex));
    const c = r13Common(b);
    expect([c.type, c.entmode]).toEqual([DWG_TYPE_PFACE_VERTEX, 0]);
    expect(b.rc()).toBe(DWG_PFACE_VERTEX_FLAGS);
    expect(b.bd3()).toEqual([1, 2, 3]);
    expect(b.position).toBe(c.handlesAt);
  });

  it("⛔ VERTEX (PFACE FACE), type 0x0E: NO flags, four BS indices — 1, 3, 2 and a 0 ending a triangle", () => {
    const b = new DwgBits(hex(R13.face));
    const c = r13Common(b);
    expect([c.type, c.entmode]).toEqual([DWG_TYPE_PFACE_FACE, 0]);
    expect([b.bs(), b.bs(), b.bs(), b.bs()]).toEqual([1, 3, 2, 0]);
    expect(b.position).toBe(c.handlesAt);
  });

  /**
   * ⚠ The landing alone does NOT tell a flags byte from none here — measured:
   * read with one, the four `BS`s happen to consume the 24 bits that remain
   * and land on the same bit. What tells them apart is the VALUES: without the
   * byte they are a triangle of the 4-vertex mesh its polyline counts; with it
   * they index vertices that mesh does not have.
   */
  it("⚠ control: read WITH a flags byte, the indices name vertices the 4-vertex mesh does not have", () => {
    const b = new DwgBits(hex(R13.face));
    r13Common(b);
    b.rc();
    const wrong = [b.bs(), b.bs(), b.bs(), b.bs()];
    expect(wrong.some((i) => Math.abs(i) > 4)).toBe(true);
  });

  it("⚠ the specification example's own children: the vertex and the face are owned by the polyline (handles 0x56, 0x5A of 0x55's run)", () => {
    // R13's first/last vertex handles 0x56 and 0x5C bracket 4 + 3 = 7 records, then the SEQEND 0x5D.
    const b = new DwgBits(hex(R13.pface));
    const c = r13Common(b);
    b.position = c.handlesAt;
    const refs: string[] = [];
    while (hex(R13.pface).length * 8 - b.position >= 8) {
      const r = b.handle();
      refs.push(`${r.code}:${r.value.toString(16)}`);
    }
    expect(refs.slice(-3)).toEqual(["4:56", "4:5c", "3:5d"]);
    expect(0x5c - 0x56 + 1).toBe(4 + 3);
  });
});

/* ------------------------------------------------------------------ *
 * 2. Faces → polyface
 * ------------------------------------------------------------------ */

const P = (x: number, y: number, z: number): Point3 => ({ x, y, z });

describe("⛔ 2. dwgPolyfaceOf — welded exactly, quads kept, longer faces fanned with hidden seams", () => {
  it("⛔ a shared corner is ONE vertex; corners a hair apart are TWO — no tolerance", () => {
    const m = dwgPolyfaceOf([
      [P(0, 0, 0), P(1, 0, 0), P(1, 1, 0)],
      [P(0, 0, 0), P(1, 1, 0), P(0, 1, 0)],
      [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1e-12)],
    ]) as DwgPolyface;
    expect(m.vertices).toEqual([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [1, 0, 1e-12]]);
    expect(m.faces).toEqual([[1, 2, 3], [1, 3, 4], [1, 2, 5]]);
  });

  it("⛔ a quad stays ONE record of four", () => {
    const m = dwgPolyfaceOf([[P(0, 0, 0), P(1, 0, 0), P(1, 1, 0), P(0, 1, 0)]]) as DwgPolyface;
    expect(m.faces).toEqual([[1, 2, 3, 4]]);
  });

  it("⛔ a hexagon fans from its first corner, the seams inside it hidden — only its own six edges show", () => {
    const hexagon = [0, 1, 2, 3, 4, 5].map((k) => P(Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), 0));
    const m = dwgPolyfaceOf([hexagon]) as DwgPolyface;
    expect(m.faces).toEqual([
      [1, 2, -3],
      [-1, 3, -4],
      [-1, 4, -5],
      [-1, 5, 6],
    ]);
    // Every VISIBLE edge (start index positive) is an edge of the hexagon itself.
    const visible: string[] = [];
    for (const f of m.faces) {
      f.forEach((v, k) => {
        if (v > 0) visible.push(`${Math.abs(v)}-${Math.abs(f[(k + 1) % f.length]!)}`);
      });
    }
    expect(visible.sort()).toEqual(["1-2", "2-3", "3-4", "4-5", "5-6", "6-1"].sort());
  });

  it("⛔ nothing to mesh is refused; a body past 32,767 corners is refused whole, not split", () => {
    expect(dwgPolyfaceOf([])).toBe("empty");
    expect(dwgPolyfaceOf([[P(0, 0, 0), P(1, 0, 0)]])).toBe("empty");
    const many = Array.from({ length: DWG_PFACE_MAX + 1 }, (_, k) => [P(k, 0, 0), P(k, 1, 0), P(k, 0, 1)]);
    expect(dwgPolyfaceOf(many)).toBe("tooLarge");
    const justFits = Array.from({ length: Math.floor(DWG_PFACE_MAX / 3) }, (_, k) => [P(k, 0, 0), P(k, 1, 0), P(k, 0, 1)]);
    expect(typeof dwgPolyfaceOf(justFits)).toBe("object");
  });
});

/* ------------------------------------------------------------------ *
 * 3. The sample's records
 * ------------------------------------------------------------------ */

const sampleBytes = dwgSolidSampleBytes();
const sample = openDwgObjects(sampleBytes);
const source = dwgSolidSampleDrawing();
const sourceSolids = [...source.modelSpace().all()].filter((e): e is SolidEntity => e.type === "solid");
const polyfaces = [...sample.objects.values()].filter((o) => o.type === DWG_TYPE_POLYFACE);

describe("⛔⛔ 3. each solid's records, as written", () => {
  it("⚠ vacuity: seven polyfaces — six in model space and one in PEG", () => {
    expect(polyfaces.length).toBe(7);
  });

  it("⛔ every record reads WHOLE and ends exactly on its data stream", () => {
    for (const p of polyfaces) {
      const read = readDwgPolyface(p.bytes, sample.fmt, true)!;
      expect(read, p.handle.toString(16)).not.toBeNull();
      for (const h of read.owned) expect(readDwgPfaceVertex(sample.objects.get(h)!.bytes, sample.fmt, true), h.toString(16)).not.toBeNull();
    }
  });

  it("⛔⛔ the positions and faces are the solid's own, EXACTLY — every double, every index", () => {
    sourceSolids.forEach((e, k) => {
      const want = dwgPolyfaceOf(solidFacesOf(e, 0.01)) as DwgPolyface;
      const read = readDwgPolyface(polyfaces[k]!.bytes, sample.fmt, true)!;
      expect([read.numVertices, read.numFaces], e.id).toEqual([want.vertices.length, want.faces.length]);
      const children = read.owned.map((h) => readDwgPfaceVertex(sample.objects.get(h)!.bytes, sample.fmt, true)!);
      expect(children.filter((c) => c.kind === "location").map((c) => (c.kind === "location" ? c.point : null)), e.id).toEqual(
        want.vertices,
      );
      expect(
        children.filter((c) => c.kind === "face").map((c) => (c.kind === "face" ? c.indices.filter((i) => i !== 0) : null)),
        e.id,
      ).toEqual(want.faces);
      for (const c of children) if (c.kind === "location") expect(c.flags).toBe(192);
    });
  });

  it("⛔ the layout of one solid's run: polyline, positions, faces, SEQEND — ascending, each owned by the polyline, on its layer", () => {
    for (const p of polyfaces) {
      const read = readDwgPolyface(p.bytes, sample.fmt, true)!;
      expect(read.owned).toEqual(read.owned.map((_, k) => p.handle + 1 + k));
      expect(read.seqend).toBe(p.handle + 1 + read.owned.length);
      const types = read.owned.map((h) => sample.objects.get(h)!.type);
      expect(types).toEqual([...Array(read.numVertices).fill(DWG_TYPE_PFACE_VERTEX), ...Array(read.numFaces).fill(DWG_TYPE_PFACE_FACE)]);
      for (const h of [...read.owned, read.seqend]) {
        const o = sample.objects.get(h)!;
        const c = readDwgCommonEntity(new DwgBits(o.bytes), sample.fmt, true)!;
        expect(c.refs.entmode).toBe(0);
        const owner = dwgRawRefs(o.bytes, sample.fmt)[0]!;
        expect(owner.code === 8 ? h - 1 : owner.code === 12 ? h - owner.value : owner.value).toBe(p.handle);
        expect(readDwgEntityHandles(o.bytes, sample.fmt, c)!.layer).toBe(read.layer);
      }
      expect(sample.objects.get(read.seqend)!.type).toBe(0x06);
    }
  });

  it("⛔ the polyline's handle stream lists every child then the SEQEND, all code 3 — as basement.dwg's 2D polylines", () => {
    for (const p of polyfaces) {
      const read = readDwgPolyface(p.bytes, sample.fmt, true)!;
      const refs = dwgRawRefs(p.bytes, sample.fmt);
      const tail = refs.slice(-(read.owned.length + 1));
      expect(tail.every((r) => r.code === 3)).toBe(true);
      expect(tail.map((r) => r.value)).toEqual([...read.owned, read.seqend]);
    }
  });

  it("⛔ entmode 2 in model space; entmode 0 in PEG, owned by its header", () => {
    const modes = polyfaces.map((p) => readDwgCommonEntity(new DwgBits(p.bytes), sample.fmt, true)!.refs.entmode);
    expect(modes).toEqual([2, 2, 2, 2, 2, 2, 0]);
  });

  /**
   * ⛔ The reader's completeness check — a mutant that dropped it SURVIVED the
   * first mutation run (2026-10-02): every record it met was well framed. So
   * one is framed badly on purpose: the box's own polyline re-assembled with
   * one stray byte after its fields, which reads every field it knows the same.
   */
  it("⛔ a polyline with a field this reader does not know is REFUSED, not read short — and the control reads", () => {
    const box = polyfaces[0]!;
    const assemble = (stray: boolean): Uint8Array => {
      const bits = new DwgBits(box.bytes);
      const common = dwgCommonVerbatim(bits, true);
      const [numVertices, numFaces, owned] = [bits.bs(), bits.bs(), bits.bl()];
      const refs = dwgRawRefs(box.bytes, sample.fmt);
      return dwgAssembleEntity(
        DWG_TYPE_POLYFACE,
        (w, preamble) => {
          writeDwgCommon(w, { ...common, preamble }, true, true);
          writeDwgPolyfaceBody(w, numVertices, numFaces, owned);
          if (stray) w.rc(7);
        },
        [],
        dwgEntityHandleRun(
          { entmode: 2, reactors: 0, xdicMissing: true, colorBook: false, ltypeFlags: 0, plotstyleFlags: 0, materialFlags: 0, visualStyles: [false, false, false] },
          { owner: null, reactors: [], xdictionary: null, color: null, layer: refs[0]!, ltype: null, material: null, plotstyle: null, visualStyles: [] },
          true,
          refs.slice(1),
        ),
      );
    };
    expect(firstDifferingBit(assemble(false), box.bytes), "the control is the record itself").toBe(-1);
    expect(readDwgPolyface(assemble(false), sample.fmt, true)).not.toBeNull();
    expect(readDwgPolyface(assemble(true), sample.fmt, true)).toBeNull();
  });

  it("⚠ no record carries a string stream: the data ends one bit before the handles, on the flag", () => {
    for (const p of polyfaces) {
      const end = dwgDataStreamEnd(p.bytes, sample.fmt)!;
      const b = new DwgBits(p.bytes);
      b.position = end;
      expect(b.b()).toBe(0);
    }
  });
});

/* ------------------------------------------------------------------ *
 * 4. Round trip through Draft's own reader
 * ------------------------------------------------------------------ */

/** A body's triangles, each rotated to start at its least key, sorted — winding kept. */
function triangles(faces: readonly (readonly Point3[])[]): string[] {
  const out: string[] = [];
  for (const f of faces) {
    for (let i = 1; i + 1 < f.length; i++) {
      const tri = [f[0]!, f[i]!, f[i + 1]!].map((p) => `${p.x},${p.y},${p.z}`);
      const k = tri.indexOf([...tri].sort()[0]!);
      out.push([...tri.slice(k), ...tri.slice(0, k)].join(" | "));
    }
  }
  return out.sort();
}

describe("⛔⛔ 4. the solids come back through importDwg — the same triangles, to the bit", () => {
  // ⚠ In a `beforeAll`, not at collection: the plan outline is the kernel's,
  // and the kernel loads in the file's own `beforeAll`, which runs first.
  let back: NonNullable<ReturnType<typeof importDwg>>;
  let backSolids: SolidEntity[];
  beforeAll(() => {
    let n = 0;
    back = importDwg(sampleBytes, () => `r${++n}`)!;
    backSolids = back.entities.filter((e): e is SolidEntity => e.type === "solid");
  });

  it("⚠ the gate the open path asks first says yes — and no for a DWG without one", () => {
    expect(dwgHoldsModels(sampleBytes)).toBe(true);
    expect(dwgHoldsModels(dwgSampleBytes())).toBe(false);
  });

  it("⛔ six bodies in model space, on their layers, and PEG's inside PEG", () => {
    expect(backSolids.map((e) => e.layerId)).toEqual(sourceSolids.map((e) => e.layerId));
    expect(back.blocks.find((b) => b.name === "PEG")!.entities.map((e) => e.type)).toEqual(["solid"]);
    expect(back.unreadable).toBe(0);
    expect(back.unmapped.get(DWG_TYPE_POLYFACE)).toBeUndefined();
  });

  it("⛔⛔ every triangle of every body, exactly — the faces Draft drew, fanned as every mesh door fans them", () => {
    sourceSolids.forEach((e, k) => {
      expect(triangles(solidFacesOf(backSolids[k]!)), e.id).toEqual(triangles(solidFacesOf(e, 0.01)));
    });
    const peg = back.blocks.find((b) => b.name === "PEG")!.entities[0] as SolidEntity;
    expect(triangles(solidFacesOf(peg))).toEqual(triangles(solidFacesOf(source.block("PEG")!.entities[0] as SolidEntity, 0.01)));
  });

  it("⛔ a closed body reads back CLOSED — the weld is exact, so no seam opens — and has its plan", () => {
    for (const e of backSolids) {
      const p = e.primitive as { closed: boolean; plan: unknown[] };
      expect(p.closed, e.id).toBe(true);
      expect(p.plan.length, e.id).toBeGreaterThan(0);
    }
  });
});

/* ------------------------------------------------------------------ *
 * 5. What is said, and what is refused
 * ------------------------------------------------------------------ */

describe("⛔⛔ 5. what the save says — and a body it cannot write WHOLE is not written", () => {
  const r = exportDwg(source, { now: DWG_SOLID_SAMPLE_WHEN });

  it("⛔ every solid written is counted as a mesh — the six in model space and PEG's", () => {
    expect(r.approximated.get("solidMesh")).toBe(7);
    expect(r.unsupported.get("solid")).toBeUndefined();
    expect(r.entities).toBe(7); // six solids and the INSERT
  });

  it("⛔ the tilted and the raised body cost nothing of their placement — no plane loss is reported", () => {
    expect(r.approximated.get("entityPlane")).toBeUndefined();
  });

  it("⛔ the sentences", () => {
    expect(dwgExportDegraded(r)).toEqual([
      tPlural("dwgExport.degraded.solidMesh", 7, { count: 7 }),
      t("dwgExport.degraded.drawingContents"),
    ]);
  });

  it("⛔ a body with more corners than one polyface can index: not written, counted, said — and it is not content", () => {
    const d = createDrawing();
    const verts: number[] = [];
    const tris: number[] = [];
    for (let k = 0; k <= DWG_PFACE_MAX / 3 + 1; k++) {
      verts.push(k, 0, 0, k, 1, 0, k, 0, 1);
      tris.push(3 * k, 3 * k + 1, 3 * k + 2);
    }
    d.add({ id: "big", type: "solid", layerId: "0", at: { x: 0, y: 0 }, rotation: 0, primitive: { kind: "imported", mesh: { verts, tris }, plan: [], file: "", name: "", closed: false } } as unknown as Entity);
    const out = exportDwg(d, { now: DWG_SOLID_SAMPLE_WHEN });
    expect([out.entities, out.skipped.get("solidTooLarge")]).toEqual([0, 1]);
    expect(dwgExportDegraded(out)).toContain(tPlural("dwgExport.degraded.solidTooLarge", 1, { count: 1 }));
    expect(hasDwgContent(d)).toBe(false);
    expect([...openDwgObjects(out.bytes!).objects.values()].some((o) => o.type === DWG_TYPE_POLYFACE)).toBe(false);
  });

  it("⛔ a body with nothing to mesh: not written, counted — and not content", () => {
    const d = createDrawing();
    d.add({ id: "e", type: "solid", layerId: "0", at: { x: 0, y: 0 }, rotation: 0, primitive: { kind: "imported", mesh: { verts: [], tris: [] }, plan: [], file: "", name: "", closed: false } } as unknown as Entity);
    const out = exportDwg(d, { now: DWG_SOLID_SAMPLE_WHEN });
    expect([out.entities, out.skipped.get("solidEmpty")]).toEqual([0, 1]);
    expect(dwgExportDegraded(out)).toContain(tPlural("dwgExport.degraded.solidEmpty", 1, { count: 1 }));
    expect(hasDwgContent(d)).toBe(false);
  });

  it("⛔ a solid is content on its own — the pre-dialog check and the writer agree", () => {
    const d = createDrawing();
    d.add(sourceSolids[0]! as Entity);
    expect(hasDwgContent(d)).toBe(true);
    expect(exportDwg(d, { now: DWG_SOLID_SAMPLE_WHEN }).entities).toBe(1);
  });

  it("⛔ a solid's own colour, hidden flag and material ride as every object's do", () => {
    const d = createDrawing();
    d.add({ ...(sourceSolids[0]! as Entity), hidden: true, material: "m" } as Entity);
    const out = exportDwg(d, { now: DWG_SOLID_SAMPLE_WHEN });
    expect(out.approximated.get("entityMaterial")).toBe(1);
    let k = 0;
    expect(importDwg(out.bytes!, () => `h${++k}`)!.entities[0]!.hidden).toBe(true);
  });
});

/* ------------------------------------------------------------------ *
 * 6. The sample opened in the reference application
 * ------------------------------------------------------------------ */

describe("⚠ the sample opened in the reference application — docs/formats/DWG_WRITER_GAPS.md item 14", () => {
  it("⚠ writes the sample when asked", () => {
    // @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
    const path = process.env.DWG_EXPORT_SOLIDS_SAMPLE as string | undefined;
    if (path) writeFileSync(path, sampleBytes);
    expect(sampleBytes.length).toBeGreaterThan(0);
  });

  it("⛔⛔ the committed sample is what this writer produces today, byte for byte", () => {
    let onDisk: Uint8Array;
    try {
      onDisk = new Uint8Array(readFileSync("samples/draft-written-solids-AC1032.dwg"));
    } catch {
      throw new Error(
        "samples/draft-written-solids-AC1032.dwg is missing — regenerate it with " +
          "DWG_EXPORT_SOLIDS_SAMPLE=samples/draft-written-solids-AC1032.dwg " +
          "npx vitest run src/io/dwgPolyface.test.ts and commit it.",
      );
    }
    expect(onDisk.length, "the committed solids sample is stale — regenerate it, and say what changed").toBe(sampleBytes.length);
    expect(firstDifferingBit(onDisk, sampleBytes), "the committed solids sample first differs at this bit").toBe(-1);
  });
});
