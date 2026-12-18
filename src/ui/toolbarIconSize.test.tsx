// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { mergeSettings } from "../state/settingsPersistence";
import { t } from "../i18n/t";
import { FloatingToolbars, ToolbarEdge } from "./Toolbars";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { write } from "./settings/settingPath";
import { TOOLBAR_ICON_PX, TOOLBAR_IDS, TOOLBAR_SIZES, type ToolbarId } from "./toolbarIds";

/**
 * ⛔⛔ fix/123 (2026-10-31) — ONE toolbar icon size. The owner: *"if you set a size
 * of toolbar icons it would be universal."* Every door — a toolbar's right-click
 * Size row, a floating palette's menu, Settings › Interface, Shift + a toolbar's
 * inner edge — sets the one size, and all five toolbars follow, wherever they are
 * docked or floating. The ribbon and the properties bar keep their own sizes.
 */
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let roots: Root[] = [];
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  document.body.innerHTML = "";
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    toolbarFloat: initial.toolbarFloat,
    toolbarIconSize: initial.toolbarIconSize,
    toolbarLines: initial.toolbarLines,
    toolbarEdgeLines: initial.toolbarEdgeLines,
    toolbarPalette: initial.toolbarPalette,
    toolbarOrder: initial.toolbarOrder,
    ribbonIconSize: initial.ribbonIconSize,
    propBarSize: initial.propBarSize,
  });
});

const mount = (): HTMLElement => {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const r = createRoot(el);
  roots.push(r);
  const s = new CommandSession(new Drawing("d", "Test"), { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  act(() =>
    r.render(
      <>
        {(["top", "bottom", "left", "right"] as const).map((e) => (
          <div key={e} data-slot={e}>
            <ToolbarEdge session={s} edge={e} />
          </div>
        ))}
        <div style={{ position: "relative" }}>
          <FloatingToolbars session={s} />
        </div>
      </>,
    ),
  );
  return el;
};
const drafting = () => useSettingsStore.getState().drafting;
/** All five on: one at each edge, and Model and Structure floating together in one palette. */
const everywhere = () =>
  act(() =>
    useSettingsStore.getState().setDrafting({
      showToolbars: true,
      toolbarShown: {
        draw: true,
        modify: true,
        annotate: true,
        structure: true,
        model: true,
        surfaces: true,
        parametric: true,
        output: true,
        visualize: true,
        cam: true,
      bim: true,
      },
      toolbarDock: {
        ...initial.toolbarDock,
        draw: "top",
        modify: "left",
        annotate: "bottom",
        structure: "float",
        model: "float",
        surfaces: "top",
        parametric: "bottom",
        output: "left",
        visualize: "right",
      },
      toolbarPalette: { ...initial.toolbarPalette, structure: "p", model: "p" },
    }),
  );
const strip = (id: ToolbarId) => document.querySelector<HTMLElement>(`.toolbar[data-toolbar="${id}"]`)!;
/** What each of the five draws: its stored size, its button px, its icon px. */
const drawn = () =>
  TOOLBAR_IDS.map((id) => [strip(id).dataset.size, strip(id).style.getPropertyValue("--toolbar-btn"), strip(id).querySelector("svg")!.getAttribute("width")]);
const all = (size: (typeof TOOLBAR_SIZES)[number]) =>
  TOOLBAR_IDS.map(() => [size, String(TOOLBAR_ICON_PX[size] + 4), String(TOOLBAR_ICON_PX[size])]);
const fire = (el: Element, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }));
  });
const rightClick = (el: Element) => fire(el, "contextmenu", 300, 200, { button: 2 });
const pressSize = (label: string) =>
  act(() => {
    const row = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")].find(
      (r) => r.querySelector(".context-menu-choices-label")?.textContent === t("propBar.menu.size"),
    )!;
    [...row.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === label)!.click();
  });

describe("⛔⛔ one toolbar icon size: every door sets all five", () => {
  it("⛔ the TOP toolbar's Size row → XX-Large: all five follow — the four edges AND the floating palette", () => {
    everywhere();
    mount();
    expect(drawn()).toEqual(all("medium"));
    rightClick(strip("draw"));
    pressSize(t("toolbar.size.xxlarge"));
    expect(drafting().toolbarIconSize).toBe("xxlarge");
    expect(drawn()).toEqual(all("xxlarge"));
  });

  it("⛔ a joined palette's own menu (its title strip) has the Size row, and it sets all five", () => {
    everywhere();
    mount();
    rightClick(document.querySelector(".toolbar-palette-title")!);
    pressSize(t("interface.iconSize.large"));
    expect(drawn()).toEqual(all("large"));
  });

  it("⛔ Settings › Interface: ONE \"Toolbar icon size\" row (five sizes, so a dropdown), and its write sets all five", () => {
    const rows = ALL_SETTING_ROWS.filter((r) => r.key === "toolbarIconSize" || /^toolbarSize\b/.test(r.key));
    expect(rows.map((r) => r.key)).toEqual(["toolbarIconSize"]);
    const c = rows[0]!.control;
    expect(c.kind).toBe("choice");
    if (c.kind === "choice") {
      expect(c.options).toEqual([...TOOLBAR_SIZES]);
      expect(c.segmented, "five do not fit a segmented row").toBeFalsy();
    }
    everywhere();
    mount();
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting(write(st.drafting, "toolbarIconSize", "xlarge"));
    });
    expect(drawn()).toEqual(all("xlarge"));
  });

  it("⛔ Shift + ONE toolbar's inner edge sets all five (live while dragging, too)", () => {
    everywhere();
    const el = mount();
    const grip = el.querySelector('.bar-sizegrip[data-bar="toolbar:modify"]')!; // docked LEFT: toward the drawing is +x
    fire(grip, "pointerdown", 30, 100, { shiftKey: true });
    fire(grip, "pointermove", 78, 100);
    expect(strip("modify").dataset.size, "live preview on the dragged one").toBe("xlarge");
    fire(grip, "pointerup", 78, 100);
    expect(drafting().toolbarIconSize, "Medium + 2 steps").toBe("xlarge");
    expect(drawn()).toEqual(all("xlarge"));
  });

  it("⚠ the ribbon and the properties bar keep their own sizes", () => {
    everywhere();
    mount();
    rightClick(strip("annotate"));
    pressSize(t("toolbar.size.xxlarge"));
    expect(drafting().ribbonIconSize).toBe(initial.ribbonIconSize);
    expect(drafting().propBarSize).toBe(initial.propBarSize);
  });
});

describe("⛔⛔ MIGRATION: per-toolbar sizes → one", () => {
  const d = useSettingsStore.getInitialState().drafting;
  const old = (shown: Partial<Record<ToolbarId, boolean>>, sizes: Record<string, unknown>) => ({
    showToolbars: true,
    toolbarShown: { ...d.toolbarShown, ...shown },
    toolbarSize: sizes,
  });

  it("⛔ the LARGEST among the toolbars SHOWN — a hidden toolbar's larger size does not count", () => {
    const m = mergeSettings(d, old({ draw: true, modify: true }, { draw: "small", modify: "large", annotate: "xxlarge" }));
    expect(m.toolbarIconSize).toBe("large");
    expect((m as unknown as Record<string, unknown>).toolbarSize, "the old field does not survive").toBeUndefined();
  });

  it("⛔ none shown: the largest of all five; an unknown value is ignored; a saved universal size wins", () => {
    expect(mergeSettings(d, old({}, { draw: "small", model: "xlarge", annotate: "huge" })).toolbarIconSize).toBe("xlarge");
    expect(mergeSettings(d, { ...old({ draw: true }, { draw: "xxlarge" }), toolbarIconSize: "small" }).toolbarIconSize).toBe("small");
    expect(mergeSettings(d, {}).toolbarIconSize, "nothing saved: the default").toBe("medium");
    // ⚠ The toolbars ON but the master switch OFF counts as none shown.
    expect(mergeSettings(d, { ...old({ draw: true }, { draw: "small", model: "large" }), showToolbars: false }).toolbarIconSize).toBe("large");
  });

  it("⛔ a RELOAD round-trip keeps the one size", () => {
    const m = mergeSettings(d, old({ draw: true, modify: true }, { draw: "small", modify: "xlarge" }));
    expect(mergeSettings(d, JSON.parse(JSON.stringify(m))).toolbarIconSize).toBe("xlarge");
  });
});
