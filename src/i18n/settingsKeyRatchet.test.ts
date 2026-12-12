import { describe, expect, it } from "vitest";
import { SETTINGS_TREE } from "../ui/settings/settingsSchema";

/**
 * ⚠⚠ **THE SETTINGS TREE'S UNKEYED STRINGS — a floor that may only fall.**
 *
 * `readersResolveKeys.test.ts` says the panel RESOLVES its keys. It says
 * nothing about whether the data supplies any, and on 2026-08-21 the French app
 * rendered a rail reading **Dessin, Drawing, Interface, Customize, 3D,
 * License** — one translated tab and five English ones, sitting side by side.
 * Found by opening the panel in French and looking at it; every source-level
 * check in the repo was green.
 *
 * ⚠ Both halves are needed and neither implies the other:
 *
 * | | reader resolves | datum supplies |
 * |---|---|---|
 * | dock tabs, menu items | ✗ | ✓ |
 * | settings actions, group rail | ✓ | ✗ |
 *
 * **The same surface failed each way once.** A guard on either half alone would
 * have been green through one of them.
 *
 * ## ⚠ A FLOOR, NOT A CEILING — same contract as the prompt and echo ratchets
 *
 * The number below is what was unkeyed when it was measured. A new unkeyed row
 * pushes it up and fails. **Keying a batch also fails**, deliberately: the
 * number comes down by hand, so the count in this file is always a measurement
 * somebody took rather than one that drifted.
 *
 * ⚠⚠ **It reached 0 the same day it was written** — 89 → 0 in the slice that
 * followed. It is kept, and kept as a ratchet rather than rewritten as
 * `toEqual([])`, for two reasons: the panel is the surface most likely to grow
 * a row, and a number that came down by hand records that somebody measured it.
 * A new row with no key now fails on the FIRST run rather than at the next
 * render-and-look.
 *
 * ## ⚠⚠ What it cannot see — and it is a WHOLE TAB
 *
 * It walks the settings TREE. Two sub-tabs render neither rows nor actions but
 * a bespoke component chosen by `surface:`, so this reports zero unkeyed over
 * them whatever they say. **That blindness is real and permanent.**
 *
 * | sub-tab | renders | still invisible to this guard? |
 * |---|---|---|
 * | Licence ▸ Licence | `LicensePanel` | yes — but ✅ **translated**: `draftHost.text` is a GETTER returning `licenseText()`, so the vendored module's words come from Draft's catalogue, live, per language |
 * | Licence ▸ Mises à jour | `UpdatesSettings` | yes — but ✅ **translated**: all 7 `updater.settings.*` keys are in the catalogue and in the French overlay |
 *
 * ⚠⚠⚠ **THIS SECTION SAID BOTH WERE "ENTIRELY ENGLISH IN FRENCH" AND BOTH HAD
 * BEEN FIXED.** It described a French drafter reading *THIS BUILD / Version /
 * Released / Expires* in English, and named the reason as unfixable: *"portable
 * code may not import Draft's catalogue, so its strings have to arrive as
 * PROPS, which makes it the owner's call"*. **The props seam was then built, twice**
 * — `LicenseHost.text` for licensing, and `UpdatesSettingsText` when C7 split
 * the updater on 2026-08-29 — and nobody came back to this paragraph.
 *
 * ⚠⚠ Checked, not assumed: `grep -c '"updater\.settings\.' src/i18n/catalog.ts`
 * and the same over `locales.ts` both say **7**, and `draftHost.ts` line 54 is
 * the getter. **Take those figures, do not read them.**
 *
 * ⚠ The lesson is the one `unionCoverage.test.ts` learned the same day: **a
 * guard's stated limits are a CLAIM, and they rot in the direction that makes
 * the codebase look worse than it is.** This one had gone stale in a file whose
 * own note says it *"will be read as saying the settings panel is done"* — so
 * the wrong half was the part most likely to be believed.
 *
 * ⚠ Recorded here rather than in a handoff because this is the file that will
 * be read as saying the settings panel is done. **It says the tree is done.**
 *
 * ⚠ It does NOT mean the keyed ones are correct — `readsCatalog` and the
 * French overlay's completeness check own that. It means the tree is not
 * getting more English.
 */
const UNKEYED_CEILING = 0;

/** Every display string in the tree, and whether it has a key. */
const audit = (): { unkeyed: string[]; total: number } => {
  const unkeyed: string[] = [];
  let total = 0;
  const check = (has: boolean, what: string): void => {
    total++;
    if (!has) unkeyed.push(what);
  };
  for (const g of SETTINGS_TREE) {
    check(!!g.groupKey, `GROUP ${g.group}`);
    for (const s of g.subs) {
      check(!!s.subKey, `SUB ${g.group}/${s.sub}`);
      if (s.note) check(!!s.noteKey, `NOTE ${g.group}/${s.sub}`);
      for (const a of s.actions ?? []) {
        check(!!a.labelKey, `ACTION ${a.command}`);
        check(!!a.hintKey, `ACTION-HINT ${a.command}`);
      }
      for (const r of s.rows) {
        check(!!r.labelKey, `ROW ${r.key}`);
        if (r.hint) check(!!r.hintKey, `HINT ${r.key}`);
      }
    }
  }
  return { unkeyed, total };
};

describe("⚠⚠ the settings tree is not getting more English", () => {
  it("covers something, so this cannot pass vacuously", () => {
    const { total } = audit();
    expect(total).toBeGreaterThan(140);
    // ⚠ And it can SEE a key when there is one, or the floor is meaningless.
    expect(total - audit().unkeyed.length).toBeGreaterThan(50);
  });

  it(`no more than ${UNKEYED_CEILING} display strings lack a key`, () => {
    const { unkeyed } = audit();
    expect(
      unkeyed.length,
      unkeyed.length > UNKEYED_CEILING
        ? `new unkeyed strings — these render English in every language:\n${unkeyed.join("\n")}`
        : `⚠ ${unkeyed.length} now keyed. Lower UNKEYED_CEILING to ${unkeyed.length} — by hand, so the number stays measured.`,
    ).toBe(UNKEYED_CEILING);
  });

  /**
   * ⚠ The Drafting group is FULLY keyed and stays that way. Without this, the
   * ceiling above lets a regression there hide behind a key added elsewhere —
   * a count is a poor guard against a swap.
   */
  it("⚠ and the group that IS finished does not regress", () => {
    const g = SETTINGS_TREE.find((x) => x.group === "Drafting");
    expect(g, "the Drafting group has been renamed — re-anchor this case").toBeDefined();
    const bare = g!.subs.flatMap((s) => [
      ...(s.subKey ? [] : [`sub ${s.sub}`]),
      ...s.rows.filter((r) => !r.labelKey).map((r) => `row ${r.key}`),
    ]);
    expect(bare, "Drafting was fully keyed — these lost their keys").toEqual([]);
  });
});
