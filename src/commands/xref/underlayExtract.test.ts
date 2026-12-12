import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { makeLine, type Entity, type UnderlayEntity } from "../../engine/scene/entity";
import { CommandSession } from "../session";
import { registry } from "../registry";
import { setUnderlaySheetReader } from "./underlayCommands";
import type { PdfExtraction, PdfSheet } from "../../io/pdfImport";
import type { Bounds } from "../../engine/viewport/camera";

/**
 * §7.5b's EXTRACT — "a drafter picks a rectangle and gets real entities".
 *
 * ⚠⚠ **The rectangle crosses a coordinate boundary, and that is what this file
 * is really about.** A drafter rubber-bands in the WORLD; `countIn` and
 * `extractIn` take a rectangle in the PAGE's own units. Nothing else in the
 * build converts between them, and a defect there produces geometry extracted
 * from **somewhere other than where the drafter pointed** — which looks like the
 * PDF being wrong, not like Draft being wrong.
 *
 * ⚠ The cap is deliberately NOT re-implemented here: `extractIn` refuses
 * internally, because "a consumer that forgot to consult `countIn` first would
 * restore the defect the pair exists to prevent". What this file checks is that
 * the command REPORTS the refusal with its number rather than swallowing it.
 */

const UNDERLAY: UnderlayEntity = {
  id: "u1",
  layerId: "0",
  color: "BYLAYER",
  linetype: "BYLAYER",
  lineweight: -1,
  type: "underlay",
  source: { path: "/plans/A-101.pdf", page: 3 },
  at: { x: 5, y: 7 },
  rotation: 0,
  // ⚠ NOT 1. A scale of one makes page units and world units identical, so a
  // conversion that was never applied would pass every assertion below.
  scale: 2,
  size: { width: 40, height: 20 },
  fade: 0.5,
};

interface Recorded {
  rects: Bounds[];
}

/** A sheet that records what it was asked for and answers however the test wants. */
function fakeSheet(answer: PdfExtraction, rec: Recorded): PdfSheet {
  return {
    page: 3,
    width: 40,
    height: 20,
    render: async () => {},
    countIn: async (rect) => {
      rec.rects.push(rect);
      return answer.count;
    },
    extractIn: async (rect) => {
      rec.rects.push(rect);
      return answer;
    },
  };
}

/** The reader's SUCCESS shape. ⚠ `ok: true` is the whole difference. */
const okSheet = (answer: PdfExtraction, rec: Recorded) =>
  ({ ok: true, sheet: fakeSheet(answer, rec) }) as const;

function withUnderlay(e: UnderlayEntity = UNDERLAY): Drawing {
  const d = new Drawing("d", "D");
  d.add(e as Entity);
  return d;
}

/** Run EXTRACT, feed it two corners, and return what it echoed. */
async function extract(
  d: Drawing,
  corners: [string, string] = ["5,7", "45,47"],
): Promise<{ log: string[]; drawing: Drawing }> {
  // ⚠ PROMPTS ARE EXCLUDED. `onEcho` receives every kind including "prompt",
  // so a log built from all of them is non-empty the moment the command asks
  // its first question — and an assertion of "it said something" would then
  // pass against a command that reported nothing at all.
  const log: string[] = [];
  const session = new CommandSession(d, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => {
      if (kind === "info" || kind === "error") log.push(text);
    },
  });
  const done = session.run(registry.get("underlay.extract")!);
  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  await settle();
  session.submitText(corners[0]);
  await settle();
  session.submitText(corners[1]);
  await settle();
  await done;
  return { log, drawing: d };
}

afterEach(() => setUnderlaySheetReader(null));

const extracted = (n: number): PdfExtraction => ({
  refused: false,
  count: n,
  cap: 5000,
  entities: Array.from({ length: n }, (_, i) =>
    makeLine(`x${i}`, { x: 0, y: 0 }, { x: 1, y: 1 }, "0"),
  ),
  textEntities: 0,
  approximated: 0,
});

describe("§7.5b UNDERLAYEXTRACT", () => {
  it("⚠⚠ hands the sheet a rectangle in PAGE coordinates, not world ones", async () => {
    const rec: Recorded = { rects: [] };
    setUnderlaySheetReader(async () => okSheet(extracted(3), rec));
    await extract(withUnderlay());
    // World (5,7)-(45,47) against a page placed at (5,7) at scale 2 is page
    // (0,0)-(20,20). Passing the world rectangle straight through would give
    // (5,7)-(45,47), and passing it unscaled would give (0,0)-(40,40).
    expect(rec.rects.length).toBeGreaterThan(0);
    const r = rec.rects[rec.rects.length - 1];
    expect(r.minX).toBeCloseTo(0, 9);
    expect(r.minY).toBeCloseTo(0, 9);
    expect(r.maxX).toBeCloseTo(20, 9);
    expect(r.maxY).toBeCloseTo(20, 9);
  });

  it("commits what it extracted, onto the drawing", async () => {
    const rec: Recorded = { rects: [] };
    setUnderlaySheetReader(async () => okSheet(extracted(3), rec));
    const { drawing, log } = await extract(withUnderlay());
    const lines = [...drawing.modelSpace().ordered()].filter((e) => e.type === "line");
    expect(lines).toHaveLength(3);
    // And it SAYS how many, with the plural form `tPlural` builds -- which the
    // compiler cannot check, so something has to.
    expect(log.join(" ")).toContain("3 objects extracted");
  });

  it("⚠⚠ reports a refusal WITH its count and cap, rather than swallowing it", async () => {
    // §7.5b: it "REFUSES past the cap, naming the count it would have produced".
    // A command that returned quietly here would leave a drafter believing the
    // area was empty.
    const rec: Recorded = { rects: [] };
    setUnderlaySheetReader(async () =>
      okSheet({ refused: true, count: 16059, cap: 5000 }, rec),
    );
    const { log, drawing } = await extract(withUnderlay());
    expect(log.join(" ")).toContain("16059");
    expect(log.join(" ")).toContain("5000");
    // And nothing was committed — the refusal is a refusal.
    expect([...drawing.modelSpace().ordered()].filter((e) => e.type === "line")).toHaveLength(0);
  });

  it("says so when the area holds nothing, and commits nothing", async () => {
    const rec: Recorded = { rects: [] };
    setUnderlaySheetReader(async () => okSheet(extracted(0), rec));
    const { log, drawing } = await extract(withUnderlay());
    expect(log.join(" ")).toContain("Nothing to extract");
    expect([...drawing.modelSpace().ordered()].filter((e) => e.type === "line")).toHaveLength(0);
  });

  it("⚠⚠ refuses an unreadable file BEFORE asking for a rectangle", async () => {
    // Asking a drafter to rubber-band an area and only then saying the file
    // cannot be read is a wasted gesture, which is the same standard the cap
    // message is held to.
    //
    // ⚠ This used to be a check against a STORED `status`, which made the early
    // refusal free. That field is gone — it was a world-fact frozen into a
    // document — so the page is opened before the prompts instead, which buys
    // the early refusal back with a LIVE answer. A stale `loaded` would have let
    // the drafter draw the rectangle anyway.
    setUnderlaySheetReader(async () => ({ ok: false, reason: "unreadable" }));
    const { log } = await extract(withUnderlay());
    expect(log.join(" ")).toContain("A-101.pdf");
  });

  it("⚠ names the PAGE COUNT when the page is simply not there", async () => {
    // The refusal a drafter can act on: 50 typed against a 12-page set.
    setUnderlaySheetReader(async () => ({ ok: false, reason: "no-such-page", pages: 12 }));
    const { log } = await extract(withUnderlay());
    expect(log.join(" ")).toContain("12");
  });

  it("⚠ with NO reader wired it says so instead of throwing", async () => {
    // Every build until pdf.js is wired into the shell is in this state, and a
    // command that threw would take the command line down with it.
    const { log } = await extract(withUnderlay());
    expect(log.join(" ")).toContain("cannot read underlay pages");
  });
});
