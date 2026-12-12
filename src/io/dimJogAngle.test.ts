import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { importDwg, dwgDimStyleOverrides } from "./dwgImport";
import { exportDxf } from "../engine/export/dxf";
import { exportDwg } from "./dwgExport";
import { createDrawing } from "../engine/scene/drawing";
import { defaultDimStyles } from "../engine/scene/dimStyle";
import { DEFAULT_UNITS } from "../engine/units/units";
import { readDwgDimStyle } from "./convert/dwg";
import { openDwgObjects } from "./__fixtures__/dwgObjects";

/**
 * ⛔⛔ **`DIMJOGANG` IN A DXF IS DEGREES** (0.6.7) — group 50 is an angle group;
 * the DWG field and the `$DIMJOGANG` header (group 40) are radians. See
 * `dimGroupUnits.ts` for the sources: DXF's own rule for 50–58, LibreDWG's
 * `rad2deg`/`deg2rad` on exactly this field, the reference application's
 * radians in the header's group 40, and ezdxf's degrees-valued default.
 *
 * Until 0.6.7 Draft wrote and read radians here — consistent with itself, and
 * a 45° jog reached ezdxf as 0.785.
 *
 * ## The oracles
 *
 * 1. **ezdxf 1.4.4** (`tools/ezdxfJogAngleFixture.py`): styles at 45° and 60°
 *    and a `DSTYLE` override to 30°, as ezdxf stores them, unconverted.
 * 2. **Draft's DXF read by ezdxf** (`tools/ezdxfDimStyleRead.py`): 45.
 * 3. **Draft's DWG**, its §20.4.68 field read raw: π/4, radians.
 */

const FIXTURES = new URL("../../fixtures/", import.meta.url);
const TEXT = readFileSync(new URL("ezdxf-jogangle.dxf", FIXTURES), "utf8") as string;
const ORACLE = JSON.parse(readFileSync(new URL("ezdxf-jogangle.json", FIXTURES), "utf8") as string) as {
  styles: Record<string, number | null>;
  dimensions: { style: string; override: Record<string, number> }[];
};
let n = 0;
const nextId = () => `j${++n}`;
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔⛔ reading: ezdxf's degrees", () => {
  it("⚠ the committed fixture reads in ezdxf exactly as the JSON says — 45, 60 and an override of 30", () => {
    const r = spawnSync("python3", ["tools/ezdxfJogAngleFixture.py", "--read", "fixtures/ezdxf-jogangle.dxf"], { encoding: "utf8" });
    if (r.status !== 0) {
      expect(EZDXF_PRESENT, `ezdxf is installed and could not read the fixture: ${r.stderr}`).toBe(false);
      return;
    }
    const again = JSON.parse(r.stdout) as typeof ORACLE;
    expect(again.styles).toEqual(ORACLE.styles);
    expect(again.dimensions).toEqual(ORACLE.dimensions);
    expect([ORACLE.styles.Jog45, ORACLE.styles.Jog60]).toEqual([45, 60]);
  });

  it("⛔ a 45° style holds (Draft draws every jog at 45°); a 60° one is lost; a 30° override is the dimension's loss", () => {
    const result = importDxf(TEXT, nextId);
    // ⚠ Two losses: the 60° style, and the one dimension overriding to 30°. The 45° style is not one.
    expect(result.dimStyleLosses.get("DIMJOGANG")).toBe(2);
    const alone = importDxf(TEXT.replace(/\n 50\r?\n60(\.0)?\r?\n/, "\n 50\n45\n"), nextId);
    expect(alone.dimStyleLosses.get("DIMJOGANG")).toBe(1);
  });
});

describe("⛔ a DWG's `DSTYLE` EED names the variable by its DXF group, so it is degrees there too", () => {
  // Chapter 28's items, R2007+ form: "DSTYLE", {, 1070 50, 1040 30, }.
  const le16 = (v: number) => [v & 0xff, v >> 8];
  const s = [..."DSTYLE"].map((c) => c.charCodeAt(0));
  const f64 = [...new Uint8Array(new Float64Array([30]).buffer)];
  const data = new Uint8Array([0, ...le16(6), ...s.flatMap((c) => [c, 0]), 2, 0, 70, ...le16(50), 40, ...f64, 2, 1]);

  it("⛔ an override of 30 is π/6", () => {
    const common = { eed: [{ app: 0x12, data }] } as never;
    const over = dwgDimStyleOverrides(common, new Map([[0x12, "ACAD"]]), true, () => "");
    expect(over.DIMJOGANG).toBeCloseTo(Math.PI / 6, 15);
  });
});

describe("⛔⛔ writing: degrees in the DXF, radians in the DWG", () => {
  const drawing = createDrawing();
  const [std] = defaultDimStyles();
  drawing.setDimStyles([...drawing.dimStyles(), { ...std!, id: "b", name: "Other", arrowSize: 2 }]);

  it("⛔ ezdxf reads Draft's DIMSTYLE group 50 as 45 — for every style", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-jog-${Date.now()}.dxf`;
    writeFileSync(path, exportDxf(drawing, "R2000").text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfDimStyleRead.py", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as { dimstyles: Record<string, { dimjogang: number }> };
      expect(Object.values(ez.dimstyles).map((s) => s.dimjogang)).toEqual([45, 45]);
    } finally {
      unlinkSync(path);
    }
  });

  it("⛔ and Draft reads its own DXF back with nothing lost", () => {
    expect([...importDxf(exportDxf(drawing, "R2000").text, nextId).dimStyleLosses]).toEqual([]);
  });

  it("⚠ the DWG field stays radians — π/4 — and reads back with nothing lost", () => {
    const bytes = exportDwg(drawing, { now: new Date(Date.UTC(2026, 9, 20)), units: DEFAULT_UNITS }).bytes!;
    const o = openDwgObjects(bytes);
    const jogs = [...o.objects.values()]
      .filter((x) => x.type === 0x45)
      .map((x) => readDwgDimStyle(x.bytes, o.fmt, o.r2013)!.dimStyle.values.DIMJOGANG);
    expect(jogs).toEqual([Math.PI / 4, Math.PI / 4]);
    expect([...importDwg(bytes, nextId)!.dimStyleLosses]).toEqual([]);
  });
});
