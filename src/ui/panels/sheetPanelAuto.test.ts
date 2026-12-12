import { describe, expect, it } from "vitest";
import { SheetPanelAuto, type SheetDock } from "./sheetPanelAuto";

/**
 * The Sheet panel opens by itself on a sheet, hides in model space, and a
 * drafter's close on a sheet is remembered (decided 2026-10-06).
 *
 * ⚠ A FAKE dock that behaves like dockview in the one way that matters here:
 * opening and closing REPORT BACK synchronously through `added`/`removed`,
 * exactly as `onDidAddPanel`/`onDidRemovePanel` fire inside `addPanel` and
 * `close` (dockview-core's emitter is synchronous). A fake that did not report
 * back could not tell the controller's own hide from a drafter's close, which
 * is the whole difficulty.
 */
function rig(auto = true, offered = true) {
  const memory = { value: auto, writes: [] as boolean[] };
  let open = false;
  let controller: SheetPanelAuto;
  let rearranging = false;
  const dock: SheetDock = {
    isOpen: () => open,
    open: () => {
      open = true;
      controller.added(rearranging);
    },
    close: () => {
      open = false;
      controller.removed(rearranging);
    },
  };
  controller = new SheetPanelAuto(
    dock,
    {
      get: () => memory.value,
      set: (v) => {
        memory.value = v;
        memory.writes.push(v);
      },
    },
    () => offered,
  );
  return {
    controller,
    memory,
    isOpen: () => open,
    /** The DRAFTER's ✕ or rail click — the dock reports a removal the controller did not make. */
    drafterCloses: () => dock.close(),
    drafterOpens: () => dock.open(),
    rebuild: (f: () => void) => {
      rearranging = true;
      try {
        f();
      } finally {
        rearranging = false;
      }
    },
  };
}

describe("⛔ it opens by itself on a sheet and hides in model space", () => {
  it("opens on a sheet", () => {
    const r = rig();
    r.controller.spaceIs(true);
    expect(r.isOpen()).toBe(true);
  });

  it("hides in model space — and that hide is NOT a close: the next sheet opens it again", () => {
    const r = rig();
    r.controller.spaceIs(true);
    r.controller.spaceIs(false);
    expect(r.isOpen()).toBe(false);
    expect(r.memory.writes, "the controller's own hide must not switch the feature off").toEqual([]);
    r.controller.spaceIs(true);
    expect(r.isOpen()).toBe(true);
  });

  it("a restored layout holding the panel in model space is put away at the first report", () => {
    const r = rig();
    r.drafterOpens();
    r.memory.writes.length = 0;
    r.controller.spaceIs(false);
    expect(r.isOpen()).toBe(false);
    expect(r.memory.value).toBe(true);
  });

  it("is edge-triggered: a repeat report of the same space does nothing", () => {
    const r = rig();
    r.controller.spaceIs(false);
    // Opened by hand in model space, to read what it says there.
    r.drafterOpens();
    r.controller.spaceIs(false);
    expect(r.isOpen(), "a repaint must not whisk away a panel the drafter just opened").toBe(true);
  });
});

describe("⛔⛔ a close on a sheet is REMEMBERED", () => {
  it("closed on a sheet: it stays closed on the next sheet, and the memory says so", () => {
    const r = rig();
    r.controller.spaceIs(true);
    r.drafterCloses();
    expect(r.memory.value).toBe(false);
    r.controller.spaceIs(false);
    r.controller.spaceIs(true);
    expect(r.isOpen()).toBe(false);
  });

  it("opened again by hand, it turns the feature back on", () => {
    const r = rig(false);
    r.controller.spaceIs(true);
    expect(r.isOpen()).toBe(false);
    r.drafterOpens();
    expect(r.memory.value).toBe(true);
    r.controller.spaceIs(false);
    r.controller.spaceIs(true);
    expect(r.isOpen()).toBe(true);
  });

  it("a close in MODEL space says nothing about sheets, and is not remembered", () => {
    const r = rig();
    r.controller.spaceIs(false);
    r.drafterOpens();
    r.drafterCloses();
    expect(r.memory.value).toBe(true);
  });

  it("a workspace rebuild removing and re-adding it is neither a close nor an open", () => {
    const r = rig();
    r.controller.spaceIs(true);
    r.rebuild(() => {
      r.drafterCloses();
      r.drafterOpens();
      r.drafterCloses();
    });
    expect(r.memory.writes).toEqual([]);
  });
});

describe("a panel the build does not offer never opens itself", () => {
  it("stays shut on a sheet when the stage hides it", () => {
    const r = rig(true, false);
    r.controller.spaceIs(true);
    expect(r.isOpen()).toBe(false);
  });
});
