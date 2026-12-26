import { describe, expect, it } from "vitest";
import { Drawing } from "./scene/drawing";
import { SustainedFpsMonitor } from "./perfHint";
import { runChunkedAsync } from "./asyncProgress";
import { ElementModel } from "../bim/element/model";
import { IdMinter } from "../bim/element/ids";
import { buildFullCdSetZip } from "../bim/io/cdSetPackage";
import {
  getSchedulesStudioState,
  hydrateWorkspaceStudios,
  serializeWorkspaceStudios,
  updateSchedulesStudioState,
} from "../state/workspaceStudiosStore";

describe("Waves 21–23: CD Set Package, Perf Hint, Async Progress & Studio Filters", () => {
  it("Wave 21: buildFullCdSetZip bundles manifest, takeoff, index, summary & schedules", async () => {
    const d = new Drawing("w21-cd", "CDTest");
    const model = new ElementModel(new IdMinter("w21"));
    model.addLevel({ id: "L1", name: "Level 1", elevation: 0, story: true, generatesPlan: true });
    model.addType({ id: "wt1", category: "wall", name: "Ext", parameters: [], values: { thickness: 200 } });
    expect(model.addElement({ id: "w1", category: "wall", typeId: "wt1", host: { kind: "level", id: "L1" }, level: "L1", parameters: {} })).toBeNull();

    const progressMarks: number[] = [];
    const res = await buildFullCdSetZip(d, model, [], (f) => progressMarks.push(f));
    expect(res.zip.length).toBeGreaterThan(200);
    expect(res.fileCount).toBeGreaterThanOrEqual(8);
    expect(res.fileName).toMatch(/-cd-set\.zip$/);
    expect(progressMarks[progressMarks.length - 1]).toBe(1);
  });

  it("Wave 22: SustainedFpsMonitor triggers only after sustained low FPS in auto mode & runChunkedAsync reports progress", async () => {
    const mon = new SustainedFpsMonitor(24, 2000);
    expect(mon.sample(15, 0, true)).toBe(false);
    expect(mon.sample(18, 1000, true)).toBe(false);
    expect(mon.sample(16, 2100, true)).toBe(true);
    // Disabled outside auto mode
    expect(mon.sample(10, 5000, false)).toBe(false);
    // Recovery resets timer
    expect(mon.sample(45, 5500, true)).toBe(false);
    expect(mon.sample(12, 6000, true)).toBe(false);
    mon.dismiss();
    expect(mon.sample(5, 10000, true)).toBe(false);

    const seen: number[] = [];
    await runChunkedAsync([1, 2, 3, 4, 5], (v) => {
      seen.push(v);
    }, (done, total) => {
      expect(done).toBeLessThanOrEqual(total);
    }, 2);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
  });

  it("Wave 23: saved Schedule filter presets persist through workspaceStudiosStore serialize/hydrate", () => {
    const d = new Drawing("w23-sch", "Sch");
    updateSchedulesStudioState(d, {
      savedFilters: [{ id: "flt_1", name: "Level 1 Doors", presetId: "doors", search: "L1", itemize: true }],
    });
    const snap = serializeWorkspaceStudios(d);
    const d2 = new Drawing("w23-sch-2", "Sch2");
    expect(hydrateWorkspaceStudios(d2, snap)).toBe(true);
    expect(getSchedulesStudioState(d2).savedFilters).toEqual([
      { id: "flt_1", name: "Level 1 Doors", presetId: "doors", search: "L1", itemize: true },
    ]);
  });
});
