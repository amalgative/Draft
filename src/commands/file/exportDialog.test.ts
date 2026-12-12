import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ⚠⚠ The chooser, recorded rather than raised. `chosen` is what the dialog
 * hands back; `offered` is the format list it was BUILT with — which is the
 * dropdown, and the half a test that only checked the return value cannot see.
 */
let chosen: string | null = null;
let offered: readonly { label: string; extensions: readonly string[] }[] = [];
let titled: string | undefined;
let calls = 0;

vi.mock("../../ipc/commands", async () => {
  const actual = await vi.importActual<typeof import("../../ipc/commands")>("../../ipc/commands");
  return {
    ...actual,
    pickSaveFormats: vi.fn(
      async (
        _name: string,
        formats: readonly { label: string; extensions: readonly string[] }[],
        title?: string,
      ) => {
        calls++;
        offered = formats;
        titled = title;
        return chosen;
      },
    ),
    writeTextFile: vi.fn(async () => {}),
  };
});

/**
 * ⛔⛔ **`layout.plot` IS NOT MOCKED, and that is the whole lesson of this file.**
 *
 * It was, at first — a stub counting calls — and a mutation proved the cost:
 * **deleting `preselectPlotPath(path)` from EXPORT killed nothing.** The stub
 * stood exactly where the chain being tested runs, so "EXPORT reached the plot"
 * was asserted while "and the plot got the filename" could not be. *Testing the
 * ingredients is not testing the wiring*, for the third time in two days.
 *
 * ⚠ So the real `plotCommand` runs. Registering a `plot:preview` listener is
 * what puts it on its dialog route, and the event it emits is the observation —
 * a real value produced by the real chain rather than a count of calls.
 */
const seen: { outPath?: string }[] = [];
let offBus: (() => void) | null = null;

/**
 * ⚠⚠ **An IMPORT SIDE EFFECT, and it is load-bearing.** `delegate` looks
 * `layout.plot` up in `registryCore`, which is EMPTY until `../registry` is
 * loaded — so without this line the real plot is never found, `delegate` echoes
 * `transfer.refuse.notBuilt`, and the PDF cases fail with an empty observation
 * that looks exactly like EXPORT choosing the wrong branch.
 */
import "../registry";
import { EXPORT_TARGETS, PDF_EXTENSION, exportCommand } from "./transferCommands";
import { plotCommand, preselectPlotPath } from "../layout/plotCommand";
import { bus } from "../../ipc/bus";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { SAVE_FORMATS } from "./saveFormats";
import { PROFILE_EXPORT_ROW, PROFILE_SVG_ROW } from "../cam/profileOutCommand";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import type { CommandContext } from "../types";
import { t } from "../../i18n/t";

/**
 * ⛔⛔ **EXPORT OPENS THE DIALOG — reported 2026-09-09 that export brought up no
 * dialog, and the ruling: *straight to a dialog with a format dropdown*.**
 *
 * ⚠⚠ **This file exists because the change was invisible to 2,837 tests.**
 * `exportInventory.test.ts` asserts the TABLES — that every writer is reachable
 * by name and that PDF is the one deliberate extra — and it passed unchanged
 * while `run` was rewritten from a command-line prompt to a save chooser.
 * **Testing the ingredients is not testing the wiring**, and nothing anywhere
 * drove `exportCommand.run`.
 *
 * ⚠ So what is asserted here is the RUN: which dialog is raised, what the
 * dropdown was built from, and where each answer goes.
 */

const echoes: string[] = [];

function ctxWith(n = 1): CommandContext {
  const d = new Drawing("d", "Plan");
  for (let i = 0; i < n; i++) d.add(makeLine(d.nextId(), pt(0, 0), pt(10, i + 1), d.activeLayer));
  // ⚠ A sheet, and ON it: from model space PLOT plots the MODEL now (decided 2026-10-06)
  // and opens `plot:model`, whose path-carrying is `modelPlotCommand.test.ts`'s.
  d.setActiveSpace(d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size).id);
  return {
    drawing: d,
    echo: (text: string) => echoes.push(text),
    getString: async () => {
      throw new Error("EXPORT must not ask at the command line — the dialog is the ruling");
    },
  } as unknown as CommandContext;
}

beforeEach(() => {
  chosen = null;
  offered = [];
  titled = undefined;
  calls = 0;
  seen.length = 0;
  echoes.length = 0;
  offBus?.();
  offBus = bus.on("plot:preview", (e) => void seen.push({ outPath: e.outPath }));
});

afterEach(() => {
  offBus?.();
  offBus = null;
});

describe("⛔⛔ EXPORT raises the save dialog, not a prompt", () => {
  it("⛔⛔ it opens the chooser exactly once", async () => {
    chosen = "/tmp/plans/Plan.dxf";
    await exportCommand.run(ctxWith());
    // ⚠ The `getString` above THROWS, so a prompt would fail this loudly rather
    // than by an absence — an absence is what a mock that returned a value
    // would have given, and it reads identically to success.
    expect(calls, "the save chooser was not raised").toBe(1);
  });

  /**
   * ⛔⛔ **THE DROPDOWN, which is the whole of what was asked for.** A chooser
   * raised with ONE format row is a save dialog, not a format picker — and that
   * is exactly the state `pickSaveAs`' own note records `SAVE AS` being in for
   * as long as the dropdown existed unused.
   */
  it("⛔⛔ every format Draft can write is a row, and PDF beside them", async () => {
    chosen = "/tmp/plans/Plan.dxf";
    await exportCommand.run(ctxWith());
    const exts = offered.flatMap((f) => [...f.extensions]).sort();
    // ⚠ 2026-09-23: and CAM's laser row, which writes `.dxf` a SECOND time —
    // told apart from the DXF row by the row chosen, never by the extension
    // (`profileOutCommand.test.ts` drives both, and the control).
    expect(exts).toEqual(
      [...SAVE_FORMATS.map((f) => f.extension), PROFILE_EXPORT_ROW.extension, PROFILE_SVG_ROW.extension, PDF_EXTENSION].sort(),
    );
    expect(offered.map((f) => f.label)).toContain(PROFILE_EXPORT_ROW.label());
    // And its SVG sibling, which `.svg` alone dispatches: no other writer has it.
    expect(offered.map((f) => f.label)).toContain(PROFILE_SVG_ROW.label());
  });

  /**
   * ⛔⛔ **THE TITLE, and it shipped WRONG for one commit.** EXPORT raises the
   * same chooser as `SAVE AS` — same folder, same filename field, same format
   * rows — so **the title is the only thing in it that names the command that is
   * running**, and it read *"Save Drawing As"*.
   *
   * ⚠⚠ **No test could have caught it and this one still cannot see the words.**
   * It was found by DRIVING the built app, one screenshot after the dropdown it
   * was built for. What is asserted here is the property that failed: that
   * EXPORT passes a title of its own and that it is not Save As's. The STRING is
   * `i18n.test.ts`'s business, as every key's is.
   */
  it("⛔⛔ the dialog carries EXPORT's own title, not Save As's", async () => {
    chosen = "/tmp/plans/Plan.dxf";
    await exportCommand.run(ctxWith());
    expect(titled, "EXPORT raised the chooser with no title of its own").toBeDefined();
    expect(titled).toBe(t("fileDialog.export.title"));
    expect(
      titled,
      "EXPORT is titled Save As — a drafter cannot tell which command ran",
    ).not.toBe(t("fileDialog.saveAs.title"));
  });

  /**
   * ⚠⚠ **DERIVED, and this is the direction that used to be manual.** Adding a
   * writer to `SAVE_FORMATS` must put it in this dropdown with nothing else to
   * edit. A hand-written row list here would be the fourth inventory of "what
   * Draft can write" — `exportInventory.test.ts` was written when there were
   * three and they already disagreed.
   */
  it.each(SAVE_FORMATS.map((f) => [f.label, f.extension] as const))(
    "⚠ %s (.%s) is offered by the dropdown",
    async (_label, ext) => {
      chosen = "/tmp/plans/Plan.dxf";
      await exportCommand.run(ctxWith());
      expect(offered.some((f) => f.extensions.includes(ext))).toBe(true);
    },
  );

  it("⚠ cancelling the chooser writes nothing and says so", async () => {
    chosen = null;
    await exportCommand.run(ctxWith());
    expect(seen).toEqual([]);
    expect(echoes.length, "a cancelled export said nothing at all").toBeGreaterThan(0);
  });
});

/**
 * ⛔⛔ **PDF IS THE ROW THAT IS NOT LIKE THE OTHERS**, and `EXPORT_TARGETS` says
 * why: §13.1a's plot IS the PDF exporter, and a PDF needs a paper size and a
 * scale the save chooser cannot ask for.
 */
describe("⛔ a PDF goes to the plot, carrying the name the drafter typed", () => {
  it("⛔⛔ it delegates to layout.plot rather than writing bytes itself", async () => {
    chosen = "/tmp/plans/Plan.pdf";
    await exportCommand.run(ctxWith());
    expect(seen, "PDF did not reach the plot — a second writer would be two exporters").toHaveLength(
      1,
    );
    expect(EXPORT_TARGETS.PDF).toBe("layout.plot");
  });

  /**
   * ⛔⛔ **THE CASE A MOCKED `layout.plot` COULD NOT MAKE, and a mutation is how
   * that was found.** Deleting `preselectPlotPath(path)` from EXPORT left every
   * other case here green: the plot still ran, still counted, still returned.
   * **What it lost was the drafter's filename**, and the drafter would have met
   * a second save dialog offering a name derived from the drawing.
   */
  it("⛔⛔ the plot is told WHERE — the name typed into EXPORT's own dialog", async () => {
    chosen = "/tmp/plans/Bid set rev C.pdf";
    await exportCommand.run(ctxWith());
    expect(seen).toHaveLength(1);
    expect(
      seen[0]!.outPath,
      "EXPORT reached the plot without the filename, so the drafter is asked twice",
    ).toBe("/tmp/plans/Bid set rev C.pdf");
  });

  /**
   * ⚠⚠ **A non-PDF must NOT reach the plot.** Without this, a branch that
   * delegated everything would satisfy the cases above while quietly making
   * `DXFOUT` plot a sheet.
   */
  it("⛔ a .dxf does not reach the plot — the control", async () => {
    chosen = "/tmp/plans/Plan.dxf";
    await exportCommand.run(ctxWith());
    expect(seen).toEqual([]);
  });

  it("⚠ whatever case the chooser hands back", async () => {
    chosen = "/tmp/plans/Plan.PDF";
    await exportCommand.run(ctxWith());
    expect(seen, "an upper-case .PDF fell through to the writer lookup").toHaveLength(1);
    expect(seen[0]!.outPath).toBe("/tmp/plans/Plan.PDF");
  });
});

describe("⛔⛔ a preselected plot path is used ONCE", () => {
  /**
   * ⚠⚠ **Driven through the REAL plot command, not by reading the slot.** The
   * taker is private on purpose, and a test that exported it would assert the
   * variable rather than the behaviour — which is how the same change slipped
   * past `exportInventory.test.ts`. Registering a `plot:preview` listener is
   * what makes PLOT take its dialog route, so the event IS the observation.
   */
  const listenForPlot = () => ({ seen, off: () => {} });

  /** ⚠ `ctxWith` already carries a sheet — see its note. */
  const plotCtx = () => ctxWith();

  it("⛔⛔ EXPORT's filename reaches the plot dialog", async () => {
    const { seen, off } = listenForPlot();
    try {
      preselectPlotPath("/tmp/plans/Chosen.pdf");
      await plotCommand.run(plotCtx());
    } finally {
      off();
    }
    expect(seen, "the plot dialog never opened, so nothing was observed").toHaveLength(1);
    expect(
      seen[0]!.outPath,
      "the plot dialog will raise a SECOND save chooser and the typed name is lost",
    ).toBe("/tmp/plans/Chosen.pdf");
  });

  /**
   * ⛔⛔ **THE ONE THAT MATTERS MORE THAN THE TWO DIALOGS.** A path left standing
   * attaches itself to some unrelated `PLOT` typed later — a plot silently
   * overwriting a file the drafter named ten minutes ago for something else.
   * `preselectOpenPath` carries the same rule for the same reason, and its note
   * records the defect it was written after.
   */
  it("⛔⛔ a SECOND plot does not inherit it", async () => {
    const { seen, off } = listenForPlot();
    try {
      preselectPlotPath("/tmp/plans/Chosen.pdf");
      await plotCommand.run(plotCtx());
      await plotCommand.run(plotCtx());
    } finally {
      off();
    }
    expect(seen).toHaveLength(2);
    expect(seen[0]!.outPath).toBe("/tmp/plans/Chosen.pdf");
    expect(
      seen[1]!.outPath,
      "an unrelated PLOT inherited EXPORT's filename and would overwrite it",
    ).toBeUndefined();
  });

  /**
   * ⚠⚠ **THE CONTROL: a plain PLOT carries nothing.** Without this, a chain that
   * always set `outPath` — to the drawing name, say — would satisfy the first
   * case while removing the drafter's chooser from every plot in the program.
   */
  it("⚠⚠ typing PLOT with no preselection still chooses its own path", async () => {
    const { seen, off } = listenForPlot();
    try {
      await plotCommand.run(plotCtx());
    } finally {
      off();
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]!.outPath).toBeUndefined();
  });
});
