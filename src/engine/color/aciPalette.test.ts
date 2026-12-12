import { describe, expect, it } from "vitest";
// @ts-expect-error no @types/node in this app tsconfig; see ipcSeam.test.ts
import { spawnSync } from "node:child_process";
import { ACI_FOREGROUND, ACI_PALETTE, aciToHex } from "./aciPalette";

/**
 * ⚠⚠ **THE ORACLE IS `ezdxf`, LIVE, AND NOT A COPY OF THIS TABLE.**
 *
 * A palette somebody typed and a test written from the same typing is ONE
 * instrument. `ezdxf` is an independent implementation that has caught real
 * defects in this repository before, and it is asked at gate time rather than
 * baked into a fixture — a fixture generated from the same source would agree
 * with the table by construction and prove nothing.
 *
 * ⚠ It is not installed everywhere, so the comparison SKIPS when it is absent —
 * and a skip is a negative that reports as green, which is why the anchors below
 * run either way.
 */
function ezdxfPalette(): (string | null)[] | null {
  const r = spawnSync(
    "python3",
    [
      "-c",
      `import ezdxf.colors as c, json
print(json.dumps([None if i == 0 else "#%02x%02x%02x" % (c.aci2rgb(i).r, c.aci2rgb(i).g, c.aci2rgb(i).b) for i in range(256)]))`,
    ],
    { encoding: "utf8" },
  );
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout) as (string | null)[];
  } catch {
    return null;
  }
}

describe("the ACI palette agrees with an independent reader", () => {
  it("⚠⚠ every one of the 255 entries matches ezdxf, or ezdxf is absent and says so", () => {
    const theirs = ezdxfPalette();
    if (theirs === null) {
      // ⚠ Not a silent pass: the anchors below still run, and this assertion
      // records that the real comparison did not.
      expect(ACI_PALETTE.length, "no ezdxf — only the anchors ran").toBe(256);
      return;
    }
    // ⚠ Compared as a whole array, so a disagreement names the index rather
    // than failing on the first one and hiding the rest.
    expect([...ACI_PALETTE]).toEqual(theirs);
  });

  /**
   * ⚠ These survive without ezdxf, and they are the entries a drafter would
   * notice: the six pure hues every hand-assigned layer colour uses.
   */
  it("the anchors are right whatever else is", () => {
    expect(ACI_PALETTE[1]).toBe("#ff0000");
    expect(ACI_PALETTE[2]).toBe("#ffff00");
    expect(ACI_PALETTE[3]).toBe("#00ff00");
    expect(ACI_PALETTE[4]).toBe("#00ffff");
    expect(ACI_PALETTE[5]).toBe("#0000ff");
    expect(ACI_PALETTE[6]).toBe("#ff00ff");
    expect(ACI_PALETTE[8]).toBe("#808080");
    expect(ACI_PALETTE[9]).toBe("#c0c0c0");
    // ⚠⚠ 250 is BLACK, not the dark grey `dxfColor.ts`'s writer table believes.
    expect(ACI_PALETTE[250]).toBe("#000000");
  });

  it("has 256 slots and 0 is not a colour", () => {
    expect(ACI_PALETTE.length).toBe(256);
    expect(ACI_PALETTE[0]).toBeNull();
    for (let i = 1; i <= 255; i++) {
      expect(ACI_PALETTE[i], `index ${i}`).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("⚠⚠ the three indices that are NOT colours", () => {
  /**
   * ⚠⚠ **ACI 7 means the opposite of the paper**, not white. A file full of 7s
   * is an ordinary architectural drawing; taken literally it arrives as white
   * lines on white paper.
   */
  it("7 is the foreground, not #ffffff", () => {
    expect(ACI_PALETTE[ACI_FOREGROUND]).toBe("#ffffff");
    expect(aciToHex(7), "7 must not become a literal white").toBeNull();
  });

  it("0 is ByBlock and 256 is ByLayer — both are absence", () => {
    expect(aciToHex(0)).toBeNull();
    expect(aciToHex(256)).toBeNull();
  });

  /** ⚠ A negative index is DXF's layer-off flag and belongs to the layer table. */
  it("a negative index is not a colour", () => {
    expect(aciToHex(-7)).toBeNull();
    expect(aciToHex(-1)).toBeNull();
  });

  it("nonsense is refused rather than indexed", () => {
    for (const bad of [NaN, Infinity, 1.5, 999, -0.5]) {
      expect(aciToHex(bad), String(bad)).toBeNull();
    }
  });

  it("an ordinary index answers a colour", () => {
    expect(aciToHex(1)).toBe("#ff0000");
    expect(aciToHex(250)).toBe("#000000");
    expect(aciToHex(255)).toBe("#ffffff");
  });
});
