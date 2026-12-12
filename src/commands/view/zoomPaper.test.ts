import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { defaultLayers } from "../../engine/scene/layer";
import { DEFAULT_APPEARANCE, type ViewportEntity } from "../../engine/scene/entity";
import { PAPER_SIZES, makeViewportFields } from "../../engine/scene/layout";
import { pt } from "../../engine/geometry/vec";
import { zoomCommand } from "./zoom";
import { parseTimes, parseTimesPaper } from "../coords";
import { bus } from "../../ipc/bus";
import { open2dPane, resetCurrentView } from "../../engine/render3d/currentView";
import { resetLanguageSource, setLanguageSource, t } from "../../i18n/t";
import { historyKey, resetViewHistories, viewHistoryFor } from "../../engine/viewport/viewHistory";

/**
 * ZOOM `nXP` (spec.md §2.2, §9) — the ruling of 2026-10-03: a scale relative
 * to PAPER, which sets an activated viewport's plot scale.
 *
 * MEASURED before it existed: `ZOOM`, `2xp` answered *"Requires a numeric
 * value."* — `parseTimes` refuses it on purpose, so it is not `2x`.
 */

describe("parseTimesPaper — `nXP`, and only `nXP`", () => {
  it("reads a decimal or a FRACTION before `XP`, in either case", () => {
    for (const [typed, n] of [
      ["2xp", 2],
      ["2XP", 2],
      ["2Xp", 2],
      [" 0.5 xp ", 0.5],
      [".25xp", 0.25],
      ["1/48xp", 1 / 48],
      ["1 / 96 XP", 1 / 96],
      ["3/16xp", 3 / 16],
      ["1e-2xp", 0.01],
    ] as const) {
      expect(parseTimesPaper(typed), typed).toBe(n);
    }
  });

  it("reads the SIGN, so `-2xp` reaches the command to be refused in words", () => {
    expect(parseTimesPaper("-2xp")).toBe(-2);
    expect(parseTimesPaper("0xp")).toBe(0);
  });

  it("refuses what is not one", () => {
    for (const no of [
      "2x",
      "2",
      "xp",
      "2 x p",
      "2xpp",
      "1'xp",
      "1-1/2xp",
      "1/xp",
      "1/0xp",
      "a/bxp",
      "2,3xp",
      "",
    ]) {
      expect(parseTimesPaper(no), JSON.stringify(no)).toBeNull();
    }
  });

  it("⛔ and `nX` still refuses every `nXP` — the two never read as each other", () => {
    for (const s of ["2xp", "1/48xp", "0.5XP"]) expect(parseTimes(s), s).toBeNull();
    for (const s of ["2x", "0.5X"]) expect(parseTimesPaper(s), s).toBeNull();
  });
});

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  drawing.setLayers(defaultLayers());
  const log: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => log.push({ text, kind }),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function drive(session: CommandSession, script: string[]) {
  const running = session.run(zoomCommand);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

function sheet(opts: { activate?: boolean; locked?: boolean } = {}) {
  const ctx = harness();
  const { drawing } = ctx;
  const layout = drawing.addLayout("Sheet1", PAPER_SIZES["ARCH-D"].size);
  drawing.setActiveSpace(layout.id);
  const v: ViewportEntity = {
    id: drawing.nextId(),
    layerId: drawing.activeLayer,
    ...DEFAULT_APPEARANCE,
    ...makeViewportFields(pt(10, 8), 10, 6, { target: pt(30, 40), scale: 1 / 48 }),
    locked: opts.locked ?? false,
  };
  drawing.add(v);
  if (opts.activate ?? true) expect(drawing.activateViewport(v.id)).toBe(true);
  // `get` falls back to the space the entity lives in, so it reaches the window
  // even while the model is the edit space.
  const now = () => drawing.get(v.id) as ViewportEntity;
  return { ...ctx, layout, v, now };
}

let events = 0;
let offs: (() => void)[] = [];
let close2d = () => {};

beforeEach(() => {
  resetCurrentView();
  resetViewHistories();
  events = 0;
  offs = (
    [
      "view:zoomBy",
      "view:fitBounds",
      "view:setZoom",
      "view:command",
      "view:zoomWindow",
      "view:zoomCenter",
      "view:showView",
    ] as const
  ).map((e) => bus.on(e, () => events++));
  close2d = open2dPane("d1");
});
afterEach(() => {
  offs.forEach((f) => f());
  close2d();
  resetLanguageSource();
  resetViewHistories();
});

describe("ZOOM nXP, through an activated viewport", () => {
  it("`1/96xp` sets the window's plot scale to EXACTLY 1/96, about its target", async () => {
    const { session, now, log } = sheet();
    await drive(session, ["1/96xp"]);
    expect(now().scale).toBe(1 / 96);
    expect(now().target).toEqual({ x: 30, y: 40 });
    // On the entity, not through the pane: no camera event at all.
    expect(events).toBe(0);
    expect(log.filter((l) => l.kind === "error")).toEqual([]);
  });

  it("`2xp` is 2 paper units per model unit — n is the scale, not a factor on it", async () => {
    const { session, now } = sheet();
    await drive(session, ["2xp"]);
    expect(now().scale).toBe(2);
    await drive(session, ["2xp"]);
    // Relative to PAPER, so saying it twice changes nothing — unlike `2x`.
    expect(now().scale).toBe(2);
  });

  it("is recorded for ZOOM Previous, in the window's own stack", async () => {
    const { session, now, layout, v } = sheet();
    await drive(session, ["1/96xp"]);
    expect(viewHistoryFor("d1").depth(historyKey(layout.id, v.id))).toBe(1);
    await drive(session, ["P"]);
    expect(now().scale).toBe(1 / 48);
    expect(now().target).toEqual({ x: 30, y: 40 });
  });

  it("⛔ a zero or negative n is refused with the scale factor's sentence", async () => {
    for (const typed of ["0xp", "-2xp"]) {
      const { session, now, log } = sheet();
      await drive(session, [typed]);
      expect(now().scale, typed).toBe(1 / 48);
      expect(log.some((l) => l.text === t("zoom.validate.positive") && l.kind === "error"), typed).toBe(true);
    }
  });
});

describe("⛔ nXP needs an activated, unlocked viewport — and says so", () => {
  it("in MODEL space there is no paper to be relative to", async () => {
    const { session, log } = harness();
    await drive(session, ["2xp"]);
    expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.paperNeedsViewport"), kind: "error" });
    expect(events).toBe(0);
  });

  it("on a sheet with no viewport activated, the window is left alone", async () => {
    const { session, log, now } = sheet({ activate: false });
    await drive(session, ["2xp"]);
    expect(now().scale).toBe(1 / 48);
    expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.paperNeedsViewport"), kind: "error" });
    expect(events).toBe(0);
  });

  it("a LOCKED window keeps its scale, and NOT by zooming the sheet instead", async () => {
    const { session, log, now } = sheet({ locked: true });
    await drive(session, ["2xp"]);
    expect(now().scale).toBe(1 / 48);
    expect(log[log.length - 1]).toEqual({ text: t("zoom.refuse.paperLocked"), kind: "error" });
    expect(events).toBe(0);
  });

  it("`2xp` is never `2x`: refused outside a viewport, it does not fall back to a relative zoom", async () => {
    const { session } = harness();
    await drive(session, ["2xp"]);
    expect(events).toBe(0);
  });

  it("ZOOM Center's magnification prompt does not take it — only the first prompt opted in", async () => {
    const { session, log } = sheet();
    await drive(session, ["C", "0,0", "2xp"]);
    expect(log.some((l) => l.text === t("session.validate.needValue"))).toBe(true);
    expect(events).toBe(0);
  });
});

describe("the prompt", () => {
  it("names nXP beside n and nX, since a typed scale has no bracket to be listed in", async () => {
    const { session } = harness();
    const running = session.run(zoomCommand);
    await settle();
    expect(session.prompt).toContain(t("zoom.prompt.cornerOrScale"));
    expect(t("zoom.prompt.cornerOrScale")).toContain("nXP");
    session.cancel();
    await running;
  });

  it("⚠⚠ French: the refusals are French, and `2xp` is still what the parser reads", async () => {
    setLanguageSource(() => "fr-FR");
    const { session, log } = harness();
    await drive(session, ["2xp"]);
    expect(log[log.length - 1].text).toBe(t("zoom.refuse.paperNeedsViewport"));
    expect(t("zoom.refuse.paperNeedsViewport")).toMatch(/^nXP règle/);
    expect(t("zoom.prompt.cornerOrScale")).toContain("(n, nX ou nXP)");
  });
});
