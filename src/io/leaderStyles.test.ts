import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see fontFamily.test.ts
import { readFileSync } from "node:fs";
// @ts-expect-error no @types/node in this app tsconfig
import { spawnSync } from "node:child_process";
import { importDxf } from "./dxfImport";
import { importDwg } from "./dwgImport";
import { acadRawColour, mleaderOverridesFromAcad } from "./dimStyleImport";
import { aciToHex } from "../engine/color/aciPalette";
import type { DimensionEntityFields } from "../engine/scene/dimension";
import type { Entity } from "../engine/scene/entity";
import { JOB, corpusPath, itPrivate, realName } from "../testing/privateFixtures";

/**
 * ⛔⛔ **LEADERS TAKE THE FILE'S DIMENSION STYLE** (0.6.7) — a LEADER its
 * DIMSTYLE (DXF group 3, DWG §20.4.47's second handle) and its own `DSTYLE`
 * overrides, as a DIMENSION does; a MULTILEADER what it DRAWS (arrowhead,
 * leader-line colour and lineweight, note colour) as its leaders' overrides.
 *
 * ## The oracles
 *
 * 1. **ezdxf 1.4.4** (`tools/ezdxfLeaderFixture.py`) wrote the file and read
 *    it back; Draft is held to ezdxf's reading.
 * 2. **The reference application's DWG/DXF twins** (private): every LEADER
 *    comes in with the same style and overrides through both doors.
 *
 * ⛔ **And a DWG MULTILEADER's properties, since 0.6.7** — `readDwgMLeader`
 * walks §20.4.86's context and §20.4.48's properties, and both readers map
 * them through `mleaderOverridesFromAcad`: drawn colours, weight, arrowhead,
 * the context's text height, arrow size and landing gap, and the note's text
 * STYLE (group 343). They were PINNED missing from the DWG until then.
 */

const FIXTURES = new URL("../../fixtures/", import.meta.url);
const TEXT = readFileSync(new URL("ezdxf-leaders.dxf", FIXTURES), "utf8") as string;
const ORACLE = JSON.parse(readFileSync(new URL("ezdxf-leaders.json", FIXTURES), "utf8") as string) as {
  leaders: { style: string; override: Record<string, number> }[];
  mleaders: { arrow: string; lineColor: number; textColor: number; lineweight: number; textStyle: string }[];
};

type Dim = DimensionEntityFields & Entity;
let n = 0;
const nextId = () => `l${++n}`;
const result = importDxf(TEXT, nextId);
const leaders = result.entities.filter((e) => e.type === "dimension" && (e as Dim).dimType === "leader") as Dim[];

const EZDXF_PRESENT = spawnSync("python3", ["-c", "import ezdxf"], { encoding: "utf8" }).status === 0;

describe("⛔⛔ ezdxf's LEADERs and MULTILEADERs, read by Draft against ezdxf's own reading", () => {
  it("⚠ the committed fixture reads in ezdxf exactly as the JSON says", () => {
    const r = spawnSync("python3", ["tools/ezdxfLeaderFixture.py", "--read", "fixtures/ezdxf-leaders.dxf"], { encoding: "utf8" });
    if (r.status !== 0) {
      expect(EZDXF_PRESENT, `ezdxf is installed and could not read the fixture: ${r.stderr}`).toBe(false);
      return;
    }
    const again = JSON.parse(r.stdout) as typeof ORACLE;
    expect(again.leaders).toEqual(ORACLE.leaders);
    expect(again.mleaders).toEqual(ORACLE.mleaders);
  });

  it("⛔ each LEADER is in the style ezdxf names, with ezdxf's DSTYLE overrides — and its own landing", () => {
    expect(leaders).toHaveLength(ORACLE.leaders.length + ORACLE.mleaders.length);
    for (const [i, l] of ORACLE.leaders.entries()) {
      const d = leaders[i]!;
      expect(d.styleId, `leader ${i}`).toBe(l.style);
      const want: Record<string, unknown> = { leaderLanding: 2 };
      // Ticks has DIMSCALE 1, so a size override is the drawn size.
      if (l.override.dimasz !== undefined) want.arrowSize = l.override.dimasz;
      if (l.override.dimclrd !== undefined) want.lineColor = aciToHex(l.override.dimclrd);
      expect(d.overrides, `leader ${i}`).toEqual(want);
    }
  });

  it("⛔ a style's DIMLDRBLK is its LEADER sub-style's arrow, so its leaders draw it", () => {
    const ticks = result.dimStyles.find((s) => s.name === "Ticks")!;
    expect(ticks.arrow).toBe("tick");
    expect(ticks.subStyles?.leader?.arrow).toBe("dot");
    expect(result.dimStyleLosses.get("DIMLDRBLK") ?? 0).toBe(0);
  });

  it("⛔ each MULTILEADER's arrowhead, line colour and lineweight are its leaders' overrides; a ByBlock note colour is none", () => {
    const mine = leaders.slice(ORACLE.leaders.length);
    const ARROWS: Record<string, string> = { _OPEN: "open", _DOT: "dot", _ARCHTICK: "tick", _NONE: "none", "": "closed-filled" };
    for (const [i, m] of ORACLE.mleaders.entries()) {
      const o = mine[i]!.overrides!;
      expect(o.arrow, `mleader ${i}`).toBe(ARROWS[m.arrow]);
      expect(o.lineColor, `mleader ${i}`).toBe(acadRawColour(m.lineColor));
      expect(o.lineColor, `mleader ${i}`).not.toBeNull();
      expect(o.lineweight, `mleader ${i}`).toBe(m.lineweight / 100);
      expect(acadRawColour(m.textColor)).toBeNull();
      expect("textColor" in o, `mleader ${i}`).toBe(false);
      // ⛔ The note's text STYLE, group 343, as the id of the style ezdxf names (0.6.7).
      expect(o.textStyleId, `mleader ${i}`).toBe(m.textStyle);
    }
  });

  it("⛔ mleaderOverridesFromAcad: the context's sizes as the style's fields — the landing GAP is the text gap; a zero is no override", () => {
    expect(mleaderOverridesFromAcad({ textHeight: 3, arrowSize: 4.5, landingGap: 1.5, textStyleId: "Notes" }).overrides).toEqual({
      textHeight: 3,
      arrowSize: 4.5,
      textGap: 1.5,
      textStyleId: "Notes",
    });
    expect(mleaderOverridesFromAcad({ textHeight: 0, arrowSize: 0, landingGap: 0 }).overrides).toEqual({});
  });

  it("acadRawColour reads the high byte: ByLayer and ByBlock follow, an index, a true colour", () => {
    expect(acadRawColour(0xc0000000)).toBeNull();
    expect(acadRawColour(0xc1000000)).toBeNull();
    expect(acadRawColour(0xc3000001)).toBe(aciToHex(1));
    expect(acadRawColour(0xc2123456)).toBe("#123456");
    // Signed, as a DXF writes it.
    expect(acadRawColour(-1023410175)).toBe(aciToHex(1));
  });
});

const TWINS = [
  ["basement.dwg", "basement_v1.dxf"],
  [realName(`${JOB}.dwg`), realName(`${JOB}.dxf`)],
  ["Amalagtive_template.dwt", "Amalagtive_template.dxf"],
] as const;

itPrivate(
  "⛔⛔ the reference application's twins: every LEADER and every MULTILEADER's leaders, both doors alike",
  TWINS.flatMap(([dwg, dxf]) => [corpusPath(dwg), corpusPath(dxf)]),
  () => {
    let styled = 0;
    let mleaders = 0;
    const parted: string[] = [];
    /**
     * ⚠ Numbers to 1e-12 relative: a DXF states a real in 16 significant
     * digits, so the two doors part in the last place (0.49999999999999967
     * from the DWG's bits, 0.4999999999999997 from the DXF's text).
     */
    const close = (x: unknown, y: unknown): boolean =>
      typeof x === "number" && typeof y === "number"
        ? Math.abs(x - y) <= 1e-12 * Math.max(1, Math.abs(y))
        : JSON.stringify(x) === JSON.stringify(y);
    const sameOverrides = (x: Record<string, unknown> | undefined, y: Record<string, unknown> | undefined) => {
      const kx = Object.keys(x ?? {}).sort();
      const ky = Object.keys(y ?? {}).sort();
      return JSON.stringify(kx) === JSON.stringify(ky) && kx.every((k) => close(x![k], y![k]));
    };
    for (const [dwgName, dxfName] of TWINS) {
      const a = importDwg(new Uint8Array(readFileSync(corpusPath(dwgName))), nextId)!;
      const b = importDxf(readFileSync(corpusPath(dxfName), "latin1") as string, nextId);
      const all = (r: { entities: Entity[]; blocks: { entities: Entity[] }[]; layouts: { entities: Entity[] }[] }) =>
        [...r.entities, ...r.blocks.flatMap((x) => x.entities), ...r.layouts.flatMap((x) => x.entities)].filter(
          (e) => e.type === "dimension" && (e as Dim).dimType === "leader",
        ) as Dim[];
      const r6 = (x: number) => x.toFixed(6);
      const key = (d: Dim) => `${r6(d.origin1.x)} ${r6(d.origin1.y)} ${r6(d.linePoint.x)} ${r6(d.linePoint.y)}`;
      const theirs = new Map<string, Dim[]>();
      for (const d of all(b)) theirs.set(key(d), [...(theirs.get(key(d)) ?? []), d]);
      for (const d of all(a)) {
        const twin = theirs.get(key(d))?.shift();
        if (!twin) continue;
        /**
         * ⛔ A LEADER and — since 0.6.7, when §20.4.86's property block is read —
         * a MULTILEADER's leaders: the same style and overrides through both
         * doors. (The MULTILEADER's were PINNED missing from the DWG before.)
         */
        expect(d.styleId, `${dwgName} ${key(d)}`).toBe(twin.styleId);
        if (!sameOverrides(d.overrides as never, twin.overrides as never)) {
          const fields = [...new Set([...Object.keys(d.overrides ?? {}), ...Object.keys(twin.overrides ?? {})])].filter(
            (k) => !close((d.overrides as Record<string, unknown> | undefined)?.[k], (twin.overrides as Record<string, unknown> | undefined)?.[k]),
          );
          parted.push(`${dwgName.length} ${fields.join(",")}`);
        }
        if (d.styleId !== "Standard") styled++;
        // A MULTILEADER's leader: its DXF states a drawn text height AND a leader-line colour.
        if (twin.overrides?.textHeight !== undefined && twin.overrides?.lineColor !== undefined) mleaders++;
      }
    }
    /**
     * ⚠ PINNED, one leader of 131: a MULTILEADER whose landing the DWG states as
     * 1.560 and its DXF twin as 1.021 (ezdxf reads 1.020617 there too, so the
     * DXF side is read right). It differed before 0.6.7's property walk, which
     * does not touch the landing, and is not explained — recorded, not hidden.
     */
    expect(parted).toEqual(["23 leaderLanding"]);
    expect(styled).toBeGreaterThan(0);
    // ⚠ Not vacuous: the MULTILEADERs' leaders, with their drawn text height, line colour and arrowhead.
    expect(mleaders).toBeGreaterThan(100);
  },
  120_000,
);
