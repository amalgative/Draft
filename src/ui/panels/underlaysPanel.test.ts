import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { MODEL_SPACE } from "../../engine/scene/layout";
import type { Entity, UnderlayEntity } from "../../engine/scene/entity";
import { underlaysIn } from "../../commands/xref/underlayCommands";
import { nextUnchecked, stateMessage, type RowState } from "./UnderlaysPanel";
import type { PdfSheetOpen } from "../../io/pdfImport";

/**
 * The Underlays panel's two halves that can be tested without a DOM: what a row
 * SAYS, and which underlays it lists.
 *
 * ⚠⚠ **The saying is the one that matters, and the claim is that THREE CAUSES
 * STAY THREE.** §7.5's panel has two states, `loaded | unresolved`, and an
 * underlay's failures do not fit them: this build has no page reader, that file
 * will not read, and that page is not in the document. **The third carries a
 * page COUNT and it is the only actionable half** — a drafter told "unresolved"
 * about a 12-page set they asked page 50 of has been told nothing they can use.
 *
 * ⚠ Flattening is the easy mistake here precisely because §7.5's vocabulary is
 * next door and looks like the precedent.
 */

const underlay = (over: Partial<UnderlayEntity> = {}): UnderlayEntity => ({
  id: "u",
  layerId: "0",
  color: "BYLAYER",
  linetype: "BYLAYER",
  lineweight: -1,
  type: "underlay",
  source: { path: "/plans/A-101.pdf", page: 3 },
  at: { x: 0, y: 0 },
  rotation: 0,
  scale: 1,
  size: { width: 40, height: 20 },
  fade: 0.5,
  ...over,
});

describe("what a row says", () => {
  it("⚠⚠ gives the three failure causes three DIFFERENT sentences", () => {
    const said = [
      stateMessage({ ok: false, reason: "no-reader" }),
      stateMessage({ ok: false, reason: "unreadable" }),
      stateMessage({ ok: false, reason: "no-such-page", pages: 12 }),
    ];
    // The property, stated as one: a panel that flattened them would produce the
    // same string more than once here, and every other assertion in this file
    // would still pass.
    expect(new Set(said).size, `two causes share a sentence: ${said.join(" | ")}`).toBe(3);
    for (const s of said) expect(s.length).toBeGreaterThan(0);
  });

  it("⚠⚠ names the PAGE COUNT, which is the only actionable half", () => {
    expect(stateMessage({ ok: false, reason: "no-such-page", pages: 12 })).toContain("12");
  });

  it("⚠ pluralises that count — a one-page file never says \"1 pages\"", () => {
    const one = stateMessage({ ok: false, reason: "no-such-page", pages: 1 });
    expect(one).toContain("1 page");
    expect(one).not.toContain("1 pages");
  });

  it("says something for a page that reads, and while it is still checking", () => {
    // ⚠ `checking` is a real state a drafter sees, not a placeholder: the probe
    // is asynchronous by design so the panel is never blocked on I/O, which
    // means an empty string here would be a visibly blank row on first paint.
    expect(stateMessage(undefined).length).toBeGreaterThan(0);
    expect(stateMessage({ ok: true, sheet: {} as never }).length).toBeGreaterThan(0);
    expect(stateMessage(undefined)).not.toBe(stateMessage({ ok: true, sheet: {} as never }));
  });

  it("⚠ every state is distinct from every other, including the two good ones", () => {
    // The sweep the three-cause test above cannot do on its own: `checking` and
    // `ok` colliding would make a row that is still working look finished.
    const all: RowState[] = [
      undefined,
      { ok: true, sheet: {} as never },
      { ok: false, reason: "no-reader" },
      { ok: false, reason: "unreadable" },
      { ok: false, reason: "no-such-page", pages: 12 },
    ];
    expect(new Set(all.map(stateMessage)).size).toBe(all.length);
  });
});

describe("which underlays a row is made for", () => {
  it("lists the underlays in the drawing and nothing else", () => {
    const d = new Drawing("d", "D");
    d.add(underlay({ id: "u1" }) as Entity);
    d.add(underlay({ id: "u2", source: { path: "/plans/A-102.pdf", page: 1 } }) as Entity);
    d.add({
      id: "l",
      layerId: "0",
      color: "BYLAYER",
      linetype: "BYLAYER",
      lineweight: -1,
      type: "line",
      a: { x: 0, y: 0 },
      b: { x: 1, y: 1 },
    } as Entity);
    // ⚠ The SAME function the commands use to find underlays, so the panel
    // cannot grow its own idea of what is listed — the property `ViewsPanel`'s
    // test states for restoring a view.
    expect(underlaysIn(d).map((e) => e.id)).toEqual(["u1", "u2"]);
  });

  it("⚠⚠ finds one attached on a LAYOUT, which it did not at first", () => {
    // `ctx.commit` puts a new entity in the ACTIVE space, so an underlay
    // attached while a sheet was current landed on the sheet — drew perfectly,
    // because the renderer reads the active space too — and was invisible to
    // this panel AND to EXTRACT, which said "there is no underlay in this
    // drawing" about one the drafter could see.
    //
    // ⚠ Measured before the fix: model space reported 0 and the active space
    // reported 1. The list read `modelSpace()`.
    const d = new Drawing("d", "D");
    const layout = d.addLayout("Sheet 1", { width: 420, height: 297 });
    d.setActiveSpace(layout.id);
    d.add(underlay({ id: "onSheet" }) as Entity);
    expect(underlaysIn(d).map((e) => e.id)).toEqual(["onSheet"]);
  });

  it("⚠ and does NOT show a sheet's underlay while the model is current", () => {
    // The other half of the same rule, so "read the active space" cannot quietly
    // become "read everything": a command acts on the space its drafter is in.
    const d = new Drawing("d", "D");
    const layout = d.addLayout("Sheet 1", { width: 420, height: 297 });
    d.setActiveSpace(layout.id);
    d.add(underlay({ id: "onSheet" }) as Entity);
    d.setActiveSpace(MODEL_SPACE);
    expect(underlaysIn(d)).toEqual([]);
  });
});

/**
 * ⚠⚠ The sweep advances on an ANSWER and on nothing else.
 *
 * Found by driving, not by reading: a page painted on the canvas while its row
 * in the panel still said "Checking…". The probe had resolved and its answer had
 * been discarded, because the effect that reads a row is keyed on
 * `nextUnchecked` and the effect's own body wrote to the row it was reading —
 * moving its dependency, re-running itself, and firing the cleanup that sets
 * `cancelled`. **With one underlay this was certain, not intermittent**, which
 * is why every screenshot of the panel showed it and no test did.
 *
 * ⚠ **The compile-time case below is the one that actually holds the fix.** The
 * runtime assertions describe the sweep; they would pass equally on the broken
 * version, because the bug was never in this function — it was in what the
 * caller was permitted to store. `@ts-expect-error` fails the build if the
 * sentinel ever becomes writable again, and `npm test` runs `tsc`.
 */
describe("⚠⚠ what advances the row sweep", () => {
  const ok: PdfSheetOpen = { ok: true, sheet: {} as never };

  it("with nothing answered, the first row is next", () => {
    expect(nextUnchecked(["a", "b"], {})).toBe("a");
  });

  it("an answer — including a REFUSAL — promotes the next row", () => {
    // A refusal is an answer. Were it not, one unreadable file would stall the
    // sweep and every row behind it would read "Checking…" forever, which is
    // the same symptom by a different route.
    expect(nextUnchecked(["a", "b"], { a: { ok: false, reason: "unreadable" } })).toBe("b");
    expect(nextUnchecked(["a", "b"], { a: ok, b: ok })).toBeUndefined();
  });

  it("⚠⚠ and a 'still checking' marker CANNOT be stored, so it cannot advance it", () => {
    const states: Record<string, PdfSheetOpen> = {};
    // @ts-expect-error storing a sentinel here is what cancelled every probe
    states.a = "checking";
    // The row is still reported as unanswered by the type's own lights; a
    // drafter sees "Checking…" because the entry is ABSENT, not because
    // something wrote that word.
    expect(nextUnchecked(["a"], {})).toBe("a");
    expect(stateMessage(undefined)).toBe(stateMessage(({} as Record<string, RowState>).nope));
  });
});
