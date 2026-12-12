import { describe, expect, it } from "vitest";
import { COMMAND_GROUPS } from "../commands/groups";
import { COMMAND_CATEGORIES } from "../commands/categories";
import { COMMAND_ICONS } from "./commandIcons";
import { registry } from "../commands/registry";

/**
 * Every button the ribbon draws has a glyph, and every glyph is drawn.
 *
 * ⚠⚠ **37 OF 133 RIBBON BUTTONS HAD NO ICON and nothing could see it.** The
 * ribbon is data-driven — `categories.ts` gives the tabs, `groups.ts` the panels
 * — so placing a command in a group is what creates a button, and that is a
 * different edit, in a different file, from adding its glyph. Nothing joined
 * them. Whole panels were affected rather than stragglers: every Group command,
 * every attribute command, seven of the Sheets panel, and all three Inquiry
 * tools.
 *
 * ⚠ **A missing glyph does not throw and does not look broken from the code.**
 * `CommandIcon` reserves an empty box, deliberately — that fix was made when
 * four glyph-less buttons on the Draw tab let their labels ride up to the top of
 * the panel. **Reserving the box cured the ALIGNMENT and left the hole**, so the
 * surface stopped looking broken while still being incomplete, which is the
 * worse of the two states to be in.
 *
 * ⚠ Both directions, per the rule this repo arrived at the hard way. An ORPHAN
 * glyph — art for a command id no group places any more — is the same defect
 * pointed backwards: it survives a command rename with nothing to notice, and
 * the next reader believes it is in use.
 */

/** Every command id the ribbon places, whether or not the registry knows it. */
function placedIds(): string[] {
  return COMMAND_CATEGORIES.flatMap((cat) =>
    (COMMAND_GROUPS[cat] ?? []).flatMap((g) => [...g.commands]),
  );
}

/** The ids that actually become buttons: placed AND registered. */
function ribbonButtons(): string[] {
  const known = new Set(registry.all().map((c) => c.id));
  return placedIds().filter((id) => known.has(id));
}

describe("the ribbon's buttons and its glyphs are the same set", () => {
  it("is reading a real ribbon, not an empty one", () => {
    // The vacuity guard. `COMMAND_GROUPS[cat]` keyed wrongly returns undefined,
    // and a sweep over zero buttons passes every assertion below it — which is
    // exactly what the first run of this scan did, reporting 0 buttons and 96
    // orphans while nothing was wrong with the data.
    expect(ribbonButtons().length).toBeGreaterThan(100);
    expect(COMMAND_CATEGORIES.length).toBeGreaterThan(3);
  });

  it("every ribbon button has a glyph", () => {
    const missing = ribbonButtons().filter((id) => !COMMAND_ICONS[id]);
    expect(missing, "these ribbon buttons would draw an empty box where a glyph belongs").toEqual([]);
  });

  /**
   * ⚠⚠ **This used to require every glyph to be a RIBBON button, and that stopped
   * being true on 2026-08-19.** §11.8's tool palette takes any command, so 41
   * glyphs were drawn for `file.*`, `view.*`, `version.*` and `edit.*` — none of
   * which the ribbon places — and this assertion reported all 41 as orphans.
   *
   * ⚠ **The rule it was really enforcing is kept, not weakened.** The defect
   * worth catching is DEAD ART: a glyph whose command was renamed or deleted, so
   * the picture survives and nothing can ever draw it. That is "resolves to no
   * registered command", which is what it checks now — narrower than the ribbon
   * and exactly the failure the old message named. The ribbon's own half is
   * still asserted, one test up.
   */
  it("every glyph belongs to a command that exists", () => {
    const known = new Set(registry.all().map((c) => c.id));
    const orphans = Object.keys(COMMAND_ICONS).filter((id) => !known.has(id));
    expect(orphans, "art for a command nothing registers — a rename left it behind").toEqual([]);
  });

  it("⚠ and the ribbon's glyphs are still all placed", () => {
    // The half that WAS load-bearing above: art keyed to a ribbon command that
    // no group places any more is still dead weight in the ribbon, even though
    // the palette could now reach it. Scoped to ids the ribbon knows about, so
    // a `file.save` glyph is not reported for not being on a tab.
    const placed = new Set(placedIds());
    const ribbonish = new Set(ribbonButtons());
    const stranded = Object.keys(COMMAND_ICONS).filter(
      (id) => ribbonish.has(id) && !placed.has(id),
    );
    expect(stranded).toEqual([]);
  });
});
