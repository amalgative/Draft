import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { spawnSync } from "node:child_process";
import { ACI_BASE, isExactAci, toAci } from "./dxfColor";
import { ACI_PALETTE, aciToHex } from "../color/aciPalette";

/**
 * ⚠⚠ **THE WRITER'S TABLE, AGAINST THE SAME ORACLE THE READER'S USES.**
 *
 * Two of these fifteen were wrong until 2026-09-06 — index 12 and index 250 —
 * and nothing could have caught it: **the writer's table was checked against
 * itself.** `isExactAci` asks whether a colour equals `ACI_BASE`'s entry, and
 * `ACI_BASE` was the only statement of what that entry is.
 *
 * ⚠ **The reader landing made the error worse rather than exposing it.**
 * `#333333` mapped to 250, was reported as EXACT because the table agreed with
 * itself, and the new 255-entry reader handed back black. **Lost-and-reported
 * became wrong-and-silent.**
 */
/**
 * ⚠ ONE spawn for every index, not one each. The first version asked python
 * sixteen times and took nine seconds — a test that times out on its own
 * plumbing tells you nothing about the thing it is checking.
 */
function ezdxfFor(indices: readonly number[]): Map<number, [number, number, number]> | null {
  const r = spawnSync(
    "python3",
    [
      "-c",
      `import ezdxf.colors as c, json, sys
print(json.dumps({i: [c.aci2rgb(int(i)).r, c.aci2rgb(int(i)).g, c.aci2rgb(int(i)).b] for i in sys.argv[1].split(",")}))`,
      indices.join(","),
    ],
    { encoding: "utf8" },
  );
  if (r.status !== 0) return null;
  try {
    const raw = JSON.parse(r.stdout) as Record<string, [number, number, number]>;
    return new Map(Object.entries(raw).map(([k, v]) => [Number(k), v]));
  } catch {
    return null;
  }
}

describe("⚠⚠ the writer's palette agrees with the reader's, and with ezdxf", () => {
  it("every ACI_BASE entry matches ezdxf, or ezdxf is absent and says so", () => {
    const theirs = ezdxfFor(ACI_BASE.map((e) => e.index));
    if (theirs === null) {
      expect(ACI_BASE.length, "no ezdxf — only the cross-check below ran").toBeGreaterThan(0);
      return;
    }
    expect(ACI_BASE.map((e) => ({ index: e.index, rgb: e.rgb }))).toEqual(
      ACI_BASE.map((e) => ({ index: e.index, rgb: theirs.get(e.index) })),
    );
  });

  /**
   * ⚠⚠ **The check that survives without ezdxf, and it is the one that matters:
   * the two tables must not disagree with EACH OTHER.** A colour written as an
   * index and read back through the palette has to come home.
   */
  it("⚠⚠ ACI_BASE agrees with the 255-entry reader table, entry for entry", () => {
    for (const { index, rgb } of ACI_BASE) {
      const hex = `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
      expect(ACI_PALETTE[index], `index ${index}`).toBe(hex);
    }
  });

  /**
   * ⚠ The round trip that was silently wrong: a dark grey went out as 250,
   * was called EXACT, and came back black.
   */
  it("⚠⚠ a colour called EXACT comes home unchanged", () => {
    for (const color of ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#808080", "#c0c0c0"]) {
      expect(isExactAci(color), color).toBe(true);
      expect(ACI_PALETTE[toAci(color)], color).toBe(color);
    }
  });

  /**
   * ⚠⚠ **BLACK IS THE ONE EXCEPTION AND IT IS NOT A COUNTER-EXAMPLE.**
   * `toAci("#000000")` answers 7 — *the opposite of the paper* — and the reader
   * declines to colour 7 at all, so black goes out as the foreground and comes
   * back as the foreground. **On white paper that draws black.** Round-tripping
   * it through `ACI_PALETTE[7]` would compare against `#ffffff`, which is the
   * value the sentinel has to hold and never the value it means.
   */
  it("⚠ black goes out as the FOREGROUND, not as a palette colour", () => {
    expect(toAci("#000000")).toBe(7);
    expect(isExactAci("#000000")).toBe(true);
    expect(aciToHex(7), "7 must never become a literal").toBeNull();
  });

  it("⚠ and #333333 is no longer called exact, because it is not", () => {
    // ⚠⚠ It still maps to 250 — that IS the nearest — but the report now says
    // it was approximated, which it always was.
    expect(toAci("#333333")).toBe(250);
    expect(isExactAci("#333333")).toBe(false);
  });
});
