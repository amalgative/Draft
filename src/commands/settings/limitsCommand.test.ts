import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { limitsCommand } from "./limitsCommand";

/**
 * LIMITS — §2.3's grid limits (spec.md §2.3).
 *
 * ⚠ **The rectangle lives on the DRAWING, not in the drafting settings**, and
 * these tests are written against a fresh `Drawing` per case for that reason. It
 * is the one grid field that is not a preference: spacing and snap interval are
 * ways of working and mean the same in every file, while a limits rectangle is
 * two points in THIS drawing's coordinates. Held globally it would follow the
 * drafter into the next drawing and confine its grid to another building's site.
 */

function harness() {
  const drawing = new Drawing("d1", "Drawing1");
  const log: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text) => log.push(text),
  });
  return { drawing, session, log };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

async function run(session: CommandSession, script: string[]) {
  const running = session.run(limitsCommand);
  for (const line of script) {
    await settle();
    session.submitText(line);
  }
  await settle();
  session.cancel();
  await running;
}

describe("LIMITS sets the rectangle", () => {
  it("stores two picked corners and turns confinement on", async () => {
    const { drawing, session } = harness();
    await run(session, ["0,0", "60,40"]);
    expect(drawing.gridLimits).toEqual({ minX: 0, minY: 0, maxX: 60, maxY: 40, on: true });
  });

  it("takes the two corners in EITHER order", async () => {
    // ⚠ The prompts NAME a lower-left and an upper-right, and a drafter who
    // picks them the other way round has still described exactly one rectangle.
    // Storing it unsorted would give minX > maxX, which clips the lattice to
    // nothing — a grid that vanishes rather than a message. §6.13's BREAK takes
    // its two points in either order for the same reason.
    const a = harness();
    await run(a.session, ["0,0", "60,40"]);
    const b = harness();
    await run(b.session, ["60,40", "0,0"]);
    expect(b.drawing.gridLimits).toEqual(a.drawing.gridLimits);
  });

  it("sorts a MIXED pair, where neither corner is the lower-left", async () => {
    // The case the swap above cannot reach: picking upper-left then lower-right
    // needs x and y sorted INDEPENDENTLY, and a single "swap the two points if
    // they are the wrong way round" passes the test above and fails this one.
    const { drawing, session } = harness();
    await run(session, ["0,40", "60,0"]);
    expect(drawing.gridLimits).toEqual({ minX: 0, minY: 0, maxX: 60, maxY: 40, on: true });
  });

  it("refuses a DEGENERATE rectangle rather than storing one", async () => {
    // A zero-width rectangle clips the lattice to a line, which looks exactly
    // like the grid being broken. §2.3 refuses a zero grid spacing for the same
    // reason: it is not a narrower grid, it is a division by zero.
    const { drawing, session, log } = harness();
    await run(session, ["10,0", "10,40"]);
    expect(drawing.gridLimits).toBeNull();
    expect(log.join("\n")).toMatch(/no rectangle/i);
  });

  it("refuses a rectangle with no HEIGHT as well as one with no width", async () => {
    // ⚠ Its sibling, and not redundant: the two axes are separate branches, and
    // "only one of two similar axes tested" is a survivor family this project
    // has hit three times.
    const { drawing, session } = harness();
    await run(session, ["0,10", "60,10"]);
    expect(drawing.gridLimits).toBeNull();
  });
});

describe("LIMITS switches an existing rectangle", () => {
  it("turns confinement OFF but KEEPS the rectangle", async () => {
    // ⚠ The reason `gridLimits` is one nullable object with an `on` flag rather
    // than a nullable rectangle: a drafter switching the confinement off to see
    // the surrounding grid must not lose the boundary they typed.
    const { drawing, session } = harness();
    await run(session, ["0,0", "60,40"]);
    await run(session, ["OFF"]);
    expect(drawing.gridLimits).toEqual({ minX: 0, minY: 0, maxX: 60, maxY: 40, on: false });
  });

  it("turns it back ON with the same rectangle", async () => {
    const { drawing, session } = harness();
    await run(session, ["0,0", "60,40"]);
    await run(session, ["OFF"]);
    await run(session, ["ON"]);
    expect(drawing.gridLimits).toEqual({ minX: 0, minY: 0, maxX: 60, maxY: 40, on: true });
  });

  it("refuses ON when nothing has been set, and says what to do", async () => {
    const { drawing, session, log } = harness();
    await run(session, ["ON"]);
    expect(drawing.gridLimits).toBeNull();
    expect(log.join("\n")).toMatch(/pick two corners/i);
  });

  it("says so rather than pretending, when the state already matches", async () => {
    // ⚠ A message that contradicts what a drafter just asked for is worse than
    // none. Turning limits on when they are already on is not an error and must
    // not report a change that did not happen.
    const { drawing, session, log } = harness();
    await run(session, ["0,0", "60,40"]);
    const before = log.length;
    await run(session, ["ON"]);
    expect(drawing.gridLimits?.on).toBe(true);
    expect(log.slice(before).join("\n")).toMatch(/already on/i);
  });
});

describe("LIMITS reports and repaints", () => {
  it("opens by saying whether limits are set, and what they are", async () => {
    const { session, log } = harness();
    await run(session, ["0,0", "60,40"]);
    const second = harness();
    second.drawing.gridLimits = { minX: 0, minY: 0, maxX: 60, maxY: 40, on: true };
    await run(second.session, []);
    // Joined rather than indexed: the session echoes the command's own name
    // first, so a positional assertion here is about the shell rather than about
    // this command.
    expect(second.log.join("\n")).toMatch(/Grid limits are on: .*60.*40/);
    expect(log.join("\n")).toMatch(/No grid limits/i);
  });

  it("⚠ NOTIFIES on every write, so the canvas repaints and the file is dirty", async () => {
    // The defect this gates is the one §2.3's isometric grid shipped with: the
    // setting changed, the command reported it, and the grid stayed as it was
    // until something unrelated forced a redraw. A plain field would do exactly
    // that here, and `markSaved`/`modified` catches the same omission from the
    // other side — a real edit that leaves the file looking unmodified.
    const { drawing, session } = harness();
    let notified = 0;
    drawing.subscribe(() => notified++);
    drawing.markSaved();
    expect(drawing.modified).toBe(false);

    await run(session, ["0,0", "60,40"]);
    expect(notified).toBeGreaterThan(0);
    expect(drawing.modified).toBe(true);
  });
});
