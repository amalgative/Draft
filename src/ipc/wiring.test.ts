import { describe, expect, it } from "vitest";

/**
 * Every bus event against its sources, and every DOM listener against its
 * cleanup (spec.md §11.1, `plan.md` §3.2).
 *
 * **The second sweep promoted to a gate**, and the one with the worst record:
 * `docs/internal/STATUS.md` counts EIGHT instances of a listener with no source or a source
 * with no listener. `camera:changed` was entirely dead. `cursor:moved` fired on
 * every pointer move into nobody. `cli:output` had an emitter and no listener,
 * found only when the ViewCube's snap reported "Top." to an empty room. The
 * view table told nothing when `VIEW Save` added a row.
 *
 * ⚠ **The eighth is why this covers `addEventListener` and not only the bus.**
 * The 3D pane's `pointerup` was REPLACED rather than added to: since the gizmo
 * landed it bound `pointerup` to `endGizmoDrag` alone, while the cleanup went on
 * removing an `endDrag` that had never been added. A left-drag marquee never
 * ended, a click never picked, and releasing the middle button left the pane
 * panning forever. Nothing in the suite could see it, and the symptom was a blue
 * rectangle that would not go away.
 *
 * **Both halves are CLEAN today** — the bus sweep came back clean for the first
 * time two commits before this file existed, and the listener pairs match. So
 * this finds nothing right now, and that is the point: a sweep run by hand
 * catches the eighth instance a year late, and a gate catches the ninth on the
 * commit that writes it.
 */

const SOURCES: Record<string, string> = import.meta.glob("../**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

const APP_SOURCES = Object.entries(SOURCES).filter(([p]) => !p.includes(".test."));

/** The event map's own keys, read from `bus.ts` rather than copied. */
function declaredEvents(): string[] {
  // Vite normalises glob keys against the IMPORTING file, so `src/ipc/bus.ts`
  // arrives as `./bus.ts` rather than `../ipc/bus.ts` — worth knowing before
  // matching on a path here again.
  const key = Object.keys(SOURCES).find((p) => /(^|\/)bus\.ts$/.test(p));
  expect(key, "bus.ts moved — this test needs to find it").toBeDefined();
  const bus = SOURCES[key!];
  // Every `"name": Type;` line of the map. Quoted keys only, which is how every
  // event in it is written — a bare identifier would be a new convention worth
  // noticing rather than silently supporting.
  return [...bus.matchAll(/^\s*"([a-zA-Z0-9:_-]+)"\s*:/gm)].map((m) => m[1]);
}

const countIn = (re: RegExp): Map<string, number> => {
  const out = new Map<string, number>();
  for (const [, text] of APP_SOURCES) {
    for (const m of text.matchAll(re)) out.set(m[1], (out.get(m[1]) ?? 0) + 1);
  }
  return out;
};

/**
 * An event that is legitimately one-sided, with why.
 *
 * Empty, and it should stay uncomfortable to add to: the eight defects this
 * file exists for all LOOKED legitimate at the time. An entry here is a claim
 * that something emits into nothing on purpose.
 */
const ONE_SIDED: Record<string, string> = {};

describe("the bus: every event has a source AND a listener", () => {
  it("reads the map at all, which a silent zero would hide", () => {
    expect(declaredEvents().length).toBeGreaterThan(10);
    expect(APP_SOURCES.length).toBeGreaterThan(100);
  });

  it("has at least one emit and one listener for each", () => {
    const emits = countIn(/\.emit\(\s*"([^"]+)"/g);
    const listens = countIn(/\.on\(\s*"([^"]+)"/g);
    const oneSided = declaredEvents()
      .filter((e) => !(e in ONE_SIDED))
      .filter((e) => !emits.get(e) || !listens.get(e))
      .map((e) => `${e} (emit ${emits.get(e) ?? 0}, on ${listens.get(e) ?? 0})`);
    expect(
      oneSided,
      "an event with no listener is work done into nothing; one with no emitter " +
        "is a surface waiting for news that never comes. Eight of these have been " +
        "found by hand — wire it, delete it, or record it in ONE_SIDED with a reason.",
    ).toEqual([]);
  });

  it("declares every event that is emitted or listened to", () => {
    // TypeScript already refuses an undeclared key, so this is belt-and-braces
    // — but it is the assertion that would notice the map being widened to
    // `Record<string, unknown>` by someone in a hurry.
    const declared = new Set(declaredEvents());
    const used = new Set([
      ...countIn(/\.emit\(\s*"([^"]+)"/g).keys(),
      ...countIn(/\.on\(\s*"([^"]+)"/g).keys(),
    ]);
    expect([...used].filter((e) => !declared.has(e))).toEqual([]);
  });

  it("keeps ONE_SIDED honest — an entry that gets wired must leave", () => {
    const emits = countIn(/\.emit\(\s*"([^"]+)"/g);
    const listens = countIn(/\.on\(\s*"([^"]+)"/g);
    const stale = Object.keys(ONE_SIDED).filter((e) => emits.get(e) && listens.get(e));
    expect(stale, "these are wired now and should come off the list").toEqual([]);
  });
});

/**
 * ⚠ Only handlers passed as a NAMED reference are checked, and that is not a
 * limitation to paper over — it is the only population the question applies to.
 * `addEventListener("x", () => …)` cannot be removed by anyone, so there is no
 * pair to be asymmetric; a listener like that is a deliberate
 * lifetime-of-the-app binding. Exactly one exists (`View3D`'s `contextmenu`),
 * and the count below fails if that stops being true, because a second one is
 * worth looking at rather than absorbing.
 */
const ADD = /\.addEventListener\(\s*"([^"]+)"\s*,\s*([A-Za-z0-9_$.]+)/g;
const REMOVE = /\.removeEventListener\(\s*"([^"]+)"\s*,\s*([A-Za-z0-9_$.]+)/g;

const pairs = (text: string, re: RegExp): Set<string> =>
  new Set([...text.matchAll(new RegExp(re.source, "g"))].map((m) => `${m[1]}→${m[2]}`));

/**
 * ⛔⛔ **The same matches WITH MULTIPLICITY, and the distinction is a defect this
 * file shipped.**
 *
 * `pairs` returns a SET, which is right where the question is membership —
 * *"was this pair ever removed"* does not care how many times. ⚠ **It is wrong
 * wherever the question is HOW MANY**: two identically-named `(event, handler)`
 * pairs in one file collapse to one, and a count built on that is short.
 *
 * ⛔ The un-removable-listener gate below subtracted a SET size from a count
 * taken with multiplicity, so **a file binding the same handler name twice — and
 * removing both — was reported as leaking a listener.** Hit on correct code that
 * had copied an existing flyout's idiom exactly, handler names included.
 *
 * ⚠⚠ *Two lists of the same length are not the same list; two counts of the same
 * thing are not the same count either, if one of them deduplicates.*
 */
const pairTally = (text: string, re: RegExp): number =>
  [...text.matchAll(new RegExp(re.source, "g"))].length;

/**
 * How many listeners in this source have **no way off** — neither a named
 * handler that could be removed, nor an `AbortSignal` that takes them together.
 *
 * ⚠⚠ **Pure, and separate from the walk over real files, because the case it
 * exists to get right DOES NOT EXIST IN THE TREE.** No file today binds the same
 * `(event, handler)` pair twice — measured — so the regression this fixes could
 * only be proved against real sources on the day somebody writes one, which is
 * the day it would bite. *A guard whose corrected branch has no fixture is a
 * correction nobody has tested.*
 */
export const unremovableListeners = (text: string): number => {
  const total = [...text.matchAll(/\.addEventListener\(/g)].length;
  const named = pairTally(text, ADD);
  const aborted = /new AbortController\(\)/.test(text)
    ? [...text.matchAll(/signal:\s*[A-Za-z0-9_$.]*signal/g)].length
    : 0;
  return total - named - aborted;
};

describe("DOM listeners: what is added is what is removed", () => {
  it("sees enough listeners to be worth asserting", () => {
    const added = APP_SOURCES.reduce((n, [, t]) => n + pairs(t, ADD).size, 0);
    expect(added).toBeGreaterThan(20);
  });

  it("REMOVES nothing it never added — the eighth defect's exact shape", () => {
    // `removeEventListener("pointerup", endDrag)` in a cleanup, with nothing
    // ever having added `endDrag`, is what made the 3D pane's marquee, picking
    // and pan-release dead for months. It looks like careful teardown.
    const ghosts: string[] = [];
    for (const [path, text] of APP_SOURCES) {
      const added = pairs(text, ADD);
      for (const r of pairs(text, REMOVE)) if (!added.has(r)) ghosts.push(`${path}: ${r}`);
    }
    expect(ghosts, "removed but never added — the cleanup is lying").toEqual([]);
  });

  it("ADDS nothing it never removes, so nothing outlives its component", () => {
    const leaks: string[] = [];
    for (const [path, text] of APP_SOURCES) {
      const removed = pairs(text, REMOVE);
      for (const a of pairs(text, ADD)) if (!removed.has(a)) leaks.push(`${path}: ${a}`);
    }
    expect(leaks, "added but never removed — this outlives its component").toEqual([]);
  });

  it("⚠ repaints on the WHOLE drafting object, not a hand-listed subset", () => {
    // Found by DRIVING §2.3's isometric grid: the effect that asks the canvas to
    // repaint named six drafting fields, so a SEVENTH changed the setting,
    // updated the ref the painters read, and never asked for a redraw. The
    // ISOPLANE command reported the change, the store held it, and the grid
    // stayed square until something unrelated forced a repaint.
    //
    // Nothing in the type system connects "a painter reads this field" to "that
    // list", which is what makes it a gate rather than a comment. A dependency
    // array of individual `drafting.x` reads is the shape that was wrong.
    const view = APP_SOURCES.find(([p]) => p.endsWith("DrawingView.tsx"));
    expect(view, "DrawingView moved — this gate needs to find it").toBeDefined();
    const listed = [...view![1].matchAll(/\}, \[([^\]]*)\]\)/g)]
      .map((m) => m[1])
      .filter((deps) => /\bdrafting\./.test(deps));
    expect(listed, "a repaint dependency naming drafting FIELDS: add the object instead").toEqual(
      [],
    );
  });

  it("⚠ passes §2.3's grid LIMITS into the style the painters read", () => {
    // The fifth gate of this shape, and it exists because the feature is
    // invisible to every unit test that could otherwise cover it: `grid.ts`
    // clips correctly when handed a `limits`, the LIMITS command stores one on
    // the drawing, and NOTHING between them is a function anybody calls. Leave
    // the one line out of `DrawingView`'s grid style and both halves stay green
    // while the grid is drawn to the view edge for ever.
    //
    // ⚠ Asserted as reading the DRAWING rather than merely mentioning `limits`.
    // The whole decision is that limits are per-drawing where every other grid
    // field is a global preference, so a `limits: d.limits` — from the drafting
    // settings, where it does not live — is the mistake this catches.
    const view = APP_SOURCES.find(([p]) => p.endsWith("DrawingView.tsx"));
    expect(view, "DrawingView moved — this gate needs to find it").toBeDefined();
    expect(
      view![1],
      "DrawingView's grid style must carry limits read from drawing.gridLimits",
    ).toMatch(/limits:\s*activeLimits\(drawing\.gridLimits\)/);
  });

  it("⚠ gives the 3D pane its OWN grid switch, and keeps the axes shared", () => {
    // §16.5's grid used to read `gridVisible` — the 2D pane's switch — so turning
    // the lattice off to read a dense plan also took the ground plane away in 3D.
    // Two panes looked at for different reasons, one switch.
    //
    // ⚠ A sweep rather than a behavioural test, and for the usual reason: both
    // halves are correct on their own. `grid3d()` builds whatever `parts` it is
    // handed, the store holds both flags, and the only thing that can be wrong is
    // WHICH field the pane reads — one identifier, with no type to distinguish it.
    const pane = APP_SOURCES.find(([p]) => p.endsWith("View3D.tsx"));
    expect(pane, "View3D moved — this gate needs to find it").toBeDefined();
    const src = pane![1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

    const parts = /parts\s*=\s*\{([^}]*)\}/.exec(src);
    expect(parts, "View3D no longer builds a grid `parts` object").not.toBeNull();
    // The LATTICE is this pane's own; the AXES are the drawing's, so both panes
    // answer "where is the origin and which way is Z" the same way.
    expect(parts![1]).toMatch(/lattice:\s*d\.grid3dVisible/);
    expect(parts![1]).toMatch(/axes:\s*d\.axesVisible/);
    // And the 2D pane's flag must not appear in it at all.
    expect(parts![1]).not.toMatch(/d\.gridVisible/);
  });

  it("⚠⚠ MOUNTS the tooltip layer, which is the only route hover hints have", () => {
    // ⚠ **Nothing in the application showed a tooltip, and no tooltip was
    // missing.** Every control carries a `title`, and native `title` tooltips do
    // not render in Tauri's WKWebView — which `Tooltip.tsx` already said, in its
    // own doc comment, having been written for exactly that. It had ONE consumer.
    //
    // So the gate is the MOUNT: `TooltipLayer` reads `title` from the DOM, so
    // every control has a hint the moment it is rendered and no future control has
    // to remember anything — and the single point of failure is this one line in
    // `App.tsx`. Unmounted, all 43 hints vanish again with nothing failing.
    const app = APP_SOURCES.find(([p]) => p.endsWith("App.tsx"));
    expect(app, "App.tsx moved — this gate needs to find it").toBeDefined();
    const src = app![1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(src).toMatch(/import \{ TooltipLayer \}/);
    expect(src, "App must RENDER the layer, not merely import it").toMatch(/<TooltipLayer\s*\/>/);
    // ⚠ And UNCONDITIONALLY. A mutation wrapping it in `{false && …}` survived the
    // assertion above, which is the same defect as never mounting it: hints are
    // not a feature to be flagged off, they are how every control says what it is.
    const line = src.split("\n").find((l) => l.includes("<TooltipLayer"))!;
    expect(line, "the tooltip layer must not be mounted behind a condition").not.toMatch(
      /&&|\?|:/,
    );
  });

  it("⚠ changes §8.8's annotation scale through CANNOSCALE's own function", () => {
    // The STATUS bar's scale dropdown — it lived on the properties bar until
    // 2026-09-11, when a ruling moved it: the status bar sets the global for
    // the drawing and all new things drawn, and properties can override per entity.
    //
    // ⚠⚠ **This gate anticipated the FILE moving and not the CONTROL moving out
    // of it.** Its own message said "PropertiesBar moved — this gate needs to
    // find it", and the file had not moved; the dropdown had. **A gate keyed to
    // where a thing lives needs its key changed when the thing is relocated, and
    // it says so by failing rather than by going quiet — which is the right way
    // round.**
    //
    // Setting `drawing.annotationScale`
    // directly is one line and LOOKS complete — what it skips is ANNOAUTOSCALE,
    // a real undoable edit to the drawing, which a drafter would miss weeks later
    // from a viewport that had quietly stopped showing a label.
    //
    // ⚠ The third gate of this shape today (`setSpace`, `constraintBase`, this):
    // a chrome control that reaches past the command layer ends up doing MOST of
    // what the command does, and the missing part is always the part with no
    // immediate symptom.
    const bar = APP_SOURCES.find(([p]) => p.endsWith("StatusBar.tsx"));
    expect(bar, "StatusBar moved — this gate needs to find it").toBeDefined();
    const src = bar![1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(src, "the scale control must go through `applyAnnotationScale`").toMatch(
      /applyAnnotationScale\(/,
    );
    expect(
      src,
      "nothing in the bar may assign `annotationScale` directly — that skips ANNOAUTOSCALE",
    ).not.toMatch(/\.annotationScale\s*=/);
  });

  it("⚠ feeds the constraint pipeline the HOT GRIP's base, through the shared rule", () => {
    // Ortho and Polar did nothing during a grip edit because the pane handed the
    // pipeline `session.pendingBasePoint` — the base of the active COMMAND — and a
    // grip drag has no active command. The rule now lives in `constraintBase` so
    // it can be tested; **this is the half that says the pane still calls it.**
    //
    // ⚠ Extracting a decision and leaving the caller behind is its own defect, and
    // it is invisible: the extracted function stays green for ever while the
    // component quietly does the old thing. A mutation putting the old line back
    // survived until this existed.
    const view = APP_SOURCES.find(([p]) => p.endsWith("DrawingView.tsx"));
    expect(view, "DrawingView moved — this gate needs to find it").toBeDefined();
    const src = view![1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(src, "the pane must take its constraint base from `constraintBase`").toMatch(
      /const base = constraintBase\(/,
    );
    // And not reach for the command's base directly beside it, which is the
    // shape the bug had.
    expect(src).not.toMatch(/const base = session\.pendingBasePoint/);
  });

  it("⚠ RE-PREVIEWS a hot grip when a drafting toggle flips mid-drag", () => {
    // A reported defect: F8 during a grip edit appeared to do nothing. Two causes,
    // and this is the second — `constraintBase` is the first. `theme:changed` is
    // the repaint signal every toggle command emits, and repainting is not
    // enough: the ghost holds geometry computed at the last pointer position, so
    // the same unconstrained rubber band was redrawn until the mouse moved.
    //
    // ⚠ The keystroke is the drafter saying "from here on, square", and they are
    // LOOKING at the preview when they say it. A sweep because the whole thing is
    // an event handler in a component: nothing a unit test can call.
    const view = APP_SOURCES.find(([p]) => p.endsWith("DrawingView.tsx"));
    expect(view, "DrawingView moved — this gate needs to find it").toBeDefined();
    const src = view![1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    const handler = /bus\.on\("theme:changed",([\s\S]*?)\n    \}\);/.exec(src);
    expect(handler, "no `theme:changed` handler found in DrawingView").not.toBeNull();
    expect(
      handler![1],
      "flipping a toggle mid-drag must re-run the grip preview, not only repaint",
    ).toMatch(/previewGrip\(/);
  });

  it("⚠ keeps ONE tooltip placement rule, shared by the layer and the wrapper", () => {
    // Two copies of "which way does it point off a docked rail" is two chances for
    // the leftmost status-bar button to hang its hint off the side of the window.
    // The rule was inside the wrapper component until the layer needed it.
    for (const name of ["Tooltip.tsx", "TooltipLayer.tsx"]) {
      const f = APP_SOURCES.find(([p]) => p.endsWith(name));
      expect(f, `${name} moved — this gate needs to find it`).toBeDefined();
      expect(f![1], `${name} must place through placeTooltip`).toMatch(/placeTooltip\(/);
    }
  });

  it("⚠ makes §11.1's Settings panel REPAINT, not only write", () => {
    // Found while giving the 3D grid its own switch. Every drafting toggle
    // command ends with `bus.emit("theme:changed")` — the repaint signal — and
    // this panel wrote the store without it. The 2D pane never noticed because it
    // depends on the whole drafting object through React; the 3D pane reads the
    // store imperatively inside its scene effect and repaints on that event, so a
    // setting changed in the panel reached the store and not the picture.
    //
    // ⚠ **A panel is a VIEW of a command (§11.4), and that includes what the
    // command does AFTERWARDS** — not only the store write it makes. This is the
    // one claim that catches it: the write and the emit are both single lines
    // with no type relating them.
    const panel = APP_SOURCES.find(([p]) => p.endsWith("SettingsPanel.tsx"));
    expect(panel, "SettingsPanel moved — this gate needs to find it").toBeDefined();
    const src = panel![1].replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(src).toMatch(/setDrafting\(write\(drafting, row\.key, v\)\);/);
    expect(
      src,
      "a row that writes a drafting setting must ask for a repaint, as the commands do",
    ).toMatch(/bus\.emit\("theme:changed"/);
  });

  it("⚠ assigns §2.3's grid limits only through the notifying setter", () => {
    // Its other half. `Drawing.gridLimits` is a getter/setter so that every
    // write repaints and marks the file modified; the private backing field is
    // what makes that unavoidable. A second module reaching past it would
    // reintroduce exactly the silence the setter exists to prevent, and the
    // compiler permits it from inside `drawing.ts`.
    const offenders = APP_SOURCES.filter(
      ([p, text]) => !p.endsWith("drawing.ts") && /gridLimitsValue/.test(text),
    ).map(([p]) => p);
    expect(offenders, "gridLimitsValue is private to drawing.ts — use `gridLimits`").toEqual([]);
  });

  it("has NO un-removable inline listener (fix/122 removed the one there was)", () => {
    // Not a rule against them — a rule against one appearing without anyone
    // deciding to. ~~`View3D`'s contextmenu suppression is bound for the life of
    // the pane and has nothing to tear down.~~ ⛔ fix/122 removed it: a blanket
    // `preventDefault` on every right-click made the 3D view look as if it had
    // CLAIMED each one, so the corner 3D window could not open its menu there —
    // and the document-level suppressor already hides the webview's menu.
    //
    // ⚠ **An `AbortSignal` counts as removal, and teaching this gate that was the
    // right answer to `draftSocket.ts` failing it.** Four handlers sharing one
    // `AbortController` come off together on `close()`, which is the property this
    // gate is actually about; four `removeEventListener` calls would be the same
    // thing written four ways, and the way a fifth listener gets added without a
    // matching removal. The alternative was to widen the expected count to two,
    // which would have made the gate weaker rather than smarter.
    const inline: string[] = [];
    for (const [path, text] of APP_SOURCES) {
      const n = unremovableListeners(text);
      if (n > 0) inline.push(`${path} (${n})`);
    }
    expect(inline, "inline listeners").toEqual([]);
  });

  it("⚠ and a signal-bound listener really is torn down", () => {
    // The falsification of the clause above, in the file that made it necessary: an
    // `AbortController` that is created and never aborted would satisfy the regex
    // and leak every handler. The gate reads the ABORT, not just the controller.
    const socket = APP_SOURCES.find(([p]) => p.endsWith("draftSocket.ts"));
    expect(socket, "draftSocket moved — this gate needs to find it").toBeDefined();
    expect(socket![1], "the controller is created").toMatch(/new AbortController\(\)/);
    expect(socket![1], "and aborted, or the signal clause is a loophole").toMatch(
      /\.abort\(\)/,
    );
  });
});

/**
 * ⛔⛔ **THE UN-REMOVABLE-LISTENER GATE REPORTED CORRECT CODE AS A LEAK.**
 *
 * It subtracted a **Set** size — distinct `(event, handler)` pairs — from a
 * count taken **with multiplicity**. A file binding the same handler name twice
 * and removing both came out one short, and the difference read as a listener
 * with no way off. ⚠ Hit on code that had copied an existing flyout's idiom
 * exactly, handler names included.
 *
 * ⚠⚠ **Measured 2026-09-10: no file in `src/` binds the same pair twice**, so
 * correcting this changed no verdict in the tree today. **It is a latent defect,
 * and these cases are the only place its corrected branch is exercised** — the
 * alternative was to wait for the day somebody writes one, which is the day it
 * bites.
 */
describe("⛔ counting listeners that have no way off", () => {
  const ADDS = (n: number, ev: string, fn: string) =>
    Array.from({ length: n }, () => `  el.addEventListener("${ev}", ${fn});`).join("\n");

  it("⛔⛔ a DUPLICATE named pair is not a leak — the case that was wrong", () => {
    const src = [ADDS(2, "pointerdown", "onDown"), '  el.removeEventListener("pointerdown", onDown);'].join("\n");
    expect(unremovableListeners(src), "two adds of one name, and a Set saw one").toBe(0);
  });

  it("⛔ a genuinely inline listener still counts — the direction that must not soften", () => {
    const src = '  el.addEventListener("click", () => close());';
    expect(unremovableListeners(src)).toBe(1);
  });

  /**
   * ⚠ The mixture is the case a looser fix would have got wrong: widening the
   * expected total to two — which this gate's own comment already forbids —
   * would have hidden the inline one behind the duplicate.
   */
  it("⚠ duplicates and an inline listener together count ONE, not two or zero", () => {
    const src = [
      ADDS(3, "pointermove", "onMove"),
      '  el.addEventListener("keydown", (e) => esc(e));',
    ].join("\n");
    expect(unremovableListeners(src)).toBe(1);
  });

  it("⚠ an AbortSignal takes its handlers off together", () => {
    const src = [
      "  const ac = new AbortController();",
      '  el.addEventListener("a", () => {}, { signal: ac.signal });',
      '  el.addEventListener("b", () => {}, { signal: ac.signal });',
    ].join("\n");
    expect(unremovableListeners(src)).toBe(0);
  });

  /**
   * ⛔ **The old behaviour, pinned as an explanation rather than left as a
   * story.** A Set collapses the duplicate, and the subtraction goes negative-of-
   * intent: the count it produced is what told a drafter their listeners leaked.
   */
  it("⛔ and the SET-based count is what produced the false leak", () => {
    const src = ADDS(2, "pointerdown", "onDown");
    const distinct = new Set(
      [...src.matchAll(new RegExp(ADD.source, "g"))].map((m) => `${m[1]}→${m[2]}`),
    ).size;
    const withMultiplicity = pairTally(src, ADD);
    expect(distinct, "the Set saw one pair").toBe(1);
    expect(withMultiplicity, "there are two").toBe(2);
    expect(
      [...src.matchAll(/\.addEventListener\(/g)].length - distinct,
      "which is the phantom leak the gate reported",
    ).toBe(1);
    expect(unremovableListeners(src), "and none now").toBe(0);
  });
});
