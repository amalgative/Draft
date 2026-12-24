// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Drawing } from "../engine/scene/drawing";
import { defaultLayers } from "../engine/scene/layer";
import { makeBlockRefFields, type BlockDefinition } from "../engine/scene/block";
import { DEFAULT_APPEARANCE, makeLine, type BlockRefEntity } from "../engine/scene/entity";
import { CommandSession } from "../commands/session";
import { historyFor } from "../engine/commands/historyFor";
import {
  activeDocument,
  addDocument,
  resetDocuments,
  serveDocuments,
  type DraftDocument,
} from "../state/documents";
import {
  blockEditFor,
  registerBlockEdit,
  resetBlockEdits,
} from "../commands/block/blockEditSession";
import { discardBlockEdit } from "../commands/block/blockEditCommands";
import { bus } from "../ipc/bus";
import { doorComponent } from "../engine/scene/__fixtures__/doorComponent";
import { BlockEditBanner } from "./BlockEditBanner";
import { getBlockSelectionContextActions, resetBlockRefParams } from "./blockContextActions";
import { PropertiesPanel } from "./panels/PropertiesPanel";
import { BlocksPanel } from "./panels/BlocksPanel";

function setupShell() {
  let n = 0;
  serveDocuments((_scaffolding, named): DraftDocument => {
    const drawing = new Drawing(`tab-${++n}`, named ?? `Drawing${n}`);
    drawing.setLayers(defaultLayers());
    const session = new CommandSession(drawing, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    return { drawing, session };
  });

  const host = new Drawing("host-c", "Host");
  host.setLayers(defaultLayers());
  const session = new CommandSession(host, {
    onRepaint: () => {},
    onPromptChange: () => {},
    onEcho: () => {},
  });
  addDocument({ drawing: host, session });
  return { host, session };
}

function makeSimpleBlock(id: string, name: string): BlockDefinition {
  return {
    id,
    name,
    basePoint: { x: 0, y: 0 },
    entities: [makeLine(`${id}-l1`, { x: 0, y: 0 }, { x: 100, y: 0 }, "0")],
  };
}

describe("Track C — CAD Block & Parametric Component UX", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
    document.body.innerHTML = "";
    resetBlockEdits();
    resetDocuments();
  });

  it("renders BlockEditBanner for blocks & components, switches modes, and discards without mutating host", () => {
    const { host } = setupShell();
    const blk = makeSimpleBlock("Chair", "Chair");
    host.setBlock(blk);
    host.add({
      id: "r1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("Chair", { x: 0, y: 0 }),
    } as BlockRefEntity);

    const edit = new Drawing("edit-chair", "Chair [block]");
    edit.setLayers(defaultLayers());
    edit.add(makeLine("l1", { x: 0, y: 0 }, { x: 100, y: 0 }, "0"));
    const editSession = new CommandSession(edit, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing: edit, session: editSession });
    registerBlockEdit(edit.id, {
      host,
      edit,
      rootId: host.id,
      blockId: "Chair",
      blockName: "Chair",
      lifted: [...blk.entities],
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);
    cleanups.push(() => act(() => root.unmount()));

    const modes: string[] = [];
    const off = bus.on("pane:mode", (e) => {
      if (e.documentId === edit.id) modes.push(e.mode);
    });
    cleanups.push(off);

    act(() => root.render(<BlockEditBanner drawing={edit} session={editSession} />));
    expect(container.querySelector('[data-testid="block-edit-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="block-edit-add-param"]')).toBeNull();
    expect(container.querySelector('[data-testid="block-edit-ref-count"]')?.textContent).toContain("1");

    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="block-edit-mode-graph"]')!.click();
      container.querySelector<HTMLButtonElement>('[data-testid="block-edit-mode-2d"]')!.click();
    });
    expect(modes).toEqual(["graph", "2d"]);

    // Modify edit tab and discard — host block stays intact
    edit.add(makeLine("l2", { x: 0, y: 0 }, { x: 0, y: 200 }, "0"));
    expect(discardBlockEdit(edit.id)).toBe(true);
    expect(blockEditFor(edit.id)).toBeUndefined();
    expect(host.block("Chair")!.entities).toHaveLength(1);
    expect(activeDocument()?.drawing.id).toBe(host.id);

    // Parametric component shows + Parameter button
    const comp = doorComponent({ paramSchema: { "n1.value": { name: "Width" } } });
    host.setBlock(comp);
    const compEdit = new Drawing("edit-door", "Door [graph]");
    compEdit.setLayers(defaultLayers());
    compEdit.setNodeGraph(comp.graph!);
    const compSession = new CommandSession(compEdit, {
      onRepaint: () => {},
      onPromptChange: () => {},
      onEcho: () => {},
    });
    addDocument({ drawing: compEdit, session: compSession });
    registerBlockEdit(compEdit.id, {
      host,
      edit: compEdit,
      rootId: host.id,
      blockId: comp.id,
      blockName: comp.name,
      lifted: [...comp.entities],
    });
    act(() => root.render(<BlockEditBanner drawing={compEdit} session={compSession} />));
    expect(container.querySelector('[data-testid="block-edit-add-param"]')).not.toBeNull();
  });

  it("provides block/component context actions, omits Edit for Xrefs, and resets params undoably", () => {
    const { host, session } = setupShell();
    const comp = doorComponent({ paramSchema: { "n1.value": { name: "Width" } } });
    host.setBlock(comp);
    host.setBlock({
      ...makeSimpleBlock("ExtSite", "ExtSite"),
      source: { path: "site.amdr", mode: "attach", status: "loaded", via: [] },
    });

    host.add({
      id: "cref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields(comp.id, { x: 0, y: 0 }, { params: { "n1.value": 42 } }),
    } as BlockRefEntity);
    host.add({
      id: "xref1",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields("ExtSite", { x: 100, y: 0 }),
    } as BlockRefEntity);

    host.setSelection(["cref"]);
    const compActions = getBlockSelectionContextActions(host, session);
    expect(compActions.length).toBe(3);

    host.setSelection(["xref1"]);
    const xrefActions = getBlockSelectionContextActions(host, session);
    expect(xrefActions.length).toBe(1);

    expect(resetBlockRefParams(host, "cref")).toBe(true);
    expect((host.get("cref") as BlockRefEntity).params).toBeUndefined();
    historyFor(host).undo();
    expect((host.get("cref") as BlockRefEntity).params).toEqual({ "n1.value": 42 });
  });

  it("renders Edit Definition & Reset Defaults in PropertiesPanel for a selected component ref", () => {
    const { host, session } = setupShell();
    const comp = doorComponent({ paramSchema: { "n1.value": { name: "Width" } } });
    host.setBlock(comp);
    host.add({
      id: "cref",
      layerId: "0",
      ...DEFAULT_APPEARANCE,
      ...makeBlockRefFields(comp.id, { x: 0, y: 0 }, { params: { "n1.value": 42 } }),
    } as BlockRefEntity);
    host.setSelection(["cref"]);

    const el = document.createElement("div");
    document.body.appendChild(el);
    const root: Root = createRoot(el);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<PropertiesPanel drawing={host} session={session} />));
    expect(el.querySelector('[data-testid="prop-block-edit-btn"]')).not.toBeNull();
    const resetBtn = el.querySelector<HTMLButtonElement>('[data-testid="prop-component-reset-btn"]')!;
    expect(resetBtn).not.toBeNull();
    act(() => resetBtn.click());
    expect((host.get("cref") as BlockRefEntity).params).toBeUndefined();
  });

  it("filters BlocksPanel rows by search text and category pills", () => {
    const { host, session } = setupShell();
    host.setBlock(makeSimpleBlock("Table", "Table"));
    host.setBlock(doorComponent({ paramSchema: { "n1.value": { name: "Width" } } }));
    host.setBlock({
      ...makeSimpleBlock("SiteRef", "SiteRef"),
      source: { path: "site.amdr", mode: "attach", status: "loaded", via: [] },
    });

    const el = document.createElement("div");
    document.body.appendChild(el);
    const root: Root = createRoot(el);
    cleanups.push(() => act(() => root.unmount()));

    act(() => root.render(<BlocksPanel drawing={host} session={session} />));
    expect(el.querySelectorAll(".views-row")).toHaveLength(3);

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="blocks-filter-blocks"]')!.click());
    expect(el.querySelectorAll(".views-row")).toHaveLength(1);
    expect(el.textContent).toContain("Table");

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="blocks-filter-components"]')!.click());
    expect(el.querySelectorAll(".views-row")).toHaveLength(1);
    expect(el.textContent).toContain("Door");

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="blocks-filter-xrefs"]')!.click());
    expect(el.querySelectorAll(".views-row")).toHaveLength(1);
    expect(el.textContent).toContain("SiteRef");

    act(() => el.querySelector<HTMLButtonElement>('[data-testid="blocks-filter-all"]')!.click());
    const search = el.querySelector<HTMLInputElement>('[data-testid="blocks-panel-search"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(search, "zzz-nonexistent");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(el.querySelectorAll(".views-row")).toHaveLength(0);
    expect(el.textContent).toContain("No matching blocks.");
  });
});
