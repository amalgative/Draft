import { describe, expect, it, vi } from "vitest";
import { modeMenuItems } from "./Corner3D";
import { bus } from "../ipc/bus";
import { useSettingsStore } from "../state/settingsStore";
import { VPORT_ARRANGEMENTS } from "../engine/render3d/viewports";
import { t } from "../i18n/t";

/**
 * The 3D button's right-click menu (&sect;16.5, &sect;16.18).
 *
 * `Corner3D` itself cannot be rendered here — it lazy-loads three.js — so what
 * is tested is the part that can be WRONG: which items the menu offers, which
 * one is ticked, which is disabled, and what each actually emits. Placing the
 * menu is the component's job and is verified by driving.
 */

const items = (over: Partial<Parameters<typeof modeMenuItems>[0]> = {}) =>
  modeMenuItems({
    mode: "2d",
    open: false,
    graphOpen: false,
    arrangement: "third-angle",
    documentId: "doc-1",
    setOpen: () => {},
    ...over,
  });

/**
 * A label is a `ReactNode` — here always `[tick, text]`, deliberately an array
 * rather than a template string so the census can see the text is keyed.
 */
const flat = (label: unknown) => (Array.isArray(label) ? label.join("") : String(label));
/** The label with the tick/indent prefix stripped, so tests read as words. */
const text = (label: unknown) => flat(label).replace(/^[✓ ]+\s*/, "");
const ticked = (label: unknown) => flat(label).startsWith("✓");

describe("what the menu offers", () => {
  it("names every mode that was asked for, and nothing else", () => {
    // ⚠ The whole list, not a `toContain` per item. A menu is a SET a drafter
    // scans, and an extra row nobody meant is exactly as wrong as a missing one
    // — which `toContain` would pass straight over.
    //
    // ⚠⚠ The arrangement rows are resolved from the catalogue rather than
    // spelled out here, and that is the point of the test rather than a
    // shortcut: they are the SAME three keys `VPORTS` reads, so writing their
    // English here would create the second list this menu exists not to have.
    // I first wrote them as "Third angle" and the real labels are the long
    // descriptive ones — the test was asserting my assumption, not the code.
    expect(items().map((i) => text(i.label))).toEqual([
      "2D drawing",
      "3D in this pane",
      "Node graph",
      "Corner 3D window",
      "Node graph window",
      "Four viewports",
      "Single viewport",
      t("vports.arrangement.thirdAngle"),
      t("vports.arrangement.firstAngle"),
      t("vports.arrangement.reading"),
    ]);
  });

  it("offers every arrangement VPORTS does — one list, not two", () => {
    // The menu and the command must not drift into offering different sets.
    const shown = items().slice(-VPORT_ARRANGEMENTS.length);
    expect(shown).toHaveLength(VPORT_ARRANGEMENTS.length);
  });

  it("relabels the 3D menu row when in Paper Space", () => {
    const ps = items({ mode: "2d", paperSpace: true });
    expect(text(ps[1].label)).toBe(t("corner3d.menu.paperViewport3d"));
    expect(ticked(ps[1].label)).toBe(false);
  });
});

/**
 * A row BY WHAT IT SAYS rather than by where it sits.
 *
 * ⚠⚠ Bare indices until 2026-09-01, when one new row in the middle silently
 * moved six assertions onto their neighbours — three still passed, which is the
 * part worth recording: an off-by-one in a menu index does not fail, it tests
 * the wrong row. A key cannot drift the same way, and a renamed one throws here
 * rather than pointing somewhere plausible.
 */
const row = (key: Parameters<typeof t>[0], over: Partial<Parameters<typeof modeMenuItems>[0]> = {}) => {
  const all = items(over);
  const found = all.find((i) => text(i.label) === t(key));
  if (!found) throw new Error(`no menu row reads ${t(key)} (${key})`);
  return found;
};
const CORNER = "corner3d.menu.cornerWindow";
const GRAPH_WINDOW = "corner3d.menu.graphWindow";

describe("what is ticked", () => {
  it("ticks the mode the pane is actually in", () => {
    const in2d = items({ mode: "2d" });
    expect(ticked(in2d[0].label)).toBe(true);
    expect(ticked(in2d[1].label)).toBe(false);

    const in3d = items({ mode: "3d" });
    expect(ticked(in3d[0].label)).toBe(false);
    expect(ticked(in3d[1].label)).toBe(true);
  });

  it("ticks the graph the same way, so three modes read as one set", () => {
    // ⚠ The third mode gets the same treatment as the first two rather than a
    // shape of its own: a drafter reads a tick to mean "this is what the pane
    // is showing", and a mode that did not tick would read as unavailable.
    const inGraph = items({ mode: "graph" });
    expect(inGraph.map((i) => ticked(i.label)).slice(0, 3)).toEqual([false, false, true]);
  });

  it("⚠ does NOT tick the corner window unless the pane is 2D", () => {
    // It is suppressed anywhere else, so ticking it would claim something is on
    // screen that is not. `open` alone would have said yes — the state outlives
    // the suppression, which is the case worth pinning.
    expect(ticked(row(CORNER, { open: true, mode: "2d" }).label)).toBe(true);
    expect(ticked(row(CORNER, { open: true, mode: "3d" }).label)).toBe(false);
    expect(ticked(row(CORNER, { open: true, mode: "graph" }).label)).toBe(false);
  });

  it("ticks the arrangement in force, whichever it is", () => {
    for (const a of VPORT_ARRANGEMENTS) {
      const rows = items({ arrangement: a }).slice(-VPORT_ARRANGEMENTS.length);
      const on = rows.filter((r) => ticked(r.label));
      expect(on).toHaveLength(1);
      expect(text(on[0].label)).toBe(text(rows[VPORT_ARRANGEMENTS.indexOf(a)].label));
    }
  });
});

describe("what is disabled", () => {
  /**
   * ⚠⚠ **Both window rows are always LIVE, and they were disabled outside 2D
   * until it was reported that in graph mode the other options did not work.**
   *
   * The old argument was that a window over a pane showing the same thing is "a
   * small view of the same thing in front of itself" — true of the STATE, and
   * the wrong conclusion. A drafter picking one of these means *put this in a
   * window instead*, which is never redundant; it needs the pane switched back,
   * not the row greyed. A menu item whose label is true only from one mode
   * teaches a drafter that the menu is unreliable.
   */
  it("⚠⚠ never greys a WINDOW row, from any mode", () => {
    for (const mode of ["2d", "3d", "graph"] as const) {
      expect(row(CORNER, { mode }).disabled ?? false, `corner window in ${mode}`).toBe(false);
      expect(row(GRAPH_WINDOW, { mode }).disabled ?? false, `graph window in ${mode}`).toBe(false);
    }
  });

  it("⚠⚠ asks for the window OPEN from a graph pane, never toggles it shut", () => {
    /**
     * From a graph pane the window is not on screen, so a drafter picking this
     * row is asking to SEE it. A plain toggle would read the flag — which may
     * well be true, left over from before they switched the pane — and close a
     * window they cannot see, which looks like the menu doing nothing.
     *
     * ⚠ Taking the pane back to 2D is the SUBSCRIPTION's job, not this row's:
     * `NODEWINDOW` typed at the prompt has to behave identically, and it did
     * not while the rule lived out here. One rule at the point the request
     * arrives, so every door agrees.
     */
    const spy = vi.spyOn(bus, "emit");
    row(GRAPH_WINDOW, { mode: "graph" }).onClick();
    expect(spy).toHaveBeenCalledWith("graph:window", { documentId: "doc-1", open: true });
    spy.mockRestore();
  });

  it("and toggles it normally from a pane that is not the graph", () => {
    const spy = vi.spyOn(bus, "emit");
    row(GRAPH_WINDOW, { mode: "2d", graphOpen: true }).onClick();
    expect(spy).toHaveBeenCalledWith("graph:window", { documentId: "doc-1", open: false });
    spy.mockRestore();
  });

  it("leaves everything else enabled — a menu of dead rows teaches nothing", () => {
    for (const mode of ["2d", "3d", "graph"] as const) {
      const rows = items({ mode });
      for (const r of rows) {
        if (text(r.label) === t(CORNER)) continue;
        if (text(r.label) === t(GRAPH_WINDOW)) continue;
        expect(r.disabled ?? false).toBe(false);
      }
    }
  });
});

describe("what each item does", () => {
  it("switches the pane's mode, naming the document", () => {
    const spy = vi.spyOn(bus, "emit");
    row("corner3d.menu.3d", { mode: "2d" }).onClick();
    expect(spy).toHaveBeenCalledWith("pane:mode", { documentId: "doc-1", mode: "3d" });
    row("corner3d.menu.2d", { mode: "3d" }).onClick();
    expect(spy).toHaveBeenCalledWith("pane:mode", { documentId: "doc-1", mode: "2d" });
    spy.mockRestore();
  });

  it("toggles the corner window rather than always opening it", () => {
    const calls: boolean[] = [];
    row(CORNER, { open: false, setOpen: (n) => calls.push(n) }).onClick();
    row(CORNER, { open: true, setOpen: (n) => calls.push(n) }).onClick();
    expect(calls).toEqual([true, false]);
  });

  it("splits the window, and asks for the arrangement in force", () => {
    const spy = vi.spyOn(bus, "emit");
    row("corner3d.menu.fourViewports", { arrangement: "reading" }).onClick();
    expect(spy).toHaveBeenCalledWith("vports:apply", {
      count: 4,
      arrangement: "reading",
      onlyIfOpen: false,
    });
    row("corner3d.menu.singleViewport", { arrangement: "reading" }).onClick();
    expect(spy).toHaveBeenCalledWith("vports:apply", {
      count: 1,
      arrangement: "reading",
      onlyIfOpen: false,
    });
    spy.mockRestore();
  });

  it("⚠⚠ choosing an arrangement is a PREFERENCE, so it only re-lays out an open four-up", () => {
    // `onlyIfOpen: true` is the whole of it, and it matches what
    // `VPORTS Arrangement` does. Without it, picking an arrangement from the
    // menu would SPLIT the window — a preference that rearranges the screen is
    // not a preference.
    const spy = vi.spyOn(bus, "emit");
    const before = useSettingsStore.getState().drafting.vportArrangement;
    row("vports.arrangement.thirdAngle").onClick();
    expect(spy).toHaveBeenCalledWith(
      "vports:apply",
      expect.objectContaining({ onlyIfOpen: true }),
    );
    expect(useSettingsStore.getState().drafting.vportArrangement).toBe("third-angle");
    useSettingsStore.getState().setDrafting({ vportArrangement: before });
    spy.mockRestore();
  });
});
