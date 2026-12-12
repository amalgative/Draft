// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
// @ts-expect-error no @types/node in this app tsconfig; see chooserDrift.test.ts
import { readFileSync, readdirSync, statSync } from "node:fs";
import ts from "typescript";
import { createRoot, type Root } from "react-dom/client";
import type { DockviewApi } from "dockview";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { useSettingsStore } from "../state/settingsStore";
import { installNativeContextMenuSuppressor } from "./nativeContextMenu";
import { ActivityBar } from "./panels/ActivityBar";
import { FloatingWindow } from "./FloatingWindow";
import { Corner3DPane } from "./Corner3D";
import { Ribbon } from "./Ribbon";
import { PropertiesBar } from "./PropertiesBar";
import { ToolbarEdge } from "./Toolbars";

/**
 * ⛔⛔ fix/120 (2026-10-31) — **a right-click on a bar's DOCK GRIP opened WebKit's own
 * menu: Back / Forward / Stop / Reload.** Found by DRIVING the e9d44478 AppImage in
 * WebKitGTK while chasing a report that the rail's and the windows' menus were
 * missing (those opened every time; the grip did not).
 *
 * ⚠⚠ **The cause was a `stopPropagation` with no `preventDefault`.** The grip
 * (`barDrag.tsx`) stopped the event so its bar's menu would not open — and React's
 * `stopPropagation` stops the NATIVE event too, so it never reached `document`,
 * where `installNativeContextMenuSuppressor` (main.tsx) is the only thing that
 * cancels the webview's menu for an element with no menu of its own. Nothing
 * cancelled it, and WebKit showed its navigation menu, whose "Back" loses the
 * session (see `nativeContextMenu.ts`).
 *
 * ⚠ **Why 14 jsdom tests never saw it:** they assert a MENU OPENS on the surfaces
 * that have one, and none of them mounted the document-level suppressor or asked
 * whether the event came back `defaultPrevented` — which is the only thing the
 * webview reads. So here every right-click is a real `contextmenu` dispatched
 * from the element, with the suppressor installed on `document` exactly as
 * `main.tsx` installs it, and the assertion is the webview's own question.
 */
vi.mock("./View3D", () => ({ View3D: () => <div data-view3d /> }));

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
  useSettingsStore.getState().setDrafting({
    showToolbars: initial.showToolbars,
    toolbarShown: initial.toolbarShown,
    toolbarDock: initial.toolbarDock,
  });
});

const drawing = new Drawing("d1", "Test");
const session = () => {
  const s = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  s.run = (() => Promise.resolve()) as never;
  return s;
};
/** Mounted as the app is: the suppressor on `document`, the tree in a root below `body`. */
const mount = (node: React.ReactNode): HTMLElement => {
  uninstall ??= installNativeContextMenuSuppressor(document);
  const host = document.createElement("div");
  document.body.appendChild(host);
  const r = createRoot(host);
  roots.push(r);
  act(() => r.render(node));
  return host;
};
/** A real right-click, dispatched FROM the element; returns the event so its fate can be read. */
const rightClick = (el: Element): MouseEvent => {
  const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 200, button: 2 });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
};
const menuOpen = () => document.querySelector(".context-menu") !== null;
const fakeApi = { getPanel: () => undefined } as unknown as DockviewApi;

describe("⛔⛔ fix/120: a right-click on a bar or a window frame never reaches the webview's own menu", () => {
  const withToolbars = () =>
    act(() => useSettingsStore.getState().setDrafting({ showToolbars: true, toolbarShown: { ...initial.toolbarShown, draw: true } }));

  const grips: Array<[string, () => Element]> = [
    ["the ribbon's grip", () => mount(<Ribbon session={session()} />).querySelector(".ribbon-tabs .bar-dockgrip")!],
    [
      "the properties bar's grip",
      () => mount(<PropertiesBar drawing={new Drawing("p", "P")} session={null} />).querySelector(".bar-dockgrip")!,
    ],
    [
      "a toolbar's grip",
      () => {
        withToolbars();
        return mount(
          <div data-slot="top">
            <ToolbarEdge session={session()} edge="top" />
          </div>,
        ).querySelector('.toolbar[data-toolbar="draw"] .bar-dockgrip')!;
      },
    ],
  ];

  for (const [name, find] of grips) {
    it(`⛔ ${name}: the native menu is cancelled AND the bar's own menu opens`, () => {
      const el = find();
      expect(el, `${name} rendered`).not.toBeNull();
      const ev = rightClick(el);
      // The webview's question: was the default cancelled? Unfixed, this was false
      // and WebKitGTK showed Back / Forward / Stop / Reload.
      expect(ev.defaultPrevented, `${name}: native menu suppressed`).toBe(true);
      // ⚠ And not merely suppressed into silence: the grip belongs to a bar that HAS
      //   a menu, so a right-click on it opens that menu like anywhere else on the bar.
      expect(menuOpen(), `${name}: the bar's menu`).toBe(true);
    });
  }

  // The surfaces fix/116 added, measured the same way — they DID work live, and
  // this is the instrument that would have said so.
  const frames: Array<[string, () => Element]> = [
    ["the activity bar's empty space", () => mount(<ActivityBar api={fakeApi} session={session()} />).querySelector(".activitybar")!],
    [
      "an activity-bar panel button",
      () => mount(<ActivityBar api={fakeApi} session={session()} />).querySelector(".activitybar [data-panel]")!,
    ],
    [
      "a floating window's title strip",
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
      "the corner 3D window's title strip",
      () => {
        mount(<Corner3DPane drawing={drawing} session={session()} onClose={() => {}} />);
        return document.querySelector("[data-window-title]")!;
      },
    ],
  ];

  for (const [name, find] of frames) {
    it(`${name}: native menu cancelled, own menu open`, () => {
      const ev = rightClick(find());
      expect(ev.defaultPrevented, `${name}: native menu suppressed`).toBe(true);
      expect(menuOpen(), `${name}: its menu`).toBe(true);
    });
  }
});

/**
 * ⛔ The FAMILY, not the instance: anywhere in the UI, an inline `onContextMenu`
 * that stops propagation must also prevent the default — because stopping it is
 * exactly what keeps it from the document-level suppressor. Read with the
 * TypeScript parser rather than a regex, so a comment, a multi-line body or a
 * block arrow cannot hide the call (`strip-comments-before-scanning-source`).
 *
 * ⚠ What this cannot see: a handler passed by NAME (`onContextMenu={openMenu}`) —
 * its body lives elsewhere. Those are the ribbon's and properties bar's
 * `openMenu`, which both call `preventDefault` first, and the behavioural tests
 * above cover them on the real event path.
 */
describe("⛔ no inline onContextMenu stops propagation without preventing the default", () => {
  const walk = (dir: string): string[] =>
    (readdirSync(dir) as string[]).flatMap((n: string) => {
      const p = `${dir}/${n}`;
      if ((statSync(p) as { isDirectory(): boolean }).isDirectory()) return walk(p);
      return /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n) ? [p] : [];
    });

  it("every such handler in src/ui calls preventDefault too", () => {
    const offenders: string[] = [];
    let seen = 0;
    for (const file of walk("src/ui")) {
      const text = readFileSync(file, "utf8") as string;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxAttribute(node) && node.name.getText(sf) === "onContextMenu") {
          const init = node.initializer;
          const expr = init && ts.isJsxExpression(init) ? init.expression : undefined;
          if (expr && (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr))) {
            seen++;
            const calls = new Set<string>();
            const collect = (n: ts.Node) => {
              if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) calls.add(n.expression.name.text);
              ts.forEachChild(n, collect);
            };
            collect(expr.body);
            if (calls.has("stopPropagation") && !calls.has("preventDefault")) {
              const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
              offenders.push(`${file}:${line + 1}`);
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }
    // The instrument found the handlers it is meant to judge (fix/116 alone added four).
    expect(seen).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });
});
