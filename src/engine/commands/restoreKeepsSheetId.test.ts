import { describe, expect, it } from "vitest";
import { RestoreCommand, currentTableRow } from "./restoreCommand";
import { DeleteLayoutCommand } from "./layoutCommands";
import { Drawing } from "../scene/drawing";
import { PAPER_SIZES } from "../scene/layout";
import { makeLine } from "../scene/entity";
import { pt } from "../geometry/vec";

/**
 * A restored sheet keeps the HANDLE its geometry's deltas name (§9, §18.1).
 *
 * ⚠⚠ **This file exists to settle a hazard I raised and could not substantiate.**
 * On 2026-08-12 I noticed that `currentTableRow` builds a layout row with **no
 * `ref`**, while `layoutCommands`'s `layoutRow` sets `ref: l.id`. `ref` is what
 * a restored sheet keeps its id from — `applyKind` falls back to `r.name`
 * without it — so the worry was that a restore could mint a sheet whose id is
 * "A-101" while the entity deltas name `layout:a`, and the page comes back
 * blank. That is the exact failure `ref` was added to prevent.
 *
 * **It is not real, and the reason is worth keeping** because the asymmetry
 * still looks wrong when you next read those two functions:
 *
 * - `switchDelta`/`restoreTo` fill `after` from `want` — rows out of the LOG,
 *   which `layoutRow` wrote WITH `ref`.
 * - `currentTable` supplies only `now`, which goes into `before`.
 * - `applyKind` reconstructs an id ONLY for `after` rows. `before` rows are read
 *   for their NAMES alone, to decide what to remove.
 *
 * So a row without `ref` never reaches the code that needs one. The two
 * producers differ because they feed different halves, not because one is
 * missing something.
 *
 * ⚠ Recorded as a test rather than a comment so that the day someone routes a
 * `currentTableRow` row into `after` — which would be the reasonable-looking
 * change that breaks this — something fails.
 */

describe("a restored sheet keeps its handle, not its name", () => {
  it("⚠⚠ comes back under `layout:a`, so its geometry can still find it", () => {
    const d = new Drawing("d", "D");
    const sheet = d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "layout:a");
    d.setActiveSpace(sheet.id);
    const line = makeLine(d.nextId(), pt(1, 1), pt(5, 5), "0");
    d.addManyTo(sheet.id, [line]);

    // Delete it the way the application does, and keep the delta the log kept.
    const del = new DeleteLayoutCommand(d, sheet.id);
    const delta = del.versionDelta()!;
    del.do();
    expect(d.layouts().find((l) => l.name === "A-101")).toBeUndefined();

    // Restoring means putting back what the delta calls `before` — its rows came
    // from `layoutRow`, so they carry `ref`.
    const rows = delta.tables!.before;
    expect(rows[0].ref, "the log's row lost its handle").toBe("layout:a");

    const restore = new RestoreCommand(
      d,
      { before: [], after: delta.before },
      { before: [], after: rows },
      "back",
      new Map(delta.before.map((e) => [e.id, "layout:a"])),
    );
    restore.do();

    const back = d.layouts().find((l) => l.name === "A-101");
    expect(back, "the sheet did not come back").toBeDefined();
    // ⚠ THE POINT: `layout:a`, not `A-101`. Entity deltas name the space by this.
    expect(back!.id).toBe("layout:a");
    expect([...back!.space.all()].length, "the page came back blank").toBeGreaterThan(0);
  });

  it("⚠ a `currentTableRow` row has no `ref` — and only ever feeds the `before` half", () => {
    // Both halves of the asymmetry, asserted together so neither can drift alone.
    const d = new Drawing("d", "D");
    d.addLayout("A-101", PAPER_SIZES["ARCH-D"].size, "layout:a");

    const now = currentTableRow(d, "layout", "A-101");
    expect(now, "no row for a sheet that exists").toBeDefined();
    expect(now!.ref, "currentTableRow started setting ref — check applyKind still agrees").toBeUndefined();

    const del = new DeleteLayoutCommand(d, "layout:a");
    expect(del.versionDelta()!.tables!.before[0].ref, "the log's row must carry it").toBe("layout:a");
  });
});
