import { describe, expect, it } from "vitest";
import { applyFiles, filesFor } from "./settingsPersistence";
import { useSettingsStore } from "./settingsStore";
import { MAX_RIBBON_LINES, effectiveLines } from "../ui/ribbonLayout";

/**
 * ⛔ The ribbon's stacked lines and its minimised state PERSIST (decided
 * 2026-10-07: the width is persisted per side), through §11.1's cascade —
 * only what differs from the shipped defaults is written, and a malformed value
 * costs that key and nothing else.
 */

const defaults = () => useSettingsStore.getInitialState().drafting;

describe("⛔ ribbonLines and ribbonMinimized ride the settings file", () => {
  it("⛔ ship as 'automatic' and open, and a profile that never touched them writes nothing", () => {
    expect(defaults().ribbonLines).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
    expect(defaults().ribbonMinimized).toBe(false);
    expect(defaults().ribbonShowLabels).toBe(true);
    const { settings } = filesFor(defaults(), defaults());
    expect(settings).not.toContain("ribbonLines");
    expect(settings).not.toContain("ribbonMinimized");
    expect(settings).not.toContain("ribbonShowLabels");
  });

  it("⛔⛔ a dragged side and a minimised ribbon round-trip — and ONLY that side is written", () => {
    const current = {
      ...defaults(),
      ribbonLines: { ...defaults().ribbonLines, left: 4 },
      ribbonMinimized: true,
      ribbonShowLabels: false,
    };
    const { settings } = filesFor(defaults(), current);
    const written = JSON.parse(settings) as Record<string, unknown>;
    expect(written.ribbonLines, "the untouched sides were frozen into the file").toEqual({ left: 4 });
    expect(written.ribbonMinimized).toBe(true);
    expect(written.ribbonShowLabels).toBe(false);

    const back = applyFiles(defaults(), settings, null);
    expect(back.ribbonLines).toEqual({ top: 0, bottom: 0, left: 4, right: 0 });
    expect(back.ribbonMinimized).toBe(true);
    expect(back.ribbonShowLabels).toBe(false);
  });

  it("⛔ PER SIDE: the left and right keep their own counts", () => {
    const back = applyFiles(defaults(), '{"ribbonLines": {"left": 3, "right": 1, "top": 2}}', null);
    expect(back.ribbonLines).toEqual({ top: 2, bottom: 0, left: 3, right: 1 });
    expect(effectiveLines(back.ribbonLines.left, "left", "medium")).toBe(3);
    expect(effectiveLines(back.ribbonLines.right, "right", "medium")).toBe(1);
    expect(effectiveLines(back.ribbonLines.bottom, "bottom", "medium")).toBe(1);
  });

  it("⚠ a hand-edited value of the wrong shape costs that one side, and is named", () => {
    const rejected: string[] = [];
    const back = applyFiles(
      defaults(),
      '{"ribbonLines": {"left": "wide", "right": 3}, "ribbonMinimized": "yes", "ribbonShowLabels": "no"}',
      null,
      rejected,
    );
    expect(back.ribbonLines.left).toBe(0);
    expect(back.ribbonLines.right, "a good side beside a bad one was lost").toBe(3);
    expect(back.ribbonMinimized).toBe(false);
    expect(back.ribbonShowLabels).toBe(true);
    expect(rejected.sort()).toEqual(["ribbonLines.left", "ribbonMinimized", "ribbonShowLabels"]);
  });

  it("⚠ an absurd NUMBER is the right shape, so the reader clamps it rather than the cascade", () => {
    const back = applyFiles(defaults(), '{"ribbonLines": {"left": 400, "floating": 2}}', null);
    expect(back.ribbonLines.left).toBe(400);
    expect(effectiveLines(back.ribbonLines.left, "left", "medium")).toBe(MAX_RIBBON_LINES);
    expect(
      (back.ribbonLines as Record<string, number>).floating,
      "a dock Draft does not have was accepted",
    ).toBeUndefined();
  });

  it("persists ribbonOrder brought-forward groups and tools via the settings cascade", () => {
    const custom = {
      ...defaults(),
      ribbonOrder: { groups: ["Model/Surfaces"], tools: ["draw3d.surftrim"] },
    };
    const { settings } = filesFor(defaults(), custom);
    const back = applyFiles(defaults(), settings, null);
    expect(back.ribbonOrder).toEqual({
      groups: ["Model/Surfaces"],
      tools: ["draw3d.surftrim"],
    });
  });
});
