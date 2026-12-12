import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { exportDxf } from "./dxf";
import { DxfBlockNames } from "./blockNames";
import { exportDwg } from "../../io/dwgExport";
import { importDxf } from "../../io/dxfImport";
import { importDwg } from "../../io/dwgImport";
import { openDwgObjects } from "../../io/__fixtures__/dwgObjects";
import { readDwgEntryName } from "../../io/convert/dwg";
import { createDrawing } from "../scene/drawing";
import { defaultDimStyles } from "../scene/dimStyle";
import { makeBlockRefFields, type BlockDefinition } from "../scene/block";
import { makeDimensionFields } from "../scene/dimension";
import { measureDimension } from "../dimension/geometry";
import { DEFAULT_APPEARANCE, type Entity } from "../scene/entity";
import { DEFAULT_UNITS } from "../units/units";

/**
 * ⛔⛔ **A WRITTEN FILE NAMES EACH BLOCK ONCE** (0.6.7) — `DxfBlockNames`, and
 * the DWG writer's own allocator held to the same rule.
 *
 * The drive that found it: a DXF imported, saved as DXF and imported again
 * went from 10 "block definitions" to 20, because the drawing held the file's
 * `*Model_Space`, `_DOT` and `*D1`… as blocks and the writer wrote its OWN
 * beside them. The import half is `importBlocks.ts`; this is the writer half,
 * for a drawing that holds such names anyway — one saved before the import
 * fix, or a drafter's block called `_DOT`.
 */

const line = (id: string, y: number): Entity =>
  ({ id, type: "line", layerId: "0", ...DEFAULT_APPEARANCE, a: { x: 0, y }, b: { x: 1, y } }) as Entity;
const block = (id: string, y: number): BlockDefinition => ({ id, name: id, basePoint: { x: 0, y: 0 }, entities: [line(`${id}-l`, y)] }) as BlockDefinition;

function drawing() {
  const d = createDrawing();
  const [std] = defaultDimStyles();
  // ⚠ A dotted style, so the writer writes its OWN `_DOT`; and a dimension, so its own `*D1`.
  d.setDimStyles([{ ...std!, arrow: "dot" }]);
  for (const [id, y] of [["*Model_Space", 1], ["_DOT", 2], ["*D1", 3], ["DOOR", 4], ["door", 5]] as const) d.setBlock(block(id, y));
  let k = 0;
  for (const id of ["_DOT", "*D1", "DOOR", "door"]) {
    d.add({ id: `r${k}`, layerId: "0", ...DEFAULT_APPEARANCE, ...makeBlockRefFields(id, { x: 10 * k++, y: 0 }) } as Entity);
  }
  const f = makeDimensionFields("aligned", { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 1 });
  d.add({ id: "dim", layerId: "0", ...DEFAULT_APPEARANCE, ...f, measurement: measureDimension(f) } as Entity);
  return d;
}

/** Each record's `2` (name), for every `0 <type>` record. */
function namesOf(text: string, type: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: string[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    if (lines[i] !== "0" || lines[i + 1] !== type) continue;
    for (let j = i + 2; j + 1 < lines.length && lines[j] !== "0"; j += 2) {
      if (lines[j] === "2") {
        out.push(lines[j + 1]!);
        break;
      }
    }
  }
  return out;
}
const dupes = (names: string[]) => names.filter((n, i) => names.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i);
let counter = 0;
const nextId = () => `b${++counter}`;
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔⛔ the DXF writer", () => {
  for (const version of ["R2000", "R12"] as const) {
    it(`${version}: no BLOCK and no BLOCK_RECORD name twice — not even a space's, an arrowhead's or a *D`, () => {
      const text = exportDxf(drawing(), version).text;
      const blocks = namesOf(text, "BLOCK");
      expect(dupes(blocks)).toEqual([]);
      expect(dupes(namesOf(text, "BLOCK_RECORD"))).toEqual([]);
      // ⚠ Not vacuous: the drafter's five — and at R2000 the writer's spaces, `_DOT` and dimension picture too (R12 explodes a dimension).
      expect(blocks.length).toBe(version === "R2000" ? 9 : 5);
    });
  }

  it("⛔ every INSERT still finds ITS block — the renamed ones under their new names", () => {
    const back = importDxf(exportDxf(drawing(), "R2000").text, nextId);
    const refs = back.entities.filter((e) => e.type === "blockref") as (Entity & { definitionId: string })[];
    expect(refs).toHaveLength(4);
    const ys = refs.map((r) => {
      const def = back.blocks.find((b) => b.id === r.definitionId);
      expect(def, r.definitionId).toBeDefined();
      return (def!.entities[0] as Entity & { a: { y: number } }).a.y;
    });
    // `_DOT`'s line at 2, `*D1`'s at 3, `DOOR`'s at 4 and `door`'s at 5 — each reference to its own.
    expect(ys).toEqual([2, 3, 4, 5]);
  });

  it("⛔ ezdxf's auditor finds nothing in the file", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-blocknames-${Date.now()}.dxf`;
    writeFileSync(path, exportDxf(drawing(), "R2000").text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      expect((JSON.parse(r.stdout) as { audit: number }).audit).toBe(0);
    } finally {
      unlinkSync(path);
    }
  });

  it("⚠ the allocator: a claim twice THROWS; an allocation never repeats", () => {
    const names = new DxfBlockNames();
    names.claim("_DOT");
    expect(() => names.claim("_dot")).toThrow();
    expect(names.allocate("a", "X")).toBe("X");
    expect(names.allocate("b", "x")).toBe("x_2");
    expect(names.allocate("c", "*Model_Space")).toBe("*U1");
    expect(names.anonymous("D")).toBe("*D1");
    expect(names.of("b")).toBe("x_2");
  });
});

describe("⛔ the DWG writer — the same drawing", () => {
  it("no named BLOCK_HEADER twice, and every reference finds its own block", () => {
    const bytes = exportDwg(drawing(), { now: new Date(Date.UTC(2026, 9, 20)), units: DEFAULT_UNITS }).bytes!;
    const o = openDwgObjects(bytes);
    const named = [...o.objects.values()]
      .filter((x) => x.type === 0x31)
      .map((x) => readDwgEntryName(x.bytes, o.fmt, o.r2013) ?? "")
      // ⚠ An anonymous header is stored BARE (`*D`, `*U`) — many of one name by the format's own design.
      .filter((n) => !/^\*[A-Za-z]$/.test(n));
    expect(dupes(named)).toEqual([]);
    const back = importDwg(bytes, nextId)!;
    const refs = back.entities.filter((e) => e.type === "blockref") as (Entity & { definitionId: string })[];
    const ys = refs.map((r) => (back.blocks.find((b) => b.id === r.definitionId)!.entities[0] as Entity & { a: { y: number } }).a.y);
    expect(ys).toEqual([2, 3, 4, 5]);
  });
});
