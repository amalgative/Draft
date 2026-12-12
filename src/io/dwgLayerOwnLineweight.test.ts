import { describe, expect, it } from "vitest";
import { readDwgLayer } from "./convert/dwg";
import { dwgObjectCrcBytes } from "./convert/dwgObjectCrc";
import { applyDwgLayer } from "./dwgImport";
import { makeLayer } from "../engine/scene/layer";
import { BY_BACKGROUND } from "../engine/scene/entity";

/**
 * ⛔⛔ **A LAYER WITH ITS OWN LINEWEIGHT CAME IN WHITE — the hero drawing,
 * 2026-09-24.**
 *
 * `2007_libaray_plans_sections_hero.dwg` (AC1032) draws its elevation's trees
 * on layers `2` and `6` and its façade's `NET` hatch on `2`. The reference
 * application's 2027 release shows them yellow and magenta; Draft showed the
 * yellow ones WHITE and the hatch grey. Layer `6` was fine and layer `2` was
 * not, and the difference was not the colour — it was the lineweight.
 *
 * ⚠⚠ **The cause was the LAYER record's framing.** `readDwgLayer` read an
 * `Xdep` bit the record does not carry, then `Values` one bit late, then
 * *"seven unnamed bits"* that were `Values`' own high byte. Where `Values`' low
 * byte has bit 7 set — every `BYLWDEFAULT` layer, which is all 848 in the corpus
 * — both readings put the `CMC` in the same place. Layer `2` is plot + width
 * index 8, `Values = 0x0110`: low byte `0x10`, bit 7 clear. The misread then
 * consumed 26 bits where the true `Values` is 18, read the colour 8 bits late,
 * found no `0xC3` marker, and `applyDwgLayer` declined the whole record — so the layer kept
 * `BY_BACKGROUND`, and every ByLayer object on it drew in the foreground colour.
 * Layer `6` (`0x30`) parsed by luck, with `Values` reading 0 — so it arrived
 * **not plotting**, as did 21 other layers of the same drawing.
 *
 * ▶ The two records below are the reference application's own bytes for layers
 * `1` and `2`, CRC included — 34 bytes each: a name, flags, a colour and the
 * record's handles; nothing else of the drawing. The file itself is a private
 * real drawing and is not committed.
 */

const hex = (s: string) => Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16)));

/** LAYER `1`, handle 0xC1F8: ACI 1, `Values = 0x0150` (plot, width index 10, 0.40 mm). */
const LAYER_1 = hex("1d00550cc0b07e2a850018010000c300404c40068028204a0a21ea330a22ca1f4b49");
/** LAYER `2`, handle 0xC1F9: ACI 2, `Values = 0x0110` (plot, width index 8, 0.30 mm). */
const LAYER_2 = hex("1d00550cc0b07e6a810018020000c300404c80068028204a0a21ea330a22ca1f9cba");

describe("⛔⛔ a LAYER with its own lineweight keeps its colour", () => {
  /**
   * ⚠ The instrument first: the bytes are the reference application's,
   * unaltered, or the rest of this file proves nothing about it. §20.2's CRC
   * over the object says so.
   */
  it("the two records are intact — their own CRC checks", () => {
    for (const rec of [LAYER_1, LAYER_2]) {
      const body = rec.subarray(0, rec.length - 2);
      expect([...dwgObjectCrcBytes(body)]).toEqual([...rec.subarray(rec.length - 2)]);
    }
  });

  it("⛔⛔ reads the colour, the plot flag and the lineweight the reference application stored", () => {
    const one = readDwgLayer(LAYER_1, true, true)!.layer;
    const two = readDwgLayer(LAYER_2, true, true)!.layer;
    expect([one.name, one.colorKind, one.color, one.values]).toEqual(["1", "aci", 1, 0x0150]);
    expect([two.name, two.colorKind, two.color, two.values]).toEqual(["2", "aci", 2, 0x0110]);
    for (const l of [one, two]) {
      expect(l.plotting).toBe(true);
      expect(l.frozen).toBe(false);
      expect(l.locked).toBe(false);
    }
    // §20.4.54's `0x03E0`, the width enum: 10 is 0.40 mm, 8 is 0.30 mm.
    expect([one.lineweight, two.lineweight]).toEqual([10, 8]);
  });

  /**
   * ⛔ **The wiring, which is where the drafter saw it.** Before the fix the
   * reader returned `colorKind: "unknown"` for layer `2` and this left the
   * layer at `BY_BACKGROUND` — white on the dark canvas.
   */
  it("⛔⛔ and the Draft layer comes out red and yellow, plotting, not BY_BACKGROUND", () => {
    const layers = [LAYER_1, LAYER_2].map((rec) => {
      const r = readDwgLayer(rec, true, true)!.layer;
      const layer = makeLayer(r.name, BY_BACKGROUND);
      applyDwgLayer(layer, r);
      return layer;
    });
    expect(layers.map((l) => [l.name, l.color, l.plot])).toEqual([
      ["1", "#ff0000", true],
      ["2", "#ffff00", true],
    ]);
  });
});
