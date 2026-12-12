/**
 * Mapping Draft's CSS colours onto ACI (the DXF colour index) values (spec.md §13.2).
 *
 * DXF R12 has no true colour: an entity's colour is an INDEX into a 256-entry
 * palette that every reader interprets the same way. So export has to choose a
 * nearest match, and the choice is visible in the receiving program — which is
 * why the first seven indices are pinned exactly rather than left to the nearest
 * search. They are the colours a drafter actually assigns to layers, and getting
 * "red" back as index 12 instead of 1 looks like a bug to whoever opens the file.
 */

/**
 * The first 15 ACI entries, which cover nearly all hand-assigned layer colours.
 *
 * ⚠⚠ **TWO OF THESE WERE WRONG UNTIL 2026-09-06, and the reader landing made it
 * worse rather than exposing it harmlessly.** Index 12 was `(189,0,0)` where the
 * palette says `(165,0,0)`, and index 250 was `(51,51,51)` where it is BLACK.
 *
 * ⚠ **`#333333` traced through Draft's own round trip:** `toAci` answered 250,
 * `isExactAci` answered TRUE *because this table agreed with itself*, so no
 * degradation note was shown — and the new reader handed back `#000000`.
 * ***Before the reader that colour was LOST and REPORTED; after it, it was WRONG
 * and SILENT***, which is strictly worse.
 *
 * ⚠⚠ **`dxfColorPalette.test.ts` now compares every entry against `ezdxf` live**, the
 * same oracle the 255-entry reader table uses. **A hand-corrected table checked
 * by hand is one instrument — and the only reason this was found at all is that
 * the reader had a real oracle and the writer did not.**
 *
 * ⚠ Exported for that comparison alone. The nearest-match search is still the
 * only consumer.
 */
export const ACI_BASE: { index: number; rgb: [number, number, number] }[] = [
  { index: 1, rgb: [255, 0, 0] }, // red
  { index: 2, rgb: [255, 255, 0] }, // yellow
  { index: 3, rgb: [0, 255, 0] }, // green
  { index: 4, rgb: [0, 255, 255] }, // cyan
  { index: 5, rgb: [0, 0, 255] }, // blue
  { index: 6, rgb: [255, 0, 255] }, // magenta
  { index: 7, rgb: [255, 255, 255] }, // white / black, per background
  { index: 8, rgb: [128, 128, 128] },
  { index: 9, rgb: [192, 192, 192] },
  { index: 10, rgb: [255, 0, 0] },
  { index: 12, rgb: [165, 0, 0] },
  { index: 30, rgb: [255, 127, 0] },
  { index: 40, rgb: [255, 191, 0] },
  { index: 150, rgb: [0, 127, 255] },
  { index: 250, rgb: [0, 0, 0] },
];

/** Parse `#rgb`, `#rrggbb`, or a handful of names, to 0–255 components. */
export function parseColor(color: string): [number, number, number] | null {
  const s = color.trim().toLowerCase();
  const named: Record<string, [number, number, number]> = {
    black: [0, 0, 0],
    white: [255, 255, 255],
    red: [255, 0, 0],
    green: [0, 128, 0],
    blue: [0, 0, 255],
    yellow: [255, 255, 0],
    cyan: [0, 255, 255],
    magenta: [255, 0, 255],
    gray: [128, 128, 128],
    grey: [128, 128, 128],
  };
  if (named[s]) return named[s];

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s);
  if (!hex) return null;
  const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1];
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/**
 * Nearest ACI index for a colour.
 *
 * Returns 7 for anything unparseable — the index that renders as black on white
 * paper and white on a black background, so an unknown colour is always visible
 * whichever way the receiving program is set up. A dropped or invisible entity
 * is far harder to notice than one in a slightly wrong shade.
 */
export function toAci(color: string): number {
  const rgb = parseColor(color);
  if (!rgb) return 7;

  let best = 7;
  let bestDistance = Infinity;
  for (const entry of ACI_BASE) {
    const d =
      (entry.rgb[0] - rgb[0]) ** 2 + (entry.rgb[1] - rgb[1]) ** 2 + (entry.rgb[2] - rgb[2]) ** 2;
    if (d < bestDistance) {
      bestDistance = d;
      best = entry.index;
    }
  }
  // Near-black and near-white both mean "the default pen" in a CAD drawing, and
  // both are index 7 — the palette entry whose meaning flips with the background.
  const [r, g, b] = rgb;
  if (r < 40 && g < 40 && b < 40) return 7;
  return best;
}

/**
 * Is this colour EXACTLY one of the 255 palette entries?
 *
 * ⚠⚠ **The question R12 turns on.** R12 has no true colour, so every colour is
 * written as the nearest index — and `#ff0000` is index 1 exactly while
 * `#123456` is index 250, which is near-black. **A drafter whose drawing is
 * primary colours loses nothing; one with a dark navy loses it entirely**, and
 * the report should be able to tell them apart rather than warning both.
 *
 * ⚠ Uses the same near-black rule as `toAci`, so a colour that function maps to
 * 7 by that rule is not called exact by this one.
 */
export function isExactAci(color: string): boolean {
  const rgb = parseColor(color);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  if (r < 40 && g < 40 && b < 40) return r === 0 && g === 0 && b === 0;
  const index = toAci(color);
  const entry = ACI_BASE.find((c) => c.index === index);
  return !!entry && entry.rgb[0] === r && entry.rgb[1] === g && entry.rgb[2] === b;
}

/** ByLayer, as DXF spells it. */
export const ACI_BYLAYER = 256;
/** ByBlock, as DXF spells it. */
export const ACI_BYBLOCK = 0;
