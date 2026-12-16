// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
import { FloatingToolbars, ToolbarEdge, toolbarToggleItems } from "./Toolbars";
import { Ribbon } from "./Ribbon";
import { PropertiesBar } from "./PropertiesBar";

/**
 * ⛔⛔ fix/123 (2026-10-31) — each surface's right-click menu lists ONLY that
 * surface's own options. The owner: *"right clicking on non toolbar items
 * shouldn't bring up toolbar items. the blank space on the toolbar should bring
 * up toolbar right click options. like right clicking on ribbon should bring up
 * ribbon options. right click on activity bar should bring up activity bar
 * options, etc."*
 *
 * This INVERTS fix/116's "the same toolbar rows on every surface": the five
 * toolbar On/Off rows (`toolbarToggleItems`, still the ONE builder) belong to the
 * TOOLBARS — a toolbar anywhere on it (blank space, grip), and a floating
 * palette's title strip — and to no other surface. With no toolbar shown, one is
 * turned on from Window ▸ Toolbars, Settings › Interface or `TOOLBAR <name>`.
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
    toolbarPalette: initial.toolbarPalette,
    toolbarOrder: initial.toolbarOrder,
  });
});

const session = () =>
  new CommandSession(new Drawing("d", "Test"), { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
const mount = (node: React.ReactNode): HTMLElement => {
  const el = document.createElement("div");
  document.body.appendChild(el);
  const r = createRoot(el);
  roots.push(r);
  act(() => r.render(node));
  return el;
};
const rightClick = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 200, button: 2 }));
  });
const close = () => act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
/** The toolbar rows' labels as the ONE builder makes them. */
const ROWS = () => toolbarToggleItems().map((i) => String(i.label));
/** Which of those rows the open menu shows. */
const toolbarRowsShown = () => {
  const m = document.querySelector(".context-menu");
  expect(m, "no menu opened at all").not.toBeNull();
  const labels = [...m!.querySelectorAll(".context-menu-choices-label")].map((x) => x.textContent ?? "");
  return labels.filter((l) => ROWS().includes(l));
};
const on = () =>
  act(() =>
    useSettingsStore.getState().setDrafting({
      showToolbars: true,
      toolbarShown: {
        ...initial.toolbarShown,
        draw: true,
        modify: false,
        annotate: false,
        structure: true,
        model: true,
      },
      toolbarDock: { ...initial.toolbarDock, draw: "top", structure: "float", model: "float" },
      toolbarPalette: { ...initial.toolbarPalette, structure: "p", model: "p" },
    }),
  );

describe("⛔⛔ the five toolbar rows are on TOOLBAR surfaces and no others", () => {
  it("⛔ a toolbar's blank space, its grip and a button all open the toolbar's menu, with the five rows", () => {
    on();
    const s = session();
    const el = mount(<div data-slot="top"><ToolbarEdge session={s} edge="top" /></div>);
    const bar = el.querySelector<HTMLElement>('.toolbar[data-toolbar="draw"]')!;
    for (const [where, target] of [
      ["blank space", bar],
      ["grip", bar.querySelector(".bar-dockgrip")!],
      ["a button", bar.querySelector(".toolbar-btn")!],
    ] as const) {
      rightClick(target);
      expect(toolbarRowsShown(), where).toEqual(ROWS());
      close();
    }
  });

  it("⛔ the band's BLANK space (beside the last toolbar) is a toolbar surface: the five rows, and the band's Size and Rows", () => {
    on();
    act(() => {
      const st = useSettingsStore.getState();
      // ⚠ Annotate's SAVED place is the right edge, so landing on the top is the rule at work.
      st.setDrafting({ toolbarShown: { ...st.drafting.toolbarShown, modify: true }, toolbarDock: { ...st.drafting.toolbarDock, modify: "top", annotate: "right" } });
    });
    const el = mount(<div data-slot="top"><ToolbarEdge session={session()} edge="top" /></div>);
    rightClick(el.querySelector(".toolbars-top")!);
    expect(toolbarRowsShown()).toEqual(ROWS());
    const labels = [...document.querySelectorAll(".context-menu .context-menu-choices-label")].map((x) => x.textContent);
    expect(labels).toContain(t("propBar.menu.size"));
    expect(labels).toContain(t("toolbar.menu.rows"));
    expect(labels, "no one toolbar's Dock on the band's menu").not.toContain(t("interface.ribbonDock.label"));
    // A toolbar turned on from the band lands at the END of this edge.
    act(() => {
      const row = [...document.querySelectorAll<HTMLElement>(".context-menu .context-menu-choices")].find(
        (r) => r.querySelector(".context-menu-choices-label")?.textContent === t("toolbar.name.annotate"),
      )!;
      [...row.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === t("propBar.menu.on"))!.click();
    });
    const d = useSettingsStore.getState().drafting;
    expect(d.toolbarDock.annotate).toBe("top");
    expect(d.toolbarOrder.filter((x) => ["draw", "modify", "annotate"].includes(x)).slice(-1)).toEqual(["annotate"]);
  });

  it("⛔ a floating palette's title strip is a toolbar surface: the five rows", () => {
    on();
    mount(<div style={{ position: "relative" }}><FloatingToolbars session={session()} /></div>);
    rightClick(document.querySelector(".toolbar-palette-title")!);
    expect(toolbarRowsShown()).toEqual(ROWS());
  });

  it("⛔ the RIBBON's menu is the ribbon's: its own rows, none of the toolbars'", () => {
    on();
    const el = mount(<Ribbon session={session()} />);
    rightClick(el.querySelector(".ribbon-tabs")!);
    expect(toolbarRowsShown()).toEqual([]);
    const labels = [...document.querySelectorAll(".context-menu .context-menu-choices-label")].map((x) => x.textContent);
    expect(labels, "the ribbon's own rows are still there").toContain(t("interface.ribbonIconSize.label"));
  });

  it("⛔ the PROPERTIES BAR's menu is the bar's: its own rows, none of the toolbars'", () => {
    on();
    const el = mount(<PropertiesBar drawing={new Drawing("p", "P")} session={null} />);
    rightClick(el.querySelector(".propbar-scope")!);
    expect(toolbarRowsShown()).toEqual([]);
    const labels = [...document.querySelectorAll(".context-menu .context-menu-choices-label")].map((x) => x.textContent);
    expect(labels).toContain(t("propBar.menu.size"));
    expect(labels).toContain(t("propBar.showAll"));
  });
});

/**
 * ⚠ The source half: the builder is CALLED only from the toolbars. (fix/124, the
 * other half of the same ruling, removed it from the rail, the floating windows
 * and the panel tabs; this branch was rebased onto it, so no caller is pending.)
 */

describe("⛔ the toolbar rows' ONE builder is called from the toolbars only", () => {
  // ⚠ Relative to the repository root (vitest's cwd): under jsdom `import.meta.url`
  //   is not a file URL, and resolving it read `/src/ui`.
  const ROOT = "src";
  const walk = (dir: string, out: string[] = []): string[] => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p, out);
      else if (/\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p)) out.push(p);
    }
    return out;
  };
  const callers = () =>
    walk(`${ROOT}/ui`)
      .filter((p) =>
        /toolbarToggleItems\(/.test((readFileSync(p, "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")),
      )
      .map((p) => p.slice(ROOT.length + 1))
      .sort();

  it("⛔ no caller outside Toolbars.tsx — the ribbon and the properties bar first of all", () => {
    const found = callers();
    expect(found, "the walk found the builder's home").toContain("ui/Toolbars.tsx");
    expect(found).not.toContain("ui/Ribbon.tsx");
    expect(found).not.toContain("ui/PropertiesBar.tsx");
    expect(found, "Toolbars.tsx only — every other surface lists its own options").toEqual(["ui/Toolbars.tsx"]);
  });
});
