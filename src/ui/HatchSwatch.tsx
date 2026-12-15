import { generateLines, patternByName, swatchScaleFor } from "../engine/hatch/pattern";

/**
 * §11.6a's hatch swatch: a PICTURE of the pattern, at a fixed scale.
 *
 * ⛔⛔ **FIXED SCALE, NOT THE DRAFTER'S.** A true preview at `patternScale` would
 * tell them whether their scale is sane — and at 0.01 it renders as a solid block
 * that reads as **"SOLID"**, which is worse than uninformative: a correct
 * rendering asserting the wrong pattern. **The picture says "this is ANSI31" and
 * the number beside it says "at 2.5".** Same split as the layers panel's `Type`
 * and `LW`: a drawn sample for what a picture can carry, a number for what it
 * cannot.
 *
 * ⚠⚠ **THE SIZE IS INLINE, AND THAT IS NOT STYLE PREFERENCE.** `tokens.css`'s
 * `.uisel-label svg` sizes every SVG in a `Select` label to 15x15, which is right
 * for the icons that were its only consumers — and it silently crushed the
 * linetype swatch to 15 px for a release. **Inline is specificity 1,000 and
 * wins.** See `LinetypeSwatch` in `LayersPanel.tsx` for what it cost to find.
 *
 * ⚠ It CALLS `generateLines` rather than walking the pattern itself: that helper
 * already handles the family stepping, the per-family offset, the dash scaling
 * and a zero `deltaY` that would otherwise step forever. **A swatch is its third
 * caller, not a second generator.**
 *
 * ⚠ `angle: 0` is the RENDERER'S required argument, not an offer to the drafter.
 * `CurrentHatch` deliberately has no `patternAngle` — the entity does, and adding
 * one to the current-style record is a schema decision nobody has taken.
 */
export const HATCH_SWATCH_W = 46;
export const HATCH_SWATCH_H = 16;
/**
 * Chosen so the shipped patterns are told apart at this size: ANSI31's 3.175
 * spacing lands near 9.5 px, so about five lines cross the box. `hatchSwatch`
 * asserts no shipped pattern truncates at this scale — **that is the guard, and
 * the number is only a number until it fails.**
 */
export const HATCH_SWATCH_SCALE = 3;
/**
 * ⚠⚠ **KEPT THOUGH THE SWATCH NO LONGER USES IT, and not because it is
 * harmless.** It is drive's POSITIVE CONTROL: their suite pins *"at the old
 * fixed scale, CMU's fourth family reached nothing"* against this constant. The
 * day that test goes green, the fixed scale has stopped being wrong and
 * `swatchScaleFor` can go. **Deleting the apparently-dead export would delete
 * the evidence that the derivation is doing anything at all.**
 *
 * It is also `swatchScaleFor`'s reference: the pair (ANSI31, spacing 3.175, at
 * scale 3) is what makes the derivation return exactly 3 for every 3.175
 * pattern, so the five that were already right do not move by a pixel.
 */
/**
 * ⚠ Exported so the wiring test caps `generateLines` at the SAME number the
 * component does. A literal 200 in the test would agree today and drift the
 * moment this changes, and the drift would be silent.
 */
export const HATCH_SWATCH_MAX_LINES = 200;

export function HatchSwatch({ name }: { name: string }) {
  const inline = { display: "block", width: HATCH_SWATCH_W, height: HATCH_SWATCH_H } as const;
  const pattern = patternByName(name);
  const box = { minX: 0, minY: 0, maxX: HATCH_SWATCH_W, maxY: HATCH_SWATCH_H };
  const clip = `hatchsw-${name.replace(/[^A-Za-z0-9]/g, "")}`;

  // SOLID has no families, and §7.2's rule draws an unresolved name solid too —
  // so both arrive here as a filled block, which is what each of them IS.
  if (!pattern || !pattern.lines.length) {
    return (
      <svg width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} aria-hidden="true" style={inline}>
        <rect x={0} y={0} width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} fill="currentColor" />
      </svg>
    );
  }

  const { lines, truncated } = generateLines(
    pattern,
    box,
    // ⛔⛔ PER-PATTERN, not the fixed scale. One global number across periods
    //   from 3.175 to 406.4 — a factor of 128 — in a 46x16 box put ONE line
    //   from three of CMU's four families into the swatch and NONE from the
    //   fourth, two of those strokes being the box's own edges. The picker
    //   painted an L-shaped corner where blockwork belongs, and every ink
    //   assertion passed on it, because ink proves not-blank and cannot tell a
    //   pattern from a fragment of one. Measured and derived by drive.
    { scale: swatchScaleFor(pattern), angle: 0, origin: { x: 0, y: 0 } },
    HATCH_SWATCH_MAX_LINES,
  );
  // ⚠ An EMPTY box rather than a filled one. A truncated pattern means the scale
  // is wrong, and filling the swatch would read as SOLID — the one answer that
  // is actively misleading. A blank swatch reads as "nothing to show", which is
  // true. `hatchSwatch.test.tsx` asserts no shipped pattern reaches this.
  const draw = truncated ? [] : lines;
  const reach = Math.hypot(HATCH_SWATCH_W, HATCH_SWATCH_H);

  return (
    <svg width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} aria-hidden="true" style={inline}>
      <clipPath id={clip}>
        <rect x={0} y={0} width={HATCH_SWATCH_W} height={HATCH_SWATCH_H} />
      </clipPath>
      {/*
        ⛔⛔ **`strokeLinecap: round` IS LOAD-BEARING, NOT STYLING.** `DOTS` is a
        family whose dash array is `[0, -3.175]` — a ZERO-length dash — and the
        pattern table says why: *"the renderer's round cap paints it as a dot, the
        same trick the DOT linetype uses"*. Without a round cap SVG paints nothing
        for a zero-length dash, so **DOTS rendered BLANK**, found by driving.
        ⚠ `LinetypeSwatch` had this right and this did not, in the same session:
        the lesson was applied where it was learned and not where it transferred.
      */}
      <g
        clipPath={`url(#${clip})`}
        stroke="currentColor"
        strokeWidth={1}
        strokeLinecap="round"
      >
        {draw.map((l, i) => (
          <line
            key={i}
            x1={l.from.x - l.dir.x * reach}
            y1={l.from.y - l.dir.y * reach}
            x2={l.from.x + l.dir.x * reach}
            y2={l.from.y + l.dir.y * reach}
            strokeDasharray={l.dashes.length ? l.dashes.map(Math.abs).join(" ") : undefined}
          />
        ))}
      </g>
    </svg>
  );
}
