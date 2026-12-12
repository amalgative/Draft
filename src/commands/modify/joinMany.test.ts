import { describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { makeCircle, makeLine, makeText, type Entity } from "../../engine/scene/entity";
import { pt } from "../../engine/geometry/vec";
import { curveLength, isClosedCurve } from "../../engine/geometry/along";
import { historyFor } from "../../engine/commands/historyFor";
import { joinChains } from "../../engine/geometry/curveEdit";
import { joinCommand } from "./curveEditCommands";

/**
 * ⚠⚠ **JOIN over SEVERAL connected sets — the owner's report of 2026-10-30.**
 *
 * *"If I select multiple rectangles that are drawn with individual lines, to
 * join I have to do each one at a time. Make it so they all join, but not as
 * one entity."* JOIN walked one chain from the first curve selected and stopped
 * where it ended: the other rectangles stayed as lines, and nothing said so.
 *
 * The rules these hold (§6.13):
 *
 * - every connected set of two or more curves becomes ONE object of its own — a
 *   closed polyline when it closes, an open one when not, one line when it is
 *   straight; a curve that meets nothing is left as it was, and counted;
 * - where THREE or more curves meet, no run goes through: each run stops there,
 *   whatever order the selection was in, and the command line says so;
 * - each result takes its first-selected curve's layer, appearance and plane;
 * - the whole command is ONE undo step.
 */

const settle = () => new Promise((r) => setTimeout(r, 0));

function harness() {
  const drawing = new Drawing("j", "J");
  const log: { text: string; kind: string }[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (text, kind) => log.push({ text, kind }),
  });
  return { drawing, session, log, history: historyFor(drawing) };
}

/** Run JOIN on a preselection, noun-verb (§4.1), as a window would hand it over. */
async function join(h: ReturnType<typeof harness>, ids: readonly string[]) {
  h.drawing.setSelection(ids);
  const running = h.session.run(joinCommand);
  await settle();
  await running;
}

let seq = 0;
/**
 * A rectangle of four LINES, the way the owner draws them: corner to corner,
 * each line in the direction the pen travelled.
 *
 * ⚠ Its sides are DIFFERENT lengths (w ≠ h), so a perimeter is evidence about
 * which four lines were joined rather than about how many.
 */
function rectangle(d: Drawing, x: number, y: number, w: number, h: number, extra: Partial<Entity> = {}) {
  const c = [pt(x, y), pt(x + w, y), pt(x + w, y + h), pt(x, y + h)];
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    const e = { ...makeLine(`r${seq++}`, c[i], c[(i + 1) % 4], "0"), ...extra } as Entity;
    d.add(e);
    ids.push(e.id);
  }
  return ids;
}

const all = (d: Drawing) => [...d.all()];
const ofType = (d: Drawing, type: Entity["type"]) => all(d).filter((e) => e.type === type);
const len = (e: Entity) => curveLength(e) ?? 0;
const said = (log: readonly { text: string }[]) => log.map((l) => l.text).join("\n");

describe("⚠⚠ JOIN makes ONE object per connected set", () => {
  it("four rectangles of lines become FOUR closed polylines, not one and not one at a time", async () => {
    const h = harness();
    const ids = [
      ...rectangle(h.drawing, 0, 0, 10, 4),
      ...rectangle(h.drawing, 20, 0, 6, 8),
      ...rectangle(h.drawing, 40, 0, 3, 5),
      ...rectangle(h.drawing, 60, 0, 12, 2),
    ];
    await join(h, ids);

    const pls = ofType(h.drawing, "polyline");
    expect(all(h.drawing), "only the four results are left").toHaveLength(4);
    expect(pls).toHaveLength(4);
    for (const p of pls) {
      expect(isClosedCurve(p)).toBe(true);
      if (p.type === "polyline") expect(p.vertices).toHaveLength(4);
    }
    // Each perimeter belongs to ONE rectangle: 28, 28, 16, 28 would be a chain
    // that wandered across two of them.
    expect(pls.map(len).sort((a, b) => a - b)).toEqual([
      expect.closeTo(16, 9),
      expect.closeTo(28, 9),
      expect.closeTo(28, 9),
      expect.closeTo(28, 9),
    ]);
    expect(said(h.log)).toMatch(/Joined 16 objects into 4 separate objects, one for each connected set\./);
    expect(said(h.log)).not.toMatch(/could not be joined/);
  });

  it("selected in a SHUFFLED order, the same four rectangles come back", async () => {
    // §6.13: "order does not matter" — a window has no order to offer.
    const h = harness();
    const ids = [...rectangle(h.drawing, 0, 0, 10, 4), ...rectangle(h.drawing, 20, 0, 6, 8)];
    await join(h, [ids[5], ids[2], ids[7], ids[0], ids[3], ids[6], ids[1], ids[4]]);
    const pls = ofType(h.drawing, "polyline");
    expect(pls).toHaveLength(2);
    expect(pls.every(isClosedCurve)).toBe(true);
    expect(pls.map(len).sort((a, b) => a - b)).toEqual([expect.closeTo(28, 9), expect.closeTo(28, 9)]);
  });

  it("mixed: a closed chain, an open chain, a straight pair, and a curve that meets nothing", async () => {
    const h = harness();
    const rect = rectangle(h.drawing, 0, 0, 10, 4);
    const l1 = makeLine("open1", pt(20, 0), pt(30, 0), "0");
    const l2 = makeLine("open2", pt(30, 0), pt(30, 7), "0");
    const s1 = makeLine("straight1", pt(40, 0), pt(45, 0), "0");
    const s2 = makeLine("straight2", pt(50, 0), pt(45, 0), "0");
    const alone = makeLine("alone", pt(60, 0), pt(70, 3), "0");
    for (const e of [l1, l2, s1, s2, alone]) h.drawing.add(e);
    await join(h, [...rect, "open1", "open2", "straight1", "straight2", "alone"]);

    const pls = ofType(h.drawing, "polyline");
    expect(pls).toHaveLength(2);
    const closed = pls.filter(isClosedCurve);
    const open = pls.filter((p) => !isClosedCurve(p));
    expect(closed.map(len)).toEqual([expect.closeTo(28, 9)]);
    expect(open.map(len)).toEqual([expect.closeTo(17, 9)]);
    // The straight pair is ONE LINE (§6.13), and the one that met nothing is
    // still there under its own id, untouched.
    const lines = ofType(h.drawing, "line");
    expect(lines).toHaveLength(2);
    expect(h.drawing.get("alone")).toEqual(alone);
    const joinedLine = lines.find((l) => l.id !== "alone")!;
    expect(len(joinedLine)).toBeCloseTo(10, 9);

    expect(said(h.log)).toMatch(/Joined 8 objects into 3 separate objects/);
    expect(said(h.log)).toMatch(/^1 selected object could not be joined and was left as it was\.$/m);
  });

  it("leaves what is not an open curve alone, and COUNTS it, plural-correct", async () => {
    const h = harness();
    const rect = rectangle(h.drawing, 0, 0, 10, 4);
    const ring = makeCircle("ring", pt(50, 50), 5, "0");
    const note = makeText("note", pt(0, 20), "A", 2.5, "0");
    h.drawing.add(ring);
    h.drawing.add(note);
    await join(h, [...rect, "ring", "note"]);

    expect(ofType(h.drawing, "polyline")).toHaveLength(1);
    expect(h.drawing.get("ring")).toEqual(ring);
    expect(h.drawing.get("note")).toEqual(note);
    // ONE chain keeps JOIN's own sentence, with its length.
    expect(said(h.log)).toMatch(/^4 joined into one object \(polyline\), /m);
    expect(said(h.log)).toMatch(/^2 selected objects could not be joined and were left as they were\.$/m);
  });
});

describe("⚠⚠ a FORK — three or more curves meeting at one point", () => {
  /**
   * A rectangle with a line hanging off its corner (0,0): three ends meet there.
   * The rectangle still CLOSES — its run leaves the fork and comes back to it —
   * and the tail is left as a line.
   */
  it("a rectangle with a tail at a corner: the rectangle closes, the tail is left and the fork is said", async () => {
    const h = harness();
    const rect = rectangle(h.drawing, 0, 0, 10, 4);
    const tail = makeLine("tail", pt(0, 0), pt(-5, -5), "0");
    h.drawing.add(tail);
    await join(h, ["tail", ...rect]);

    const pls = ofType(h.drawing, "polyline");
    expect(pls).toHaveLength(1);
    expect(isClosedCurve(pls[0])).toBe(true);
    expect(len(pls[0])).toBeCloseTo(28, 9);
    expect(h.drawing.get("tail")).toEqual(tail);
    expect(said(h.log)).toMatch(/^1 selected object could not be joined/m);
    expect(said(h.log)).toMatch(/^At 1 point three or more curves meet; JOIN does not choose which two to link there/m);
  });

  /**
   * ⚠ The case the old walk answered by SELECTION ORDER: two runs of two lines
   * each meet a third run at P = (10,0). Whichever curve was selected first
   * decided which pair was linked through P. Now nothing is linked through P in
   * either order, and the two orders give the same objects.
   */
  it("the same answer in either selection order, and nothing is linked THROUGH the fork", () => {
    const a1 = makeLine("a1", pt(0, 0), pt(5, 0), "0");
    const a2 = makeLine("a2", pt(5, 0), pt(10, 0), "0");
    const b1 = makeLine("b1", pt(10, 0), pt(15, 3), "0");
    const b2 = makeLine("b2", pt(15, 3), pt(20, 3), "0");
    const c1 = makeLine("c1", pt(10, 0), pt(10, -6), "0");
    const c2 = makeLine("c2", pt(10, -6), pt(14, -9), "0");
    const ids = () => {
      let n = 0;
      return () => `n${n++}`;
    };
    const shape = (es: Entity[]) => {
      const out = joinChains(es, ids());
      if (out.kind !== "joined") throw new Error(out.reason);
      return {
        lengths: out.chains.map((c) => len(c.entity)).sort((x, y) => x - y),
        sets: out.chains.map((c) => [...c.consumed].sort().join("+")).sort(),
        forks: out.forks,
      };
    };
    const forward = shape([a1, a2, b1, b2, c1, c2]);
    const backward = shape([c2, b1, a2, c1, b2, a1]);
    expect(forward).toEqual(backward);
    expect(forward.sets).toEqual(["a1+a2", "b1+b2", "c1+c2"]);
    expect(forward.forks).toBe(1);
  });

  it("refuses with the FORK as the reason when a fork is all there is", async () => {
    const h = harness();
    for (const [id, x, y] of [["y1", 0, 5], ["y2", 5, -3], ["y3", -5, -3]] as const) {
      h.drawing.add(makeLine(id, pt(0, 0), pt(x, y), "0"));
    }
    await join(h, ["y1", "y2", "y3"]);
    expect(all(h.drawing)).toHaveLength(3);
    const err = h.log.filter((l) => l.kind === "error").map((l) => l.text);
    expect(err).toEqual([expect.stringMatching(/only where three or more come together/)]);
    // ⚠ Not "the nearest ends are 0.0000 apart", which is what the gap refusal
    // would have said about curves that plainly touch.
    expect(err.join()).not.toMatch(/apart/);
  });
});

describe("JOIN is ONE undo step, however many objects it makes", () => {
  it("one undo puts every line of every rectangle back, and one redo takes them away again", async () => {
    const h = harness();
    const ids = [
      ...rectangle(h.drawing, 0, 0, 10, 4),
      ...rectangle(h.drawing, 20, 0, 6, 8),
      ...rectangle(h.drawing, 40, 0, 3, 5),
    ];
    const before = h.history.entries().length;
    await join(h, ids);
    expect(all(h.drawing)).toHaveLength(3);
    expect(h.history.entries().slice(before).map((e) => e.label)).toEqual(["Join"]);

    h.history.undo();
    expect(all(h.drawing).map((e) => e.id).sort()).toEqual([...ids].sort());
    expect(ofType(h.drawing, "polyline")).toHaveLength(0);
    h.history.redo();
    expect(ofType(h.drawing, "polyline")).toHaveLength(3);
    expect(all(h.drawing)).toHaveLength(3);
  });
});

describe("each result takes its FIRST-SELECTED curve's properties", () => {
  it("colour, linetype, lineweight and layer come from the first curve of EACH set, not one for all", async () => {
    const h = harness();
    h.drawing.addLayer({ ...h.drawing.layer("0")!, id: "walls", name: "WALLS" });
    const red = rectangle(h.drawing, 0, 0, 10, 4, {
      color: "red",
      linetype: "DASHED",
      lineweight: 0.5,
      layerId: "walls",
    });
    const blue = rectangle(h.drawing, 20, 0, 6, 8, { color: "blue" });
    // The SECOND side of the red rectangle is recoloured, and it is selected
    // after the first: the first-selected side's colour is the one kept.
    h.drawing.replace({ ...h.drawing.get(red[1])!, color: "green" } as Entity);
    await join(h, [...red, ...blue]);

    const pls = ofType(h.drawing, "polyline");
    const byLen = (n: number) => pls.find((p) => Math.abs(len(p) - n) < 1e-9)!;
    const r = byLen(28);
    expect([r.color, r.linetype, r.lineweight, r.layerId]).toEqual(["red", "DASHED", 0.5, "walls"]);
    const others = pls.filter((p) => p !== r);
    expect(others).toHaveLength(1);
    expect([others[0].color, others[0].layerId]).toEqual(["blue", "0"]);
  });

  it("keeps a raised chain at its ELEVATION, and never links curves on different planes", () => {
    // ⚠ The same numbers on two planes are two different places: the second
    // pair has coordinates that coincide with the first's and sits 3 higher.
    const low1 = makeLine("low1", pt(0, 0), pt(10, 0), "0");
    const low2 = makeLine("low2", pt(10, 0), pt(10, 5), "0");
    const high1 = { ...makeLine("high1", pt(10, 0), pt(20, 0), "0"), elevation: 3 } as Entity;
    const high2 = { ...makeLine("high2", pt(20, 0), pt(20, 5), "0"), elevation: 3 } as Entity;
    let n = 0;
    const out = joinChains([low1, low2, high1, high2], () => `n${n++}`);
    if (out.kind !== "joined") throw new Error(out.reason);
    expect(out.chains.map((c) => c.consumed.join("+"))).toEqual(["low1+low2", "high1+high2"]);
    expect(out.chains.map((c) => c.entity.elevation)).toEqual([undefined, 3]);
    expect(out.forks).toBe(0);
  });
});
