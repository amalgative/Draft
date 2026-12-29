// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newBimCommand } from "../commands/file/fileCommands";
import { newSystemCommand } from "../commands/file/systemCommands";
import type { CommandContext } from "../commands/types";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import { createDrawing, Drawing } from "../engine/scene/drawing";
import {
  addDocument,
  documents,
  modeOf,
  getPendingNewMode,
  resetDocuments,
  serveDocuments,
  setPendingNewMode,
  unitsOf,
  type DraftDocument,
} from "../state/documents";
import { useSettingsStore } from "../state/settingsStore";
import { getBimState } from "../bim/state/bimDocumentStore";
import { NewBimDialog } from "./NewBimDialog";
import { NewSystemDialog } from "./NewSystemDialog";
import { NewFileDialog } from "./NewFileDialog";
import { StartScreen } from "./StartScreen";
import { WorkspaceModeBar } from "./WorkspaceModeBar";
import { requestNewFile } from "./newFileRequest";

function mountEl(node: React.ReactElement) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(node);
  });
  return {
    host,
    cleanup: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

function makeDoc(id: string): DraftDocument {
  const drawing = new Drawing(id, id.toUpperCase());
  const session = new CommandSession(drawing, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  return { drawing, session };
}

function contextFor(
  doc: DraftDocument,
  echoes: string[],
  answers: string[] = [],
): CommandContext {
  return {
    drawing: doc.drawing,
    versions: doc.session.versions,
    history: historyFor(doc.drawing),
    echo: (text: string) => echoes.push(text),
    getString: async () => {
      const next = answers.shift();
      return next !== undefined ? { kind: "string", value: next } : { kind: "cancel" };
    },
  } as unknown as CommandContext;
}

function setInputValue(el: Element | null, value: string) {
  expect(el).not.toBeNull();
  const input = el as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function pickSelectOption(container: Element | null, optionLabel: string) {
  const trigger = container?.querySelector('button[role="combobox"]') as HTMLElement | null;
  expect(trigger).not.toBeNull();
  act(() => {
    trigger!.click();
  });
  const opts = [...document.body.querySelectorAll('[role="option"]')];
  const target = opts.find((o) => o.textContent?.trim() === optionLabel);
  expect(target).toBeDefined();
  act(() => {
    target!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  });
}

async function flushUi() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

let offDocs: (() => void) | null = null;
const cleanups: Array<() => void> = [];

beforeEach(() => {
  resetDocuments();
  setPendingNewMode(null);
  useSettingsStore.setState((s) => ({
    drafting: { ...s.drafting, language: "en-US", defaultUnitSystem: "auto" },
  }));
  offDocs = serveDocuments(() => {
    const drawing = createDrawing();
    return {
      drawing,
      session: new CommandSession(drawing, {
        onRepaint: () => {},
        onPromptChange: () => {},
        onEcho: () => {},
      }),
    };
  });
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  offDocs?.();
  offDocs = null;
  resetDocuments();
  setPendingNewMode(null);
});

describe("NewBimDialog startup dialog", () => {
  it("defaults to Imperial on en-US auto, switches ft/mm with base unit, and creates configured BIM doc", async () => {
    const first = addDocument(makeDoc("first"));
    const mounted = mountEl(<NewBimDialog />);
    cleanups.push(mounted.cleanup);

    const echoes: string[] = [];
    let runPromise!: Promise<void>;
    await act(async () => {
      runPromise = newBimCommand.run(contextFor(first, echoes));
      await Promise.resolve();
    });
    await flushUi();

    const dialog = document.body.querySelector('[data-testid="new-bim-dialog"]');
    expect(dialog).not.toBeNull();

    // en-US + auto defaults to architectural / inches -> ft values
    const f2f = document.body.querySelector('[data-testid="new-bim-f2f"]') as HTMLInputElement;
    expect(f2f.value).toBe("10");
    const spacing = document.body.querySelector('[data-testid="new-bim-grid-spacing"]') as HTMLInputElement;
    expect(spacing.value).toBe("20");

    // Switching Base Unit to Millimeters toggles to mm labels & decimal format
    pickSelectOption(document.body.querySelector('[data-testid="new-bim-base-unit"]'), "Millimeters");
    expect((document.body.querySelector('[data-testid="new-bim-f2f"]') as HTMLInputElement).value).toBe("3048");

    // Switch back to Inches and configure project metadata
    pickSelectOption(document.body.querySelector('[data-testid="new-bim-base-unit"]'), "Inches");
    setInputValue(document.body.querySelector('[data-testid="new-bim-project-name"]'), "Harbor Pavilion");
    setInputValue(document.body.querySelector('[data-testid="new-bim-project-number"]'), "2026-04");
    setInputValue(document.body.querySelector('[data-testid="new-bim-stories"]'), "3");

    act(() => {
      (document.body.querySelector('[data-testid="new-bim-create"]') as HTMLElement).click();
    });
    await runPromise;

    expect(documents()).toHaveLength(2);
    const created = documents()[1]!;
    expect(modeOf(created.drawing)).toBe("bim");
    expect(unitsOf(created.drawing).baseUnit).toBe("inches");
    expect(unitsOf(created.drawing).lengthType).toBe("architectural");
    const bim = getBimState(created.drawing);
    expect(bim).not.toBeNull();
    expect(bim!.model.project.name).toBe("Harbor Pavilion");
    expect(bim!.model.project.number).toBe("2026-04");
    expect(created.drawing.name).toBe("Harbor Pavilion");
    // Level 1, Level 2, Level 3, Roof
    expect(bim!.model.levels().length).toBeGreaterThanOrEqual(4);
    expect(bim!.model.grids().length).toBeGreaterThan(0);
    // Imperial starter types
    const typeNames = bim!.model.types().map((t) => t.name);
    expect(typeNames).toContain("Concrete Slab 8in");
    expect(typeNames).toContain('Interior Flush 3\'-0" × 7\'-0"');
    expect(typeNames).toContain('Double Glazed 5\'-0" × 4\'-6"');
  });

  it("defaults to Metric when user preference is metric", async () => {
    useSettingsStore.setState((s) => ({
      drafting: { ...s.drafting, language: "en-US", defaultUnitSystem: "metric" },
    }));
    const first = addDocument(makeDoc("first"));
    const mounted = mountEl(<NewBimDialog />);
    cleanups.push(mounted.cleanup);

    let runPromise!: Promise<void>;
    await act(async () => {
      runPromise = newBimCommand.run(contextFor(first, []));
      await Promise.resolve();
    });
    await flushUi();

    const f2f = document.body.querySelector('[data-testid="new-bim-f2f"]') as HTMLInputElement;
    expect(f2f.value).toBe("3200");
    const spacing = document.body.querySelector('[data-testid="new-bim-grid-spacing"]') as HTMLInputElement;
    expect(spacing.value).toBe("5000");

    act(() => {
      (document.body.querySelector('[data-testid="new-bim-create"]') as HTMLElement).click();
    });
    await runPromise;

    const created = documents()[1]!;
    expect(unitsOf(created.drawing).baseUnit).toBe("millimeters");
    expect(unitsOf(created.drawing).lengthType).toBe("decimal");
    const bim = getBimState(created.drawing);
    expect(bim!.model.types().map((t) => t.name)).toContain("Concrete Slab 200mm");
  });

  it("cancels cleanly without creating a document and clears pendingNewMode", async () => {
    setPendingNewMode("bim");
    const first = addDocument(makeDoc("first"));
    const mounted = mountEl(<NewBimDialog />);
    cleanups.push(mounted.cleanup);

    let runPromise!: Promise<void>;
    await act(async () => {
      runPromise = newBimCommand.run(contextFor(first, []));
      await Promise.resolve();
    });
    await flushUi();

    const buttons = [...document.body.querySelectorAll('[data-testid="new-bim-dialog"] footer button')];
    const cancel = buttons.find((b) => b.textContent?.trim() === "Cancel");
    expect(cancel).toBeDefined();
    act(() => {
      (cancel as HTMLElement).click();
    });
    await runPromise;

    expect(documents()).toHaveLength(1);
    expect(getPendingNewMode()).toBeNull();
  });
});

describe("NewSystemDialog startup dialog", () => {
  it("validates empty fields, applies chosen units, and creates a .amsys document", async () => {
    const first = addDocument(makeDoc("first"));
    const mounted = mountEl(<NewSystemDialog />);
    cleanups.push(mounted.cleanup);

    const echoes: string[] = [];
    let runPromise!: Promise<void>;
    await act(async () => {
      runPromise = newSystemCommand.run(contextFor(first, echoes));
      await Promise.resolve();
    });
    await flushUi();

    const createBtn = document.body.querySelector('[data-testid="new-system-create"]') as HTMLButtonElement;
    expect(createBtn.disabled).toBe(true);

    setInputValue(document.body.querySelector('[data-testid="new-system-name"]'), "Curtain Frame");
    expect(createBtn.disabled).toBe(true);

    setInputValue(document.body.querySelector('[data-testid="new-system-category"]'), "Fenestration");
    expect(createBtn.disabled).toBe(false);

    const dialog = document.body.querySelector('[data-testid="new-system-dialog"]')!;
    const combos = dialog.querySelectorAll('button[role="combobox"]');
    expect(combos.length).toBe(2);
    // Switch Base Unit (2nd combobox) to Millimeters
    act(() => {
      (combos[1] as HTMLElement).click();
    });
    const mmOpt = [...document.body.querySelectorAll('[role="option"]')].find(
      (o) => o.textContent?.trim() === "Millimeters",
    );
    expect(mmOpt).toBeDefined();
    act(() => {
      mmOpt!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    });

    act(() => {
      createBtn.click();
    });
    await runPromise;

    expect(documents()).toHaveLength(2);
    const created = documents()[1]!;
    expect(created.drawing.system?.meta.name).toBe("Curtain Frame");
    expect(created.drawing.system?.meta.category).toBe("Fenestration");
    expect(unitsOf(created.drawing).baseUnit).toBe("millimeters");
    expect(unitsOf(created.drawing).lengthType).toBe("decimal");
  });

  it("preserves headless CLI prompting when NewSystemDialog is not mounted", async () => {
    const first = addDocument(makeDoc("first"));
    const echoes: string[] = [];
    await newSystemCommand.run(contextFor(first, echoes, ["Roof Truss", "Structure"]));

    expect(documents()).toHaveLength(2);
    const created = documents()[1]!;
    expect(created.drawing.system?.meta.name).toBe("Roof Truss");
    expect(created.drawing.system?.meta.category).toBe("Structure");
  });
});

describe("NewFileDialog mode badge", () => {
  it("shows workspace mode badge for non-drafting mode and clears pendingNewMode on cancel", async () => {
    setPendingNewMode("cam");
    const mounted = mountEl(<NewFileDialog />);
    cleanups.push(mounted.cleanup);

    let reqPromise!: Promise<unknown>;
    await act(async () => {
      reqPromise = requestNewFile();
      await Promise.resolve();
    });
    await flushUi();

    const badge = document.body.querySelector('[data-testid="new-file-mode-badge"]');
    expect(badge).not.toBeNull();

    const buttons = [...document.body.querySelectorAll(".newfile-foot button")];
    const cancel = buttons.find((b) => b.textContent?.trim() === "Cancel");
    expect(cancel).toBeDefined();
    act(() => {
      (cancel as HTMLElement).click();
    });
    const result = await reqPromise;
    expect(result).toBeNull();
    expect(getPendingNewMode()).toBeNull();
  });
});

describe("BIM launch entry points from Start Screen", () => {
  it("opens NewBimDialog when clicking the Start Screen BIM workflow card", async () => {
    const mounted = mountEl(
      <>
        <StartScreen />
        <NewBimDialog />
      </>,
    );
    cleanups.push(mounted.cleanup);

    const bimCard = document.body.querySelector('[data-workspace-mode="bim"]') as HTMLButtonElement | null;
    expect(bimCard).not.toBeNull();
    act(() => {
      bimCard!.click();
    });
    await flushUi();

    const dialog = document.body.querySelector('[data-testid="new-bim-dialog"]');
    expect(dialog).not.toBeNull();

    // Cancel cleanly
    const cancel = [...dialog!.querySelectorAll("footer button")].find(
      (b) => b.textContent?.trim() === "Cancel",
    ) as HTMLButtonElement | undefined;
    expect(cancel).toBeDefined();
    act(() => {
      cancel!.click();
    });
    await flushUi();
    expect(documents()).toHaveLength(0);
    expect(getPendingNewMode()).toBeNull();
  });

  it("opens NewBimDialog when picking BIM in WorkspaceModeBar with no drawing open", async () => {
    expect(documents()).toHaveLength(0);
    const mounted = mountEl(
      <>
        <WorkspaceModeBar />
        <NewBimDialog />
      </>,
    );
    cleanups.push(mounted.cleanup);

    const trigger = document.body.querySelector('[data-testid="workspace-mode-trigger"]') as HTMLButtonElement | null;
    expect(trigger).not.toBeNull();
    act(() => {
      trigger!.click();
    });

    const bimItem = document.body.querySelector('[data-workspace-pill="bim"]') as HTMLButtonElement | null;
    expect(bimItem).not.toBeNull();
    act(() => {
      bimItem!.click();
    });
    await flushUi();

    const dialog = document.body.querySelector('[data-testid="new-bim-dialog"]');
    expect(dialog).not.toBeNull();

    const cancel = [...dialog!.querySelectorAll("footer button")].find(
      (b) => b.textContent?.trim() === "Cancel",
    ) as HTMLButtonElement | undefined;
    expect(cancel).toBeDefined();
    act(() => {
      cancel!.click();
    });
    await flushUi();
    expect(documents()).toHaveLength(0);
    expect(getPendingNewMode()).toBeNull();
  });
});
