// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { t } from "../i18n/t";
// A menu INSIDE a window imports the surface-aware menu, as every such surface does.
import { ContextMenu } from "./SurfaceMenu";
import { installNativeContextMenuSuppressor } from "./nativeContextMenu";
import { FloatingWindow } from "./FloatingWindow";
import { Corner3DPane } from "./Corner3D";
import { CORNER3D_DEFAULT, fitCorner3d, minCorner3dSize } from "./corner3dSize";

/**
 * ⛔⛔ fix/122 — the floating windows' right-click, by the owner's ruling:
 *
 *   · EMPTY space anywhere in a window opens the window's menu, as its title
 *     strip does (it used to open nothing: only the ~20 px strip answered).
 *   · Something with a menu of its own keeps it — and that menu ENDS with the
 *     window's rows: its own items first, unchanged, then the window's. One menu.
 *   · A text field keeps the webview's Cut / Copy / Paste.
 *
 * And the corner 3D window FITS its pane: its title strip (menu, close, resize)
 * ran off the top of a short pane; now the window caps at the pane and its
 * ViewCube and presets shrink, while the stored size stays the drafter's.
 *
 * Real `contextmenu` events from the element, with the document-level suppressor
 * installed as `main.tsx` installs it.
 */
const seen: { overlayScale?: number }[] = [];
vi.mock("./View3D", () => ({
  View3D: (p: { overlayScale?: number }) => {
    seen.push({ overlayScale: p.overlayScale });
    return <div data-view3d style={{ height: 100 }} />;
  },
}));

(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let roots: Root[] = [];
let uninstall: (() => void) | null = null;
const initial = useSettingsStore.getInitialState().drafting;
afterEach(() => {
  act(() => roots.forEach((r) => r.unmount()));
  roots = [];
  uninstall?.();
  uninstall = null;
  document.body.innerHTML = "";
  seen.length = 0;
  useSettingsStore
    .getState()
    .setDrafting({ corner3dWidth: initial.corner3dWidth, corner3dHeight: initial.corner3dHeight, showViewCube: initial.showViewCube });
});

const drawing = new Drawing("d1", "Test");
const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });

const mount = (node: React.ReactNode, host: HTMLElement = document.createElement("div")): HTMLElement => {
  uninstall ??= installNativeContextMenuSuppressor(document);
  if (!host.isConnected) document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  act(() => r.render(node));
  return host;
};
const rightClick = (el: Element): MouseEvent => {
  const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 150, clientY: 120, button: 2 });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
};
/** The corner's View3D is LAZY: let its import settle before reading it. */
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(async () => {});
};
const menus = () => [...document.querySelectorAll<HTMLElement>(".context-menu")];
const labels = (): string[] => {
  const all = menus();
  expect(all, "exactly ONE menu").toHaveLength(1);
  return [...all[0]!.children].map((el) =>
    el.classList.contains("context-menu-choices")
      ? (el.querySelector(".context-menu-choices-label")?.textContent ?? "")
      : (el.textContent ?? ""),
  );
};
// ⛔ The owner's ruling (2026-10-31): a window's rows are the window's — no toolbar rows.
const WINDOW_ROWS = () => [t("window.menu.reset"), t("window.aria.close")];

/** Content with a menu of its OWN: two items, opened on right-click as every surface does. */
function Owner() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <div
      data-owner
      onContextMenu={(e) => {
        e.preventDefault();
        setAt({ x: e.clientX, y: e.clientY });
      }}
    >
      {at && (
        <ContextMenu
          x={at.x}
          y={at.y}
          onClose={() => setAt(null)}
          items={[
            { label: "Rename node", onClick: () => {} },
            { label: "Delete node", onClick: () => {} },
          ]}
        />
      )}
    </div>
  );
}

const windowWith = () =>
  mount(
    <FloatingWindow title="W" box={{ x: 0, y: 0, width: 400, height: 300 }} onChange={() => {}} onClose={() => {}} onReset={() => {}}>
      <div data-empty style={{ height: 50 }} />
      <input data-input defaultValue="sheet list" />
      <Owner />
    </FloatingWindow>,
  );

describe("⛔⛔ fix/122: a floating window's EMPTY space opens its menu", () => {
  it("⛔ empty space in the body: the window's menu, the webview's suppressed", () => {
    windowWith();
    const ev = rightClick(document.querySelector("[data-empty]")!);
    expect(ev.defaultPrevented).toBe(true);
    expect(labels()).toEqual(WINDOW_ROWS());
  });

  it("⛔ something with its OWN menu: its items first, unchanged, then the window's rows — one menu", () => {
    windowWith();
    rightClick(document.querySelector("[data-owner]")!);
    expect(labels()).toEqual(["Rename node", "Delete node", ...WINDOW_ROWS()]);
    // ⚠ And the divider between the two halves.
    const rows = [...menus()[0]!.children] as HTMLElement[];
    expect(rows[2]!.style.borderTop).not.toBe("");
  });

  it("⚠ a TALL menu scrolls inside itself without closing; a scroll elsewhere still closes it", () => {
    windowWith();
    rightClick(document.querySelector("[data-empty]")!);
    act(() => {
      menus()[0]!.dispatchEvent(new Event("scroll"));
    });
    expect(menus(), "scrolling the menu itself keeps it").toHaveLength(1);
    act(() => {
      document.body.dispatchEvent(new Event("scroll"));
    });
    expect(menus(), "a scroll away still closes it").toHaveLength(0);
  });

  it("⚠ a text field keeps the webview's Cut / Copy / Paste", () => {
    windowWith();
    const ev = rightClick(document.querySelector("[data-input]")!);
    expect(ev.defaultPrevented).toBe(false);
    expect(menus()).toHaveLength(0);
  });
});

describe("⛔⛔ fix/122: the corner 3D window", () => {
  it("⛔ a right-click in its 3D view opens the window's menu (nothing there claims a plain right-click)", async () => {
    mount(<Corner3DPane drawing={drawing} session={session} onClose={() => {}} />);
    await settle();
    rightClick(document.querySelector("[data-view3d]")!);
    expect(labels()[0]).toBe(t("window.menu.position"));
  });

  it("⛔ in a SHORT pane it fits: the strip stays inside, the overlays shrink, the stored size is untouched", async () => {
    // The owner's setup: the ViewCube ON, which is what makes the overlays tall.
    useSettingsStore.getState().setDrafting({ corner3dWidth: 360, corner3dHeight: 300, showViewCube: true });
    // A pane 1280×800 leaves, with the toolbar rows showing: ~300 px tall.
    const pane = document.createElement("div");
    Object.defineProperty(pane, "clientHeight", { value: 300 });
    Object.defineProperty(pane, "clientWidth", { value: 860 });
    mount(<Corner3DPane drawing={drawing} session={session} onClose={() => {}} />, pane);
    await settle();
    const root = document.querySelector<HTMLElement>("[data-corner3d]")!;
    const h = parseFloat(root.style.height);
    // bottom 44 + the window + top margin 8 must fit in 300.
    expect(44 + h + 8).toBeLessThanOrEqual(300);
    expect(seen[seen.length - 1]!.overlayScale, "the cube and presets drawn smaller").toBeLessThan(1);
    const d = useSettingsStore.getState().drafting;
    expect([d.corner3dWidth, d.corner3dHeight], "the drafter's size is kept").toEqual([360, 300]);
  });

  it("⛔ with room, the drafter's size and full-size overlays", async () => {
    useSettingsStore.getState().setDrafting({ corner3dWidth: 360, corner3dHeight: 300 });
    const pane = document.createElement("div");
    Object.defineProperty(pane, "clientHeight", { value: 900 });
    Object.defineProperty(pane, "clientWidth", { value: 1200 });
    mount(<Corner3DPane drawing={drawing} session={session} onClose={() => {}} />, pane);
    await settle();
    const root = document.querySelector<HTMLElement>("[data-corner3d]")!;
    expect([parseFloat(root.style.width), parseFloat(root.style.height)]).toEqual([360, 300]);
    expect(seen[seen.length - 1]!.overlayScale).toBe(1);
  });
});

describe("fitCorner3d", () => {
  const min = minCorner3dSize(true);
  it("unknown pane (no layout yet): unchanged, full scale", () => {
    expect(fitCorner3d(CORNER3D_DEFAULT, null, true)).toEqual({ ...CORNER3D_DEFAULT, scale: 1 });
  });
  it("caps to the pane and scales the overlays by what is left of their need", () => {
    const f = fitCorner3d({ width: 360, height: 300 }, { width: 900, height: 252 }, true);
    expect(f.height).toBe(252 - 44 - 8);
    expect(f.scale).toBeCloseTo((f.height - 22) / (min.height - 22), 3);
    expect(f.width).toBe(360);
  });
  it("never smaller than a strip and a sliver, and never below the minimum overlay scale", () => {
    const f = fitCorner3d({ width: 360, height: 300 }, { width: 120, height: 60 }, true);
    expect(f.height).toBeGreaterThanOrEqual(22 + 24);
    expect(f.scale).toBeGreaterThanOrEqual(0.35);
  });
});
