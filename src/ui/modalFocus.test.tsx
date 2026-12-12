// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, StrictMode, useRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  radioStops,
  returnTarget,
  topOfOrder,
  trapTarget,
  useModalFocus,
  type OpenModal,
  type ReturnScene,
} from "./common/modalFocus";
import { FileChooser, type ChooserFs, type ChooserText } from "./common/FileChooser";
import { requestFilePaths, type FileDialogRequest } from "./common/fileDialogRequest";
import type { DirEntry } from "./common/fileDialogModel";
import { useFocusTrap } from "../licensing/ui/focusTrap";

/**
 * `useModalFocus` — the file chooser's Tab trap, and every other Draft modal's (2026-10-07).
 *
 * The three decisions are tested with plain values; the hook, and the chooser that uses it, are
 * DRIVEN in jsdom: real keydowns, real focus, real React commits.
 *
 * ⚠ Here, not beside the hook in `ui/common/`: one test drives the chooser against the VENDORED
 * licence trap, and `portable.test.ts` holds every `.tsx` in `ui/common` (tests included) to
 * importing nothing outside it.
 *
 * ⚠ **jsdom lays nothing out**, so every element's `getClientRects()` is empty and `isTabbable`
 * would call every control invisible — a trap with no stops, which "keeps focus in" by parking it
 * on the frame and would pass half of these tests for the wrong reason. The stub below answers
 * "rendered" unless the element is under `[hidden]`, and one test proves the stub is what is
 * deciding.
 */

/* ── The decisions, with plain values ─────────────────────────────────────── */

describe("trapTarget", () => {
  const items = ["a", "b", "c"];
  it("⛔ Tab on the LAST stop wraps to the first; Shift+Tab on the FIRST wraps to the last", () => {
    expect(trapTarget(items, { kind: "on", index: 2 }, false, "F")).toBe("a");
    expect(trapTarget(items, { kind: "on", index: 0 }, true, "F")).toBe("c");
  });
  it("⚠ anywhere else on a stop, the browser's own order is left alone", () => {
    expect(trapTarget(items, { kind: "on", index: 1 }, false, "F")).toBeNull();
    expect(trapTarget(items, { kind: "on", index: 1 }, true, "F")).toBeNull();
    expect(trapTarget(items, { kind: "on", index: 0 }, false, "F")).toBeNull();
    expect(trapTarget(items, { kind: "on", index: 2 }, true, "F")).toBeNull();
  });
  it("⛔ focus OUTSIDE the modal is brought back — first going forwards, last going back", () => {
    expect(trapTarget(items, { kind: "outside" }, false, "F")).toBe("a");
    expect(trapTarget(items, { kind: "outside" }, true, "F")).toBe("c");
  });
  it("⚠ inside but between stops: the next stop each way, wrapping at both ends", () => {
    expect(trapTarget(items, { kind: "between", before: 1 }, false, "F")).toBe("b");
    expect(trapTarget(items, { kind: "between", before: 1 }, true, "F")).toBe("a");
    expect(trapTarget(items, { kind: "between", before: 3 }, false, "F")).toBe("a");
    expect(trapTarget(items, { kind: "between", before: 0 }, true, "F")).toBe("c");
  });
  it("⚠ nothing to Tab to: the frame itself", () => {
    expect(trapTarget([], { kind: "outside" }, false, "F")).toBe("F");
  });
});

describe("radioStops", () => {
  type R = { id: string; name?: string; checked?: boolean };
  const radio = (r: R) => (r.name === undefined ? null : { name: r.name, checked: !!r.checked });
  it("⛔ a radio group is ONE stop — the checked one — so a group not checked last cannot leak Tab", () => {
    const els: R[] = [{ id: "x" }, { id: "r1", name: "g" }, { id: "r2", name: "g", checked: true }, { id: "r3", name: "g" }];
    expect(radioStops(els, radio).map((e) => e.id)).toEqual(["x", "r2"]);
  });
  it("⚠ nothing checked: the group's first radio; unnamed radios each stay", () => {
    const els: R[] = [{ id: "r1", name: "g" }, { id: "r2", name: "g" }, { id: "u1", name: "" }, { id: "u2", name: "" }];
    expect(radioStops(els, radio).map((e) => e.id)).toEqual(["r1", "u1", "u2"]);
  });
});

describe("returnTarget", () => {
  const scene = (over: Partial<ReturnScene<string>>): ReturnScene<string> => ({
    active: "body",
    isBody: (el) => el === "body",
    inModal: (el) => el.startsWith("in:"),
    remembered: "opener",
    isAttached: () => true,
    fallback: "home",
    ...over,
  });
  it("⛔ closing gives focus BACK to the opener — from <body>, or from inside the modal", () => {
    expect(returnTarget(scene({ active: "body" }))).toBe("opener");
    expect(returnTarget(scene({ active: "in:name" }))).toBe("opener");
    expect(returnTarget(scene({ active: null }))).toBe("opener");
  });
  it("⚠ focus something else has taken meanwhile is left where it is", () => {
    expect(returnTarget(scene({ active: "another-dialog" }))).toBeNull();
  });
  it("⚠ an opener that has gone, or was inside the modal, falls back; no fallback, nowhere", () => {
    expect(returnTarget(scene({ isAttached: () => false }))).toBe("home");
    expect(returnTarget(scene({ remembered: "in:row" }))).toBe("home");
    expect(returnTarget(scene({ remembered: null }))).toBe("home");
    expect(returnTarget(scene({ remembered: null, fallback: null }))).toBeNull();
  });
});

describe("topOfOrder — which modal holds Tab", () => {
  const open = (frame: string, beneath: string[] = []): OpenModal<string> => ({ frame, beneath: new Set(beneath) });
  it("⛔ by OPEN order, not document order: the one opened LAST is on top wherever it sits", () => {
    // The chooser is mounted EARLIER in the document than New drawing, and opened after it.
    const present = ["chooser", "newfile"];
    const order = [open("newfile"), open("chooser", ["newfile"])];
    expect(topOfOrder("chooser", order, present)).toBe(true);
    expect(topOfOrder("newfile", order, present)).toBe(false);
  });
  it("⚠ a closed modal (no longer on the page) does not hold the top", () => {
    const order = [open("newfile"), open("chooser", ["newfile"])];
    expect(topOfOrder("newfile", order, ["newfile"])).toBe(true);
  });
  it("⛔ a modal the hook does not know (a vendored Help dialog) already open BENEATH does not take Tab", () => {
    // Help ▸ EULA ▸ Save a copy: the Help dialog was there first.
    expect(topOfOrder("chooser", [open("chooser", ["help"])], ["help", "chooser"])).toBe(true);
  });
  it("⚠ ...but one that appeared AFTER a registered modal opened is above it", () => {
    expect(topOfOrder("settings", [open("settings")], ["help", "settings"])).toBe(false);
  });
  it("⚠ a frame the hook does not know falls back to document order", () => {
    expect(topOfOrder("help", [open("chooser", ["help"])], ["help", "chooser"])).toBe(false);
    expect(topOfOrder("help", [], ["help"])).toBe(true);
  });
});

/* ── The hook, driven ─────────────────────────────────────────────────────── */

beforeEach(() => {
  vi.spyOn(Element.prototype, "getClientRects").mockImplementation(function (this: Element) {
    return (this.closest("[hidden]") ? [] : [{}]) as unknown as DOMRectList;
  });
});

const roots: { root: Root; host: HTMLElement }[] = [];
afterEach(() => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

/**
 * ⚠ Every tree is mounted in `<StrictMode>`, as `main.tsx` mounts Draft's: effects run, are cleaned
 * up, and run AGAIN on mount. A trap that left its first registration behind would then find
 * itself "under" its own second one and never take Tab — in every dev build, and nowhere a
 * non-strict test could see.
 */
function mount(node: ReactNode, before?: Element): { root: Root; host: HTMLElement } {
  const host = document.createElement("div");
  if (before) document.body.insertBefore(host, before);
  else document.body.appendChild(host);
  const inner = createRoot(host);
  const root = {
    render: (n: ReactNode) => inner.render(<StrictMode>{n}</StrictMode>),
    unmount: () => inner.unmount(),
  } as unknown as Root;
  act(() => root.render(node));
  const r = { root, host };
  roots.push(r);
  return r;
}

/** A Tab keydown as the browser delivers it: at the focused element, bubbling, cancelable. */
function tab(shift = false): boolean {
  const target = document.activeElement ?? document.body;
  const ev = new KeyboardEvent("keydown", { key: "Tab", shiftKey: shift, bubbles: true, cancelable: true });
  act(() => {
    target.dispatchEvent(ev);
  });
  return ev.defaultPrevented;
}

const focused = () => (document.activeElement as HTMLElement | null)?.dataset.id ?? document.activeElement?.tagName;

function Modal({ id, open = true, initial, fallback }: { id: string; open?: boolean; initial?: "b"; fallback?: () => HTMLElement | null }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const bRef = useRef<HTMLInputElement | null>(null);
  useModalFocus(ref, { open, initial: initial ? bRef : undefined, fallback });
  if (!open) return null;
  return (
    <div ref={ref} role="dialog" aria-modal="true" data-id={id}>
      <button data-id={`${id}.a`}>a</button>
      <input data-id={`${id}.b`} ref={bRef} />
      <button data-id={`${id}.c`}>c</button>
      {/* ⚠ LAST, so that counting either as a stop moves the real last stop off `c`. */}
      <button data-id={`${id}.off`} disabled>
        off
      </button>
      <span hidden>
        <button data-id={`${id}.hidden`}>hidden</button>
      </span>
    </div>
  );
}

/** A frame held by the VENDORED licence trap, as the Help dialogs are. */
function HelpLike() {
  const ref = useRef<HTMLDivElement | null>(null);
  useFocusTrap(ref);
  return (
    <div ref={ref} className="lic-overlay" role="dialog" aria-modal="true" data-id="help">
      <button data-id="help.save">Save a copy</button>
      <button data-id="help.close">Close</button>
    </div>
  );
}

function opener(id = "opener"): HTMLButtonElement {
  const b = document.createElement("button");
  b.dataset.id = id;
  document.body.appendChild(b);
  b.focus();
  return b;
}

describe("useModalFocus, driven", () => {
  it("⚠ the stub is what decides visibility — the hidden and disabled controls are never stops", () => {
    opener();
    mount(<Modal id="m" />);
    // From the last real stop, Tab must WRAP — past the hidden and the disabled buttons.
    (document.querySelector('[data-id="m.c"]') as HTMLElement).focus();
    expect(tab()).toBe(true);
    expect(focused()).toBe("m.a");
  });

  it("⛔ opening moves focus IN: the first control, or the one named as `initial`", () => {
    opener();
    const first = mount(<Modal id="m" />);
    expect(focused()).toBe("m.a");
    act(() => first.root.render(<Modal id="m" open={false} />));
    mount(<Modal id="n" initial="b" />);
    expect(focused()).toBe("n.b");
  });

  it("⛔ Tab on the last control wraps to the first, Shift+Tab on the first wraps to the last", () => {
    opener();
    mount(<Modal id="m" />);
    expect(focused()).toBe("m.a");
    expect(tab(true)).toBe(true);
    expect(focused()).toBe("m.c");
    expect(tab()).toBe(true);
    expect(focused()).toBe("m.a");
  });

  it("⚠ Tab in the middle is the browser's to move — not prevented, not moved", () => {
    opener();
    mount(<Modal id="m" />);
    expect(tab()).toBe(false);
    expect(focused()).toBe("m.a");
  });

  it("⛔ focus that got OUT (onto <body>) is brought back in by the next Tab", () => {
    opener();
    mount(<Modal id="m" />);
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    expect(tab()).toBe(true);
    expect(focused()).toBe("m.a");
  });

  it("⛔ closing gives focus BACK to the opener — `open` turning false, and unmounting", () => {
    const btn = opener();
    const m = mount(<Modal id="m" />);
    expect(focused()).toBe("m.a");
    act(() => m.root.render(<Modal id="m" open={false} />));
    expect(document.activeElement).toBe(btn);

    const n = mount(<Modal id="n" />);
    expect(focused()).toBe("n.a");
    act(() => n.root.render(<></>));
    expect(document.activeElement).toBe(btn);
  });

  it("⚠ an opener that has gone falls back to `fallback`", () => {
    const btn = opener();
    const home = opener("home");
    btn.focus();
    const m = mount(<Modal id="m" fallback={() => home} />);
    btn.remove();
    act(() => m.root.render(<Modal id="m" open={false} fallback={() => home} />));
    expect(document.activeElement).toBe(home);
  });

  it("⛔ two modals: the one opened LAST holds Tab, though it sits EARLIER in the document", () => {
    opener();
    const under = mount(<Modal id="under" />);
    // The chooser's case: mounted BEFORE the dialog that opens it.
    mount(<Modal id="top" />, under.host);
    expect(document.querySelectorAll('[aria-modal="true"]')[0]?.getAttribute("data-id")).toBe("top");
    expect(focused()).toBe("top.a");
    expect(tab(true)).toBe(true);
    expect(focused()).toBe("top.c");
    expect(tab()).toBe(true);
    expect(focused()).toBe("top.a");
  });

  it("⚠ ...and when the top one closes, the one under it takes Tab back, focus on its opener", () => {
    opener();
    const under = mount(<Modal id="under" />);
    (document.querySelector('[data-id="under.c"]') as HTMLElement).focus();
    const top = mount(<Modal id="top" />, under.host);
    act(() => top.root.render(<Modal id="top" open={false} />));
    expect(focused()).toBe("under.c");
    expect(tab()).toBe(true);
    expect(focused()).toBe("under.a");
  });
});

/* ── The file chooser, driven ─────────────────────────────────────────────── */

const entry = (path: string, isDir: boolean): DirEntry => ({
  name: path.split("/").pop()!,
  path,
  isDir,
  size: 10,
  modified: 0,
  hidden: false,
});

const FS: ChooserFs = {
  listDir: async () => [entry("/work/a.dxf", false), entry("/work/b.dxf", false)],
  userPlaces: async () => [["Home", "/work"]],
  pathExists: async () => false,
  parentDir: async (p: string) => (p === "/" ? null : "/"),
  makeDir: async () => {},
  isDir: async () => false,
  rename: async () => {},
  remove: async () => {},
  createFile: async () => {},
} as never;

const TEXT = new Proxy({} as ChooserText, {
  get: (_t, key: string) => {
    if (key === "openElsewhereNote" || key === "describeError") return undefined;
    if (["removeNamedFromFavorites", "notAFolder", "noSuchFileOrFolder", "noFileCalled", "nothingMatching"].includes(key)) {
      return (arg: string) => `${key}(${arg})`;
    }
    return key;
  },
});

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
};

async function openChooser(req: FileDialogRequest, before?: Element) {
  mount(<FileChooser fs={FS} text={TEXT} prefs={{ favourites: [], onFavouritesChange: () => {}, recent: [] }} />, before);
  await act(async () => {
    void requestFilePaths(req);
  });
  await flush();
  const dlg = document.querySelector<HTMLElement>(".filedlg");
  expect(dlg, "the chooser did not open").not.toBeNull();
  return dlg!;
}

const SAVE: FileDialogRequest = { mode: "save", title: "Save", formats: [{ label: "MD", extensions: ["md"] }], defaultName: "eula.md", startDir: "/work" };
const OPEN: FileDialogRequest = { mode: "open", title: "Open", formats: [{ label: "DXF", extensions: ["dxf"] }], startDir: "/work" };

describe("FileChooser is a modal", () => {
  it("⛔ it SAYS so: aria-modal on the role=dialog element", async () => {
    const dlg = await openChooser(OPEN);
    expect(dlg.getAttribute("role")).toBe("dialog");
    expect(dlg.getAttribute("aria-modal")).toBe("true");
  });

  it("⛔ a Save opens on the NAME field, an Open on the LIST", async () => {
    opener();
    await openChooser(SAVE);
    expect(document.activeElement?.classList.contains("filedlg-nameinput")).toBe(true);
    // and the name is still SELECTED, so typing replaces it — the effect after the hook ran.
    const input = document.activeElement as HTMLInputElement;
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, "eula.md".length]);
  });

  it("⛔ an Open opens on the list", async () => {
    opener();
    await openChooser(OPEN);
    expect(document.activeElement?.classList.contains("filedlg-list")).toBe(true);
  });

  it("⛔ Tab and Shift+Tab cycle INSIDE the chooser", async () => {
    opener();
    const dlg = await openChooser(SAVE);
    const stops = Array.from(dlg.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex]:not([tabindex='-1'])"));
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    expect(first).not.toBe(last);
    last.focus();
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(first);
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(last);
  });

  it("⛔ closing (Escape) gives focus back to whatever asked for the chooser", async () => {
    const btn = opener("save-a-copy");
    const dlg = await openChooser(SAVE);
    expect(document.activeElement).not.toBe(btn);
    act(() => {
      dlg.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    await flush();
    expect(document.querySelector(".filedlg")).toBeNull();
    expect(document.activeElement).toBe(btn);
  });

  it("⛔ opened from a Help dialog (the VENDORED licence trap), the chooser keeps Tab — Help ▸ EULA ▸ Save a copy", async () => {
    // The Help dialog runs `licensing/ui/focusTrap.ts`, which (since amalgative-support 20b5e5f)
    // counts an `aria-modal` that appeared after it opened as above it — so the chooser must SAY it
    // is a modal, or the Help trap pulls Tab out of it into itself. The real Help dialog, in both
    // document orders, is driven in `eulaSaveChooserStacking.test.ts`.
    const btn = opener("save-a-copy");
    mount(<HelpLike />);
    btn.focus();
    const dlg = await openChooser(SAVE);
    const stops = Array.from(dlg.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex]:not([tabindex='-1'])"));
    stops[stops.length - 1]!.focus();
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(stops[0]);
    // and a Tab from a middle stop is left to the browser by BOTH traps
    expect(tab()).toBe(false);
    expect(dlg.contains(document.activeElement)).toBe(true);
  });

  it("⛔ opened OVER another modal that sits LATER in the document, the chooser keeps Tab", async () => {
    // New drawing ▸ Choose template…: NewFileDialog is mounted after FileDialog in `App`.
    opener();
    const later = mount(<Modal id="newfile" />);
    const dlg = await openChooser(OPEN, later.host);
    expect(document.querySelectorAll('[aria-modal="true"]')[1]?.getAttribute("data-id")).toBe("newfile");
    const stops = Array.from(dlg.querySelectorAll<HTMLElement>("button:not([disabled]), input, [tabindex]:not([tabindex='-1'])"));
    stops[stops.length - 1]!.focus();
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(stops[0]);
    expect(dlg.contains(document.activeElement)).toBe(true);
  });
});
