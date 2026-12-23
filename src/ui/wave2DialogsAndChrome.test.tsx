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
import { dimStyleCommand } from "../commands/annotate/dimCommands";
import { setReplay } from "../commands/replayState";
import { registry } from "../commands/registry";
import { bus } from "../ipc/bus";
import { historyFor } from "../engine/commands/historyFor";
import { t } from "../i18n/t";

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

  it("opens DimStyleDialog directly from dimStyleCommand when the shell listens", async () => {
    const { session } = makeDoc();
    let opened = 0;
    const off = bus.on("dialog:dimStyle", () => {
      opened += 1;
    });
    try {
      await session.run(dimStyleCommand);
      expect(opened).toBe(1);
      expect(session.isBusy).toBe(false);
    } finally {
      off();
    }
  });

  it("bypasses the dialog once when clicking Command Line in DimStyleDialog", async () => {
    const { drawing, session } = makeDoc();
    let opened = 0;
    let closed = false;
    const off = bus.on("dialog:dimStyle", () => {
      opened += 1;
    });
    try {
      const def = registry.get("annotate.dimstyle")!;
      expect(def).toBeDefined();
      const el = mount(<DimStyleDialog open drawing={drawing} session={session} onClose={() => (closed = true)} />);
      const cliBtn = [...el.querySelectorAll<HTMLButtonElement>("button")].find((b) =>
        /Command Line/i.test(b.textContent ?? ""),
      )!;
      expect(cliBtn).toBeDefined();
      act(() => cliBtn.click());
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
      expect(closed).toBe(true);
      expect(opened).toBe(0);
      expect(session.isBusy).toBe(true);

      session.cancel();
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
      expect(session.isBusy).toBe(false);

      await session.run(dimStyleCommand);
      expect(opened).toBe(1);
      expect(session.isBusy).toBe(false);
    } finally {
      session.cancel();
      off();
    }
  });

  it("skips DimStyleDialog during macro replay and runs the CLI prompt", async () => {
    const { session } = makeDoc();
    let opened = 0;
    const off = bus.on("dialog:dimStyle", () => {
      opened += 1;
    });
    setReplay({ abort: false, name: "test-macro" });
    try {
      const running = session.run(dimStyleCommand);
      await act(async () => void (await new Promise((r) => setTimeout(r, 0))));
      expect(opened).toBe(0);
      expect(session.isBusy).toBe(true);
      session.cancel();
      await running;
    } finally {
      setReplay(null);
      session.cancel();
      off();
    }
  });

  it("edits linked TextStyle font options and typography preview from DimStyleDialog", () => {
    const { drawing, session } = makeDoc();
    const dimStyle = drawing.dimStyles()[0]!;
    const originalFont = drawing.textStyle(dimStyle.textStyleId).font;

    const el = mount(<DimStyleDialog open drawing={drawing} session={session} onClose={() => {}} />);

    // Font family Select opens with multiple font choices
    const fontTrigger = el.querySelector<HTMLButtonElement>(`button[aria-label="${t("textStyle.font")}"]`)!;
    expect(fontTrigger).not.toBeNull();
    act(() => fontTrigger.click());
    const options = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
    const names = options.map((o) => o.textContent);
    expect(names).toContain("Arial");
    expect(names).toContain("Georgia");
    expect(names).toContain("Courier New");

    // Pick Georgia -> updates linked TextStyle via fontStackFor (undoable)
    const georgiaOpt = options.find((o) => o.textContent === "Georgia")!;
    act(() => {
      georgiaOpt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });
    expect(drawing.textStyle(dimStyle.textStyleId).font).toBe("Georgia, sans-serif");

    const previewText = () => el.querySelector("svg text")!;
    expect(previewText().getAttribute("font-family")).toBe("Georgia, sans-serif");

    // Toggle Bold, Italic, Underline
    const checkboxFor = (label: string) =>
      [...el.querySelectorAll("label")]
        .find((l) => l.textContent?.trim() === label)!
        .querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    act(() => checkboxFor(t("textStyle.bold")).click());
    act(() => checkboxFor(t("textStyle.italic")).click());
    act(() => checkboxFor(t("textStyle.underline")).click());

    const updated = drawing.textStyle(dimStyle.textStyleId);
    expect(updated.bold).toBe(true);
    expect(updated.italic).toBe(true);
    expect(updated.underline).toBe(true);
    expect(previewText().getAttribute("font-weight")).toBe("700");
    expect(previewText().getAttribute("font-style")).toBe("italic");
    expect(previewText().getAttribute("text-decoration")).toBe("underline");

    // Undo restores font step by step
    act(() => {
      historyFor(drawing).undo();
      historyFor(drawing).undo();
      historyFor(drawing).undo();
      historyFor(drawing).undo();
    });
    expect(drawing.textStyle(dimStyle.textStyleId).font).toBe(originalFont);
  });

  it("routes all dialog-first commands (STYLE, HATCH, ARRAY, LIGHTING) to their dialogs", async () => {
    const { session } = makeDoc();
    const cases: readonly [string, "dialog:textStyle" | "dialog:hatch" | "dialog:array" | "dialog:sunVisual"][] = [
      ["draw.style", "dialog:textStyle"],
      ["annotate.hatch", "dialog:hatch"],
      ["modify.array", "dialog:array"],
      ["view.lighting", "dialog:sunVisual"],
    ];
    for (const [cmdId, evt] of cases) {
      let opened = 0;
      const off = bus.on(evt, () => {
        opened += 1;
      });
      try {
        const def = registry.get(cmdId)!;
        await session.run(def);
        expect(opened, cmdId).toBe(1);
        expect(session.isBusy, cmdId).toBe(false);
      } finally {
        off();
      }
    }
  });
});
