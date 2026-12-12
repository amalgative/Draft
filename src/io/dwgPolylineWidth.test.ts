import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { exportDwg } from "./dwgExport";
import { importDwg } from "./dwgImport";
import { readDwgLwPolyline, type DwgLwPolyline } from "./convert/dwg";
import { openDwgObjects, type DwgOpened } from "./__fixtures__/dwgObjects";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity, type PolylineEntity } from "../engine/scene/entity";
import { JOB, corpusPath, realName, runUnless, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A POLYLINE GOES INTO A DWG AS ONE LWPOLYLINE, ITS ARCS AND ITS WIDTH
 * KEPT** (fix/094). Until then the DWG writer exploded a bulged polyline into
 * LINEs and ARCs (counted `polylineBulge`) and wrote every polyline at
 * constant width 0, so a wide one arrived a hairline with nothing said.
 *
 * ## The oracles
 *
 * 1. **The reference application's twins, for the spelling** — 299 of 299
 *    bulged LWPOLYLINEs carry flag 16 and one bulge PER VERTEX, an open one's
 *    last bulge 0 (228 of 228); a constant width is flag 4 (`_ARCHTICK`).
 * 2. **The public library drawing, record by record** — every LWPOLYLINE in
 *    `fixtures/dwg/library-final-model-AC1032.dwg`, read by Draft and written
 *    back, is the same record: flag, points, bulges and width.
 * 3. **Draft's DWG reader** — width and bulges back exactly, one entity.
 * 4. **ezdxf 1.4.4 on the DXF writer's equivalent** — the same polylines from
 *    Draft's R2000 DXF, read by ezdxf, have the shape Draft's DWG reader reads
 *    back from the DWG.
 *
 * ⛔ **No independent DWG reader is available here**: ezdxf does not read the
 * format and LibreCAD hangs headless on one, so nothing outside Draft has
 * opened these files.
 */

let n = 0;
const nextId = () => `p${++n}`;
const WHEN = new Date(Date.UTC(2026, 9, 21));
const EZDXF = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

/** Every LWPOLYLINE in a DWG, as the fields a writer chooses. */
function lwpolylines(o: DwgOpened): DwgLwPolyline[] {
  const out: DwgLwPolyline[] = [];
  for (const [, raw] of o.objects) {
    if (raw.type !== 0x4d) continue;
    const r = readDwgLwPolyline(raw.bytes, o.fmt, o.r2013);
    if (r) out.push(r.polyline);
  }
  return out;
}

const poly = (id: string, vertices: [number, number, number][], closed: boolean, width?: number): Entity =>
  ({
    id,
    type: "polyline",
    layerId: "0",
    ...DEFAULT_APPEARANCE,
    vertices: vertices.map(([x, y, bulge]) => ({ x, y, bulge })),
    closed,
    ...(width !== undefined ? { width } : {}),
  }) as Entity;

const CASES: Entity[] = [
  poly("straight", [[0, 0, 0], [10, 0, 0], [10, 5, 0]], false),
  poly("wide", [[0, 10, 0], [10, 10, 0], [10, 15, 0]], false, 0.5),
  poly("bulged", [[0, 20, 1], [10, 20, 0], [20, 30, -0.5]], false),
  poly("closedBulged", [[0, 40, 0.25], [10, 40, 0], [10, 50, 0.4], [0, 50, 0]], true),
  poly("wideBulged", [[0, 60, 0.5], [10, 60, -0.3], [20, 60, 0]], false, 1.25),
  poly("wideClosed", [[0, 70, 0], [10, 70, 0], [10, 80, 1]], true, 0.2),
];

describe("⛔⛔ the DWG writer: one LWPOLYLINE, its arcs and width — and Draft's reader reads them back exactly", () => {
  const d = createDrawing();
  for (const e of CASES) d.add(e);
  const out = exportDwg(d, { now: WHEN });
  const back = importDwg(out.bytes!, nextId)!.entities as PolylineEntity[];

  it("⛔ every polyline is ONE polyline, and nothing is counted", () => {
    expect(back.map((e) => e.type)).toEqual(CASES.map(() => "polyline"));
    expect(Object.fromEntries(out.approximated)).toEqual({});
    expect(out.entities).toBe(CASES.length);
  });

  it("⛔ its width and its bulges come back exactly — an open one's last bulge 0, as the reference application writes it", () => {
    const want = (CASES as PolylineEntity[]).map((e) => ({
      width: e.width,
      closed: e.closed,
      vertices: e.vertices.map((v, i) => ({ x: v.x, y: v.y, bulge: !e.closed && i === e.vertices.length - 1 ? 0 : v.bulge })),
    }));
    expect(back.map((e) => ({ width: e.width, closed: e.closed, vertices: e.vertices }))).toEqual(want);
  });

  it("⛔ the records: flag 4 for a width, 16 for bulges with one per vertex, 512 closed", () => {
    const records = lwpolylines(openDwgObjects(out.bytes!));
    expect(records.map((r) => [r.flag, r.constWidth, r.bulges.length, r.points.length])).toEqual([
      [0, 0, 0, 3],
      [4, 0.5, 0, 3],
      [16, 0, 3, 3],
      [16 + 512, 0, 4, 4],
      [4 + 16, 1.25, 3, 3],
      [4 + 16 + 512, 0.2, 3, 3],
    ]);
  });
});

describe("⛔⛔ the public library drawing: every LWPOLYLINE, read by Draft and written back, is the same record", () => {
  const LIBRARY = "fixtures/dwg/library-final-model-AC1032.dwg";

  // ⚠ 120 s, as every other test that imports the whole library drawing allows: measured
  // 2026-10-30 at 22 s alone and past 60 s inside a loaded gate (808 s, several agents
  // building), which failed f9844633 on time, not on a result.
  it("⛔ flag, points, bulges and width — 532 records, 21 of them bulged, every one but an arrowhead's", { timeout: 120_000 }, () => {
    const original = lwpolylines(openDwgObjects(LIBRARY));
    const read = importDwg(new Uint8Array(readFileSync(LIBRARY)), nextId)!;
    const d = createDrawing();
    for (const l of read.layers) if (!d.layer(l.id)) d.addLayer(l);
    for (const b of read.blocks) d.setBlock(b);
    for (const e of read.entities) d.add(e);
    const written = lwpolylines(openDwgObjects(exportDwg(d, { now: WHEN }).bytes!));
    /**
     * ⚠ What this writer spells differently, said: an open polyline's last
     * bulge is 0 (the library's own writer left 4 non-zero; the reference
     * application's twins 0 on 228 of 228 — and it starts no segment), and
     * the elevation bit 8 (one record) is not written, counted `entityPlane`.
     */
    const spelled = (p: DwgLwPolyline) => {
      const closed = (p.flag & 512) !== 0;
      const bulges = p.bulges.map((b, i) => (!closed && i === p.bulges.length - 1 ? 0 : b));
      const bulged = bulges.some((b) => b !== 0);
      return JSON.stringify({
        flag: (p.flag & ~8 & ~16) | (bulged ? 16 : 0),
        width: p.constWidth,
        points: p.points,
        bulges: bulged ? bulges : [],
      });
    };
    const key = (p: DwgLwPolyline) => JSON.stringify({ flag: p.flag, width: p.constWidth, points: p.points, bulges: p.bulges });
    expect(original).toHaveLength(532);
    expect(original.filter((p) => p.flag & 16)).toHaveLength(21);
    /**
     * ⚠ One record is not written, and it is not this writer's: `_ArchTick`'s
     * tick, in an arrowhead block IMPORT does not keep (`importBlocks.ts`) and
     * no style here names — so 531 of 532, the missing one said exactly.
     */
    const tick = JSON.stringify({ flag: 4, width: 0.15, points: [[-0.5, -0.5], [0.5, 0.5]], bulges: [] });
    const expected = original.map(spelled).sort();
    expected.splice(expected.indexOf(tick), 1);
    expect(written.map(key).sort()).toEqual(expected);
  });
});

runUnless(EZDXF ? null : "ezdxf is not installed (pip install ezdxf==1.4.4)").it(
  "⛔ ezdxf on the DXF writer's equivalent: every polyline's width, closed flag, points and bulges agree with Draft's DWG",
  () => {
    const d = createDrawing();
    CASES.forEach((e, i) => {
      d.addLayer({ ...d.layers()[0]!, id: `L${i}`, name: `L${i}` });
      d.add({ ...e, layerId: `L${i}` } as Entity);
    });
    const path = `${tmpdir()}/draft-dwg-polyline-${Date.now()}.dxf`;
    writeFileSync(path, exportDxf(d, "R2000").text);
    let ez: Record<string, { closed: boolean; constWidth: number; vertexWidths: number[][] }>;
    let vertices: Record<string, number[][]>;
    try {
      const r = spawnSync("python3", ["tools/ezdxfPolylineWidthFixture.py", "--read", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      ez = (JSON.parse(r.stdout) as { polylines: typeof ez }).polylines;
      const b = spawnSync(
        "python3",
        ["-c", "import ezdxf,json,sys; d=ezdxf.readfile(sys.argv[1]); print(json.dumps({e.dxf.layer:[[round(x,9),round(y,9),round(b,9)] for x,y,s,w,b in e.get_points('xyseb')] for e in d.modelspace().query('LWPOLYLINE')}))", path],
        { encoding: "utf8" },
      );
      expect(b.status, b.stderr).toBe(0);
      vertices = JSON.parse(b.stdout) as Record<string, number[][]>;
    } finally {
      unlinkSync(path);
    }
    const back = importDwg(exportDwg(d, { now: WHEN }).bytes!, nextId)!;
    const names = new Map(back.layers.map((l) => [l.id, l.name]));
    for (const e of back.entities as PolylineEntity[]) {
      const name = names.get(e.layerId)!;
      const fromEzdxf = ez[name]!;
      expect([e.closed, e.width ?? 0], name).toEqual([fromEzdxf.closed, fromEzdxf.constWidth]);
      // ⚠ ezdxf reads the DXF's bulges as written; an open one's last starts no segment.
      const fromDxf = vertices[name]!.map(([x, y, b], i, all) => ({ x, y, bulge: !e.closed && i === all.length - 1 ? 0 : b }));
      expect(e.vertices, name).toEqual(fromDxf);
    }
    expect(back.entities).toHaveLength(CASES.length);
  },
);

const TWINS = ["basement.dwg", realName(`${JOB}.dwg`), "Amalagtive_template.dwt"];

withPrivate(TWINS.map((f) => corpusPath(f))).it(
  "⛔ the reference application's spelling, re-measured: one bulge per vertex, an open one's last 0, width on flag 4",
  () => {
    let bulged = 0;
    let lastOpen = 0;
    for (const f of TWINS) {
      for (const p of lwpolylines(openDwgObjects(corpusPath(f)))) {
        if (p.flag & 4) expect(p.constWidth, f).toBeGreaterThan(0);
        if (!(p.flag & 16)) continue;
        bulged++;
        expect(p.bulges.length, f).toBe(p.points.length);
        if (!(p.flag & 512)) {
          lastOpen++;
          expect(p.bulges[p.bulges.length - 1], f).toBe(0);
        }
      }
    }
    expect([bulged, lastOpen]).toEqual([299, 228]);
  },
);
