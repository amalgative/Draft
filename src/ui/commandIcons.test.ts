import { describe, expect, it } from "vitest";
import { CommandIcon, commandIcon } from "./commandIcons";
import { COMMAND_GROUPS } from "../commands/groups";
import { registry } from "../commands/registry";

/**
 * §11.3's ribbon buttons LINE UP, whether or not the command has a glyph.
 *
 * ⚠⚠ **Found by looking at the ribbon on the day it became the default surface,
 * and it had been true since the ribbon shipped.** `CommandIcon` returned `null`
 * for a command with no glyph, on a stated rule that reads perfectly well —
 * "a command with no icon shows its label alone, and the ribbon lays out fine
 * either way". Nothing overflowed and nothing threw. But `.ribbon-btn` is a
 * COLUMN of [icon, label] and `.ribbon-panel-body` aligns to `flex-start`, so a
 * button with no icon is a whole icon shorter than its neighbours and its label
 * rides up to the top of the panel. The Draw tab had four of them — Hidden
 * behind a setting nobody had on, which is the only reason it lasted.
 *
 * **No test could have caught it and no test here catches the picture**; what
 * this holds is the one property the alignment rests on. A behavioural assertion
 * about a React element is worth having exactly when the thing it protects is
 * invisible to every other kind of test.
 */

/** The size of the box an element occupies, however it declares it. */
function box(el: unknown): { width: unknown; height: unknown } | null {
  const props = (el as { props?: Record<string, unknown> } | null)?.props;
  if (!props) return null;
  const style = props.style as { width?: unknown; height?: unknown } | undefined;
  return {
    width: props.width ?? style?.width,
    height: props.height ?? style?.height,
  };
}

/** Every command the ribbon and the menu draw, which is the same list (§11.3). */
const ribbonCommands = (): string[] =>
  Object.values(COMMAND_GROUPS)
    .flat()
    .flatMap((g) => [...g.commands])
    .filter((id) => registry.get(id) !== undefined);

describe("the icon box is reserved even when there is no icon", () => {
  it("gives a glyphless command a box the same size as a glyph's", () => {
    const drawn = CommandIcon({ id: "draw.line", size: 20 });
    const bare = CommandIcon({ id: "no.such.command.anywhere", size: 20 });

    // The regression itself: `null` is what collapsed the column.
    expect(drawn).not.toBeNull();
    expect(bare).not.toBeNull();
    expect(box(drawn)).toEqual({ width: 20, height: 20 });
    expect(box(bare)).toEqual({ width: 20, height: 20 });
  });

  it("follows the requested size, which the ribbon changes per RIBBONICONS", () => {
    // `ICON_PX` is 16/20/24 across the three named sizes. A spacer fixed at one
    // of them would align at medium and break at the other two — which is the
    // same defect again, reachable only from a setting.
    for (const size of [16, 20, 24]) {
      expect(box(CommandIcon({ id: "no.such.command.anywhere", size })), `size ${size}`).toEqual({
        width: size,
        height: size,
      });
    }
  });

  /**
   * ⚠⚠ **THIS ASSERTION USED TO READ `ribbonCommands()`, AND ITS PREMISE WAS
   * CLOSED DELIBERATELY ON 2026-08-19.** It said "still has ribbon commands with
   * no glyph, or this is protecting nothing", and told its successor to delete it
   * rather than let it pass for free once the rest were drawn. **All 37 were
   * drawn that day**, so the ribbon half is now false by design and
   * `ribbonIconsComplete.test.ts` is what keeps it false.
   *
   * ⚠ **It is retargeted rather than deleted, because the protection is not
   * vacuous — only its ribbon premise was.** `CommandIcon` has three consumers,
   * and two of them take ANY registered command: §11.6's toolbars and §11.8's
   * tool palette, which is a drafter's own commands in their own order. 247
   * commands are registered and 133 have a glyph, so **114 can still be placed
   * on a surface with nothing to draw** — and the reserved box is the only
   * reason their labels line up with their neighbours'.
   *
   * The original instruction was right and so was its caution: a check that
   * passes for free is worse than no check. This is the same check pointed at
   * the population that still has the property.
   */
  it("commands a surface can draw still have no glyph, or this is protecting nothing", () => {
    const bare = registry.all().map((c) => c.id).filter((id) => commandIcon(id) === null);
    expect(
      bare.length,
      "every registered command has an icon — the reserved box now protects nothing, so delete it and this test together",
    ).toBeGreaterThan(0);
  });

  it("and the RIBBON's half of that premise is closed, which is why it moved", () => {
    // Stated here rather than left implicit: this file's history is the reason
    // the assertion above reads the registry and not the ribbon.
    expect(ribbonCommands().filter((id) => commandIcon(id) === null)).toEqual([]);
  });
});
