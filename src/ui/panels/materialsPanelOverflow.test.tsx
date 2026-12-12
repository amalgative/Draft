// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MaterialsPanel } from "./MaterialsPanel";
import { Drawing } from "../../engine/scene/drawing";
import { newMaterial } from "../../engine/scene/materialEdit";
import { CommandSession } from "../../commands/session";
import { resetLanguageSource, setLanguageSource } from "../../i18n/t";
import { givesWay, rigidTables } from "../../testing/narrowDock";

/**
 * ⛔ **The Materials panel never scrolls SIDEWAYS** (found beside the Sheet panel's,
 * DRIVE 10-19).
 *
 * Measured in WebKitGTK in a 270 px dock: one material named
 * `Glass_Existing_Curtainwall_Long` stood the LIST 365 px wide (505 for a name
 * twice as long), because a table column is never narrower than the longest
 * unbroken word in it. The name cell now wraps anywhere; after, 270 in 270.
 *
 * The EDITOR's header was measured too, with both names: Back stays at its place
 * (6–54 px) and the name ellipsizes in what is left (184 px), because the name
 * sits in a `flex: 1; min-width: 0` box and is `nowrap` with `overflow: hidden`.
 * Nothing needed changing there; the last case pins the three properties that
 * made it hold, so a restyle that drops one is seen.
 *
 * ⚠ jsdom lays nothing out: like `sheetPanelOverflow.test.tsx`, these read the
 * inline styles whose absence was measured to overflow (`testing/narrowDock.ts`).
 */

const LONG = "Glass_Existing_Curtainwall_Long";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetLanguageSource();
});

function render(): HTMLElement {
  setLanguageSource(() => "en-US");
  const drawing = new Drawing("d", "D");
  drawing.setMaterial(newMaterial("m-long", LONG));
  drawing.setMaterial(newMaterial("m-brick", "Brick"));
  const session = new CommandSession(drawing, { onRepaint: () => {}, onPromptChange: () => {}, onEcho: () => {} });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MaterialsPanel drawing={drawing} session={session} />));
  return host;
}

describe("⛔ nothing in the Materials panel is wider than the dock gives it", () => {
  it("⛔ the list has a column that gives way in every row — the NAME, which wraps anywhere", () => {
    const el = render();
    // ⚠ The premise: the list is showing, with the long name in it.
    expect(el.querySelectorAll("table")).toHaveLength(1);
    expect(rigidTables(el)).toEqual([]);
    const name = [...el.querySelectorAll<HTMLTableCellElement>('tr[data-material="m-long"] td')].find(
      (c) => c.textContent === LONG,
    );
    expect(name, "no cell holds the material's name").toBeDefined();
    expect(givesWay(name!)).toBe(true);
  });

  it("the editor's header keeps Back where it is and ELLIPSIZES a long name", () => {
    const el = render();
    act(() => el.querySelector<HTMLElement>('tr[data-material="m-long"]')!.click());
    const header = el.querySelector<HTMLElement>('[data-view="editor"]');
    expect(header, "the editor did not open").not.toBeNull();
    const shown = header!.querySelector<HTMLElement>("[data-editor-name]");
    expect(shown?.textContent).toBe(LONG);
    // The name is cut off rather than wrapped or pushed wider…
    expect([shown!.style.whiteSpace, shown!.style.overflow, shown!.style.textOverflow]).toEqual([
      "nowrap",
      "hidden",
      "ellipsis",
    ]);
    // …inside a box that takes the free width and may be narrower than its contents.
    const box = shown!.parentElement!;
    expect(box.style.flex).toMatch(/^1( 1 0(%|px)?)?$/);
    expect(box.style.minWidth).toMatch(/^0(px)?$/);
    // Back comes first and is not the one that gives way.
    expect(header!.firstElementChild?.tagName).toBe("BUTTON");
  });
});
