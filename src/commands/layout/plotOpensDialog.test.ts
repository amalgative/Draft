import { beforeEach, describe, expect, it } from "vitest";
import { plotCommand } from "./plotCommand";
import { bus } from "../../ipc/bus";
import { Drawing } from "../../engine/scene/drawing";
import { PAPER_SIZES } from "../../engine/scene/layout";
import { historyFor } from "../../engine/commands/historyFor";
import type { CommandContext } from "../types";

/**
 * PLOT opens the DIALOG (decided 2026-08-12).
 *
 * ⚠⚠ **It asked its questions at the prompt and called the dialog "preview"**,
 * which is the convention inverted: there, PLOT opens the plot dialog and Preview is a
 * button inside it. A drafter typing PLOT is asking to plot, and sheet, scale,
 * area and ink are things to SEE rather than answer blind.
 *
 * ⚠ **The typed route is not a fallback in the apologetic sense** — a macro
 * replaying PLOT drives §10.4's command line and would hang on a modal nothing
 * types into. That is why these tests assert the typed route still asks.
 */

function sheeted(): Drawing {
  const d = new Drawing("d", "D");
  // ⚠ ON the sheet: from model space PLOT plots the model (decided 2026-10-06).
  d.setActiveSpace(d.addLayout("Sheet 1", PAPER_SIZES["ARCH-D"].size).id);
  return d;
}

function ctxFor(d: Drawing, answers: string[]) {
  const echoes: string[] = [];
  const asked: string[] = [];
  return {
    echoes,
    asked,
    ctx: {
      drawing: d,
      history: historyFor(d),
      echo: (t: string) => echoes.push(t),
      getString: async ({ prompt }: { prompt: string }) => {
        asked.push(prompt);
        const next = answers.shift();
        return next === undefined
          ? { kind: "cancelled" as const }
          : { kind: "string" as const, value: next };
      },
      getPoint: async () => ({ kind: "cancelled" as const }),
    } as unknown as CommandContext,
  };
}

let mounted: (() => void) | null = null;
const openings: unknown[] = [];

/** A mounted plot dialog — what the shell provides when a window exists. */
function mountDialog() {
  mounted = bus.on("plot:preview", (p) => void openings.push(p));
}

beforeEach(() => {
  openings.length = 0;
  mounted?.();
  mounted = null;
});

describe("PLOT with a window open", () => {
  it("⚠⚠ opens the dialog instead of asking at the prompt", async () => {
    mountDialog();
    const d = sheeted();
    const { ctx, asked } = ctxFor(d, []);
    await plotCommand.run!(ctx);

    expect(openings, "PLOT did not open the dialog").toHaveLength(1);
    expect(asked, "PLOT asked at the prompt as well as opening the dialog").toEqual([]);
  });

  it("⚠ and still reports BEFORE anything is issued", async () => {
    // §16.7 and §16.18: "reported before the sheet is issued" is as true of a
    // dialog as of a prompt. A warning after the PDF is a warning about a file
    // that already exists.
    mountDialog();
    const d = sheeted();
    const { ctx, echoes } = ctxFor(d, []);
    await plotCommand.run!(ctx);
    expect(echoes.join(" ")).toContain("Nothing is written until you plot");
  });
});

describe("PLOT with no window", () => {
  it("⚠⚠ falls back to the prompts, which is what a macro and a script drive", async () => {
    // Nothing mounted: the modal cannot open, and a command that emitted into
    // nothing would look like PLOT silently doing nothing at all.
    const d = sheeted();
    const { ctx, asked } = ctxFor(d, []);
    await plotCommand.run!(ctx);

    expect(openings, "a dialog opened with nothing mounted").toHaveLength(0);
    expect(asked[0], "PLOT did not ask which layout").toContain("layout to plot");
  });

  it("⚠⚠ preflights the layout the drafter NAMED, not the current one", async () => {
    /**
     * A defect this command briefly had. The typed route lets a drafter name a
     * different sheet, so a report run before the question describes a sheet
     * nobody asked to plot — convincingly, because it is a real report of a real
     * layout.
     */
    const d = sheeted();
    d.addLayout("Sheet 2", PAPER_SIZES["ARCH-A"].size);
    const { ctx, asked } = ctxFor(d, ["Sheet 2"]);
    await plotCommand.run!(ctx);
    // The ink question comes after the name, which is the ordering under test:
    // the name is settled first, so whatever is reported is reported about it.
    expect(asked[0]).toContain("layout to plot");
    expect(asked[1], "the ink was asked before the sheet was settled").toContain("Plot in");
  });
});
