// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync } from "node:fs";
import { createRoot, type Root } from "react-dom/client";
import type { DockviewApi } from "dockview";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { bus } from "../ipc/bus";
import { t } from "../i18n/t";
import { VISIBLE_PANELS } from "../commands/panels";
import { CORNER3D_DEFAULT } from "./corner3dSize";
import { ActivityBar } from "./panels/ActivityBar";
import { FloatingWindow } from "./FloatingWindow";
import { GraphWindow } from "./GraphWindow";
import { Corner3DPane } from "./Corner3D";
import { ToolbarEdge, toolbarToggleItems } from "./Toolbars";
import { panelShownLabel } from "./shellText";

/**
 * ⛔⛔ fix/116 (2026-10-31) — the owner: *"you should also give the activity bar
 * and popout window similar right click menu to the toolbar etc"*.
 *
 *   · The ACTIVITY BAR: a right-click anywhere on the rail opens one menu in the
 *     bars' style — the rail's own row and the bars-and-toolbars block; on a
 *     panel's button, that panel's Closed / Open on top (and the node graph's
 *     window, which was that button's whole menu before).
 *   · Every FLOATING WINDOW's title strip — the node-graph window, Publish, and
 *     §16.5's corner 3D window: its Position row where it has other places,
 *     Reset, Close, and the same block. The contents keep their own right-click.
 *   · ONE helper for the block (`toolbarToggleItems`), asserted the same on
 *     every surface.
 *
 * ⚠ The heavy contents are stubbed — the graph canvas and three.js do not run
 * in jsdom, and the menus are on the frames, not in them.
 */
vi.mock("./GraphPane", () => ({
  GraphPane: () => (
    <div
      data-graph-content
      onContextMenu={(e) => {
        e.preventDefault();
        (globalThis as { __contentMenus?: number }).__contentMenus =
          ((globalThis as { __contentMenus?: number }).__contentMenus ?? 0) + 1;
      }}
    />
  ),
}));
vi.mock("./GraphCodeTab", () => ({ GraphCodeTab: () => null }));
vi.mock("./View3D", () => ({ View3D: () => <div data-view3d /> }));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let roots: Root[] = [];
const offs: Array<() => void> = [];
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  offs.splice(0).forEach((o) => o());
  document.body.innerHTML = "";
  (globalThis as { __contentMenus?: number }).__contentMenus = 0;
  useSettingsStore.getState().setDrafting({
    showActivityBar: initial.showActivityBar,
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
    graphWindow: undefined,
    publishWindow: undefined,
    corner3dWidth: initial.corner3dWidth,
    corner3dHeight: initial.corner3dHeight,
  });
});

const drawing = new Drawing("d1", "Test");
const session = () => {
  const s = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  const ran: string[] = [];
  s.run = ((def: { id: string }) => {
    ran.push(def.id);
    return Promise.resolve();
  }) as never;
  return { s, ran };
};
const mount = (node: React.ReactNode): HTMLElement => {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  act(() => r.render(node));
  return host;
};
/** A dockview stand-in: which panels are open. */
const fakeApi = (open: string[]) => ({ getPanel: (id: string) => (open.includes(id) ? { id } : undefined) }) as unknown as DockviewApi;
const heard = <K extends "panel:close" | "panel:show" | "graph:window" | "pane:mode">(type: K) => {
  const got: unknown[] = [];
  offs.push(bus.on(type, (e) => got.push(e)));
  return got;
};
const rightClick = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 200, button: 2 }));
  });
const menu = () => document.querySelector<HTMLElement>(".context-menu");
/** Every row of the open menu, as label → its segments (or [] for a plain item). */
const rows = (): Array<{ label: string; segs: string[]; lit: string[] }> => {
  const m = menu();
  expect(m, "no menu open").not.toBeNull();
  return [...m!.querySelectorAll<HTMLElement>(".context-menu-choices, [role='menuitem']")]
    .filter((el) => !el.closest(".context-menu-choices") || el.classList.contains("context-menu-choices"))
    .map((el) => {
      if (el.classList.contains("context-menu-choices")) {
        const b = [...el.querySelectorAll<HTMLButtonElement>("button")];
        return {
          label: el.querySelector(".context-menu-choices-label")?.textContent ?? "",
          segs: b.map((x) => x.textContent ?? ""),
          lit: b.filter((x) => x.getAttribute("aria-checked") === "true").map((x) => x.textContent ?? ""),
        };
      }
      return { label: el.textContent ?? "", segs: [], lit: [] };
    });
};
const row = (label: string) => {
  const m = menu()!;
  const r = [...m.querySelectorAll<HTMLElement>(".context-menu-choices")].find(
    (x) => x.querySelector(".context-menu-choices-label")?.textContent === label,
  );
  expect(r, `no ${label} row`).toBeDefined();
  return [...r!.querySelectorAll<HTMLButtonElement>("button")];
};
const press = (label: string, seg: string) => act(() => row(label).find((b) => b.textContent === seg)!.click());
/** A plain menu item acts on its PRESS (`ContextMenu`), and the menu closes. */
const choose = (label: string) => {
  const b = [...menu()!.querySelectorAll<HTMLElement>("[role='menuitem']")].find((x) => x.textContent === label);
  expect(b, `no ${label} item`).toBeDefined();
  act(() => {
    b!.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
  });
};

/** The bars-and-toolbars block as the ONE helper builds it — what every surface must show. */
const BLOCK = () => toolbarToggleItems().map((i) => ({ label: i.label as string, segs: (i.choices ?? []).map((c) => c.label) }));
const blockIn = () => {
  const names = new Set(BLOCK().map((b) => b.label));
  return rows()
    .filter((r) => names.has(r.label))
    .map((r) => ({ label: r.label, segs: r.segs }));
};

describe("⛔⛔ the activity bar's right-click menu", () => {
  it("⛔ anywhere on the rail: its OWN rows only — on/off and Position, no toolbar rows", () => {
    const { s } = session();
    const el = mount(<ActivityBar api={fakeApi([])} session={s} />);
    rightClick(el.querySelector(".activitybar")!);
    const r = rows();
    expect(r[0]!.label, "the rail's own row first").toBe(t("interface.showActivityBar.label"));
    expect(r[0]!.lit).toEqual([t("propBar.menu.on")]);
    // ⛔ fix/124: then where it sits — Left / Right / Top / Bottom, the current one lit.
    expect(r[1]!.label).toBe(t("window.menu.position"));
    expect(r[1]!.lit).toEqual([t("interface.dock.left")]);
    expect(r[2]!.label).toBe(t("activityBar.showAllPanels"));
    expect(r[2]!.lit).toEqual([t("propBar.menu.off")]);
    // ⛔ The owner's ruling (2026-10-31): no toolbar rows on the rail's menu.
    expect(blockIn()).toEqual([]);
    expect(r).toHaveLength(3);
  });

  it("⛔ its own row hides the rail", () => {
    const { s } = session();
    const el = mount(<ActivityBar api={fakeApi([])} session={s} />);
    rightClick(el.querySelector(".activitybar")!);
    press(t("interface.showActivityBar.label"), t("propBar.menu.off"));
    expect(useSettingsStore.getState().drafting.showActivityBar).toBe(false);
  });

  it("⛔ on a panel's button: that panel's Closed / Open on top — Closed closes through the shell, never toggles", () => {
    const { s, ran } = session();
    const layers = VISIBLE_PANELS.find((p) => p.id === "layers")!;
    const closes = heard("panel:close");
    const el = mount(<ActivityBar api={fakeApi(["layers"])} session={s} />);
    rightClick(el.querySelector('[data-panel="layers"]')!);
    const r = rows();
    expect(r[0]!.label).toBe(panelShownLabel(layers));
    expect(r[0]!.segs).toEqual([t("rail.menu.closed"), t("rail.menu.open")]);
    expect(r[0]!.lit, "Layers is open").toEqual([t("rail.menu.open")]);
    expect(r[1]!.label, "then the rail's own row").toBe(t("interface.showActivityBar.label"));
    expect(blockIn(), "no toolbar rows").toEqual([]);
    press(panelShownLabel(layers), t("rail.menu.closed"));
    expect(closes).toEqual(["layers"]);
    expect(ran, "Closed runs no toggle").toEqual([]);
  });

  it("⛔ a CLOSED panel's Open runs its own command — the button's door", () => {
    const { s, ran } = session();
    const props = VISIBLE_PANELS.find((p) => p.id === "properties")!;
    const el = mount(<ActivityBar api={fakeApi([])} session={s} />);
    rightClick(el.querySelector('[data-panel="properties"]')!);
    expect(rows()[0]!.lit).toEqual([t("rail.menu.closed")]);
    press(panelShownLabel(props), t("rail.menu.open"));
    expect(ran).toEqual(["panel.properties"]);
  });

  it("⛔ the node graph: its panel row AND its window row — the previous choice, folded in, still runs NODEWINDOW", () => {
    const { s, ran } = session();
    const graph = VISIBLE_PANELS.find((p) => p.id === "nodegraph")!;
    const el = mount(<ActivityBar api={fakeApi([])} session={s} />);
    rightClick(el.querySelector('[data-panel="nodegraph"]')!);
    const r = rows();
    expect(r[0]!.label).toBe(panelShownLabel(graph));
    expect(r[1]!.label).toBe(t("menuItem.graph.nodeWindow"));
    expect(r[1]!.lit, "the window is not open").toEqual([t("propBar.menu.off")]);
    press(t("menuItem.graph.nodeWindow"), t("propBar.menu.on"));
    expect(ran).toEqual(["graph.nodeWindow"]);
    // …and the row reads the window's state, filtered to THIS drawing.
    expect(menu(), "a choice closes the menu").toBeNull();
    act(() => bus.emit("graph:window", { documentId: s.currentDrawing().id, open: true }));
    rightClick(el.querySelector('[data-panel="nodegraph"]')!);
    expect(row(t("menuItem.graph.nodeWindow")).filter((b) => b.getAttribute("aria-checked") === "true").map((b) => b.textContent)).toEqual([
      t("propBar.menu.on"),
    ]);
  });

  it("⚠ a panel's LEFT click is unchanged: it runs the panel's command", () => {
    const { s, ran } = session();
    const el = mount(<ActivityBar api={fakeApi([])} session={s} />);
    act(() => el.querySelector<HTMLButtonElement>('[data-panel="layers"]')!.click());
    expect(ran).toEqual(["panel.layers"]);
  });
});

describe("⛔⛔ a floating window's title strip has the same menu", () => {
  it("⛔ FloatingWindow: Position (current lit), Reset, Close — and nothing else; Reset and Close call through", () => {
    let resets = 0;
    let closes = 0;
    let went = "";
    const el = mount(
      <FloatingWindow
        title="W"
        box={{ x: 10, y: 10, width: 300, height: 200 }}
        onChange={() => {}}
        onClose={() => closes++}
        onReset={() => resets++}
        places={[
          { key: "window.menu.place.window", current: true, go: () => (went = "window") },
          { key: "window.menu.place.panel", current: false, go: () => (went = "panel") },
        ]}
      >
        <div data-content />
      </FloatingWindow>,
    );
    void el;
    const title = document.querySelector("[data-window-title]")!;
    rightClick(title);
    const r = rows();
    expect(r[0]!.label).toBe(t("window.menu.position"));
    expect(r[0]!.segs).toEqual([t("window.menu.place.window"), t("window.menu.place.panel")]);
    expect(r[0]!.lit).toEqual([t("window.menu.place.window")]);
    expect(r[1]!.label).toBe(t("window.menu.reset"));
    expect(r[2]!.label).toBe(t("window.aria.close"));
    // ⛔ The owner's ruling (2026-10-31): a window's menu has no toolbar rows.
    expect(r).toHaveLength(3);
    press(t("window.menu.position"), t("window.menu.place.panel"));
    expect(went).toBe("panel");
    rightClick(title);
    choose(t("window.menu.reset"));
    expect(resets).toBe(1);
    rightClick(title);
    choose(t("window.aria.close"));
    expect(closes).toBe(1);
  });

  it("⛔ the node-graph window: Window / This pane / Docked panel; Reset puts the box back; Close closes", () => {
    const { s } = session();
    useSettingsStore.getState().setDrafting({ graphWindow: { x: 400, y: 300, width: 700, height: 500 } });
    let closed = 0;
    const win = heard("graph:window");
    const modes = heard("pane:mode");
    const shows = heard("panel:show");
    mount(<GraphWindow drawing={drawing} session={s} onClose={() => closed++} />);
    const title = document.querySelector("[data-window-title]")!;
    rightClick(title);
    expect(row(t("window.menu.position")).map((b) => b.textContent)).toEqual([
      t("window.menu.place.window"),
      t("window.menu.place.pane"),
      t("window.menu.place.panel"),
    ]);
    choose(t("window.menu.reset"));
    expect(useSettingsStore.getState().drafting.graphWindow, "the stored box is gone — the default").toBeUndefined();
    rightClick(title);
    press(t("window.menu.position"), t("window.menu.place.pane"));
    expect(win).toEqual([{ documentId: drawing.id, open: false }]);
    expect(modes).toEqual([{ documentId: drawing.id, mode: "graph" }]);
    rightClick(title);
    press(t("window.menu.position"), t("window.menu.place.panel"));
    expect(shows).toEqual(["nodegraph"]);
    rightClick(title);
    choose(t("window.aria.close"));
    expect(closed).toBe(1);
  });

  it("⛔ the contents keep their OWN right-click: no window menu from inside", () => {
    const { s } = session();
    mount(<GraphWindow drawing={drawing} session={s} onClose={() => {}} />);
    rightClick(document.querySelector("[data-graph-content]")!);
    expect((globalThis as { __contentMenus?: number }).__contentMenus, "the content's own handler ran").toBe(1);
    expect(menu(), "and no window menu opened").toBeNull();
  });

  it("⚠ a RIGHT press on the strip is not a move", () => {
    const changes: unknown[] = [];
    mount(
      <FloatingWindow title="W" box={{ x: 10, y: 10, width: 300, height: 200 }} onChange={(b) => changes.push(b)} onClose={() => {}} onReset={() => {}}>
        <div />
      </FloatingWindow>,
    );
    const title = document.querySelector<HTMLElement>("[data-window-title]")!;
    // ⚠ jsdom has no pointer capture; without these the move would THROW and a
    //   right press would pass for the wrong reason.
    title.setPointerCapture = () => {};
    title.releasePointerCapture = () => {};
    const drag = (button: number) => {
      for (const [type, x] of [["pointerdown", 50], ["pointermove", 150], ["pointerup", 150]] as const)
        act(() => {
          title.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 20, button }));
        });
    };
    drag(2);
    expect(changes, "a right press moved nothing").toEqual([]);
    // The control: the same gesture with the LEFT button does move it.
    drag(0);
    expect(changes, "a left drag moves it — the instrument works").toHaveLength(1);
  });

  it("⛔ the corner 3D window: Corner / This pane, Reset size, Close", () => {
    const { s } = session();
    useSettingsStore.getState().setDrafting({ corner3dWidth: 600, corner3dHeight: 500 });
    let closed = 0;
    const modes = heard("pane:mode");
    mount(<Corner3DPane drawing={drawing} session={s} onClose={() => closed++} />);
    const title = document.querySelector("[data-window-title]")!;
    rightClick(title);
    const r = rows();
    expect(r[0]!.segs).toEqual([t("window.menu.place.corner"), t("window.menu.place.pane")]);
    expect(r[0]!.lit).toEqual([t("window.menu.place.corner")]);
    expect(r[1]!.label).toBe(t("window.menu.resetSize"));
    expect(blockIn(), "no toolbar rows").toEqual([]);
    choose(t("window.menu.resetSize"));
    const d = useSettingsStore.getState().drafting;
    expect([d.corner3dWidth, d.corner3dHeight]).toEqual([CORNER3D_DEFAULT.width, CORNER3D_DEFAULT.height]);
    rightClick(title);
    press(t("window.menu.position"), t("window.menu.place.pane"));
    expect(closed, "the corner closes").toBe(1);
    expect(modes).toEqual([{ documentId: drawing.id, mode: "3d" }]);
  });

  // ⛔ fix/122 REVERSED this (the owner's ruling): ~~a right-click on the corner
  //   window's 3D view opens no window menu~~. Empty space anywhere in a window
  //   opens the window's menu; only something with a menu of its own keeps it.
  //   `windowBodyMenus.test.tsx` holds the new rule.
  it("⛔ fix/122: a right-click on the corner window's 3D VIEW, which nothing there claims, opens the window menu", () => {
    const { s } = session();
    mount(<Corner3DPane drawing={drawing} session={s} onClose={() => {}} />);
    rightClick(document.querySelector("[data-view3d]")!);
    expect(rows()[0]!.segs).toEqual([t("window.menu.place.corner"), t("window.menu.place.pane")]);
  });
});

describe("⛔⛔ ONE bars-and-toolbars block, the same rows on every surface", () => {
  // ⛔ The owner's ruling (2026-10-31) took the rail and the windows OFF this list: a
  //   surface's menu lists only its own options. The bars' half is the fix/123 work's.
  it("⛔ ribbon, properties bar and a toolbar all show exactly the helper's rows", () => {
    act(() => useSettingsStore.getState().setDrafting({ showToolbars: true, toolbarShown: { ...initial.toolbarShown, draw: true, model: true } }));
    const { s } = session();
    const surfaces: Array<[string, () => Element]> = [
      // ⚠ fix/123: the ribbon and the properties bar are NOT toolbar surfaces any
      //   more — `toolbarRowsOnlyOnToolbars.test.tsx` asserts they show none.
      ["toolbar", () => mount(<div data-slot="top"><ToolbarEdge session={s} edge="top" /></div>).querySelector('.toolbar[data-toolbar="draw"]')!],
    ];
    const expected = BLOCK();
    // ⚠ Lit state too: Draw and Model on, the rest off, on every surface alike.
    expect(expected.map((b) => b.label)).toHaveLength(11);
    for (const [name, target] of surfaces) {
      const el = target();
      rightClick(el);
      expect(blockIn(), `${name}: the block`).toEqual(expected);
      const lit = rows()
        .filter((r) => expected.some((b) => b.label === r.label))
        .map((r) => r.lit[0]);
      expect(lit, `${name}: what is on`).toEqual([
        t("propBar.menu.on"),
        t("propBar.menu.off"),
        t("propBar.menu.off"),
        t("propBar.menu.off"),
        t("propBar.menu.on"),
        t("propBar.menu.off"),
        t("propBar.menu.off"),
        t("propBar.menu.off"),
        t("propBar.menu.off"),
        t("propBar.menu.off"),
        t("propBar.menu.off"),
      ]);
      act(() => roots.forEach((r) => r.unmount()));
      roots = [];
      document.body.innerHTML = "";
    }
  });

  it("⛔ no surface keeps a SECOND list: each builds its block by calling the helper, and none names the toolbars itself", () => {
    const files = [
      "src/ui/Toolbars.tsx",
    ];
    for (const f of files) {
      const src = (readFileSync(f, "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      // ⚠ fix/121: a toolbar's own menu passes ITSELF (`toolbarToggleItems(id)`) so a
      //   toolbar turned on from it lands beside it — still the one helper.
      expect(/toolbarToggleItems\((id)?\)/.test(src), `${f} calls the helper`).toBe(true);
      if (f !== "src/ui/Toolbars.tsx") expect(/toolbar\.name\.|TOOLBAR_IDS|TOOLBAR_DEFS/.test(src), `${f} lists no toolbars of its own`).toBe(false);
    }
  });
});

describe("⛔⛔ the owner's ruling (2026-10-31): a menu lists only its OWN surface's options", () => {
  /**
   * *"right clicking on non toolbar items shouldn't bring up toolbar items … right
   * click on activity bar should bring up activity bar options, etc."* The rail, the
   * docked panels' menu and every floating window (the node graph's, Publish's, the
   * corner 3D view's) build their menus with no toolbar rows — not by filtering
   * them out afterwards, but by never asking for them.
   */
  it("⛔ none of the rail, the panel menus or the windows asks for the toolbar rows", () => {
    const files = [
      "src/ui/panels/ActivityBar.tsx",
      "src/ui/panels/panelGroupMenu.tsx",
      "src/ui/panels/PanelFrame.tsx",
      "src/ui/shell/panelMenus.tsx",
      "src/ui/FloatingWindow.tsx",
      "src/ui/GraphWindow.tsx",
      "src/ui/PublishWindow.tsx",
      "src/ui/Corner3D.tsx",
    ];
    for (const f of files) {
      const src = (readFileSync(f, "utf8") as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(/toolbarToggleItems\b/.test(src), `${f} asks for toolbar rows`).toBe(false);
    }
  });

  it("⛔ and on screen: the rail's, a window's and the corner window's menus carry no toolbar row", () => {
    const { s } = session();
    const surfaces: Array<[string, () => Element]> = [
      ["rail", () => mount(<ActivityBar api={fakeApi([])} session={s} />).querySelector(".activitybar")!],
      [
        "floating window",
        () => {
          mount(
            <FloatingWindow title="W" box={{ x: 0, y: 0, width: 300, height: 200 }} onChange={() => {}} onClose={() => {}} onReset={() => {}}>
              <div />
            </FloatingWindow>,
          );
          return document.querySelector("[data-window-title]")!;
        },
      ],
      [
        "corner 3D window",
        () => {
          mount(<Corner3DPane drawing={drawing} session={s} onClose={() => {}} />);
          return document.querySelector("[data-window-title]")!;
        },
      ],
    ];
    for (const [name, target] of surfaces) {
      rightClick(target());
      expect(rows().length, `${name}: a menu opened`).toBeGreaterThan(0);
      expect(blockIn(), `${name}: no toolbar rows`).toEqual([]);
      act(() => roots.forEach((r) => r.unmount()));
      roots = [];
      document.body.innerHTML = "";
    }
  });
});
