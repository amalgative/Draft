import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { dwgOldPolylineEntity, dwgPolylineEntity, importDwg } from "./dwgImport";
import { readDwgLwPolyline, type DwgLwPolyline, type DwgPolyline } from "./convert/dwg";
import { openDwgObjects } from "./__fixtures__/dwgObjects";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { DEFAULT_APPEARANCE, type Entity, type PolylineEntity } from "../engine/scene/entity";
import { JOB, corpusPath, realName, runUnless, withPrivate } from "../testing/privateFixtures";

/**
 * ⛔⛔ **A POLYLINE'S WIDTH COMES IN FROM DXF** (fix/093) — an LWPOLYLINE's
 * constant width (group 43) and per-vertex widths (40 / 41), a POLYLINE's
 * header defaults and each VERTEX's own. Until then the DXF reader read none
 * of them, so a wide polyline arrived as a hairline where the same drawing's
 * DWG kept its width; and both readers dropped a TAPER without a word.
 * `polylineWidthOf` is the one rule: one value on every segment is Draft's
 * constant `width`; anything else is counted `polylineWidthsVarying`.
 *
 * ## The oracles
 *
 * 1. **ezdxf 1.4.4** wrote `fixtures/ezdxf-polyline-widths.dxf`
 *    (`tools/ezdxfPolylineWidthFixture.py`) and its reading is in the JSON
 *    beside it, with each case's intended width written there by hand.
 * 2. **The reference application's twins**: every LWPOLYLINE's width read
 *    from the DXF equals the same handle's read from the DWG — two encodings,
 *    two readers, one file.
 * 3. **ezdxf reads Draft's DXF back** (R2000's group 43, R12's header 40 / 41).
 */

let n = 0;
const nextId = () => `w${++n}`;
const EZDXF = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;
const FIXTURE = "fixtures/ezdxf-polyline-widths";

interface Case {
  type: "LWPOLYLINE" | "POLYLINE";
  expect: number | "taper";
  vertexWidths: (number | null)[][];
}
const CASES = (JSON.parse(readFileSync(`${FIXTURE}.json`, "utf8") as string) as { polylines: Record<string, Case> }).polylines;

/** Each imported polyline by its layer's NAME — one case per layer. */
function byLayer(result: ReturnType<typeof importDxf>): Map<string, PolylineEntity> {
  const names = new Map(result.layers.map((l) => [l.id, l.name]));
  return new Map(
    result.entities.filter((e): e is PolylineEntity => e.type === "polyline").map((e) => [names.get(e.layerId) ?? e.layerId, e]),
  );
}

describe("⛔⛔ the DXF reader keeps a polyline's width — ezdxf's fixture, case by case", () => {
  const result = importDxf(readFileSync(`${FIXTURE}.dxf`, "utf8") as string, nextId);
  const read = byLayer(result);

  it("⛔ every case's width is the one it was built with; a taper comes in at none", () => {
    expect(Object.keys(CASES)).toHaveLength(12);
    const got = Object.fromEntries(Object.keys(CASES).map((k) => [k, read.get(k)?.width ?? (CASES[k]!.expect === "taper" ? "taper" : 0)]));
    expect(got).toEqual(Object.fromEntries(Object.entries(CASES).map(([k, c]) => [k, c.expect])));
    // ⚠ Said out loud: the tapers carry NO width, rather than one of theirs.
    for (const [k, c] of Object.entries(CASES)) if (c.expect === "taper") expect(read.get(k)!.width, k).toBeUndefined();
  });

  it("⛔ and every taper is counted — five, LWPOLYLINE and POLYLINE alike", () => {
    expect(result.polylineWidthsVarying).toBe(Object.values(CASES).filter((c) => c.expect === "taper").length);
    expect(result.polylineWidthsVarying).toBe(5);
  });

  it("⚠ a bulged polyline keeps its arcs with its width", () => {
    const e = read.get("LW_BULGE_CONSTANT")!;
    expect([e.width, e.vertices.map((v) => v.bulge)]).toEqual([0.6, [0.5, 0]]);
  });
});

describe("⛔ the DWG reader, by the same rule — its per-vertex widths and its old-style POLYLINE", () => {
  const lw = (constWidth: number, widths: [number, number][], flag = 0): DwgLwPolyline =>
    ({ flag, points: [[0, 0], [10, 0], [10, 10]], bulges: [], widths, constWidth }) as unknown as DwgLwPolyline;

  it("⛔ an LWPOLYLINE's per-vertex widths: one value is a width, a taper is counted — they were read and dropped", () => {
    let tapers = 0;
    const count = () => tapers++;
    const width = (p: DwgLwPolyline) => (dwgPolylineEntity(p, "0", nextId, count) as PolylineEntity).width;
    expect(width(lw(0.5, []))).toBe(0.5);
    expect(width(lw(0, [[0.3, 0.3], [0.3, 0.3], [9, 9]]))).toBe(0.3);
    expect(width(lw(0.7, [[0, 1], [1, 0], [0, 0]]))).toBeUndefined();
    // ⚠ Closed (§20.4.85's 0x200): the last vertex starts the closing segment.
    expect(width(lw(0, [[0.3, 0.3], [0.3, 0.3], [9, 9]], 0x200))).toBeUndefined();
    expect(tapers).toBe(2);
  });

  it("⛔ a 2D POLYLINE's header default and its VERTEX widths", () => {
    let tapers = 0;
    const header = (start: number, end: number) => ({ flags: 0, startWidth: start, endWidth: end }) as unknown as DwgPolyline;
    const v = (startWidth = 0, endWidth = 0) => ({ point: [0, 0, 0] as [number, number, number], bulge: 0, startWidth, endWidth });
    const width = (p: DwgPolyline, vs: ReturnType<typeof v>[]) =>
      (dwgOldPolylineEntity(p, vs, "0", nextId, () => tapers++) as PolylineEntity).width;
    expect(width(header(0.4, 0.4), [v(), v(), v()])).toBe(0.4);
    expect(width(header(0, 0), [v(0.2, 0.2), v(0.2, 0.2), v()])).toBe(0.2);
    expect(width(header(0.4, 0.4), [v(), v(1, 1), v()])).toBeUndefined();
    expect(tapers).toBe(1);
  });
});

describe("⛔ Draft's DXF writer writes the width back — and ezdxf and Draft read it", () => {
  const d = createDrawing();
  const widths = [0.5, 0.25, 2];
  widths.forEach((width, i) => {
    // ⚠ One layer each: ezdxf's reading is keyed by layer.
    d.addLayer({ ...d.layers()[0]!, id: `W${i}`, name: `W${i}` });
    d.add({
      id: `p${i}`,
      type: "polyline",
      layerId: `W${i}`,
      ...DEFAULT_APPEARANCE,
      vertices: [{ x: 0, y: i * 10, bulge: 0 }, { x: 10, y: i * 10, bulge: i === 2 ? 0.5 : 0 }, { x: 20, y: i * 10 + 5, bulge: 0 }],
      closed: i === 1,
      width,
    } as Entity);
  });

  for (const version of ["R2000", "R12"] as const) {
    it(`⛔ ${version}: Draft reads every width back`, () => {
      const back = importDxf(exportDxf(d, version).text, nextId).entities as PolylineEntity[];
      expect(back.map((e) => e.width)).toEqual(widths);
    });

    runUnless(EZDXF ? null : "ezdxf is not installed (pip install ezdxf==1.4.4)").it(
      `⛔ ${version}: ezdxf reads every width — ${version === "R2000" ? "group 43" : "the header's 40 / 41"}`,
      () => {
        const path = `${tmpdir()}/draft-polyline-widths-${version}-${Date.now()}.dxf`;
        writeFileSync(path, exportDxf(d, version).text);
        try {
          const r = spawnSync("python3", ["tools/ezdxfPolylineWidthFixture.py", "--read", path], { encoding: "utf8" });
          expect(r.status, r.stderr).toBe(0);
          const ez = (JSON.parse(r.stdout) as { polylines: Record<string, { type: string; constWidth?: number; defaults?: number[] }> }).polylines;
          // ⚠ R2000 writes an LWPOLYLINE's 43; R12 a POLYLINE's header default, start and end.
          expect(Object.fromEntries(Object.entries(ez).map(([k, v]) => [k, version === "R2000" ? [v.type, v.constWidth] : [v.type, v.defaults]]))).toEqual(
            Object.fromEntries(widths.map((w, i) => [`W${i}`, version === "R2000" ? ["LWPOLYLINE", w] : ["POLYLINE", [w, w]]])),
          );
        } finally {
          unlinkSync(path);
        }
      },
    );
  }
});

/** A DXF's records as pair lists, each with its handle (group 5). */
function dxfRecords(text: string, type: string): Map<string, string[]> {
  const lines = text.split(/\r?\n/);
  const out = new Map<string, string[]>();
  let current: string[] | null = null;
  let handle = "";
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    const value = lines[i + 1]!;
    if (code === 0) {
      if (current && handle) out.set(handle, current);
      current = value.trim() === type ? [] : null;
      handle = "";
    }
    if (!current) continue;
    current.push(lines[i]!.trim(), value);
    if (code === 5 && !handle) handle = value.trim().toUpperCase();
  }
  return out;
}

const TWINS = [
  ["basement.dwg", "basement_v1.dxf"],
  [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`)],
  ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;

withPrivate(TWINS.flatMap(([dwg, dxf]) => [corpusPath(dwg), corpusPath(dxf)])).it(
  "⛔⛔ the reference application's twins: every LWPOLYLINE's width from the DXF is the same handle's from the DWG",
  () => {
    const totals = { polylines: 0, wide: 0, tapers: 0 };
    for (const [dwgName, dxfName] of TWINS) {
      const o = openDwgObjects(corpusPath(dwgName));
      const fromDwg = new Map<string, { width?: number; taper: boolean }>();
      for (const [handle, raw] of o.objects) {
        if (raw.type !== 0x4d) continue;
        const read = readDwgLwPolyline(raw.bytes, o.fmt, o.r2013);
        if (!read) continue;
        let taper = false;
        const e = dwgPolylineEntity(read.polyline, "0", nextId, () => (taper = true)) as PolylineEntity;
        fromDwg.set(handle.toString(16).toUpperCase(), { width: e.width, taper });
      }
      const text = readFileSync(corpusPath(dxfName), "latin1") as string;
      const fromDxf = new Map<string, { width?: number; taper: boolean }>();
      for (const [handle, pairs] of dxfRecords(text, "LWPOLYLINE")) {
        const one = importDxf(["0", "SECTION", "2", "ENTITIES", ...pairs, "0", "ENDSEC", "0", "EOF", ""].join("\n"), nextId);
        const e = one.entities.find((x): x is PolylineEntity => x.type === "polyline");
        fromDxf.set(handle, { width: e?.width, taper: one.polylineWidthsVarying > 0 });
      }
      // ⚠ Every handle in both, then every width — so a polyline one side lost cannot pass.
      expect([...fromDxf.keys()].sort(), dxfName).toEqual([...fromDwg.keys()].sort());
      for (const [handle, dwg] of fromDwg) expect(fromDxf.get(handle), `${dxfName} ${handle}`).toEqual(dwg);
      // ⛔ And through each whole DOOR: the two readers count the same tapers.
      const doors = [
        importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!.polylineWidthsVarying,
        importDxf(text, nextId).polylineWidthsVarying,
      ];
      expect(doors[0], dxfName).toBe(doors[1]);
      expect(doors[0], dxfName).toBe([...fromDwg.values()].filter((v) => v.taper).length);
      totals.polylines += fromDwg.size;
      totals.wide += [...fromDwg.values()].filter((v) => v.width !== undefined).length;
      totals.tapers += [...fromDwg.values()].filter((v) => v.taper).length;
    }
    // ⚠ Not vacuous: ezdxf counts 3 wide (each twin's `_ARCHTICK`) and 4 tapering among them (measured 2026-10-21).
    expect(totals.wide).toBe(3);
    expect(totals.tapers).toBe(4);
    expect(totals.polylines).toBeGreaterThan(1000);
  },
);
