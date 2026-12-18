// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
import { FloatingToolbars, ToolbarEdge } from "./Toolbars";
import { ALL_SETTING_ROWS } from "./settings/settingsSchema";
import { write } from "./settings/settingPath";
import type { ToolbarId } from "./toolbarIds";
import type { StringKey } from "../i18n/catalog";

/**
 * ⛔⛔ fix/123 (2026-10-31) — the toolbars' NAMES beside their grips. The owner:
 * *"on the toolbar there should be a toggle to show the name of each toolbar next
 * to the grab bar"*; *"make sure to test the text in horizontal and vertical
 * modes"*; *"In vertical mode if you have to have 2, 3 or 4 columns set to see the
 * name that is fine"*; *"Don't do name wrap, that will look bad."*
 *
 * ⚠ jsdom has no layout: the side-dock FIT is decided by measuring
 * `scrollWidth` against `clientWidth`, so those are injected here per name — what
 * WebKitGTK reports (the fix/123 report has the measured table). The stylesheet's
 * part (one line, never widening the column) is pinned at the bottom.
 */
/** Injected widths: the name's own text width, and the column it is given. */
const TEXT_W = new Map<string, number>();
let columnW = 0;
const desc = (k: string) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, k) ?? Object.getOwnPropertyDescriptor(Element.prototype, k);
const saved = ["scrollWidth", "clientWidth"].map((k) => [k, desc(k)] as const);
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("toolbar-name") ? (TEXT_W.get(this.textContent ?? "") ?? 40) : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("toolbar-name") ? columnW : 0;
    },
  });
});
afterAll(() => {
  for (const [k, d] of saved) {
    if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  }
});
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
  TEXT_W.clear();
  columnW = 0;
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    toolbarPalette: initial.toolbarPalette,
    toolbarEdgeLines: initial.toolbarEdgeLines,
    toolbarShowNames: initial.toolbarShowNames,
    toolbarIconSize: initial.toolbarIconSize,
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
const set = (d: Partial<ReturnType<typeof useSettingsStore.getState>["drafting"]>) => act(() => useSettingsStore.getState().setDrafting(d));
/** One toolbar on each edge, and one floating. */
const everywhere = (names: boolean) =>
  set({
    showToolbars: true,
    toolbarShown: {
      ...initial.toolbarShown,
      draw: true,
      modify: true,
      annotate: true,
      structure: true,
      model: true,
    },
    toolbarDock: {
      ...initial.toolbarDock,
      draw: "top",
      modify: "bottom",
      annotate: "left",
      structure: "right",
      model: "float",
    },
    toolbarShowNames: names,
  });
const nameOf = (id: ToolbarId) => document.querySelector<HTMLElement>(`.toolbar[data-toolbar="${id}"] .toolbar-name`);
const fire = (el: Element, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }));
  });
const SHORT: Record<ToolbarId, StringKey> = {
  draw: "category.Draw",
  modify: "category.Modify",
  annotate: "category.Annotate",
  structure: "category.Structure",
  model: "category.Model",
  surfaces: "category.Surfaces",
  parametric: "category.Parametric",
  output: "category.Output",
  visualize: "category.Visualize",
  cam: "category.CAM",
  bim: "category.BIM",
};

describe("⛔⛔ the toolbar names toggle", () => {
  it("⛔ OFF by default — today's toolbars are unchanged", () => {
    expect(initial.toolbarShowNames).toBe(false);
    everywhere(false);
    mount();
    expect(document.querySelectorAll(".toolbar-name")).toHaveLength(0);
    expect(document.querySelectorAll(".toolbar-grip-named")).toHaveLength(0);
  });

  it("⛔ ON: every DOCKED toolbar's name, inside its grip — horizontal (top, bottom) and vertical (left, right); the floating one has none (its title strip names it)", () => {
    everywhere(true);
    columnW = 200; // wide enough down the sides
    mount();
    for (const id of ["draw", "modify", "annotate", "structure"] as const) {
      const n = nameOf(id);
      expect(n, id).not.toBeNull();
      expect(n!.textContent, id).toBe(t(SHORT[id]));
      expect(n!.closest(".bar-dockgrip.toolbar-grip-named"), `${id}: the name is part of the grip`).not.toBeNull();
    }
    // Orientation: the side docks' grips are the VERTICAL ones.
    expect(nameOf("draw")!.closest(".bar-dockgrip-vertical")).toBeNull();
    expect(nameOf("modify")!.closest(".bar-dockgrip-vertical")).toBeNull();
    expect(nameOf("annotate")!.closest(".bar-dockgrip-vertical")).not.toBeNull();
    expect(nameOf("structure")!.closest(".bar-dockgrip-vertical")).not.toBeNull();
    // Floating: no name beside the title strip.
    expect(nameOf("model")).toBeNull();
    expect(document.querySelector(".toolbar-palette .toolbar-name")).toBeNull();
  });

  it("⛔ horizontal docks always show the name (the toolbar widens for it); a side dock shows it only when the WHOLE name fits — hidden otherwise, never cut", () => {
    everywhere(true);
    TEXT_W.set(t("category.Annotate"), 52);
    TEXT_W.set(t("category.Structure"), 50);
    TEXT_W.set(t("category.Draw"), 900); // horizontal: no measuring at all
    columnW = 26; // one Medium column
    mount();
    expect(nameOf("draw")!.dataset.fits).toBe("true");
    expect(nameOf("annotate")!.dataset.fits, "one column: too narrow").toBe("false");
    expect(nameOf("structure")!.dataset.fits).toBe("false");
    // Two columns: the side edges' count is the doors' own — the left edge to 2.
    columnW = 51;
    set({ toolbarEdgeLines: { ...initial.toolbarEdgeLines, left: 2, right: 2 } });
    expect(nameOf("annotate")!.dataset.fits, "52 > 51: still hidden").toBe("false");
    expect(nameOf("structure")!.dataset.fits, "50 ≤ 51: shown").toBe("true");
    columnW = 77;
    set({ toolbarEdgeLines: { ...initial.toolbarEdgeLines, left: 3, right: 3 } });
    expect(nameOf("annotate")!.dataset.fits, "three columns").toBe("true");
  });

  it("⛔ the grip's hint carries the FULL name, so a hidden name is never lost", () => {
    everywhere(true);
    columnW = 10;
    mount();
    const grip = nameOf("annotate")!.closest<HTMLElement>(".bar-dockgrip")!;
    expect(grip.title).toBe(t("toolbar.grip.named", { name: t("category.Annotate"), tip: t("chrome.dockGrip.tipToolbar") }));
  });

  it("⛔ the name IS the handle: a drag starting on it docks the toolbar; a right-click on it opens the toolbar's menu", () => {
    everywhere(true);
    columnW = 200;
    mount();
    const n = nameOf("draw")!;
    fire(n, "pointerdown", 20, 10);
    fire(n, "pointermove", 40, 30);
    fire(n, "pointermove", 1010, 400);
    fire(n, "pointerup", 1010, 400);
    expect(useSettingsStore.getState().drafting.toolbarDock.draw, "dragged by its name to the right edge").toBe("right");
    fire(nameOf("modify")!, "contextmenu", 300, 200, { button: 2 });
    const labels = [...document.querySelectorAll(".context-menu .context-menu-choices-label")].map((x) => x.textContent);
    expect(labels).toContain(t("interface.ribbonDock.label"));
    expect(labels).toContain(t("toolbar.menu.names"));
  });

  it("⛔ doors: the toolbar menu's \"Toolbar names\" row and Settings › Interface's toggle — ONE setting for all", () => {
    everywhere(false);
    mount();
    fire(document.querySelector('.toolbar[data-toolbar="draw"]')!, "contextmenu", 300, 200, { button: 2 });
    act(() => {
      const row = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")].find(
        (r) => r.querySelector(".context-menu-choices-label")?.textContent === t("toolbar.menu.names"),
      )!;
      [...row.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === t("propBar.menu.on"))!.click();
    });
    expect(useSettingsStore.getState().drafting.toolbarShowNames).toBe(true);
    expect(document.querySelectorAll(".toolbar-name").length, "every docked toolbar at once").toBe(4);

    const row = ALL_SETTING_ROWS.find((r) => r.key === "toolbarShowNames")!;
    expect(row.control.kind).toBe("toggle");
    act(() => {
      const st = useSettingsStore.getState();
      st.setDrafting(write(st.drafting, "toolbarShowNames", false));
    });
    expect(document.querySelectorAll(".toolbar-name")).toHaveLength(0);
  });

  it("⚠ the name scales with the icon size (Small … XX-Large)", () => {
    everywhere(true);
    columnW = 200;
    mount();
    const px = () => document.querySelector<HTMLElement>('.toolbar[data-toolbar="draw"]')!.style.getPropertyValue("--toolbar-name-px");
    expect(px()).toBe("11");
    set({ toolbarIconSize: "small" });
    expect(px()).toBe("10");
    set({ toolbarIconSize: "xxlarge" });
    expect(px()).toBe("16");
  });
});

describe("⛔ the stylesheet: one line in EVERY orientation, never widening a side column", () => {
  const css = (readFileSync("src/theme/tokens.css", "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (sel: string) => {
    const at = css.indexOf(`\n${sel} {`);
    expect(at, `no rule ${sel}`).toBeGreaterThan(-1);
    return css.slice(at, css.indexOf("}", at));
  };

  it("⛔ horizontal: the name is single-line, beside the dots (a row)", () => {
    expect(rule(".toolbar-name")).toMatch(/white-space:\s*nowrap/);
    expect(rule(".bar-dockgrip.toolbar-grip-named")).toMatch(/display:\s*flex/);
    expect(rule(".bar-dockgrip.toolbar-grip-named")).not.toMatch(/flex-direction:\s*column/);
  });

  it("⛔ vertical: under the dots (a column), still single-line, and it adds NOTHING to the column's width", () => {
    expect(rule(".bar-dockgrip-vertical.toolbar-grip-named")).toMatch(/flex-direction:\s*column/);
    const v = rule(".bar-dockgrip-vertical .toolbar-name");
    expect(v).toMatch(/width:\s*0;/);
    expect(v).toMatch(/min-width:\s*100%/);
    expect(v).toMatch(/overflow:\s*hidden/);
    // Nothing anywhere lets the name wrap or ellipsise.
    expect(css).not.toMatch(/\.toolbar-name[^{]*\{[^}]*white-space:\s*(normal|pre-wrap|break-spaces)/);
    expect(css).not.toMatch(/\.toolbar-name[^{]*\{[^}]*text-overflow:\s*ellipsis/);
    // A name that does not fit is HIDDEN, and one being measured takes no paint.
    expect(rule('.toolbar-name[data-fits="false"]')).toMatch(/display:\s*none/);
    expect(rule('.toolbar-name[data-fits="measuring"]')).toMatch(/visibility:\s*hidden/);
  });

  it("⚠ the dots stay where the plain grip's were (fix/121's alignment): the named grip keeps the grip's margin", () => {
    expect(rule(".bar-dockgrip.toolbar-grip-named")).not.toMatch(/margin/);
    expect(rule(".bar-dockgrip.toolbar-grip-named::before")).toMatch(/width:\s*calc\(10px \* var\(--ui-scale\)\)/);
  });
});
