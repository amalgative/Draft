import { beforeEach, describe, expect, it } from "vitest";
import { CommandSession } from "../session";
import { Drawing } from "../../engine/scene/drawing";
import { bus } from "../../ipc/bus";
import { useSettingsStore } from "../../state/settingsStore";
import {
  DRAWING_PANE,
  open2dPane,
  resetCurrentView,
  setActivePane,
  setCurrentView,
} from "../../engine/render3d/currentView";
import {
  initPaneStyle,
  paneStyle,
  resetPaneStyles,
} from "../../engine/render3d/paneStyle";
import type { VisualStyle } from "../../engine/render3d/visualStyle";
import { hideCommand, visualStyleCommand } from "./visualStyleCommands";
import { viewPresetCommand } from "./viewPreset";
import type { CommandDef } from "../types";

/**
 * `VS` against §16.18's four-up (spec.md §16.7).
 *
 * ⚠ **TWO panes, showing DIFFERENT styles, in every fixture.** With one pane
 * "the active pane's style" and "the style" are the same sentence — which is the
 * singleton this change ends, and a test with one pane would have passed against
 * the old code.
 */
const settle = () => new Promise((r) => setTimeout(r, 0));

const camera = (azimuth: number) => ({
  azimuth,
  elevation: 0.5,
  roll: 0,
  halfHeight: 50,
  target: { x: 0, y: 0, z: 0 },
});

function harness() {
  const drawing = new Drawing("d", "D");
  const echoes: string[] = [];
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: (t) => echoes.push(t),
  });
  return { drawing, session, echoes };
}

async function run(session: CommandSession, def: CommandDef, lines: readonly string[]) {
  const seen: string[] = [];
  const running = session.run(def);
  for (const l of lines) {
    await settle();
    const p = session.pendingPrompt;
    if (p) seen.push(p.prompt);
    session.submitText(l);
  }
  await settle();
  session.cancel();
  await settle();
  await running;
  return seen;
}

/** Two open panes: `left` in Wireframe, `right` in Shaded, `right` active. */
function fourUp(): void {
  setCurrentView(camera(0), "left");
  setCurrentView(camera(1), "right");
  initPaneStyle("left", "wireframe");
  initPaneStyle("right", "shaded");
  setActivePane("right");
}

let events: { paneId: string; style: VisualStyle }[] = [];
let off = () => {};

beforeEach(() => {
  resetCurrentView();
  resetPaneStyles();
  useSettingsStore.getState().setDrafting({ visualStyle: "wireframe" });
  events = [];
  off();
  off = bus.on("view3d:style", (e) => events.push(e));
});

describe("VS acts on the ACTIVE pane", () => {
  it("changes it and leaves the others alone", async () => {
    fourUp();
    const { session } = harness();
    await run(session, visualStyleCommand, ["Xray"]);

    expect(paneStyle("right")).toBe("xray");
    // ⚠ The whole point of §16.18's third de-singletoning.
    expect(paneStyle("left")).toBe("wireframe");
  });

  it("offers the ACTIVE pane's style as the default, not the app's", async () => {
    fourUp();
    const { session } = harness();
    // The store says Wireframe; the active pane is showing Shaded, and Shaded is
    // what Enter will keep.
    const seen = await run(session, visualStyleCommand, [""]);
    expect(seen[0]).toBe("Visual style <Shaded>");
    expect(paneStyle("right")).toBe("shaded");
  });

  it("says that the other panes kept theirs, once there is more than one", async () => {
    fourUp();
    const { session, echoes } = harness();
    await run(session, visualStyleCommand, ["Hidden"]);
    expect(echoes.join("\n")).toContain("the active 3D pane's style. The others keep theirs");
  });

  it("says the SINGLE-pane sentence when there is one pane", async () => {
    setCurrentView(camera(0), "left");
    initPaneStyle("left", "wireframe");
    setActivePane("left");
    const { session, echoes } = harness();
    await run(session, visualStyleCommand, ["Hidden"]);
    expect(echoes.join("\n")).toContain("the 3D pane's style; the 2D pane is always Wireframe");
  });

  it("emits an event NAMING the pane, so only that one rebuilds", async () => {
    fourUp();
    const { session } = harness();
    await run(session, visualStyleCommand, ["Shaded"]);
    expect(events).toEqual([{ paneId: "right", style: "shaded" }]);
  });

  it("writes the store as the DEFAULT a new pane opens with", async () => {
    fourUp();
    const { session } = harness();
    await run(session, visualStyleCommand, ["Xray"]);

    // §11.1: every settings field must be writable by a command, and this is the
    // one that writes it. What it means now is the opening style.
    expect(useSettingsStore.getState().drafting.visualStyle).toBe("xray");
    setCurrentView(camera(2), "third");
    expect(initPaneStyle("third", useSettingsStore.getState().drafting.visualStyle)).toBe("xray");
    // And the two panes that were already open are untouched by it.
    expect(paneStyle("left")).toBe("wireframe");
  });

  it("HIDE hits the active pane too", async () => {
    fourUp();
    const { session } = harness();
    await run(session, hideCommand, []);
    expect(paneStyle("right")).toBe("hidden");
    expect(paneStyle("left")).toBe("wireframe");
  });
});

describe("a named view records the ACTIVE pane's style (§16.4, §16.18)", () => {
  it("saves what the active pane is showing, not the app default", async () => {
    fourUp();
    const { drawing, session } = harness();
    await run(session, viewPresetCommand, ["Save", "Iso"]);

    // The store still says Wireframe — this is the amendment §16.4 already made
    // for the camera, applied to the style.
    expect(useSettingsStore.getState().drafting.visualStyle).toBe("wireframe");
    expect(drawing.views.get("Iso")!.visualStyle).toBe("shaded");
  });

  it("restores into the ACTIVE pane", async () => {
    fourUp();
    const { session } = harness();
    await run(session, viewPresetCommand, ["Save", "Iso"]);

    // ⚠ The other pane is moved OFF the saved style first. Without this the
    // fixture is symmetric in exactly the thing under test: `right` was already
    // Shaded, so "restored into the active pane" and "restored into every pane"
    // would produce the same two answers.
    await run(session, visualStyleCommand, ["Xray"]);
    expect(paneStyle("right")).toBe("xray");

    // Switch the active pane, then restore: the style lands where the drafter is
    // working, which is the pane with the border on it.
    setActivePane("left");
    await run(session, viewPresetCommand, ["Restore", "Iso"]);
    expect(paneStyle("left")).toBe("shaded");
    expect(paneStyle("right")).toBe("xray");
  });
});

describe("⛔ the 2D pane has the border: every door that STYLES the current pane refuses (decided 2026-10-06)", () => {
  const REFUSAL = "Click a 3D pane first: the 2D pane has no visual style.";
  /** `fourUp`, then the drafter clicks the 2D pane of drawing "d". */
  function twoDActive(): () => void {
    const close2d = open2dPane("d");
    fourUp();
    setActivePane(DRAWING_PANE, "d");
    return close2d;
  }

  it("VS refuses with the hint, before asking, and restyles NOTHING", async () => {
    const close2d = twoDActive();
    try {
      const { session, echoes } = harness();
      const seen = await run(session, visualStyleCommand, ["Xray"]);
      expect(echoes).toContain(REFUSAL);
      expect(seen).toEqual([]);
      // ⚠ Before this, VS restyled `right` — the last 3D pane clicked, not the
      // one with the border.
      expect(paneStyle("right")).toBe("shaded");
      expect(paneStyle("left")).toBe("wireframe");
      expect(events).toEqual([]);
      expect(useSettingsStore.getState().drafting.visualStyle).toBe("wireframe");
    } finally {
      close2d();
    }
  });

  it("HIDE refuses the same way", async () => {
    const close2d = twoDActive();
    try {
      const { session, echoes } = harness();
      await run(session, hideCommand, []);
      expect(echoes).toContain(REFUSAL);
      expect(paneStyle("right")).toBe("shaded");
      expect(events).toEqual([]);
    } finally {
      close2d();
    }
  });

  it("VIEW Restore restores INTO the 2D pane and leaves every 3D pane's style alone", async () => {
    const { session } = harness();
    fourUp();
    await run(session, viewPresetCommand, ["Save", "Iso"]);
    await run(session, visualStyleCommand, ["Xray"]);
    events = [];
    const close2d = open2dPane("d");
    try {
      setActivePane(DRAWING_PANE, "d");
      await run(session, viewPresetCommand, ["Restore", "Iso"]);
      expect(paneStyle("right")).toBe("xray");
      expect(events).toEqual([]);
    } finally {
      close2d();
    }
  });

  it("the control: click a 3D pane and VS works again", async () => {
    const close2d = twoDActive();
    try {
      // ⚠ Named for drawing "d", as a pane's own click is: these fixture panes
      // registered with no drawing, so a bare id would record the click under
      // no drawing and leave "d"'s 2D pane chosen.
      setActivePane("left", "d");
      const { session, echoes } = harness();
      await run(session, visualStyleCommand, ["Xray"]);
      expect(echoes).not.toContain(REFUSAL);
      expect(paneStyle("left")).toBe("xray");
    } finally {
      close2d();
    }
  });

  it("⚠ with NO 3D pane open, VS keeps its older meaning — the style the next pane opens with", async () => {
    const close2d = open2dPane("d");
    try {
      setActivePane(DRAWING_PANE, "d");
      const { session, echoes } = harness();
      await run(session, visualStyleCommand, ["Shaded"]);
      expect(echoes).not.toContain(REFUSAL);
      expect(useSettingsStore.getState().drafting.visualStyle).toBe("shaded");
    } finally {
      close2d();
    }
  });
});
