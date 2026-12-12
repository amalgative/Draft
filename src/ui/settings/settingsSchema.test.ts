import { describe, expect, it } from "vitest";
import { ALL_SETTING_ACTIONS, ALL_SETTING_ROWS, SETTINGS_TREE } from "./settingsSchema";
import { registry } from "../../commands/registry";
import { useSettingsStore } from "../../state/settingsStore";
import { DEFAULT_SNAPS, type SnapKind } from "../../engine/snap/snap";

/**
 * The Settings surface, against §11.1 and against the store it edits.
 *
 * **This is the test that makes a settings panel allowable at all.** §0.1 strikes
 * "no dual command-line/dialog forms", and what keeps this panel on the right
 * side of that line is that every control is a VIEW of a setting a command
 * already owns — never a second implementation, and never the only way in.
 * Asserting it mechanically is the difference between that being true and being
 * claimed.
 */
describe("every row names a command that exists", () => {
  it("resolves each one EXACTLY, so the hint is not a lie", () => {
    const missing = ALL_SETTING_ROWS.filter(
      (r) => !registry.resolve(r.command.toLowerCase()),
    ).map((r) => `${r.key} → ${r.command}`);
    expect(missing, "these rows point at a command nothing registers").toEqual([]);
  });

  it("resolves every ACTION's command too", () => {
    // An action IS nothing but its command — a button that resolves to nothing
    // is a dead end in the one surface that promised to be complete.
    const missing = ALL_SETTING_ACTIONS.filter(
      (a) => !registry.resolve(a.command.toLowerCase()),
    ).map((a) => `${a.label} → ${a.command}`);
    expect(missing).toEqual([]);
    expect(ALL_SETTING_ACTIONS.length, "the table editors vanished").toBeGreaterThan(4);
  });

  it("keeps the five TABLE editors reachable, which the File menu no longer does", () => {
    // ⚠ File ▸ Settings was a submenu listing every settings command; it is one
    // item opening this panel now. These five are not values and cannot be
    // rows, so if they were not here they would be reachable only by typing —
    // the trap this project has met eight times.
    //
    // ⚠⚠ **`TP` became `LIBRARY` on 2026-08-31, and the swap is the point.**
    // §11.8's tool palette was retired and the block-library manager took its
    // panel; the row was RE-AIMED rather than deleted, because what this guard
    // protects is that the slot has a door — not that the door is that command.
    // Deleting it would have retired the guard's coverage along with the one
    // command that stopped needing it, which is the fault `tiltedPlane.test.ts`
    // records twice.
    const commands = ALL_SETTING_ACTIONS.map((a) => a.command);
    for (const c of ["ALIAS", "KEYBIND", "RIBBONTOOLS", "WORKSPACE", "LIBRARY"]) {
      expect(commands, `${c} lost its door`).toContain(c);
    }
  });
});

/**
 * ⚠⚠ **A ROW'S KEY RESOLVES AGAINST ITS OWN SLICE, and these three guards read
 * only `drafting` until 2026-09-07.**
 *
 * `SettingRow.slice` arrived so §8.1's precision could be edited here, and
 * `units` is a different store slice for a real reason: **`amdr.ts` serialises
 * `units` into every file and does not serialise `drafting` at all**, so a units
 * row edits the DRAWING and a drafting row edits the application.
 *
 * ⚠ **These guards did not silently pass over the new rows — they FAILED**, which
 * is the good version: a check hardwired to one slice reported three keys that
 * "do not exist" rather than approving them. **Teaching it the slice is the fix;
 * dropping the rows from the sweep would have been the other one.**
 */
const sliceOf = (row: { slice?: string }): Record<string, unknown> =>
  (row.slice === "units"
    ? useSettingsStore.getInitialState().units
    : useSettingsStore.getInitialState().drafting) as unknown as Record<string, unknown>;

const readRow = (row: { key: string; slice?: string }): unknown => {
  const [head, tail] = row.key.split(".");
  const v = sliceOf(row)[head];
  return tail === undefined ? v : (v as Record<string, unknown>)[tail];
};

describe("every row edits a field the store actually has", () => {
  it("resolves each key, including the dotted ones", () => {
    const unknown = ALL_SETTING_ROWS.filter((r) => {
      const slice = sliceOf(r);
      const [head, tail] = r.key.split(".");
      if (!(head in slice)) return true;
      if (tail === undefined) return false;
      const nested = slice[head];
      return typeof nested !== "object" || nested === null || !(tail in nested);
    }).map((r) => r.key);
    expect(unknown, "these rows name a field that does not exist").toEqual([]);
  });

  /**
   * ⚠ **Non-vacuity on the SLICE, not just the keys.** With `slice` optional, a
   * typo like `slice: "unit"` would silently fall back to `drafting` and this
   * whole block would go on checking the wrong store — passing, because
   * `decimalPlaces` is simply absent there and... it would in fact fail. The
   * risk is the opposite: a future third slice added to the type and not to
   * `sliceOf`, which lands every one of its rows in `drafting` unnoticed.
   */
  it("⚠ the units rows really are resolved against the UNITS slice", () => {
    const unitsRows = ALL_SETTING_ROWS.filter((r) => r.slice === "units");
    expect(unitsRows.length, "no units rows — the slice checks below are vacuous")
      .toBeGreaterThan(0);
    for (const r of unitsRows) {
      expect(r.key in (useSettingsStore.getInitialState().units as object), r.key).toBe(true);
      expect(
        r.key in (useSettingsStore.getInitialState().drafting as object),
        `${r.key} exists in BOTH slices, so this test cannot tell them apart`,
      ).toBe(false);
    }
  });

  it("gives each control the right SHAPE for the value behind it", () => {
    // A toggle over a number would render a checkbox that can never be checked.
    const wrong = ALL_SETTING_ROWS.filter((r) => {
      const v = readRow(r);
      if (r.control.kind === "toggle") return typeof v !== "boolean";
      if (r.control.kind === "number") return typeof v !== "number";
      // ⚠ fix/106: a NUMERIC choice (the smallest inch fraction) holds a number
      // and writes `Number(option)` — a string there would be the wrong shape.
      if (r.control.kind === "choice" && r.control.numeric) return typeof v !== "number";
      // `choice` and `text` are both string-valued; what separates them is
      // whether the values can be listed, which the next test checks.
      return typeof v !== "string";
    }).map((r) => `${r.key} is ${typeof readRow(r)} but the control is ${r.control.kind}`);
    expect(wrong).toEqual([]);
  });

  it("offers the CURRENT value as one of the choices", () => {
    // A select whose value is not in its options renders blank, and the first
    // change silently sets something the drafter did not pick.
    const orphans = ALL_SETTING_ROWS.filter(
      (r) => r.control.kind === "choice" && !r.control.options.includes(String(readRow(r))),
    ).map((r) => `${r.key} = ${String(readRow(r))}`);
    expect(orphans, "the shipped default is not in the option list").toEqual([]);
  });
});

describe("the tree itself", () => {
  it("has no empty group or sub, and no duplicate key", () => {
    for (const g of SETTINGS_TREE) {
      expect(g.subs.length, g.group).toBeGreaterThan(0);
      for (const s of g.subs) {
        // A sub with nothing in it is a tab that opens onto nothing. ACTIONS
        // count — the Customise group is entirely buttons, because the settings
        // under it are tables rather than values. ⚠ So does a SURFACE: the
        // Licence sub renders a bespoke panel and has no rows by nature, and
        // requiring it to invent one would put a fake control on a page that
        // reports what was accepted and when.
        expect(
          s.rows.length + (s.actions?.length ?? 0) + (s.note ? 1 : 0) + (s.surface ? 1 : 0),
          `${g.group}/${s.sub}`,
        ).toBeGreaterThan(0);
      }
    }
    const keys = ALL_SETTING_ROWS.map((r) => r.key);
    expect(keys.length - new Set(keys).size, "a field edited from two rows").toBe(0);
  });

  it("names every sub uniquely across the whole tree", () => {
    // The panel keys its content blocks by sub name, as the editor's does.
    const subs = SETTINGS_TREE.flatMap((g) => g.subs.map((s) => s.sub));
    expect(subs.length - new Set(subs).size).toBe(0);
  });
});

/**
 * ⚠⚠ **The panel showed TEN of the engine's TWELVE object snaps until
 * 2026-08-20.** `apparent` and `extension` had no row, so a drafter whose
 * Apparent intersection kept firing could not turn it off HERE — only by typing
 * `OSNAPS`, which had all twelve.
 *
 * Nothing was unreachable, and that is what made it quiet: two VIEWS of one
 * store disagreeing, which is the failure §0.1 exists to prevent, showing up
 * inside the architecture chosen to prevent it. `OSNAPS` has had a completeness
 * check since it was written and stayed correct; this table had none.
 *
 * ⚠ A `console.warn` is what `OSNAPS` uses and it is weaker than this on
 * purpose-built evidence: nobody reads a warning in a passing suite. A missing
 * kind must FAIL.
 */
describe("⚠⚠ every object snap the ENGINE has is togglable in the panel", () => {
  it("has a row for each SnapKind, so a new kind cannot ship unreachable", () => {
    const rowKeys = new Set(
      ALL_SETTING_ROWS.map((r) => r.key)
        .filter((k) => k.startsWith("snaps."))
        .map((k) => k.slice("snaps.".length)),
    );
    const missing = (Object.keys(DEFAULT_SNAPS) as SnapKind[]).filter((k) => !rowKeys.has(k));
    expect(
      missing,
      "these snap kinds exist in the engine but have no toggle in Settings",
    ).toEqual([]);
  });

  it("has no row for a snap kind the engine does NOT have", () => {
    // The other direction: a row pointing at a key the store cannot hold would
    // render a toggle that silently writes nowhere.
    const kinds = new Set(Object.keys(DEFAULT_SNAPS));
    const strays = ALL_SETTING_ROWS.map((r) => r.key)
      .filter((k) => k.startsWith("snaps."))
      .filter((k) => !kinds.has(k.slice("snaps.".length)));
    expect(strays, "these rows toggle a snap kind the engine does not define").toEqual([]);
  });
});

/**
 * ⚠⚠ **The twelve snap hints were GENERATED from their labels until 2026-08-20**
 * — *"Snap to the node of an object."* — so the explanatory slot was full and
 * doing no work. A row a drafter reads because they do not know what a node is
 * cannot answer by saying "node" again.
 *
 * These assert the replacement stays real: a hint that merely restates its own
 * label is the defect returning.
 */
describe("⚠ the object-snap hints EXPLAIN rather than restate", () => {
  const snapRows = ALL_SETTING_ROWS.filter((r) => r.key.startsWith("snaps."));

  it("never just repeats the label back", () => {
    // The generated form was `Snap to the ${label.toLowerCase()} of an object.`
    const tautologies = snapRows
      .filter((r) => r.hint.toLowerCase() === `snap to the ${r.label.toLowerCase()} of an object.`)
      .map((r) => r.key);
    expect(tautologies, "these hints restate their label and teach nothing").toEqual([]);
  });

  it("gives every one a DIAGRAM keyed to its own snap kind", () => {
    // ⚠ The picture teaches the glyph the canvas will draw, so a row whose
    // diagram named a different kind would teach the wrong marker.
    const wrong = snapRows
      .filter((r) => r.diagram !== r.key.slice("snaps.".length))
      .map((r) => `${r.key} → ${String(r.diagram)}`);
    expect(wrong, "these rows draw a different snap's marker").toEqual([]);
  });
});
