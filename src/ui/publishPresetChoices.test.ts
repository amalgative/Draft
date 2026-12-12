import { afterEach, describe, expect, it } from "vitest";
import { choiceFor, presetChoices, sameSettings } from "./publishPresetChoices";
import type { PlotSetup } from "./common/plotDialogModel";
import { resetLanguageSource, setLanguageSource } from "../i18n/t";

/**
 * "This preset for all" across drawings (PM's call, 2026-10-06): a NAME two
 * drawings share is offered once per drawing and labelled with it; a name only
 * one drawing has keeps its plain label.
 */
afterEach(() => resetLanguageSource());

const setup = (name: string, over: Partial<PlotSetup> = {}): PlotSetup => ({
  name,
  paperIs: "plot",
  paperName: "ARCH-A",
  scaleMode: { kind: "fit" },
  areaId: "sheet",
  monochrome: false,
  ...over,
});

describe("preset choices", () => {
  it("labels a colliding name with its drawing, and only that name", () => {
    setLanguageSource(() => "en-US");
    const choices = presetChoices([
      { from: "/a.amdr", label: "plans", setups: [setup("Check"), setup("Issue", { default: true })] },
      { from: "/b.amdr", label: "framing", setups: [setup("Check", { paperName: "ANSI-A" })] },
    ]);
    expect(choices.map((c) => c.label)).toEqual([
      "This preset for all: Check (from plans)",
      "This preset for all: Issue",
      "This preset for all: Check (from framing)",
    ]);
    expect(new Set(choices.map((c) => c.key)).size).toBe(3);
    // A library row's name and DEFAULT flag are not plot settings.
    expect(choices[1]!.settings).not.toHaveProperty("default");
    expect(choices[1]!.settings).not.toHaveProperty("name");
  });

  it("one drawing listed twice is one source — its names do not collide with themselves", () => {
    setLanguageSource(() => "en-US");
    const a = { from: "/a.amdr", label: "plans", setups: [setup("Check")] };
    expect(presetChoices([a, a]).map((c) => c.label)).toEqual(["This preset for all: Check"]);
  });

  it("finds the list's own preset by name AND settings, however the file wrote them", () => {
    const choices = presetChoices([
      { from: "/a.amdr", label: "plans", setups: [setup("Check")] },
      { from: "/b.amdr", label: "framing", setups: [setup("Check", { paperName: "ANSI-A", ink: "mono", monochrome: true })] },
    ]);
    // As a list file reads it back: keys reordered, `monochrome` derived.
    const fromFile = { monochrome: true, ink: "mono" as const, areaId: "sheet", scaleMode: { kind: "fit" as const }, paperName: "ANSI-A", paperIs: "plot" as const };
    expect(choiceFor(choices, { name: "Check", settings: fromFile })!.key).toBe("/b.amdr\u0000Check");
    // An old record saying only `monochrome: true` is the same MONO preset.
    const { ink: _i, ...legacy } = fromFile;
    void _i;
    expect(choiceFor(choices, { name: "Check", settings: legacy })!.key).toBe("/b.amdr\u0000Check");
    // Edited since: no drawing offers it, so the window shows it as saved.
    expect(choiceFor(choices, { name: "Check", settings: { ...fromFile, paperName: "ARCH-D" } })).toBeUndefined();
  });

  it("settings that differ in any answer are not the same", () => {
    const { name: _n, ...s } = setup("x");
    void _n;
    expect(sameSettings(s, { ...s })).toBe(true);
    expect(sameSettings(s, { ...s, scaleMode: { kind: "actual" } })).toBe(false);
    expect(sameSettings(s, { ...s, ink: "gray" })).toBe(false);
  });
});
