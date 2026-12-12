import { describe, expect, test } from "vitest";
import { applyFiles, filesFor } from "./settingsPersistence";
import { useSettingsStore, type DraftingSettings } from "./settingsStore";

/**
 * ⚠⚠ **A DRAFTER'S OWN ENTRIES SURVIVE A RESTART — the thing `macros` and
 * `workspaces` did not do, without any precondition at all.**
 *
 * Both are maps the drafter fills, both default to `{}`, and the cascade drops
 * any key the defaults do not have. So every entry was dropped on the way OUT
 * and again on the way IN: a saved macro did not survive a restart, and a
 * hand-added one never loaded. **The field's own doc promised both** — "it
 * belongs in settings and rides the §11.1 cascade — which means it persists, is
 * hand-editable" — *naming as the guarantor the very rule that took it away.*
 *
 * ⚠ These go through the FILES rather than through `deepDiff`, because that is
 * the seam where the loss was observable. A test that asserted `deepDiff`
 * returns the right object would have been written from the same understanding
 * that produced the bug.
 */

const defaults = (): DraftingSettings => useSettingsStore.getInitialState().drafting;

/** Write both files from `current`, then start Draft again from just those files. */
function restart(current: DraftingSettings): {
  settings: string;
  back: DraftingSettings;
} {
  const f = filesFor(defaults(), current);
  return { settings: f.settings, back: applyFiles(defaults(), f.settings, f.keybindings) };
}

const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

describe("⚠⚠ entries the drafter creates survive the round trip", () => {
  test("a saved macro is still there after a restart", () => {
    const macros = { qq: ["LINE", "0,0", "10,10"] };
    expect(restart({ ...defaults(), macros }).back.macros).toEqual(macros);
  });

  test("a saved workspace is still there after a restart", () => {
    const workspaces = defaults().workspaces;
    const mine = { ...workspaces, Mine: { name: "Mine", layout: { panels: [] } } };
    expect(restart({ ...defaults(), workspaces: mine as never }).back.workspaces).toEqual(mine);
  });

  test("⚠⚠ a HAND-ADDED macro loads — the clause that was an invitation", () => {
    /**
     * ⚠ The sharper half of the two broken promises. A drafter who reads the
     * doc, opens `settings.json` and adds a macro got nothing back, with no
     * error — and `textHeight` sitting beside it in the same file loaded fine,
     * so the file plainly "worked".
     */
    const back = applyFiles(defaults(), '{"macros":{"qq":["LINE"]},"textHeight":7}', null);
    expect(back.macros, "a hand-added macro did not load").toEqual({ qq: ["LINE"] });
    expect(back.textHeight, "the control: an ordinary setting beside it").toBe(7);
  });
});

describe("⚠⚠ EVERY field the drafter fills, found from the defaults", () => {
  /**
   * ⚠⚠ **Derived rather than listed.** `USER_KEYED` is a hand-written list in
   * `settingsPersistence.ts`, and a hand-written list is exactly the kind that
   * goes stale the day someone adds a fourth field. This asks the DEFAULTS
   * which fields are maps waiting to be filled, and requires each to round
   * trip — whichever file it travels in.
   *
   * ⚠ `aliasOverrides` is here too and has always worked, by a different route:
   * `settingsHalf` removes it before the diff and it is written whole into
   * `keybindings.json`. **That is the point of asking for the behaviour instead
   * of the list** — the guard does not care which mechanism saves a field, only
   * that one does.
   *
   * ⚠ What this CANNOT see: a user-keyed field that ships with a default entry,
   * because it looks like an ordinary populated object from here. Nothing in
   * the store is such a field today.
   */
  const d = defaults() as unknown as Record<string, unknown>;
  const fillable = Object.keys(d).filter((k) => isPlain(d[k]) && Object.keys(d[k] as object).length === 0);

  test("the defaults still contain fields of this shape", () => {
    // Non-vacuity: a store refactor that renamed them all would otherwise leave
    // this whole describe passing over an empty list.
    expect(fillable.length, "no fillable fields found — is the census still right?").toBeGreaterThanOrEqual(3);
  });

  for (const key of fillable) {
    test(`\`${key}\` keeps an entry the drafter added`, () => {
      const current = { ...defaults(), [key]: { zzprobe: "ZZPROBE" } } as unknown as DraftingSettings;
      const back = restart(current).back as unknown as Record<string, unknown>;
      expect(back[key], `${key} lost the drafter's entry`).toEqual({ zzprobe: "ZZPROBE" });
    });
  }
});

describe("⚠⚠ and the exception stayed NARROW", () => {
  test("a junk key in a fixed-set field is still dropped", () => {
    /**
     * ⚠ The control that stops this fix from becoming a general relaxation.
     * `snaps` has a known set of keys; letting a file add to it would store
     * something silently live and meaningless, which is the reason the closed
     * set exists.
     */
    const back = applyFiles(defaults(), '{"snaps":{"zzbogus":true}}', null);
    expect(Object.keys(back.snaps), "the closed set was relaxed for everything").not.toContain(
      "zzbogus",
    );
  });

  test("⚠⚠ a later build's CHANGED macro still reaches a drafter who saved their own", () => {
    /**
     * ⚠⚠ The promise the fix could most easily have broken while fixing the
     * other two. Writing the map WHOLE whenever it differed would freeze it:
     * the drafter's file would say "these are the macros", and a later build's
     * change could never appear. That is the exact failure the cascade exists
     * to prevent, reintroduced inside the repair for it.
     *
     * ⛔⛔ **The obvious version of this test CANNOT SEE THAT — measured.** With
     * `macros` defaulting to `{}`, "write only what differs" and "write the map
     * wholesale" are *the same function*: there is nothing in the defaults to
     * leave out. A mutant that wrote the whole map passed it. **The property
     * only becomes observable where the drafter's build ALREADY ships an
     * entry**, so the fixture stands there instead — the version below fails
     * against that mutant.
     */
    const v1 = { ...defaults(), macros: { builtin: ["CIRCLE"] } };
    // The drafter saves one of their own, on a build that ships `builtin`.
    const written = filesFor(v1, { ...v1, macros: { builtin: ["CIRCLE"], mine: ["LINE"] } }).settings;
    expect(written, "the shipped macro was frozen into the drafter's file").not.toContain("builtin");
    // They update, and the new build has CHANGED what `builtin` does.
    const v2 = { ...defaults(), macros: { builtin: ["ARC"] } };
    expect(applyFiles(v2, written, null).macros).toEqual({ builtin: ["ARC"], mine: ["LINE"] });
  });

  test("an untouched store writes nothing about them", () => {
    // A field that wrote itself every save would be frozen against later builds
    // for the same reason, and would make the file noisy for a human.
    expect(restart(defaults()).settings.includes("macros")).toBe(false);
  });
});
