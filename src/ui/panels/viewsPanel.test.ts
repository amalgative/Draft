import { describe, expect, it } from "vitest";
import { Drawing } from "../../engine/scene/drawing";
import { MODEL_SPACE } from "../../engine/scene/layout";
import { WORLD_UCS } from "../../engine/scene/ucs";
import { PRESET_VIEWS } from "../../engine/render3d/views";
import type { NamedView } from "../../engine/scene/namedView";
import { restoreNamedView } from "../../commands/view/viewPreset";
import { describe as describeView } from "./ViewsPanel";

/**
 * The Views panel's two halves that can be tested without a DOM: what a row
 * SAYS, and what a row DOES.
 *
 * The doing is the one that matters. §11.4's rule is that nothing a panel does
 * is reachable only by clicking, and the way this satisfies it is by calling the
 * same function `VIEW Restore` calls — so what is worth asserting is that the
 * shared function still refuses, still reports, and still tells the truth about
 * the 2D pane.
 */
const view = (over: Partial<NamedView> = {}): NamedView => ({
  ...PRESET_VIEWS.top,
  target: { x: 0, y: 0, z: 0 },
  halfHeight: 50,
  name: "Overall",
  visualStyle: "wireframe",
  ucs: WORLD_UCS,
  space: MODEL_SPACE,
  ...over,
});

const spaceLabel = (space: string) => (space === MODEL_SPACE ? "model space" : "Sheet 1");

describe("what a row does", () => {
  it("restores, and reports it", () => {
    const d = new Drawing("d1", "Drawing1");
    const log: { text: string; kind?: string }[] = [];
    restoreNamedView(d, view(), (text, kind) => log.push({ text, kind }), spaceLabel);
    expect(log[0].text).toBe('Restored "Overall".');
    expect(log[0].kind).toBeUndefined();
  });

  it("REFUSES a view of another space rather than switching underneath the drafter", () => {
    // Restoring would move a camera the drafter is not looking at and leave them
    // somewhere they did not ask to be.
    const d = new Drawing("d1", "Drawing1");
    const log: { text: string; kind?: string }[] = [];
    restoreNamedView(d, view({ space: "layout:1" }), (t, k) => log.push({ text: t, kind: k }), spaceLabel);
    expect(log[0].kind).toBe("error");
    expect(log[0].text).toMatch(/view of Sheet 1/);
  });

  it("says so when only half of a view can apply", () => {
    // The 2D pane is a fixed top view (§3.1), so a view saved from anywhere else
    // restores its window and not its direction. Reporting it beats a restore
    // that silently drops half of itself.
    const d = new Drawing("d1", "Drawing1");
    const log: string[] = [];
    restoreNamedView(d, view({ ...PRESET_VIEWS.sw }), (t) => log.push(t), spaceLabel);
    expect(log[0]).toMatch(/only its window applies/);
  });
});

describe("what a row says", () => {
  it("names the DIRECTION by its preset, because two radians tell a drafter nothing", () => {
    expect(describeView(view(), spaceLabel)).toMatch(/^Top · /);
    // These three fixtures are chosen so that neither angle alone can answer,
    // and a mutation pass is why. The four isometrics share an elevation and
    // the four side views share zero, so ELEVATION alone still gets SW and
    // FRONT right — they come first in the table; NW does not. And TOP and
    // FRONT share an azimuth, so AZIMUTH alone answers "Top" for Front, which
    // is the case that catches the other half.
    expect(describeView(view({ ...PRESET_VIEWS.nw }), spaceLabel)).toMatch(/^NW Isometric · /);
    expect(describeView(view({ ...PRESET_VIEWS.left }), spaceLabel)).toMatch(/^Left · /);
    expect(describeView(view({ ...PRESET_VIEWS.front }), spaceLabel)).toMatch(/^Front · /);
  });

  it("falls back to angles for a direction that is not a preset", () => {
    expect(describeView(view({ azimuth: 0.4, elevation: 0.2 }), spaceLabel)).toMatch(/^23°\/11° · /);
  });

  it("names the SPACE only when it is not the model", () => {
    // Every view would otherwise carry "· model space", which is true of almost
    // all of them and therefore tells a drafter nothing.
    expect(describeView(view(), spaceLabel)).not.toMatch(/model space/);
    expect(describeView(view({ space: "layout:1" }), spaceLabel)).toMatch(/· Sheet 1$/);
  });
});

describe("the table tells the drawing when it changes", () => {
  it("notifies on save, rename and remove", () => {
    // Without this the panel goes silently stale the moment `VIEW Save` runs
    // from the command line — a surface subscribed to something that never
    // fires, which this project has now found three times.
    const d = new Drawing("d1", "Drawing1");
    let n = 0;
    d.subscribe(() => n++);
    d.views.save(view());
    expect(n).toBe(1);
    d.views.rename("Overall", "Whole");
    expect(n).toBe(2);
    d.views.remove("Whole");
    expect(n).toBe(3);
    // A remove that removed nothing is not a change.
    d.views.remove("Nothing by that name");
    expect(n).toBe(3);
  });
});
