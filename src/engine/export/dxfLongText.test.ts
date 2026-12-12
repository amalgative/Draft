import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { exportDxf } from "./dxf";
import { importDxf } from "../../io/dxfImport";
import { DXF_MAX_STRING, dxfCaretEncode, dxfTextLines } from "../../io/dxfEncoding";
import { createDrawing } from "../scene/drawing";
import { makeText, type Entity } from "../scene/entity";
import { t } from "../../i18n/t";

/**
 * ⛔⛔ **A SINGLE-LINE TEXT LONGER THAN ONE DXF STRING** (0.6.7).
 *
 * A TEXT has no continuation group (MTEXT has group 3), so the most one TEXT
 * can say is one string: 255 characters at R12 and 2049 from R2000, "without
 * line endings" — ezdxf 1.4.4's `MAX_STR_LEN` and `EXT_MAX_STR_LEN`, from the
 * format reference. Draft wrote any length; a line past the limit is now
 * broken at its spaces into single-line TEXTs below it, as a multi-line text
 * is, and REPORTED. A line within the limit goes out whole, as before — ezdxf
 * writes and reads a 399-character R2000 TEXT whole, and so does Draft.
 *
 * ⚠ The reference application's own DXFs hold no TEXT past 32 characters, so
 * they cannot settle what it does with a longer one; the limit is the format's.
 */

const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;
let n = 0;
const nextId = () => `l${++n}`;
const words = (count: number) => Array.from({ length: count }, (_, i) => `W${String(i).padStart(3, "0")}`).join(" ");

function exported(content: string, version: "R12" | "R2000") {
  const drawing = createDrawing();
  drawing.add(makeText("t", { x: 0, y: 0 }, content, 2, "0"));
  return exportDxf(drawing, version);
}
const textsOf = (text: string) =>
  importDxf(text, nextId).entities.filter((e) => e.type === "text").map((e) => (e as Entity & { content: string }).content);

function ezdxfTexts(text: string): string[] | null {
  if (!EZDXF_PRESENT) return null;
  const path = `${tmpdir()}/draft-longtext-${Date.now()}-${n}.dxf`;
  writeFileSync(path, text);
  try {
    const r = spawnSync("python3", ["tools/ezdxfLongTextFixture.py", "--read", path], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    return (JSON.parse(r.stdout) as { texts: { text: string; decoded: string }[] }).texts.map((x) => x.decoded);
  } finally {
    unlinkSync(path);
  }
}

describe("⛔ within the limit: written whole, read whole", () => {
  it("R2000: a 399-character line is ONE TEXT — and ezdxf and Draft read it back exactly; nothing reported", () => {
    const line = words(80);
    expect(line.length).toBe(399);
    const out = exported(line, "R2000");
    expect(textsOf(out.text)).toEqual([line]);
    const ez = ezdxfTexts(out.text);
    if (ez) expect(ez).toEqual([line]);
    expect(out.report.degraded).not.toContain(t("dxfExport.degraded.textTooLong", { limit: DXF_MAX_STRING.r2000 }));
  });
});

describe("⛔⛔ past the limit: broken at spaces, each part within it, every word in order — and reported", () => {
  for (const [version, limit, count] of [["R12", DXF_MAX_STRING.r12, 120], ["R2000", DXF_MAX_STRING.r2000, 500]] as const) {
    it(`${version}: a line of ${count} words becomes TEXTs of at most ${limit} characters`, () => {
      const line = words(count);
      expect(line.length).toBeGreaterThan(limit);
      const out = exported(line, version);
      const parts = textsOf(out.text);
      expect(parts.length).toBeGreaterThan(1);
      for (const p of parts) expect(dxfCaretEncode(p).length).toBeLessThanOrEqual(limit);
      expect(parts.join(" ")).toBe(line);
      const ez = ezdxfTexts(out.text);
      if (ez) expect(ez).toEqual(parts);
      expect(out.report.degraded).toContain(t("dxfExport.degraded.textTooLong", { limit }));
    });
  }

  it("⚠ the limit counts the ENCODED line: 200 carets are 400 characters in the file", () => {
    const line = "^".repeat(200);
    const parts = textsOf(exported(line, "R12").text);
    expect(parts.join("")).toBe(line);
    expect(parts.length).toBe(2);
  });
});

describe("dxfTextLines", () => {
  it("fits → itself; breaks at spaces; a word longer than the limit is split inside", () => {
    expect(dxfTextLines("AB CD", 5)).toEqual(["AB CD"]);
    expect(dxfTextLines("AB CD EF", 5)).toEqual(["AB CD", "EF"]);
    expect(dxfTextLines("ABCDEFGHIJ K", 4)).toEqual(["ABCD", "EFGH", "IJ K"]);
  });
});
