// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { ToolbarEdge } from "./Toolbars";
import { insertionAt } from "./barDrag";
import { toolbarsOnEdge, type ToolbarId } from "./toolbarModel";

/**
 * ⛔⛔ fix/113 (2026-10-31) — the owner: *"i should be able to stack the toolbars
 * next to each other if docked to the top and on top/bottom if docked to the
 * sides. also pick how many rows tall/wide i want the buttons to stack"*.
 *
 *   · Toolbars on one edge share a BAND, side by side along it, and wrap inward
 *     only when they do not fit — the stylesheet's `flex-wrap` (pinned in
 *     `tools/propbarLayout.test.ts`; MEASURED in WebKitGTK, since jsdom lays
 *     nothing out).
 *   · Dragging a grip drops the toolbar at the pointer's place among those there,
 *     with an insertion marker; the order persists.
 *   · Each toolbar's buttons lie in 1–4 rows (top/bottom) or columns (sides).
 *
 * ⚠ jsdom has no layout, so the toolbars' RECTS are injected — what a real band
 * reports — and the arithmetic is the code's own.
 */
const rects = new Map<string, DOMRect>();
const realRect = HTMLElement.prototype.getBoundingClientRect;
beforeAll(() => {
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const r = this.dataset.toolbar ? rects.get(this.dataset.toolbar) : undefined;
    return r ?? realRect.call(this);
  };
});
afterAll(() => {
  HTMLElement.prototype.getBoundingClientRect = realRect;
});
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;

let roots: Root[] = [];
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  rects.clear();
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    toolbarIconSize: initial.toolbarIconSize,
    toolbarLines: initial.toolbarLines,
    toolbarEdgeLines: initial.toolbarEdgeLines,
    toolbarOrder: initial.toolbarOrder,
  });
});

const session = () =>
  new CommandSession(new Drawing("d", "Test"), { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
const mountEdges = (): HTMLElement => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  const s = session();
  act(() =>
    r.render(
      <>
        {(["top", "bottom", "left", "right"] as const).map((e) => (
          <div key={e} data-slot={e}>
            <ToolbarEdge session={s} edge={e} />
          </div>
        ))}
      </>,
    ),
  );
  return host;
};
const on = (shown: Partial<Record<ToolbarId, string>>) =>
  act(() =>
    useSettingsStore.getState().setDrafting({
      showToolbars: true,
      toolbarShown: {
        ...initial.toolbarShown,
        draw: "draw" in shown,
        modify: "modify" in shown,
        annotate: "annotate" in shown,
        structure: "structure" in shown,
        model: "model" in shown,
      },
      toolbarDock: { ...initial.toolbarDock, ...shown } as never,
    }),
  );
const band = (el: HTMLElement, edge: string) => el.querySelectorAll(`[data-slot="${edge}"] .toolbars`);
const inBand = (el: HTMLElement, edge: string) =>
  [...el.querySelectorAll<HTMLElement>(`[data-slot="${edge}"] .toolbars > .toolbar`)].map((t) => t.dataset.toolbar);
const fire = (el: Element, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }));
  });
const drafting = () => useSettingsStore.getState().drafting;

describe("⛔⛔ toolbars on one edge share a band, side by side", () => {
  it("⛔ two toolbars on the TOP render in ONE band, side by side, in the stored order", () => {
    on({ draw: "top", annotate: "top" });
    const el = mountEdges();
    expect(band(el, "top"), "one band container for the edge").toHaveLength(1);
    expect(band(el, "top")[0]!.classList.contains("toolbars-top")).toBe(true);
    expect(inBand(el, "top")).toEqual(["draw", "annotate"]);
    // Each toolbar is a direct child of the ONE band — not a band of its own.
    expect(el.querySelectorAll('[data-slot="top"] .toolbars .toolbars')).toHaveLength(0);
  });

  it("⛔ two on the LEFT, one above the other, each a column", () => {
    on({ modify: "left", model: "left" });
    const el = mountEdges();
    expect(band(el, "left")).toHaveLength(1);
    expect(band(el, "left")[0]!.classList.contains("toolbars-left")).toBe(true);
    expect(inBand(el, "left")).toEqual(["modify", "model"]);
    for (const t of el.querySelectorAll('[data-slot="left"] .toolbar')) expect(t.classList.contains("toolbar-vertical")).toBe(true);
  });

  it("⚠ the BOTTOM no longer reverses its order: left to right, as the top", () => {
    on({ draw: "bottom", modify: "bottom" });
    expect(inBand(mountEdges(), "bottom")).toEqual(["draw", "modify"]);
  });
});

describe("⛔⛔ dragging a grip drops the toolbar at the pointer's place", () => {
  /** Three on the top band: draw 0–200, annotate 200–400, model 400–600, all 0–30 tall. */
  const threeOnTop = () => {
    on({ draw: "top", annotate: "top", model: "top" });
    rects.set("draw", rect(0, 100, 200, 30));
    rects.set("annotate", rect(200, 100, 200, 30));
    rects.set("model", rect(400, 100, 200, 30));
    return mountEdges();
  };

  it("⛔ along its own edge: Draw dragged past Annotate lands after it, shown by a marker, and persists", () => {
    const el = threeOnTop();
    const grip = el.querySelector('.bar-dockgrip[data-bar="toolbar:draw"]')!;
    fire(grip, "pointerdown", 5, 110);
    fire(grip, "pointermove", 20, 110);
    fire(grip, "pointermove", 350, 110);
    const mark = document.querySelector<HTMLElement>(".bar-insertmark");
    expect(mark, "no insertion marker mid-drag").not.toBeNull();
    expect(mark!.dataset.index, "after Annotate: one toolbar before it (Draw itself is not counted)").toBe("1");
    expect(mark!.style.left, "at Annotate's far end").toBe("399px");
    fire(grip, "pointerup", 350, 110);
    expect(toolbarsOnEdge(drafting(), "top")).toEqual(["annotate", "draw", "model"]);
    expect(document.querySelector(".bar-insertmark")).toBeNull();
  });

  it("⛔ onto ANOTHER edge: Model dropped on the left between Modify and Structure", () => {
    on({ draw: "top", model: "top", modify: "left", structure: "left" });
    rects.set("draw", rect(0, 100, 200, 30));
    rects.set("model", rect(200, 100, 200, 30));
    rects.set("modify", rect(0, 140, 30, 200));
    rects.set("structure", rect(0, 340, 30, 200));
    const el = mountEdges();
    const grip = el.querySelector('.bar-dockgrip[data-bar="toolbar:model"]')!;
    fire(grip, "pointerdown", 205, 110);
    fire(grip, "pointermove", 220, 120);
    fire(grip, "pointermove", 10, 350);
    expect(document.querySelector(".bar-dockdrop")?.getAttribute("data-edge")).toBe("left");
    expect(document.querySelector<HTMLElement>(".bar-insertmark")!.dataset.index).toBe("1");
    fire(grip, "pointerup", 10, 350);
    expect(drafting().toolbarDock.model).toBe("left");
    expect(toolbarsOnEdge(drafting(), "left")).toEqual(["modify", "model", "structure"]);
  });

  it("⚠ Escape cancels: neither the edge nor the order moves", () => {
    const el = threeOnTop();
    const grip = el.querySelector('.bar-dockgrip[data-bar="toolbar:draw"]')!;
    fire(grip, "pointerdown", 5, 110);
    fire(grip, "pointermove", 20, 110);
    fire(grip, "pointermove", 550, 110);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector(".bar-insertmark")).toBeNull();
    fire(grip, "pointerup", 550, 110);
    expect(toolbarsOnEdge(drafting(), "top")).toEqual(["draw", "annotate", "model"]);
  });

  it("⚠ docking from a menu or Settings puts it at the END of that edge", () => {
    // ⚠ Draw comes FIRST in the stored order, so landing at the end is a move —
    //   a fixture where it was already last would pass with the rule deleted.
    on({ draw: "top", modify: "left", structure: "left" });
    expect(toolbarsOnEdge(drafting(), "left")).toEqual(["modify", "structure"]);
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting({ toolbarDock: { ...st.drafting.toolbarDock, draw: "left" } });
    });
    expect(toolbarsOnEdge(drafting(), "left")).toEqual(["modify", "structure", "draw"]);
  });

  it("⚠ insertionAt: bands, the pointer's band, and the far end", () => {
    // Two bands on the top: [a b] at y 0–30, [c] at y 30–60.
    const r = [rect(0, 0, 100, 30), rect(100, 0, 100, 30), rect(0, 30, 100, 30)];
    expect(insertionAt(r, "top", 10, 10).index).toBe(0);
    expect(insertionAt(r, "top", 160, 10).index).toBe(2);
    expect(insertionAt(r, "top", 10, 45).index, "the second band starts after both of the first").toBe(2);
    expect(insertionAt(r, "top", 90, 45).index).toBe(3);
    expect(insertionAt(r, "top", 160, 5).marker).toEqual({ x: 199, y: 0, w: 3, h: 30 });
    expect(insertionAt([], "left", 0, 0)).toEqual({ index: 0, marker: null });
  });
});

describe("⛔⛔ rows and columns — per EDGE since fix/121 (per toolbar in fix/113)", () => {
  const menuRow = (label: string) => {
    const row = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")].find(
      (r) => r.querySelector(".context-menu-choices-label")?.textContent === label,
    );
    return row ? [...row.querySelectorAll<HTMLButtonElement>("button")] : null;
  };
  const rightClick = (el: Element) =>
    act(() => {
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 60, button: 2 }));
    });

  it("⛔ Rows 2 on a TOP toolbar: its buttons lie in 2 rows — the label says Rows", () => {
    on({ draw: "top" });
    const el = mountEdges();
    const bar = el.querySelector<HTMLElement>('.toolbar[data-toolbar="draw"]')!;
    rightClick(bar);
    expect(menuRow("Columns"), "a top toolbar says Rows, not Columns").toBeNull();
    const rows = menuRow("Rows")!;
    expect(rows.find((b) => b.getAttribute("aria-checked") === "true")?.textContent).toBe("1");
    act(() => rows.find((b) => b.textContent === "2")!.click());
    expect(drafting().toolbarEdgeLines.top, "fix/121: the TOP edge's count").toBe(2);
    expect(bar.dataset.lines).toBe("2");
    expect(bar.style.getPropertyValue("--toolbar-lines"), "the grid's row count").toBe("2");
  });

  it("⛔ Columns 3 on a LEFT toolbar — the same setting, the label follows the orientation", () => {
    on({ modify: "left" });
    const el = mountEdges();
    const bar = el.querySelector<HTMLElement>('.toolbar[data-toolbar="modify"]')!;
    rightClick(bar);
    expect(menuRow("Rows"), "a side toolbar says Columns").toBeNull();
    act(() => menuRow("Columns")!.find((b) => b.textContent === "3")!.click());
    expect(drafting().toolbarEdgeLines.left, "fix/121: the LEFT edge's count").toBe(3);
    expect(bar.style.getPropertyValue("--toolbar-lines")).toBe("3");
    expect(bar.classList.contains("toolbar-vertical"), "read as COLUMNS by the stylesheet").toBe(true);
  });

  it("⛔ the inner edge: a PLAIN drag adds rows, SHIFT+drag changes the size — and Escape puts rows back", () => {
    on({ draw: "top" });
    const el = mountEdges();
    const grip = el.querySelector('.bar-sizegrip[data-bar="toolbar:draw"]')!;
    expect(grip.getAttribute("data-mode")).toBe("lines");
    expect(grip.getAttribute("title")).toContain("row");
    // Medium: a 22 px button pitch. Two pitches toward the drawing (down, docked top): +2 rows.
    fire(grip, "pointerdown", 100, 30);
    fire(grip, "pointermove", 100, 75);
    fire(grip, "pointerup", 100, 75);
    expect(drafting().toolbarEdgeLines.top).toBe(3);
    expect(drafting().toolbarIconSize, "a plain drag leaves the size alone").toBe("medium");

    fire(grip, "pointerdown", 100, 30, { shiftKey: true });
    fire(grip, "pointermove", 100, 60);
    fire(grip, "pointerup", 100, 60);
    expect(drafting().toolbarIconSize).toBe("large");
    expect(drafting().toolbarEdgeLines.top, "Shift leaves the rows alone").toBe(3);

    // Large now: a 28 px pitch. Two pitches AWAY from the drawing (up): −2 rows, live.
    fire(grip, "pointerdown", 100, 100);
    fire(grip, "pointermove", 100, 44);
    expect(drafting().toolbarEdgeLines.top, "live, as the ribbon's").toBe(1);
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(drafting().toolbarEdgeLines.top, "Escape puts the rows back").toBe(3);
  });

  it("⚠ a side toolbar's inner-edge tooltip says columns", () => {
    on({ modify: "right" });
    const el = mountEdges();
    expect(el.querySelector('.bar-sizegrip[data-bar="toolbar:modify"]')!.getAttribute("title")).toContain("column");
  });
});
