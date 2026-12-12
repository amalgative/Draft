import { describe, expect, test } from "vitest";
import { settingsUnreadable, applyFiles, filesFor } from "./settingsPersistence";
import { useSettingsStore } from "./settingsStore";

/**
 * ⛔⛔ **THE LOSS THIS EXISTS TO PREVENT, MEASURED BEFORE IT WAS FIXED.**
 *
 * An unparseable `settings.json` reverts every setting to its default — that
 * part is deliberate and right, and the app must start. **Then the drafter's
 * first change rewrites the file as the diff from defaults**, and `macros`,
 * `workspaces` and `favouriteFolders` are gone. *Permanently, and nothing in
 * Draft knows what they were.*
 *
 * ⚠⚠ **The trigger is the drafter's own attempt to recover.** *"My settings
 * reset, let me set the grid back"* is the gesture that deletes the macros — so
 * the frequency of the loss is the frequency of the precondition, not some
 * fraction of it. **Everyone who hits it takes that action.**
 *
 * ⚠ Draft did not corrupt the file. It failed to protect what was left of it.
 */

const defaults = (): ReturnType<typeof useSettingsStore.getInitialState>["drafting"] =>
  useSettingsStore.getInitialState().drafting;

describe("⚠⚠ the shape of the loss, pinned so it cannot come back", () => {
  test("a hand-authored macro survives a NORMAL round trip", () => {
    // The control. Without it, "the macro is gone" below could be true of every
    // path rather than of the broken one.
    const d = defaults();
    const mine = { ...d, macros: { qq: ["LINE", "0,0", "10,10"] } };
    const back = applyFiles(d, filesFor(d, mine).settings, null);
    expect(back.macros).toEqual({ qq: ["LINE", "0,0", "10,10"] });
  });

  test("⛔ an unparseable file loses it — the write that used to happen", () => {
    const d = defaults();
    // The drafter's real file held a macro. It is now unparseable.
    const loaded = applyFiles(d, '{"macros":{"qq":["LINE"]}, "textHeight": 7', null);
    expect(loaded.macros, "a broken file should give DEFAULTS, not partial data").toEqual(
      d.macros,
    );
    // They change one unrelated thing, which is what triggers a save.
    const written = JSON.parse(filesFor(d, { ...loaded, ucsIcon: false }).settings) as Record<
      string,
      unknown
    >;
    expect(
      "macros" in written,
      "the file Draft would write does not carry the macro — this is the loss",
    ).toBe(false);
  });
});

describe("⚠ the predicate that now refuses the write", () => {
  test("⛔ content that does not parse is unreadable", () => {
    expect(settingsUnreadable('{"macros":{"qq":["LINE"]}, "textHeight": 7')).toBe(true);
    expect(settingsUnreadable("<<<")).toBe(true);
  });

  test("⚠⚠ ABSENT is not unreadable — a first run must be free to write", () => {
    /**
     * The distinction the whole fix turns on. `null` reaches us for a file that
     * does not exist AND for one that could not be read; refusing on `null`
     * would mean Draft never writes a settings file on a fresh install.
     */
    expect(settingsUnreadable(null)).toBe(false);
  });

  test("⚠ valid content is readable, including an empty object", () => {
    expect(settingsUnreadable("{}")).toBe(false);
    expect(settingsUnreadable('{"textHeight": 7}')).toBe(false);
  });

  test("⚠⚠ a MALFORMED VALUE is not unreadable — a separate defect, now closed", () => {
    /**
     * `{"gridSpacing": "banana"}` parses, so this predicate says readable — and
     * it is right to. **The two failures are different and want different
     * answers**: an unreadable FILE must not be overwritten, and a malformed
     * VALUE must not reach the store.
     *
     * ⚠⚠ **This assertion used to pin the DEFECT** — it asserted `"banana"`
     * reached `gridSpacing`, with a note saying validation was a bigger change
     * than that commit was for. *It is now the repair, and the flip is the
     * record that the hole was closed rather than forgotten.* Draft rejects the
     * value against the shape its shipped default declares, so the drafter
     * keeps the default grid spacing.
     *
     * ⚠ Redline's zod would have degraded it to a default and WRITTEN THAT
     * BACK, which is the loss the rest of this file prevents. Rejecting on read
     * without writing over the file is the combination neither design had.
     */
    expect(settingsUnreadable('{"gridSpacing": "banana"}')).toBe(false);
    const d = defaults();
    const applied = applyFiles(d, '{"gridSpacing": "banana", "textHeight": 7}', null) as unknown as {
      gridSpacing: unknown;
      textHeight: unknown;
    };
    expect(applied.gridSpacing, "a string reached the store unchallenged").toBe(d.gridSpacing);
    // ⚠⚠ And the rest of the file still applied: ONE key, not the collection.
    expect(applied.textHeight, "a bad value cost a good one beside it").toBe(7);
  });
});
