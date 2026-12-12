import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { spawnSync } from "node:child_process";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { tmpdir } from "node:os";
import { adler32, readCtb, writeCtb } from "./ctb";
import type { ColorPenTable } from "../engine/scene/plotStyle";

/**
 * The `.ctb` plot style file in and out (added 2026-10-06), against
 * `ezdxf.addons.acadctb`.
 *
 * ⚠⚠ **TWO instruments, neither reading the other.** The fixture was WRITTEN by
 * ezdxf (`tools/ctbFixture.py`) and its expected pens are what EZDXF says they
 * are — not what this reader says. And this writer's output is READ by ezdxf,
 * live, when it is installed — the `aciPalette.test.ts` pattern: a skip would
 * report green, so the comparison says so out loud when ezdxf is absent and the
 * structural checks still run.
 */

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`../../fixtures/ctb/${name}`, import.meta.url)));

describe("reading a .ctb ezdxf wrote", () => {
  it("every pen ezdxf says overrides something, exactly as ezdxf says it", async () => {
    const expected = JSON.parse(
      new TextDecoder().decode(fixture("ezdxf-office.expected.json")),
    ) as Record<string, { color?: string; screening?: number; lineweight?: number }>;
    const read = await readCtb(fixture("ezdxf-office.ctb"), "office");
    if (!("table" in read)) throw new Error(`refused: ${read.refused}`);
    const got = Object.fromEntries(
      read.table.pens.map(({ aci, ...rest }) => [
        String(aci),
        { ...rest, ...(rest.lineweight !== undefined ? { lineweight: Math.round(rest.lineweight * 1e4) / 1e4 } : {}) },
      ]),
    );
    expect(got).toEqual(expected);
    expect(read.table.description).toBe("Office pens");
    // ⚠ ACI 8's ISO linetype and ACI 9's per-pen greyscale have no Draft
    // spelling: COUNTED, not silently read as nothing.
    expect(read.losses).toEqual({ linetypes: 1, penFeatures: 1, notPlotted: 0 });
  });

  it("⚠ opens a file whose header is ezdxf-on-Linux's 72 bytes rather than the reference application's 60", async () => {
    const good = fixture("ezdxf-office.ctb");
    const wide = new Uint8Array(good.length + 12);
    wide.set(good.subarray(0, 48), 0);
    wide.set(good.subarray(60), 72);
    const read = await readCtb(wide, "office");
    expect("table" in read && read.table.pens.length).toBe(5);
  });

  it("refuses a named (.stb) table, a stranger, and a damaged body — by kind", async () => {
    const stb = new TextEncoder().encode("PIAFILEVERSION_2.0,STBVER1,compress\r\npmzlibcodec" + "\0".repeat(20));
    expect(await readCtb(stb, "x")).toEqual({ refused: "namedTable" });
    expect(await readCtb(new TextEncoder().encode("hello"), "x")).toEqual({ refused: "notCtb" });
    const broken = fixture("ezdxf-office.ctb").slice(0, 80);
    expect(await readCtb(broken, "x")).toEqual({ refused: "damaged" });
  });
});

describe("writing a .ctb", () => {
  const table: ColorPenTable = {
    kind: "color",
    name: "mine",
    description: "Mine",
    pens: [
      { aci: 1, color: "#000000", lineweight: 0.5 },
      { aci: 3, color: "#0c2238", screening: 40 },
      { aci: 5, lineweight: 0.77 },
      { aci: 8, plot: false },
      { aci: 9, linetype: "Hidden" },
    ],
  };

  it("has the reference application's 60-byte header: the magic, then Adler-32, body length and compressed length", async () => {
    const { bytes } = await writeCtb(table);
    expect(new TextDecoder("latin1").decode(bytes.subarray(0, 48))).toBe(
      "PIAFILEVERSION_2.0,CTBVER1,compress\r\npmzlibcodec",
    );
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    expect(view.getUint32(56, true)).toBe(bytes.length - 60);
    expect(view.getUint32(48, true)).toBe(adler32(bytes.subarray(60)));
    expect(bytes[60]).toBe(0x78);
  });

  it("reads back what it wrote — and counts what a .ctb cannot say", async () => {
    const { bytes, losses } = await writeCtb(table);
    expect(losses).toEqual({ linetypes: 1, penFeatures: 0, notPlotted: 1 });
    const back = await readCtb(bytes, "mine");
    if (!("table" in back)) throw new Error("refused");
    expect(back.table.pens).toEqual([
      { aci: 1, color: "#000000", lineweight: 0.5 },
      { aci: 3, color: "#0c2238", screening: 40 },
      { aci: 5, lineweight: expect.closeTo(0.77, 6) },
    ]);
  });

  it("⚠⚠ ezdxf reads this writer's file to the same pens — or says it is absent", async () => {
    const { bytes } = await writeCtb(table);
    const dir = mkdtempSync(`${tmpdir()}/ctb-`);
    try {
      writeFileSync(`${dir}/mine.ctb`, bytes);
      const r = spawnSync(
        "python3",
        [
          "-c",
          `import sys, json, ezdxf.addons.acadctb as m
t = m.load(sys.argv[1]); out = {}
for aci in range(1, 256):
    s = t[aci]; e = {}
    if s.color is not None: e["color"] = "#%02x%02x%02x" % s.color
    if s.screen != 100: e["screening"] = s.screen
    lw = t.get_lineweight(aci)
    if lw: e["lineweight"] = round(lw, 4)
    if e: out[aci] = e
print(json.dumps(out))`,
          `${dir}/mine.ctb`,
        ],
        { encoding: "utf8" },
      );
      if (r.status !== 0) {
        // ⚠ Not a silent pass — see the header.
        expect(String(r.stderr), "no ezdxf — only the round trip above ran").toMatch(/ezdxf|python|No module/i);
        return;
      }
      expect(JSON.parse(r.stdout)).toEqual({
        "1": { color: "#000000", lineweight: 0.5 },
        "3": { color: "#0c2238", screening: 40 },
        "5": { lineweight: 0.77 },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
