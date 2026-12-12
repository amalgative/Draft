import { describe, expect, it } from "vitest";
import {
  SavePageSetupCommand,
  DeletePageSetupCommand,
  RenameLayoutCommand,
  SetLayoutPageSetupCommand,
  SetLayoutPaperCommand,
  SetLayoutPlotStyleCommand,
} from "./layoutCommands";
import { RestoreCommand, currentTableRow } from "./restoreCommand";
import { Drawing } from "../scene/drawing";
import { PAPER_SIZES } from "../scene/layout";
import type { PlotSetup } from "../../ui/common/plotDialogModel";
import type { TableRecord } from "../version/versionLog";

/**
 * §18.3 hears about page setups (decided 2026-08-12 — a WIRE change).
 *
 * ⚠⚠ **`SavePageSetupCommand` and `DeletePageSetupCommand` both returned
 * `versionDelta(): null`.** Undo worked; the version log never heard a word. A
 * page setup decides what reaches PAPER for a whole set — its paper size, its
 * scale, whether applying it re-sheets the drawing — so two drafters issuing
 * from one drawing could hand out different paper with nothing in the record
 * saying why, and neither of them doing anything wrong.
 *
 * ⚠⚠ **The LIBRARY alone would not have been enough**, and that is the part
 * worth keeping. A sheet's `pageSetup` pointer and its unnamed "Apply to
 * Layout" `settings` were outside §18 as well, so syncing the setups would have
 * delivered a library that no sheet pointed at — a restore that looks complete
 * and leaves every sheet issuing under whatever it issued under locally. Both
 * halves travel on the layout row now.
 */

const setup = (over: Partial<PlotSetup> & { name: string }): PlotSetup => ({
  paperIs: "plot",
  scaleMode: { kind: "actual" },
  areaId: "sheet",
  monochrome: false,
  ...over,
});

const rows = (d: { tables?: { before: readonly TableRecord[]; after: readonly TableRecord[] } }) =>
  d.tables ?? { before: [], after: [] };

const named = (rs: readonly TableRecord[], kind: string) => rs.filter((r) => r.kind === kind);

describe("saving a page setup reaches the version log", () => {
  it("⚠⚠ records the setup as a named-table row, where it recorded nothing", () => {
    const d = new Drawing("d", "D");
    const cmd = new SavePageSetupCommand(d, setup({ name: "Issue set", monochrome: true }));
    cmd.do();

    const { after } = rows(cmd.versionDelta());
    const row = named(after, "pageSetup")[0];
    expect(row, "no pageSetup row in the delta").toBeDefined();
    expect(row.name).toBe("Issue set");
    // ⚠ The NAME is the identity and is lifted out of the value; everything
    // else the setup decides has to be in there, or a restore rebuilds a
    // different setup under the right name.
    expect(row.value.monochrome).toBe(true);
    expect(row.value.paperIs).toBe("plot");
    expect(row.value, "the name was left inside the value").not.toHaveProperty("name");
  });

  it("⚠ carries the REPLACED setup, so a save-over can be restored past", () => {
    // The same care `undo` takes: saving over "Issue set" and going back must
    // give back the "Issue set" that was there, not leave the drawing with none.
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set", monochrome: false }));
    const cmd = new SavePageSetupCommand(d, setup({ name: "Issue set", monochrome: true }));
    cmd.do();

    const { before, after } = rows(cmd.versionDelta());
    expect(named(before, "pageSetup")[0]?.value.monochrome).toBe(false);
    expect(named(after, "pageSetup")[0]?.value.monochrome).toBe(true);
  });

  it("⚠ has NO id on the row — a page setup does not have one", () => {
    // Every other kind's id either IS its name or rides in `ref`. Reconstructing
    // one here would put a stray `id` on a name-keyed record, which is the field
    // somebody later mistakes for identity.
    const d = new Drawing("d", "D");
    const cmd = new SavePageSetupCommand(d, setup({ name: "Issue set" }));
    cmd.do();
    expect(named(rows(cmd.versionDelta()).after, "pageSetup")[0].value).not.toHaveProperty("id");
    expect(named(rows(cmd.versionDelta()).after, "pageSetup")[0].ref).toBeUndefined();
  });
});

describe("forgetting a page setup takes its sheets with it", () => {
  it("⚠⚠ records the sheets that were left pointing at nothing", () => {
    // Deleting a setup lets go of every sheet that pointed at it. A delta that
    // recorded only the setup's removal would arrive at a collaborator as a
    // drawing whose sheets still name a setup that is gone.
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set" }));
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.pageSetup = "Issue set";

    const cmd = new DeletePageSetupCommand(d, "Issue set");
    cmd.do();
    const { before, after } = rows(cmd.versionDelta());

    // The setup is in `before` and absent from `after` — this log's shape for a
    // deletion.
    expect(named(before, "pageSetup").map((r) => r.name)).toEqual(["Issue set"]);
    expect(named(after, "pageSetup")).toEqual([]);

    // And the sheet travels: pointing at it before, at nothing after.
    expect(named(before, "layout")[0]?.value.pageSetup).toBe("Issue set");
    expect(named(after, "layout")[0]?.value, "the sheet still names the deleted setup")
      .not.toHaveProperty("pageSetup");
  });

  it("says nothing about sheets that never pointed at it", () => {
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set" }));
    d.savePageSetup(setup({ name: "Check plot" }));
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.pageSetup = "Check plot";

    const cmd = new DeletePageSetupCommand(d, "Issue set");
    cmd.do();
    expect(named(rows(cmd.versionDelta()).after, "layout")).toEqual([]);
  });
});

describe("a restore puts page setups back", () => {
  it("⚠ `currentTableRow` can be asked about one — anything that restores asks the same way", () => {
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set", monochrome: true }));
    const row = currentTableRow(d, "pageSetup", "issue set");
    expect(row?.name, "case-insensitive, like every named-table lookup here").toBe("Issue set");
    expect(row?.value.monochrome).toBe(true);
  });

  it("⚠⚠ a SHEET's row carries how it issues — the pointer and its own settings", () => {
    /**
     * ⚠⚠ **This test exists because a teeth check failed to fail.** Deleting the
     * `pageSetup` line from `currentTableRow`'s layout row left every test in
     * this file green: the restore test below builds its layout rows from
     * `DeletePageSetupCommand`'s own helper and never goes through
     * `currentTableRow` at all. Two producers of the same row, one covered.
     *
     * It matters because `currentTableRow` is what every RESTORE path reads —
     * `VRESTORE`, opening a version, switching a branch. Without the pointer a
     * restore hands back the page-setup library and leaves every sheet issuing
     * under whatever it issued under locally, which looks complete.
     */
    const d = new Drawing("d", "D");
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.pageSetup = "Issue set";
    sheet.settings = setup({ name: "unused", monochrome: true });

    const row = currentTableRow(d, "layout", "A-101");
    expect(row?.value.pageSetup, "the sheet's page setup did not reach its row").toBe("Issue set");
    expect(
      (row?.value.settings as { monochrome?: boolean } | undefined)?.monochrome,
      "Apply to Layout's own answers did not reach the row",
    ).toBe(true);
    // ⚠ The id is lifted OUT of the value by `tableRowOf`, as it is for every
    // kind. Note that `currentTableRow` does not put it back in `ref` either,
    // while `layoutCommands` spreads one on — see the handoff; that asymmetry
    // predates this change and is not touched by it.
    expect(row?.value, "the id leaked into a name-keyed value").not.toHaveProperty("id");
  });

  it("⚠⚠ an UNRELATED sheet command does not wipe how the sheet issues", () => {
    /**
     * ⚠⚠ **Found by a teeth check, and it was a defect this change INTRODUCED.**
     * `setLayouts` reads an absent field as CLEARED — it must, or restoring to a
     * version where the sheet issued under nothing would silently keep a later
     * choice. The moment that rule existed, every producer of a layout row
     * became responsible for the whole row, and `layoutCommands` had its own
     * `layoutRow` helper that knew nothing about `pageSetup`.
     *
     * So renaming a sheet, or changing its paper, wrote a row saying "this sheet
     * issues under nothing" — and applying it would have thrown away a decision
     * nobody touched. Three producers of one row; one of them updated.
     */
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set" }));
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.pageSetup = "Issue set";

    const rename = new RenameLayoutCommand(d, sheet.id, "A-102");
    rename.do();
    const row = named(rows(rename.versionDelta()!).after, "layout")[0];
    expect(row.value.pageSetup, "a rename dropped the sheet's page setup").toBe("Issue set");

    // And applied, it leaves the pointer alone rather than clearing it.
    const restore = new RestoreCommand(d, { before: [], after: [] }, { before: [], after: [row] }, "x");
    restore.do();
    expect(d.layouts().find((l) => l.name === "A-102")?.pageSetup).toBe("Issue set");
  });

  it("⚠⚠ restores a deleted setup AND the sheet that issued under it", () => {
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set", monochrome: true }));
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.pageSetup = "Issue set";

    const del = new DeletePageSetupCommand(d, "Issue set");
    del.do();
    expect(d.pageSetups()).toEqual([]);
    expect(d.layouts().find((l) => l.name === "A-101")?.pageSetup).toBeUndefined();

    // Restoring to the state the delta calls `before` — which is what going
    // back to the version before the delete means.
    const { before } = rows(del.versionDelta());
    const restore = new RestoreCommand(
      d,
      { before: [], after: [] },
      { before: [], after: before },
      "back",
    );
    restore.do();

    expect(d.pageSetups().map((s) => s.name)).toEqual(["Issue set"]);
    expect(d.pageSetups()[0], "a stray id was reconstructed onto it").not.toHaveProperty("id");
    expect(d.layouts().find((l) => l.name === "A-101")?.pageSetup).toBe("Issue set");
  });
});

describe("applying a page setup to a sheet reaches the version log", () => {
  /**
   * ⚠⚠ **`SetLayoutPageSetupCommand.versionDelta()` returned `null`** — the plot
   * dialog's "Apply to Layout" (a named setup, or the sheet's own settings) was
   * undoable and invisible to §18. Its comment said §18 had "no page-setup row";
   * the 2026-08-12 wire change gave the LAYOUT row `pageSetup` and `settings`,
   * and this command was the one producer left behind. So VRESTORE, VDIFF and a
   * shared drawing all kept whatever the sheet issued under locally.
   */
  it("⚠⚠ records the sheet's pointer and settings, before and after", () => {
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set" }));
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.settings = setup({ name: "unused", monochrome: true });

    const cmd = new SetLayoutPageSetupCommand(d, sheet.id, { name: "Issue set", settings: undefined });
    cmd.do();
    const delta = cmd.versionDelta();
    expect(delta, "applying a page setup recorded nothing").not.toBeNull();
    const { before, after } = rows(delta!);
    const b = named(before, "layout")[0];
    const a = named(after, "layout")[0];
    expect(b?.value.pageSetup).toBeUndefined();
    expect((b?.value.settings as { monochrome?: boolean } | undefined)?.monochrome).toBe(true);
    expect(a?.value.pageSetup).toBe("Issue set");
    expect(a?.value, "the departed settings are still on the after row").not.toHaveProperty("settings");
    expect(a?.ref).toBe(sheet.id);
  });

  it("⚠⚠ restoring past it puts back how the sheet issued", () => {
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set" }));
    d.savePageSetup(setup({ name: "Check plot" }));
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.pageSetup = "Check plot";

    const cmd = new SetLayoutPageSetupCommand(d, sheet.id, { name: "Issue set", settings: undefined });
    cmd.do();
    expect(d.layout(sheet.id)?.pageSetup).toBe("Issue set");

    const { before } = rows(cmd.versionDelta()!);
    new RestoreCommand(d, { before: [], after: [] }, { before: [], after: before }, "back").do();
    expect(d.layout(sheet.id)?.pageSetup, "a restore left the sheet on the later setup").toBe("Check plot");
  });
});

describe("restoring past a sheet's paper or plot style change keeps how it issues", () => {
  /**
   * ⚠⚠ **Both BEFORE rows were built by hand**, without `pageSetup` or
   * `settings` (and the paper change's without `plotStyleTable`) — while
   * `setLayouts` reads an absent field as CLEARED. So restoring to the version
   * before a paper size or plot style change told the sheet it issued under
   * nothing: the setup it pointed at and its own Apply-to-Layout settings were
   * thrown away by a restore of an unrelated field. The AFTER rows already went
   * through `layoutRow`; the hand-built half is what the "one producer" rule
   * in `layoutCommands.ts` warns about.
   */
  const issuedSheet = () => {
    const d = new Drawing("d", "D");
    d.savePageSetup(setup({ name: "Issue set" }));
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "L:a");
    sheet.pageSetup = "Issue set";
    sheet.settings = setup({ name: "unused", monochrome: true });
    sheet.plotStyleTable = "monochrome.ctb";
    return { d, sheet };
  };
  const restoreBefore = (d: Drawing, delta: ReturnType<SetLayoutPaperCommand["versionDelta"]>) =>
    new RestoreCommand(d, { before: [], after: [] }, { before: [], after: rows(delta!).before }, "back").do();

  it("⚠⚠ a paper size change", () => {
    const { d, sheet } = issuedSheet();
    const cmd = new SetLayoutPaperCommand(d, sheet.id, PAPER_SIZES.ISO_A1.size);
    cmd.do();
    restoreBefore(d, cmd.versionDelta());
    const l = d.layout(sheet.id)!;
    expect(l.paper).toEqual(PAPER_SIZES["ARCH-D"].size);
    expect(l.pageSetup, "restoring the paper size wiped the sheet's page setup").toBe("Issue set");
    expect(l.settings?.monochrome, "restoring the paper size wiped the sheet's own settings").toBe(true);
    expect(l.plotStyleTable, "restoring the paper size wiped the plot style table").toBe("monochrome.ctb");
  });

  it("⚠⚠ a plot style change", () => {
    const { d, sheet } = issuedSheet();
    const cmd = new SetLayoutPlotStyleCommand(d, sheet.id, undefined);
    cmd.do();
    expect(d.layout(sheet.id)?.plotStyleTable).toBeUndefined();
    restoreBefore(d, cmd.versionDelta());
    const l = d.layout(sheet.id)!;
    expect(l.plotStyleTable).toBe("monochrome.ctb");
    expect(l.pageSetup, "restoring the plot style wiped the sheet's page setup").toBe("Issue set");
    expect(l.settings?.monochrome, "restoring the plot style wiped the sheet's own settings").toBe(true);
  });
});
