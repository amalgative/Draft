import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type Entity, type UnderlayEntity } from "../../engine/scene/entity";
import { DEFAULT_UNDERLAY_FADE } from "../../engine/scene/underlay";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { historyFor } from "../../engine/commands/historyFor";
import { setUnderlaySheetReader } from "./underlayCommands";
import type { PdfSheet } from "../../io/pdfImport";

/**
 * §7.5b's ATTACH — the only way an underlay gets into a drawing.
 *
 * ⚠⚠ **The load-bearing assertion is that `size` comes from the PAGE.** Everything
 * else about an underlay is a number the drafter typed; the page's extent is the
 * one fact read out of the file, and it is stored rather than re-derived so that
 * an underlay whose source later goes missing still bounds, picks, plots and
 * draws its placeholder in the right place. **An ATTACH that invented a size
 * would look perfect until the day the file moved.**
 */

/** A page that is deliberately NOT square and not the size of anything default. */
const SHEET = { page: 3, width: 841, height: 594 } as unknown as PdfSheet;

function sheetReader(answer: PdfSheet | null): void {
  setUnderlaySheetReader(async () =>
    answer ? { ok: true, sheet: answer } : { ok: false, reason: "unreadable" },
  );
}

afterEach(() => setUnderlaySheetReader(null));

/** Drive UNDERLAY through every prompt and return what it echoed. */
async function attach(
  d: Drawing,
  answers: readonly string[],
): Promise<string[]> {
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => {
      if (kind === "info" || kind === "error") log.push(text);
    },
  });
  const done = session.run(registry.get("underlay.attach")!);
  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  await settle();
  for (const a of answers) {
    session.submitText(a);
    await settle();
  }
  await done;
  return log;
}

const underlayIn = (d: Drawing): UnderlayEntity | undefined =>
  [...d.modelSpace().ordered()].find((e): e is UnderlayEntity => e.type === "underlay");

describe("§7.5b UNDERLAY (attach)", () => {
  it("⚠⚠ takes SIZE from the page, not from anything it made up", async () => {
    sheetReader(SHEET);
    const d = new Drawing("d", "D");
    await attach(d, ["/plans/A-101.pdf", "3", "10,20", "2", "0"]);
    const u = underlayIn(d);
    expect(u, "nothing was attached").toBeDefined();
    // 841 x 594 is the page's own extent. A command that defaulted to a square,
    // to the scale, or to anything else would pass every other test here.
    expect(u!.size).toEqual({ width: 841, height: 594 });
  });

  it("records the PATH and the PAGE, which is what makes a 40-sheet set usable", async () => {
    sheetReader(SHEET);
    const d = new Drawing("d", "D");
    await attach(d, ["/plans/A-101.pdf", "3", "10,20", "2", "0"]);
    // ⚠ Compared as a WHOLE OBJECT: `status` and `problem` used to live here and
    // were removed as world-facts frozen into a document, so this asserts the
    // source is a pointer and NOTHING else.
    expect(underlayIn(d)!.source).toEqual({ path: "/plans/A-101.pdf", page: 3 });
  });

  it("places it where the drafter said, at the scale and rotation they gave", async () => {
    sheetReader(SHEET);
    const d = new Drawing("d", "D");
    await attach(d, ["/plans/A-101.pdf", "1", "10,20", "2.5", "0"]);
    const u = underlayIn(d)!;
    expect(u.at).toEqual({ x: 10, y: 20 });
    expect(u.scale).toBeCloseTo(2.5, 9);
    expect(u.rotation).toBeCloseTo(0, 9);
  });

  it("⚠ arrives RECESSIVE, because that is what an underlay is for", async () => {
    // §7.5b: "traced linework must be readable ON the thing being traced. An
    // underlay at full contrast makes the drafter's own geometry the harder of
    // the two to see, which inverts the purpose." A fade of 1 on arrival would
    // be a working feature that defeats its own reason.
    sheetReader(SHEET);
    const d = new Drawing("d", "D");
    await attach(d, ["/plans/A-101.pdf", "1", "0,0", "1", "0"]);
    expect(underlayIn(d)!.fade).toBe(DEFAULT_UNDERLAY_FADE);
    expect(underlayIn(d)!.fade).toBeLessThan(1);
  });

  it("⚠⚠ attaches NOTHING when the page cannot be read, and says so", async () => {
    // The alternative is an underlay carrying an invented extent, which would
    // draw a placeholder of the wrong size in the wrong place — worse than
    // refusing, because it looks like it worked.
    sheetReader(null);
    const d = new Drawing("d", "D");
    const log = await attach(d, ["/plans/gone.pdf", "50", "0,0", "1", "0"]);
    expect(underlayIn(d)).toBeUndefined();
    expect(log.join(" ")).toContain("gone.pdf");
    // ⚠ It does NOT name the page, and that is right rather than a loss: an
    // unreadable FILE is unreadable whichever page was asked for, and naming
    // one would suggest the page was the problem. The page is named by the
    // separate `no-such-page` refusal below, which is the case where it is.
    expect(log.join(" ")).not.toContain("50");
  });

  it("⚠⚠ names the PAGE COUNT when the page simply is not there", async () => {
    // The refusal a drafter can act on, and the reason the reader carries three
    // causes rather than one: 50 typed against a 12-page set says "12 pages",
    // not "this file may be broken".
    setUnderlaySheetReader(async () => ({ ok: false, reason: "no-such-page", pages: 12 }));
    const d = new Drawing("d", "D");
    const log = await attach(d, ["/plans/A-101.pdf", "50", "0,0", "1", "0"]);
    expect(underlayIn(d)).toBeUndefined();
    expect(log.join(" ")).toContain("12 pages");
    expect(log.join(" ")).toContain("50");
  });

  it("⚠ a ONE-page file says \"1 page\", not \"1 pages\"", async () => {
    // The plural trap, asserted rather than trusted. `{pages}` is a composed
    // count phrase precisely so this reads as English.
    setUnderlaySheetReader(async () => ({ ok: false, reason: "no-such-page", pages: 1 }));
    const d = new Drawing("d", "D");
    const log = await attach(d, ["/plans/one.pdf", "2", "0,0", "1", "0"]);
    expect(log.join(" ")).toContain("1 page,");
    expect(log.join(" ")).not.toContain("1 pages");
  });

  it("⚠ with NO reader wired it says so instead of throwing", async () => {
    // Every headless build is in this state, and a command that threw would take
    // the command line down with it.
    const d = new Drawing("d", "D");
    const log = await attach(d, []);
    expect(underlayIn(d)).toBeUndefined();
    expect(log.join(" ")).toContain("cannot read underlay pages");
  });

  it("⚠⚠ arrives BENEATH the drawing, not on top of it", async () => {
    // Paint order is `order` then ARRIVAL, so without a `back` placement a newly
    // attached underlay was the last thing added and therefore the last thing
    // DRAWN — a half-opaque page laid over the drafter's own linework.
    //
    // ⚠ §7.5b's fade exists so "traced linework must be readable ON the thing
    // being traced", and a page above it inverts exactly that. The fade is also
    // what would have let it ship: at full contrast a page on top hides the
    // drawing and nobody could miss it; at 50% it looks very nearly right.
    sheetReader(SHEET);
    const d = new Drawing("d", "D");
    d.add(makeLine("wall", { x: 0, y: 0 }, { x: 10, y: 0 }, "0") as Entity);
    await attach(d, ["/plans/A-101.pdf", "1", "0,0", "1", "0"]);
    // ⚠ Asserted on PAINT ORDER rather than on the `order` field, because the
    // field is only half the comparator and a test that read it would pass on a
    // value that arrival then overrode.
    expect(d.ordered().map((e) => e.type)).toEqual(["underlay", "line"]);
  });

  it("⚠ is ONE undoable step", async () => {
    // A drafter who attaches the wrong sheet presses undo once. REGION costs two
    // and that is recorded as a defect; a new command should not add a third.
    sheetReader(SHEET);
    const d = new Drawing("d", "D");
    await attach(d, ["/plans/A-101.pdf", "1", "0,0", "1", "0"]);
    expect(underlayIn(d)).toBeDefined();
    historyFor(d).undo();
    expect(underlayIn(d), "one undo did not remove it").toBeUndefined();
  });

  it("attaches an image underlay without prompting for a page and records page 1", async () => {
    const imageSheet = { page: 1, width: 1600, height: 900 } as unknown as PdfSheet;
    let seenSource: unknown = null;
    setUnderlaySheetReader(async (source) => {
      seenSource = source;
      return { ok: true, sheet: imageSheet };
    });
    const d = new Drawing("d", "D");
    d.add(makeLine("wall", { x: 0, y: 0 }, { x: 10, y: 0 }, "0") as Entity);
    // Answers: path, insertion point, scale, rotation — NO page prompt!
    const log = await attach(d, ["/scans/site-plan.png", "5,10", "2", "0"]);
    expect(seenSource).toEqual({ path: "/scans/site-plan.png", page: 1 });
    const u = underlayIn(d);
    expect(u).toBeDefined();
    expect(u!.source).toEqual({ path: "/scans/site-plan.png", page: 1 });
    expect(u!.size).toEqual({ width: 1600, height: 900 });
    expect(d.ordered().map((e) => e.type)).toEqual(["underlay", "line"]);
    expect(log.join(" ")).toContain("Attached image underlay /scans/site-plan.png.");
  });

  it("refuses UNDERLAYEXTRACT cleanly on image underlays", async () => {
    const d = new Drawing("d", "D");
    d.add({
      id: "u_img",
      layerId: "0",
      ...({ color: "ByLayer", linetype: "ByLayer", lineweight: "ByLayer" } as const),
      type: "underlay",
      source: { path: "/scans/site-plan.png", page: 1 },
      at: { x: 0, y: 0 },
      rotation: 0,
      scale: 1,
      size: { width: 100, height: 80 },
      fade: DEFAULT_UNDERLAY_FADE,
    } as Entity);
    const log: string[] = [];
    const session = new CommandSession(d, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: (text, kind) => {
        if (kind === "error") log.push(text);
      },
    });
    await session.run(registry.get("underlay.extract")!);
    expect(log.join(" ")).toContain("raster images");
  });
});
