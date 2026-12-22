// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Drawing } from "../engine/scene/drawing";
import { CommandSession } from "../commands/session";
import { showCurrentBarForMode } from "../engine/workspaceModes";
import { menuBar } from "./menu";
import { WorkspaceModeBar } from "./WorkspaceModeBar";
import { Ribbon } from "./Ribbon";
import { DimStyleEditor } from "./settings/DimStyleEditor";
import { DimStyleDialog } from "./DimStyleDialog";
import { TextStyleDialog } from "./TextStyleDialog";
import { HatchDialog } from "./HatchDialog";
import { ArrayDialog } from "./ArrayDialog";
import { addDocument, resetDocuments } from "../state/documents";
import { DEFAULT_APPEARANCE } from "../engine/scene/entity";
import { makeHatchFields } from "../engine/scene/hatch";
import { dispatchUiCommand } from "./dialogFirst";
import { bus } from "../ipc/bus";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function mount(node: React.ReactNode): HTMLElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

function makeDoc(id = "w2-doc") {
  const drawing = new Drawing(id, "Wave 2");
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = null;
  host = null;
  resetDocuments();
});

describe("Wave 2 UX adjustments", () => {
  it("delineates Panels and Workspaces headers in Window menu", () => {
    const win = menuBar().find((m) => m.title === "Window")!;
    const headers = win.items.filter((i) => i.header).map((i) => i.label);
    expect(headers).toEqual(["Panels", "Workspaces"]);
    const panelsIdx = win.items.findIndex((i) => i.header && i.label === "Panels");
    const workspacesIdx = win.items.findIndex((i) => i.header && i.label === "Workspaces");
    expect(panelsIdx).toBeGreaterThan(-1);
    expect(workspacesIdx).toBeGreaterThan(panelsIdx);
    const propsIdx = win.items.findIndex((i) => i.command === "panel.properties");
    const bimIdx = win.items.findIndex((i) => i.command === "panel.bim");
    expect(propsIdx).toBeGreaterThan(panelsIdx);
    expect(propsIdx).toBeLessThan(workspacesIdx);
    expect(bimIdx).toBeGreaterThan(workspacesIdx);
  });

  it("renders WorkspaceModeBar as a compact dropdown", () => {
    const doc = makeDoc();
    addDocument(doc);
    const el = mount(<WorkspaceModeBar />);
    expect(el.querySelector('[data-testid="workspace-mode-menu"]')).toBeNull();
    const trigger = el.querySelector<HTMLButtonElement>('[data-testid="workspace-mode-trigger"]')!;
    act(() => trigger.click());
    expect(el.querySelector('[data-testid="workspace-mode-menu"]')).not.toBeNull();
    const camItem = el.querySelector<HTMLButtonElement>('[data-workspace-pill="cam"]')!;
    act(() => camItem.click());
    expect(el.querySelector('[data-testid="workspace-mode-menu"]')).toBeNull();
  });

  it("scopes Current bar visibility by workspace mode", () => {
    expect(showCurrentBarForMode("drafting")).toBe(true);
    expect(showCurrentBarForMode("modeling3d")).toBe(true);
    expect(showCurrentBarForMode("bim")).toBe(true);
    expect(showCurrentBarForMode("sheets")).toBe(true);
    expect(showCurrentBarForMode("render")).toBe(false);
    expect(showCurrentBarForMode("cam")).toBe(false);
    expect(showCurrentBarForMode("coordination")).toBe(false);
    expect(showCurrentBarForMode("site")).toBe(false);
  });

  it("shows contextual selection strip in Ribbon when entities are selected", () => {
    const { drawing, session } = makeDoc();
    addDocument({ drawing, session });
    const el = mount(<Ribbon session={session} />);
    expect(el.querySelector('[data-testid="ribbon-context-strip"]')).toBeNull();

    act(() => {
      const id = drawing.nextId();
      drawing.add({
        id,
        layerId: "0",
        ...DEFAULT_APPEARANCE,
        ...makeHatchFields(
          [],
          [[{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]],
          { patternName: "ANSI31" },
        ),
      });
      drawing.setSelection([id]);
    });
    const strip = el.querySelector('[data-testid="ribbon-context-strip"]');
    expect(strip).not.toBeNull();
    expect(strip!.textContent).toContain("Hatch (1)");
  });

  it("routes dialog-first UI commands to bus listeners", () => {
    const { session } = makeDoc();
    let opened = false;
    const off = bus.on("dialog:dimStyle", () => {
      opened = true;
    });
    dispatchUiCommand("annotate.dimstyle", session);
    off();
    expect(opened).toBe(true);
  });

  it("renders DimStyleEditor empty state without a drawing and edits when provided", () => {
    const el1 = mount(<DimStyleEditor />);
    expect(el1.querySelector('[data-testid="dimstyle-no-drawing"]')).not.toBeNull();
    act(() => root?.unmount());

    const { drawing, session } = makeDoc();
    const el2 = mount(<DimStyleDialog open drawing={drawing} session={session} onClose={() => {}} />);
    expect(el2.querySelector('[data-testid="dimstyle-dialog"]')).not.toBeNull();
    const initialCount = drawing.dimStyles().length;
    const newBtn = [...el2.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "New")!;
    act(() => newBtn.click());
    expect(drawing.dimStyles().length).toBe(initialCount + 1);
  });

  it("renders TextStyleDialog, HatchDialog, and creates an array from ArrayDialog", () => {
    const { drawing, session } = makeDoc();
    const tEl = mount(<TextStyleDialog open drawing={drawing} session={session} onClose={() => {}} />);
    expect(tEl.querySelector('[data-testid="textstyle-dialog"]')).not.toBeNull();
    const initialTxt = drawing.textStyles().length;
    const newBtn = [...tEl.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "New")!;
    act(() => newBtn.click());
    expect(drawing.textStyles().length).toBe(initialTxt + 1);
    act(() => root?.unmount());

    const hEl = mount(<HatchDialog open drawing={drawing} session={session} onClose={() => {}} />);
    expect(hEl.querySelector('[data-testid="hatch-dialog"]')).not.toBeNull();
    expect(hEl.querySelectorAll("[data-hatch-pattern]").length).toBeGreaterThan(3);
    act(() => root?.unmount());

    const lineId = drawing.nextId();
    drawing.add({
      id: lineId,
      type: "line",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      a: { x: 0, y: 0 },
      b: { x: 10, y: 0 },
    });
    drawing.setSelection([lineId]);
    let closed = false;
    const aEl = mount(<ArrayDialog open drawing={drawing} session={session} onClose={() => (closed = true)} />);
    expect(aEl.querySelector('[data-testid="array-dialog"]')).not.toBeNull();
    const createBtn = [...aEl.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Create Array")!;
    act(() => createBtn.click());
    expect(closed).toBe(true);
    expect([...drawing.all()].some((e) => e.type === "array")).toBe(true);
  });
});
