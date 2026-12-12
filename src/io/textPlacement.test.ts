import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { tmpdir } from "node:os";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { exportDxf } from "../engine/export/dxf";
import { createDrawing } from "../engine/scene/drawing";
import { makeText, type Entity } from "../engine/scene/entity";
import { JOB, corpusPath, itPrivate, realName } from "../testing/privateFixtures";

/**
 * ⛔⛔ **WHERE A DXF TEXT SITS AND WHICH WAY IT RUNS** (0.6.7) — the two places
 * the DWG and DXF readers disagreed in the reference application's twins, and
 * in both the DXF reader was the one wrong:
 *
 * - an MTEXT's direction is its group 11 X-AXIS VECTOR when it has one (the
 *   reference application writes that and no 50) — read as 50 alone, every
 *   turned note came in level;
 * - an ATTDEF's (and ATTRIB's) vertical alignment is group 74, its 73 being
 *   the field length — read as 73, every aligned attribute came in
 *   baseline-aligned at its INSERTION point, a few hundredths from its DWG
 *   twin, which places it by its alignment point.
 *
 * ## The oracles
 *
 * 1. **ezdxf 1.4.4** (`tools/ezdxfTextPlacementFixture.py`): `get_rotation()`
 *    and `get_placement()`.
 * 2. **The reference application's twins** (private): every text agrees through
 *    both doors — place, rotation, alignment and wrap width.
 * 3. **Draft's own writer**, read back by Draft and by ezdxf: it wrote an
 *    attribute's alignment as 73 too, so ezdxf read every one as baseline.
 */

const FIXTURES = new URL("../../fixtures/", import.meta.url);
const TEXT = readFileSync(new URL("ezdxf-textplacement.dxf", FIXTURES), "utf8") as string;
interface EzText {
  type: string;
  text: string;
  tag: string;
  halign: number;
  valign: number;
  at: [number, number];
  rotation: number;
}
const ORACLE = JSON.parse(readFileSync(new URL("ezdxf-textplacement.json", FIXTURES), "utf8") as string) as {
  mtexts: { text: string; rotation: number }[];
  texts: EzText[];
};

type Text = Entity & { content: string; tag?: string; at: { x: number; y: number }; rotation: number; hAlign: string; vAlign: string; wrapWidth?: number };
let n = 0;
const nextId = () => `p${++n}`;
const result = importDxf(TEXT, nextId);
const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;
const H = ["left", "center", "right"];
const V = ["baseline", "bottom", "middle", "top"];
const DEG = Math.PI / 180;

describe("⛔⛔ ezdxf's placements, read by Draft", () => {
  it("⚠ the committed fixture reads in ezdxf exactly as the JSON says", () => {
    const r = spawnSync("python3", ["tools/ezdxfTextPlacementFixture.py", "--read", "fixtures/ezdxf-textplacement.dxf"], { encoding: "utf8" });
    if (r.status !== 0) {
      expect(EZDXF_PRESENT, `ezdxf is installed and could not read the fixture: ${r.stderr}`).toBe(false);
      return;
    }
    expect(JSON.parse(r.stdout)).toMatchObject(ORACLE);
  });

  it("⛔ an MTEXT runs along its group 11 vector, which wins over 50; 50 alone otherwise", () => {
    for (const m of ORACLE.mtexts) {
      const t = result.entities.find((e) => (e as Text).content === m.text) as Text;
      expect(t.rotation, m.text).toBeCloseTo(m.rotation * DEG, 12);
    }
  });

  it("⛔ a TEXT and an ATTDEF take ezdxf's alignment — an ATTDEF's vertical from 74 — and sit at its point", () => {
    const defs = result.blocks.find((b) => b.id === "TAG")!.entities as Text[];
    const texts = result.entities.filter((e) => e.type === "text" && !ORACLE.mtexts.some((m) => m.text === (e as Text).content)) as Text[];
    const mine = [...texts, ...defs];
    expect(mine).toHaveLength(ORACLE.texts.length);
    ORACLE.texts.forEach((ez, i) => {
      const t = mine[i]!;
      expect([t.hAlign, t.vAlign], `${ez.type} ${ez.text}`).toEqual([H[ez.halign], V[ez.valign]]);
      expect([t.at.x, t.at.y], `${ez.type} ${ez.text}`).toEqual(ez.at);
    });
    // ⚠ Not vacuous: every vertical alignment is there, in both kinds.
    expect(new Set(defs.map((d) => d.vAlign))).toEqual(new Set(["top", "middle", "bottom"]));
  });
});

describe("⛔ Draft's writer states an attribute's vertical alignment as 74", () => {
  const drawing = createDrawing();
  const aligned = [
    makeText("a", { x: 0, y: 0 }, "", 1, "0", { tag: "TOP", hAlign: "center", vAlign: "top" }),
    makeText("b", { x: 0, y: 2 }, "", 1, "0", { tag: "MID", hAlign: "right", vAlign: "middle" }),
    makeText("c", { x: 0, y: 4 }, "", 1, "0", { tag: "BOT", vAlign: "bottom" }),
  ];
  drawing.setBlock({ id: "FIELDS", basePoint: { x: 0, y: 0 }, entities: aligned } as never);
  const text = exportDxf(drawing, "R2000").text;

  it("⛔ Draft reads its own attributes back with their alignment", () => {
    const back = importDxf(text, nextId);
    const defs = back.blocks.find((b) => b.id === "FIELDS")!.entities as Text[];
    expect(defs.map((d) => [d.tag, d.hAlign, d.vAlign])).toEqual([["TOP", "center", "top"], ["MID", "right", "middle"], ["BOT", "left", "bottom"]]);
  });

  it("⚠ and no ATTDEF carries a 73 — an attribute's 73 is its FIELD LENGTH", () => {
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const codes: string[][] = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      if (lines[i] === "0") codes.push([lines[i + 1]!]);
      else codes[codes.length - 1]?.push(lines[i]!);
    }
    const attdefs = codes.filter((c) => c[0] === "ATTDEF");
    expect(attdefs).toHaveLength(3);
    for (const c of attdefs) expect(c.includes("73"), c.join(" ")).toBe(false);
  });

  it("⛔ and so does ezdxf", () => {
    if (!EZDXF_PRESENT) return;
    const path = `${tmpdir()}/draft-placement-${Date.now()}.dxf`;
    writeFileSync(path, text);
    try {
      const r = spawnSync("python3", ["tools/ezdxfTextPlacementFixture.py", "--read", path], { encoding: "utf8" });
      expect(r.status, r.stderr).toBe(0);
      const ez = JSON.parse(r.stdout) as typeof ORACLE;
      expect(ez.texts.filter((t) => t.type === "ATTDEF").map((t) => [t.tag, H[t.halign], V[t.valign]])).toEqual([
        ["TOP", "center", "top"],
        ["MID", "right", "middle"],
        ["BOT", "left", "bottom"],
      ]);
    } finally {
      unlinkSync(path);
    }
  });
});

describe("⛔⛔ the reference application's twins — every text placed alike through both doors", () => {
  const PAIRS: [string, string][] = [
    ["basement.dwg", "basement_v1.dxf"],
    [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`)],
    ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
  ];
  for (const [dwgName, dxfName] of PAIRS) {
    itPrivate(`${dwgName.length}-character pair`, [corpusPath(dwgName), corpusPath(dxfName)], () => {
      const a = importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!;
      const b = importDxf(readFileSync(corpusPath(dxfName), "latin1") as string, nextId);
      const texts = (r: typeof a | typeof b) => {
        const out = new Map<string, Text[]>();
        const scopes: [string, Entity[]][] = [
          ["model", r.entities],
          ...r.blocks.map((x) => [`block ${x.id.startsWith("*") ? "*" : x.id}`, x.entities] as [string, Entity[]]),
          ...r.layouts.map((x, i) => [`layout ${i}`, x.entities] as [string, Entity[]]),
        ];
        for (const [scope, list] of scopes) {
          for (const e of list) {
            if (e.type !== "text") continue;
            const t = e as Text;
            // ⚠ Matched by scope, layer, words and height — never printed, the words are private.
            const key = `${scope}|${t.layerId}|${t.content}|${(e as Text & { height: number }).height.toFixed(9)}`;
            out.set(key, [...(out.get(key) ?? []), t]);
          }
        }
        return out;
      };
      const dwg = texts(a);
      const dxf = texts(b);
      let compared = 0;
      let turned = 0;
      let aligned = 0;
      const wrong: string[] = [];
      const close = (x: number, y: number) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x));
      for (const [key, xs] of dwg) {
        const ys = dxf.get(key);
        expect(ys?.length, "every text has its twin").toBe(xs.length);
        xs.forEach((x, i) => {
          const y = ys![i]!;
          compared++;
          if (x.rotation % (2 * Math.PI) !== 0) turned++;
          if (x.tag && x.vAlign !== "baseline") aligned++;
          const same =
            close(x.at.x, y.at.x) &&
            close(x.at.y, y.at.y) &&
            close(x.rotation, y.rotation) &&
            x.hAlign === y.hAlign &&
            x.vAlign === y.vAlign &&
            close(x.wrapWidth ?? 0, y.wrapWidth ?? 0);
          if (!same) wrong.push(`#${compared} ${x.tag ? "attribute" : "text"} ${x.hAlign}/${x.vAlign} r=${x.rotation.toFixed(4)} vs ${y.hAlign}/${y.vAlign} r=${y.rotation.toFixed(4)}`);
        });
      }
      expect(wrong).toEqual([]);
      expect(compared).toBeGreaterThan(300);
      // ⚠ Not vacuous: turned notes and aligned attributes are both there.
      expect(turned).toBeGreaterThan(0);
      expect(aligned).toBeGreaterThan(0);
    });
  }
});
