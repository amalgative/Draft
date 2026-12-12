import { describe, expect, test } from "vitest";
import { applyFiles } from "./settingsPersistence";
import { deepMerge } from "./settingsCascade";
import { useSettingsStore } from "./settingsStore";

/**
 * ⚠⚠ **A MALFORMED VALUE COSTS THAT KEY AND NOTHING ELSE.**
 *
 * Draft had no validation in the settings path at all: `{"gridSpacing":
 * "banana"}` parsed, so the string reached the store and every consumer that
 * expected a number.
 *
 * ⚠ **The type comes from the shipped DEFAULTS rather than a schema.**
 * `gridSpacing` ships as a number, so a string is not one — knowable without a
 * second description of the settings to drift from the first. Redline's design
 * is a validator beside the type; ours cannot disagree with the store because
 * it IS the store's own initial value.
 *
 * ⚠⚠ **And the blast radius is one key.** Redline's `.catch([])` on an array is
 * all-or-nothing: one bad element replaces the collection. That shape is
 * exactly what must not be inherited here, because `macros` and `workspaces`
 * now persist — a bad `gridSpacing` taking a drafter's macros with it would be
 * a worse defect than the one being fixed.
 */

const defaults = () => useSettingsStore.getInitialState().drafting;

describe("⚠⚠ a wrong-shaped value is rejected, and named", () => {
  test("a string where a number was declared", () => {
    const rejected: string[] = [];
    const out = applyFiles(defaults(), '{"gridSpacing": "banana"}', null, rejected);
    expect(out.gridSpacing).toBe(defaults().gridSpacing);
    expect(rejected, "the drafter cannot repair what is not named").toEqual(["gridSpacing"]);
  });

  test("⚠⚠ and the REST of the file still applies — one key, not the collection", () => {
    const rejected: string[] = [];
    const out = applyFiles(
      defaults(),
      '{"gridSpacing": "banana", "textHeight": 7, "macros": {"qq": ["LINE"]}}',
      null,
      rejected,
    );
    expect(out.textHeight, "a good value beside a bad one was lost").toBe(7);
    expect(out.macros, "a bad gridSpacing cost the drafter their macros").toEqual({
      qq: ["LINE"],
    });
    expect(rejected).toEqual(["gridSpacing"]);
  });

  test("⚠ a nested key is named with its path", () => {
    const rejected: string[] = [];
    applyFiles(defaults(), '{"snaps": {"nearest": 5}}', null, rejected);
    expect(rejected, "a bare leaf name does not say where to look").toEqual(["snaps.nearest"]);
  });

  test("every declared shape is checked", () => {
    const cases: [string, unknown][] = [
      ["a number given a string", { gridSpacing: "x" }],
      ["a boolean given a number", { ucsIcon: 1 }],
      ["an object given a string", { snaps: "all" }],
    ];
    for (const [what, body] of cases) {
      const rejected: string[] = [];
      deepMerge(defaults(), body, [], rejected);
      expect(rejected.length, `${what}: accepted`).toBeGreaterThan(0);
    }
  });

  test("⚠ NaN and Infinity are not numbers a setting may hold", () => {
    // JSON cannot spell them, but a value can still arrive through this path,
    // and a NaN grid spacing propagates into every coordinate it touches.
    const rejected: string[] = [];
    deepMerge(defaults(), { gridSpacing: Number.NaN }, [], rejected);
    expect(rejected).toEqual(["gridSpacing"]);
  });
});

describe("⚠⚠ and it does not reject what is legitimate", () => {
  test("a well-formed file passes with nothing rejected", () => {
    // ⚠ The control. Without it every assertion above passes on a validator
    // that refuses everything, which would be a far worse defect.
    const rejected: string[] = [];
    const out = applyFiles(
      defaults(),
      '{"textHeight": 7, "ucsIcon": false, "snaps": {"nearest": false}}',
      null,
      rejected,
    );
    expect(rejected, `rejected a valid file: ${rejected.join(", ")}`).toEqual([]);
    expect(out.textHeight).toBe(7);
    expect(out.ucsIcon).toBe(false);
    expect(out.snaps.nearest).toBe(false);
  });

  test("⚠ null over an OBJECT is allowed — a file may legitimately say none", () => {
    const rejected: string[] = [];
    expect(deepMerge({ layout: { x: 1 } }, { layout: null }, [], rejected)).toEqual({
      layout: null,
    });
    expect(rejected).toEqual([]);
  });

  test("⚠⚠ but null over a NUMBER is not", () => {
    // There is no reading of `"gridSpacing": null` a drafter meant, and letting
    // it through puts a null where every consumer expects a number.
    const rejected: string[] = [];
    deepMerge({ gridSpacing: 10 }, { gridSpacing: null }, [], rejected);
    expect(rejected).toEqual(["gridSpacing"]);
  });

  test("⚠ a drafter's own macro keys are not checked against the defaults", () => {
    // `macros` is user-keyed: its KEYS are theirs to invent, so the closed-set
    // rule does not apply and neither does shape checking against `{}`.
    const rejected: string[] = [];
    const out = applyFiles(defaults(), '{"macros": {"zz": ["LINE", "0,0"]}}', null, rejected);
    expect(out.macros).toEqual({ zz: ["LINE", "0,0"] });
    expect(rejected).toEqual([]);
  });
});
