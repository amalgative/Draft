import { beforeEach, describe, expect, it } from "vitest";
import {
  forgetPaneStyle,
  initPaneStyle,
  paneStyle,
  resetPaneStyles,
  setPaneStyle,
  styleTarget,
} from "./paneStyle";
import {
  MAIN_3D_PANE,
  resetCurrentView,
  setActivePane,
  setCurrentView,
} from "./currentView";

/**
 * §16.7's visual style, per PANE — the last of §16.18's three de-singletonings.
 *
 * ⚠ **Every fixture has TWO panes with DIFFERENT styles.** One pane cannot tell
 * "the active pane's style" from "the style", which is exactly the singleton this
 * module ends, and a fixture where both panes show the same thing cannot tell a
 * per-pane map from a shared slot.
 */
const camera = (azimuth: number) => ({
  azimuth,
  elevation: 0.5,
  roll: 0,
  halfHeight: 50,
  target: { x: 0, y: 0, z: 0 },
});

beforeEach(() => {
  resetCurrentView();
  resetPaneStyles();
});

describe("a style belongs to a pane", () => {
  it("keeps two panes' styles apart", () => {
    setPaneStyle("a", "shaded");
    setPaneStyle("b", "wireframe");
    expect(paneStyle("a")).toBe("shaded");
    expect(paneStyle("b")).toBe("wireframe");
  });

  it("answers NULL for a pane nothing has told, so the caller supplies the default", () => {
    // The default is a persisted PREFERENCE in the settings store, and the engine
    // may not read that (`plan.md` §3.2) — so the resolution is the caller's.
    expect(paneStyle("never-opened")).toBeNull();
  });

  it("CAPTURES the default when a pane opens, and does not track it afterwards", () => {
    expect(initPaneStyle("a", "shaded")).toBe("shaded");
    // ⚠ The point of capturing: `VS` writes the store's default as well as the
    // active pane's style, so a pane that resolved the default at every READ
    // would visibly change when another pane's style was set. A four-up doing
    // that fails at the thing it exists for.
    expect(initPaneStyle("a", "xray")).toBe("shaded");
    expect(paneStyle("a")).toBe("shaded");
  });

  it("forgets a pane that closes, so reopening starts from the default again", () => {
    initPaneStyle("a", "shaded");
    forgetPaneStyle("a");
    expect(paneStyle("a")).toBeNull();
    expect(initPaneStyle("a", "wireframe")).toBe("wireframe");
  });
});

describe("which pane a command acts on", () => {
  it("is the ACTIVE one, out of several open", () => {
    setCurrentView(camera(0), "a");
    setCurrentView(camera(1), "b");
    setActivePane("b");
    expect(styleTarget()).toBe("b");
    setActivePane("a");
    expect(styleTarget()).toBe("a");
  });

  it("is the MAIN pane's id when no pane is open at all", () => {
    // So a `VS` typed before the 3D pane is opened is remembered BY the pane that
    // opens next rather than dropped on the floor.
    expect(styleTarget()).toBe(MAIN_3D_PANE);
    setPaneStyle(styleTarget(), "hidden");
    setCurrentView(camera(0), MAIN_3D_PANE);
    expect(paneStyle(MAIN_3D_PANE)).toBe("hidden");
  });

  it("falls back when the active pane has CLOSED", () => {
    setCurrentView(camera(0), "a");
    setActivePane("a");
    setCurrentView(null, "a");
    // `activePane()` refuses to name a pane that is not open, so the target is
    // the main id again rather than a pane that has gone.
    expect(styleTarget()).toBe(MAIN_3D_PANE);
  });
});
