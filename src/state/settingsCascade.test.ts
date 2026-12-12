import { describe, expect, it } from "vitest";
import {
  deepDiff,
  deepMerge,
  fromBindingFile,
  toBindingFile,
  writeJson,
  type BindingEntry,
} from "./settingsCascade";
import { applyFiles, filesFor, shippedDefaults } from "./settingsPersistence";

/**
 * §11.1's cascade — "an immutable shipped defaults file, deep-merged with the
 * user's file; only specified keys are overridden".
 *
 * The two halves are one property in two directions: `deepDiff` must produce
 * exactly what `deepMerge` needs to rebuild the state. Most of what is worth
 * testing is what must NOT happen — a key that matches the default must not be
 * written, and a nested object must not be replaced wholesale.
 */

describe("deep merge", () => {
  it("overrides only the keys the file names, however deep", () => {
    // ⚠ THE defect this replaced. A one-level merge would swap the whole `snaps`
    // object for `{ nearest: false }` and silently turn the other two off — a
    // drafter hand-editing one snap would lose the rest without being told.
    const defaults = { snaps: { endpoint: true, midpoint: true, nearest: true }, grid: 1 };
    expect(deepMerge(defaults, { snaps: { nearest: false } })).toEqual({
      snaps: { endpoint: true, midpoint: true, nearest: false },
      grid: 1,
    });
  });

  it("REPLACES arrays rather than merging them by index", () => {
    // A shorter user list must not leave the tail of the shipped one behind:
    // that is a state nobody asked for and nobody could describe.
    const defaults = { tools: ["line", "circle", "arc"] };
    expect(deepMerge(defaults, { tools: ["move"] })).toEqual({ tools: ["move"] });
  });

  it("drops keys the defaults do not have", () => {
    // A file from a later build cannot put a field this one has never heard of
    // into the store, and a typo is ignored rather than stored.
    expect(deepMerge({ a: 1 }, { a: 2, bogus: 9 })).toEqual({ a: 2 });
  });

  it("drops an unknown key NESTED inside a known one", () => {
    expect(deepMerge({ s: { a: 1 } }, { s: { a: 2, bogus: 9 } })).toEqual({ s: { a: 2 } });
  });

  it("takes a null over an object, because a file may legitimately say none", () => {
    expect(deepMerge({ layout: { x: 1 } }, { layout: null })).toEqual({ layout: null });
  });

  it("keeps the defaults when the file is not an object at all", () => {
    for (const junk of [null, 42, "text", [1, 2]]) {
      expect(deepMerge({ a: 1 }, junk)).toEqual({ a: 1 });
    }
  });
});

describe("deep diff", () => {
  it("writes NOTHING when nothing differs, so a later build's default can reach a drafter", () => {
    // ⚠ The reason the file exists in this shape. Writing every key froze one
    // build's defaults into every settings file the first time anyone opened
    // Draft — a changed default could never reach them again.
    expect(deepDiff({ a: 1, b: { c: 2 } }, { a: 1, b: { c: 2 } })).toBeUndefined();
  });

  it("writes only the leaf that changed, not the object around it", () => {
    expect(deepDiff({ s: { a: 1, b: 2 } }, { s: { a: 1, b: 3 } })).toEqual({ s: { b: 3 } });
  });

  it("writes NOTHING for an array that is equal but REBUILT", () => {
    // ⚠ A mutation found this, and the case is the one that actually happens:
    // `JSON.parse` builds new arrays, so after a single file round trip every
    // list-valued setting is a fresh instance. Comparing by reference would
    // write all of them on every save and freeze each against a later build's
    // default — the exact thing this cascade exists to prevent. The two arrays
    // below must be separate instances for the test to mean anything.
    expect(deepDiff({ t: [1, 2, 3] }, { t: [1, 2, 3] })).toBeUndefined();
    expect(deepDiff({ t: [{ a: 1 }] }, { t: [{ a: 1 }] })).toBeUndefined();
  });

  it("writes a whole array when one element changed, because arrays replace", () => {
    // It has to match what the merge does, or the round trip below breaks.
    expect(deepDiff({ t: [1, 2, 3] }, { t: [1, 9, 3] })).toEqual({ t: [1, 9, 3] });
  });

  it("does not care about key ORDER", () => {
    // `JSON.stringify` comparison would say these differ and write the field to
    // the file forever, on every save, for nothing.
    expect(deepDiff({ s: { a: 1, b: 2 } }, { s: { b: 2, a: 1 } })).toBeUndefined();
  });

  it("does not care about key order INSIDE AN ARRAY either", () => {
    // ⚠ The line above never reaches the comparator: `deepDiff` recurses when
    // both sides are plain objects, so its own order-insensitivity is what makes
    // that test pass. An object nested in an ARRAY is the only path to the
    // comparator's object branch — which is where `keyOverrides` lives.
    expect(deepDiff({ t: [{ a: 1, b: 2 }] }, { t: [{ b: 2, a: 1 }] })).toBeUndefined();
    expect(deepDiff({ t: [{ a: 1 }] }, { t: [{ a: 1, b: 2 }] })).toEqual({
      t: [{ a: 1, b: 2 }],
    });
  });

  it("tells a MISSING key from one set to undefined", () => {
    expect(deepDiff({ a: 1 }, {})).toBeUndefined();
  });
});

describe("the round trip, which is the property that matters", () => {
  it("rebuilds the state from the defaults and the diff alone", () => {
    const defaults = {
      grid: 1,
      snaps: { endpoint: true, nearest: true },
      tools: ["line", "circle"],
      nested: { deep: { x: 1, y: 2 } },
    };
    const current = {
      grid: 5,
      snaps: { endpoint: true, nearest: false },
      tools: ["move"],
      nested: { deep: { x: 1, y: 7 } },
    };
    const diff = deepDiff(defaults, current);
    expect(deepMerge(defaults, diff)).toEqual(current);
    // And the diff is SMALL, which is the other half of the point: a file a
    // human opens has to be about what they changed.
    expect(diff).toEqual({
      grid: 5,
      snaps: { nearest: false },
      tools: ["move"],
      nested: { deep: { y: 7 } },
    });
  });

  it("round-trips the REAL shipped defaults through a real change", () => {
    // The synthetic fixtures above cannot see a field whose shape this file does
    // not know about. The store's own defaults can.
    const defaults = shippedDefaults();
    // ⚠ Two fields of different KINDS, so the round trip is not proved by one
    // number. `ltscale` used to be the second and moved onto the drawing on
    // 2026-08-11 — a linetype scale is expressed in the drawing's units, so it
    // is a property of the file rather than a preference.
    const current = { ...defaults, gridSpacing: 42, aperturePx: 17 };
    const files = filesFor(defaults, current);
    expect(JSON.parse(files.settings)).toEqual({ gridSpacing: 42, aperturePx: 17 });
    expect(applyFiles(defaults, files.settings, files.keybindings)).toEqual(current);
  });
});

describe("keybindings.json, in §11.1's own notation", () => {
  it("writes both kinds as rows of one array", () => {
    expect(
      toBindingFile({ c: "modify.copy" }, [{ key: "mod+p", command: "layout.plot" }]),
    ).toEqual([
      { key: "mod+p", command: "layout.plot" },
      { alias: "c", command: "modify.copy" },
    ]);
  });

  it("sorts the aliases, so an unrelated change does not shuffle the file", () => {
    // A diff that moves lines nobody touched is a file a drafter stops reading.
    const rows = toBindingFile({ z: "a", c: "b", m: "c" }, []);
    expect(rows.map((r) => r.alias)).toEqual(["c", "m", "z"]);
  });

  it("carries a `when` clause only when there is one", () => {
    const [with_, without] = toBindingFile({}, [
      { key: "escape", command: "edit.undo", when: "commandActive" },
      { key: "f1", command: "edit.redo" },
    ]);
    expect(with_).toEqual({ key: "escape", command: "edit.undo", when: "commandActive" });
    expect("when" in without).toBe(false);
  });

  it("reads both kinds back", () => {
    const parsed = fromBindingFile([
      { key: "mod+p", command: "layout.plot" },
      { alias: "C", command: "modify.copy" },
    ]);
    expect(parsed.keyOverrides).toEqual([{ key: "mod+p", command: "layout.plot" }]);
    // Lower-cased on the way in: §11.1's aliases are case-insensitive, and a file
    // written by hand will not be consistent about it.
    expect(parsed.aliasOverrides).toEqual({ c: "modify.copy" });
  });

  it("DROPS a row that is neither kind rather than guessing", () => {
    // `{ command: "x" }` names no input. Taking it as a key or an alias would
    // bind something the drafter never asked for.
    expect(fromBindingFile([{ command: "modify.copy" }])).toEqual({
      aliasOverrides: {},
      keyOverrides: [],
    });
  });

  it("DROPS a row that is BOTH kinds, because which was meant is not recoverable", () => {
    expect(
      fromBindingFile([{ key: "mod+p", alias: "p", command: "layout.plot" }]),
    ).toEqual({ aliasOverrides: {}, keyOverrides: [] });
  });

  it("drops a row with no command, and survives junk in the array", () => {
    const parsed = fromBindingFile([
      { alias: "c" },
      null,
      "nonsense",
      42,
      { alias: "m", command: "modify.move" },
    ]);
    // ⚠ KEYS, not `toEqual`, and a mutation is why: `toEqual` treats a property
    // set to `undefined` as absent, so `{ c: undefined, m: "modify.move" }`
    // compared EQUAL to the right answer. A binding bound to undefined would
    // take the alias away from whoever had it and give it to nothing.
    expect(Object.keys(parsed.aliasOverrides)).toEqual(["m"]);
    expect(parsed.aliasOverrides.m).toBe("modify.move");
  });

  it("survives a file that is not an array at all", () => {
    for (const junk of [null, {}, "x", 7]) {
      expect(fromBindingFile(junk)).toEqual({ aliasOverrides: {}, keyOverrides: [] });
    }
  });

  it("round-trips", () => {
    const aliases = { c: "modify.copy", m: "modify.move" };
    const keys = [{ key: "mod+p", command: "layout.plot" }];
    const back = fromBindingFile(toBindingFile(aliases, keys) as BindingEntry[]);
    expect(back.aliasOverrides).toEqual(aliases);
    expect(back.keyOverrides).toEqual(keys);
  });
});

describe("what the file LOOKS like, since it is meant to be opened", () => {
  it("is indented, key-sorted and newline-terminated", () => {
    expect(writeJson({ b: 2, a: { d: 4, c: 3 } })).toBe(
      '{\n  "a": {\n    "c": 3,\n    "d": 4\n  },\n  "b": 2\n}\n',
    );
  });

  it("leaves arrays in their own order, which is the order that means something", () => {
    // Sorting a palette or a binding list would reorder what a drafter arranged.
    expect(writeJson({ t: ["z", "a"] })).toBe('{\n  "t": [\n    "z",\n    "a"\n  ]\n}\n');
  });
});

describe("which file each field goes in", () => {
  it("keeps the two binding tables OUT of settings.json", () => {
    // ⚠ A mutation found this too: every fixture above left the bindings at
    // their defaults, so a settings diff that failed to exclude them looked
    // identical to one that excluded them. They have to have CHANGED for the
    // separation to be visible at all.
    const defaults = shippedDefaults();
    const current = {
      ...defaults,
      gridSpacing: 42,
      aliasOverrides: { c: "modify.copy" },
      keyOverrides: [{ key: "mod+p", command: "layout.plot" }],
    };
    const files = filesFor(defaults, current);
    expect(JSON.parse(files.settings)).toEqual({ gridSpacing: 42 });
    expect(JSON.parse(files.keybindings)).toEqual([
      { key: "mod+p", command: "layout.plot" },
      { alias: "c", command: "modify.copy" },
    ]);
    // And both halves still rebuild the whole state.
    expect(applyFiles(defaults, files.settings, files.keybindings)).toEqual(current);
  });
});

describe("a malformed file costs its own half and no more", () => {
  it("keeps the settings when keybindings.json will not parse", () => {
    const defaults = shippedDefaults();
    const out = applyFiles(defaults, '{"gridSpacing": 9}', "{ not json");
    expect(out.gridSpacing).toBe(9);
    expect(out.aliasOverrides).toEqual(defaults.aliasOverrides);
  });

  it("keeps the bindings when settings.json will not parse", () => {
    const defaults = shippedDefaults();
    const out = applyFiles(defaults, "{ not json", '[{"alias":"c","command":"modify.copy"}]');
    expect(out.gridSpacing).toBe(defaults.gridSpacing);
    expect(out.aliasOverrides).toEqual({ c: "modify.copy" });
  });

  it("falls back to the defaults when both are junk, and never throws", () => {
    const defaults = shippedDefaults();
    expect(applyFiles(defaults, "<<<", "<<<")).toEqual(defaults);
  });

  it("treats an ABSENT file as no opinions rather than as an empty one", () => {
    const defaults = shippedDefaults();
    expect(applyFiles(defaults, null, null)).toEqual(defaults);
  });
});

/**
 * The updater's two fields, through the same cascade as everything else.
 *
 * ⚠⚠ **Written because both were flagged as UNVERIFIED and one of them cannot
 * be driven at all.** `autoUpdateCheck` surviving a restart needs a Tauri
 * filesystem, and `reopenAfterUpdate` needs a real update — so a browser drive
 * proves neither. What CAN be proved without either is the part most likely to
 * be wrong: that they are written when they differ from the default, read back
 * as themselves, and absent when they do not.
 */
describe("updates.md §5's two persisted fields", () => {
  it("writes the auto-check switch only when it is NOT the default", () => {
    const defaults = shippedDefaults();
    // ⚠ The default is ON, so `false` is the state worth persisting. A drafter
    // who turned it off and found it back on after a restart would reasonably
    // conclude the switch does nothing.
    expect(JSON.parse(filesFor(defaults, { ...defaults, autoUpdateCheck: false }).settings)).toEqual(
      { autoUpdateCheck: false },
    );
    expect(
      JSON.parse(filesFor(defaults, { ...defaults, autoUpdateCheck: true }).settings),
      "the default was written into the file, which freezes this build's default " +
        "into every settings file that has ever been saved",
    ).toEqual({});
  });

  it("reads the switch back as itself", () => {
    const defaults = shippedDefaults();
    const current = { ...defaults, autoUpdateCheck: false };
    const files = filesFor(defaults, current);
    expect(applyFiles(defaults, files.settings, files.keybindings).autoUpdateCheck).toBe(false);
  });

  it("⚠ round-trips the reopen list, which is an ARRAY and not a value", () => {
    // The cascade deep-MERGES, and a merge that treated an array as an object
    // would bring back a fossil of the previous list rather than replacing it —
    // which after an update would reopen drawings the drafter had closed.
    const defaults = shippedDefaults();
    const current = { ...defaults, reopenAfterUpdate: ["/a/site.amdr", "/a/plan.amdr"] };
    const files = filesFor(defaults, current);
    expect(applyFiles(defaults, files.settings, files.keybindings).reopenAfterUpdate).toEqual([
      "/a/site.amdr",
      "/a/plan.amdr",
    ]);
  });

  it("⚠⚠ REPLACES a shorter list rather than merging into the old one", () => {
    // The failure this guards: two drawings open, then one. If the write merged
    // element-wise, the second file would still carry the first's tail and the
    // update would reopen a drawing that had been closed on purpose.
    const defaults = shippedDefaults();
    const saved = filesFor(defaults, { ...defaults, reopenAfterUpdate: ["/a.amdr", "/b.amdr"] });
    const withOld = applyFiles(defaults, saved.settings, saved.keybindings);
    const shorter = filesFor(withOld, { ...withOld, reopenAfterUpdate: ["/a.amdr"] });
    expect(
      applyFiles(withOld, shorter.settings, shorter.keybindings).reopenAfterUpdate,
      "a closed drawing came back",
    ).toEqual(["/a.amdr"]);
  });

  it("leaves an empty reopen list out of the file entirely", () => {
    // It is empty in every settings file that is not mid-update, which is what
    // keeps a hand-editable file readable.
    const defaults = shippedDefaults();
    expect(JSON.parse(filesFor(defaults, { ...defaults, reopenAfterUpdate: [] }).settings)).toEqual(
      {},
    );
  });
});

/**
 * A shipped default that is a RULING, and therefore has to be able to go red.
 *
 * ⚠⚠ **Only defaults settled by a ruling belong here, and that is the whole
 * design of this block.** Pinning every default would be a snapshot of a hundred
 * values that goes red on each deliberate change, and a guard that cries on
 * ordinary work is a guard someone switches off. What earns a row is a value
 * that was ARGUED — where a later session flipping it back would be undoing a
 * decision rather than changing a preference.
 *
 * ⚠ Found by measurement, not by design: `showViewCube` was changed from `true`
 * to `false` and **the entire suite stayed green**, 6366 tests. The ruling had
 * no teeth at all, so nothing would have told the next session it was reverting
 * one. That silence is why this exists.
 */
describe("shipped defaults that are rulings", () => {
  it("hides the ViewCube — ruled 2026-08-31", () => {
    // §16.5's cube is BUILT and `VIEWCUBE` still turns it on; what was ruled is
    // which of two working controls a fresh profile meets first. The preset
    // widget (§16.4) in the same corner offers the identical ten views, so the
    // cube was duplication rather than a defect — see `spec.md` §16.5 and the
    // comment on the value itself in `settingsStore.ts`.
    expect(shippedDefaults().showViewCube).toBe(false);
  });
});
